import { resolverTransaccion } from '@/lib/transaction/infrastructure';
import { enUnaUnidad, type ContextoOperacion } from '@/lib/transaction/contract';
import {
  validarAnfitrionasEnLocal,
  comprobarAnfitrionasLibresParaServicio
} from '@/modules/identidad';
import {
  validarAnfitrionasConfirmadas,
  esHabitacionLibreIngreso
} from '@/lib/business/registroOperacion';
import { ventaDesdePedido, type LineaPedido, type PedidoParaVenta } from './reglas';
import { consultarHabitacion } from '../facturacion/repositorio';
import { validarConfiguracionPedido } from '@/modules/inventario';
import { saleInventoryFields, type SaleInventoryFields } from '@/lib/sales/saleInventoryFields';
import { query, generateUUID, withTransaction, type TransactionQuery } from '@/lib/database/db';
import {
  OrderSchema,
  OrderCreateSchema,
  type OrderType,
  type OrderCreateType
} from '@/lib/business/schemas';
import { getNowInBusinessTimezone } from '@/lib/business/timezoneService';
import {
  applyAutoRoomToDetails,
  hasSpecialHostessProducts
} from '@/lib/business/orderRoomAssignment';
import { buildOrderNotificationData } from './notificacionesRepositorio';
import { buildOrderDeletionNotificationData } from '@/lib/notifications/orderNotificationUtils';
import { sendNotificationToAll } from '@/lib/api/sseService';
import { sendPushByRole } from '@/modules/comunicaciones';
import { buildOrderPushBody } from '@/lib/notifications/notificationMessages';
import { BaseRepository } from '@/lib/database/base-repository';
import { eliminarFotoBaucher, guardarFotoBaucher } from '@/lib/utils/image-utils';
import { BusinessError, DatabaseError } from '@/lib/errors/errors';
import { logger } from '@/lib/utils/logger';
import { z } from 'zod';

type OrderCreateInput = z.input<typeof OrderCreateSchema>;

/** Fila de `ventas` con su habitación activa, para autoasignar la sala. */
interface VentaActivaConHabitacion {
  usuario_id: string;
  id_venta: string;
  habitacion_id: string;
  habitacion_nombre: string;
  tiempo: number;
  codigo: string;
}

export class OrderRepository {
  private static mapOrderFromDB(row: Record<string, unknown>): OrderType {
    return OrderSchema.parse({
      id: row.id_pedido,
      codigo: row.codigo,
      mesero_id: row.mesero_id,
      cliente_id: row.cliente_id,
      subtotal: row.subtotal,
      total: row.total,
      total_comision: row.total_comision,
      propina: row.propina,
      metodo_pago: row.metodo_pago ?? null,
      baucher_foto: row.baucher_foto ?? null,
      estado: row.estado,
      fecha_crea: row.fecha_crea,
      cliente_nombre: row.cliente || row.cliente_nombre,
      mesero_nombre: row.garzon || row.mesero_nombre,
      mesero_nick: row.garzon_nick,
      nicks: row.nicks || null
    });
  }

  static async getPending(limit: number = 5): Promise<OrderType[]> {
    return this.getAll(limit, 1);
  }

  static async getAll(limit: number = 200, estado?: 1): Promise<OrderType[]> {
    try {
      const results = await query<Record<string, unknown>[]>(
        `SELECT P.id_pedido, COALESCE((CAST(CL.nombre AS text) || CAST(' ' AS text) || CAST(CL.apellido AS text)), 'Sin cliente registrado') AS cliente, P.codigo, COALESCE(NULLIF(TRIM(CONCAT_WS(' ', NULLIF(U.nombre, ''), NULLIF(U.apellido, ''))), ''), NULLIF(TRIM(U.nick), '')) AS garzon, U.nick as garzon_nick, (SELECT STRING_AGG(U2.nick, ', ') FROM pedidos_usuarios PU INNER JOIN usuarios U2 ON U2.id_usuario = PU.usuario_id WHERE PU.pedido_id = P.id_pedido) AS nicks, P.subtotal, (COALESCE(P.total, 0) + COALESCE(P.propina, 0)) AS total, P.propina, P.metodo_pago, P.estado, P.fecha_crea FROM pedidos P LEFT JOIN clientes CL ON CL.id_cliente = P.cliente_id LEFT JOIN usuarios U ON U.id_usuario = P.mesero_id WHERE ${estado === 1 ? 'P.estado = 1' : 'P.estado IN (1, 2)'} ORDER BY P.fecha_crea DESC LIMIT ?`,
        [limit]
      );
      return results.map(row => this.mapOrderFromDB(row));
    } catch (err) {
      logger.error('[OrderRepository] Error en getAll:', { err });
      throw new DatabaseError('Error al obtener lista de pedidos', err);
    }
  }

  static async getByUser(userId: string): Promise<OrderType[]> {
    try {
      const results = await query<Record<string, unknown>[]>(
        `
      SELECT
        P.id_pedido,
        COALESCE((CAST(CL.nombre AS text) || CAST(' ' AS text) || CAST(CL.apellido AS text)), 'Sin cliente registrado') AS cliente,
        P.codigo,
        COALESCE(NULLIF(TRIM(CONCAT_WS(' ', NULLIF(U.nombre, ''), NULLIF(U.apellido, ''))), ''), NULLIF(TRIM(U.nick), '')) AS garzon,
        U.nick as garzon_nick,
        (SELECT STRING_AGG(U2.nick, ', ')
         FROM pedidos_usuarios PU
         INNER JOIN usuarios U2 ON U2.id_usuario = PU.usuario_id
         WHERE PU.pedido_id = P.id_pedido) AS nicks,
        P.subtotal, (COALESCE(P.total, 0) + COALESCE(P.propina, 0)) AS total, P.propina, P.metodo_pago, P.estado, P.fecha_crea
      FROM pedidos P
      LEFT JOIN clientes CL ON CL.id_cliente = P.cliente_id
      LEFT JOIN usuarios U ON U.id_usuario = P.mesero_id
      WHERE P.mesero_id = ?
      ORDER BY P.fecha_crea DESC
    `,
        [userId]
      );
      return results.map(row => this.mapOrderFromDB(row));
    } catch (err) {
      logger.error('[OrderRepository] Error en getByUser:', { userId, err });
      throw new DatabaseError(`Error al obtener pedidos del usuario ${userId}`, err);
    }
  }

  static async create(body: OrderCreateInput): Promise<{
    id: string;
    habitacion_auto_seleccionada: string | null;
    tiempo_auto_seleccionado: number | null;
  }> {
    let baucherFilename: string | null = null;
    let pedidoCreado = false;
    try {
      const data = OrderCreateSchema.parse(body);
      let {
        codigo,
        meseroId,
        clienteId,
        subtotal,
        total,
        totalComision,
        propina,
        detalles: rawDetalles,
        usuarios,
        device_date
      } = data;

      let detalles: Array<
        Omit<SaleInventoryFields, 'acompanamiento_botella'> &
          OrderCreateType['detalles'][number] & {
            hostessId: string | null;
            roomId: string | null;
            selectedHostesses: string[];
          }
      > = rawDetalles.map(d => ({
        ...d,
        hostessId: d.hostessId ?? null,
        roomId: d.roomId ?? null,
        selectedHostesses: d.selectedHostesses || []
      }));

      usuarios = [
        ...new Set(
          detalles.flatMap(d => [...d.selectedHostesses, ...(d.hostessId ? [d.hostessId] : [])])
        )
      ].map(usuarioId => ({ usuarioId }));

      const subtotalNormalizado = Number(subtotal || 0);
      const propinaNormalizada = Number(propina || 0);
      const totalFinal = Number(total || 0);
      const totalBasePedido =
        totalFinal > subtotalNormalizado + propinaNormalizada
          ? totalFinal - propinaNormalizada
          : subtotalNormalizado;

      const tieneProductosEspeciales = hasSpecialHostessProducts(detalles);
      let habitacionAutoSeleccionada: string | null = null;
      let tiempoAutoSeleccionado: number | null = null;

      if (tieneProductosEspeciales && usuarios && usuarios.length > 0) {
        const userIds = usuarios.map(u => String(u.usuarioId));
        const ventasActivas = await OrderRepository.buscarVentasActivasConHabitacion(userIds);
        if (ventasActivas.length > 0) {
          const ventasMap = new Map(ventasActivas.map(v => [v.usuario_id, v]));
          for (const usuario of usuarios) {
            const match = ventasMap.get(usuario.usuarioId);
            if (match) {
              habitacionAutoSeleccionada = match.habitacion_id;
              tiempoAutoSeleccionado = match.tiempo;
              break;
            }
          }
        }
      }

      if (habitacionAutoSeleccionada) {
        const roomAssigned = applyAutoRoomToDetails(detalles, habitacionAutoSeleccionada);
        detalles = roomAssigned.map(d => ({
          ...d,
          selectedHostesses: d.selectedHostesses.map(String),
          hostessId: d.hostessId ?? null,
          roomId: d.roomId ?? null
        }));
      }

      const pedidoId = generateUUID();
      const fechaCrea = getNowInBusinessTimezone(device_date || undefined);
      baucherFilename = data.baucher_foto
        ? await guardarFotoBaucher(data.baucher_foto, 'order', { codigo })
        : null;

      await enUnaUnidad(unidad =>
        unidad.ejecutar(async contexto => {
          const trx = resolverTransaccion(contexto);
          await validarConfiguracionPedido(trx, detalles);
          const hostIds = [
            ...new Set(
              detalles.flatMap(d => [...d.selectedHostesses, ...(d.hostessId ? [d.hostessId] : [])])
            )
          ];
          if (hostIds.length) {
            const confirmed = await validarAnfitrionasEnLocal(hostIds, contexto);
            validarAnfitrionasConfirmadas(hostIds, confirmed);
            await comprobarAnfitrionasLibresParaServicio(hostIds, contexto);
          }
          const roomIds = [...new Set(detalles.map(d => d.roomId).filter(Boolean))];
          if (roomIds.length > 1)
            throw new BusinessError('El pedido debe tener una sola habitacion');
          if (roomIds.length) {
            const rooms = await consultarHabitacion(String(roomIds[0]), contexto, true);
            if (
              !rooms.length ||
              Number(rooms[0].estado) === 0 ||
              ((Number(rooms[0].estado) !== 1 || rooms[0].actividad) &&
                !esHabitacionLibreIngreso(rooms[0]))
            )
              throw new BusinessError('La habitacion no esta disponible');
          }
          await BaseRepository.insert(trx, 'pedidos', {
            id_pedido: pedidoId,
            codigo,
            mesero_id: meseroId,
            cliente_id: clienteId || null,
            subtotal: totalBasePedido,
            total: totalBasePedido,
            total_comision: detalles.reduce((sum, d) => sum + d.comision, 0),
            propina: propinaNormalizada,
            metodo_pago: data.metodoPago ?? null,
            baucher_foto: baucherFilename,
            estado: 1,
            fecha_crea: fechaCrea
          });

          const detalleAnfitrionaRows: Array<Record<string, unknown>> = [];

          for (const d of detalles) {
            const detallePedidoId = generateUUID();
            await BaseRepository.insert(trx, 'detalle_pedidos', {
              id_detalle_pedido: detallePedidoId,
              pedido_id: pedidoId,
              producto_id: d.productoId,
              configuracion_venta: d.presentacion_id
                ? JSON.stringify(saleInventoryFields(d))
                : null,
              precio: d.precio,
              comision: d.comision,
              genera_comision: d.generaComision,
              cantidad: d.cantidad,
              subtotal: d.subtotal,
              hostess_id: d.hostessId || null,
              habitacion_id: d.roomId || null,
              fecha_crea: fechaCrea
            });

            if (d.selectedHostesses && d.selectedHostesses.length > 0) {
              for (const hostessId of d.selectedHostesses) {
                detalleAnfitrionaRows.push({
                  id_detalle_anfitriona: generateUUID(),
                  detalle_pedido_id: detallePedidoId,
                  anfitriona_id: String(hostessId),
                  fecha_crea: fechaCrea
                });
              }
            }
          }

          if (detalleAnfitrionaRows.length > 0) {
            const columns = [
              'id_detalle_anfitriona',
              'detalle_pedido_id',
              'anfitriona_id',
              'fecha_crea'
            ];
            const placeholders = detalleAnfitrionaRows
              .map(() => `(${columns.map(() => '?').join(', ')})`)
              .join(', ');
            const values = detalleAnfitrionaRows.flatMap(row => columns.map(col => row[col]));
            await trx(
              `INSERT INTO detalle_pedidos_anfitrionas (${columns.join(', ')}) VALUES ${placeholders}`,
              values
            );
          }
          if (usuarios.length > 0) {
            const cols = ['id_pedido_usuario', 'usuario_id', 'pedido_id'];
            const usuarioRows = usuarios.map(u => ({
              id_pedido_usuario: generateUUID(),
              usuario_id: u.usuarioId,
              pedido_id: pedidoId
            }));
            const ph = usuarioRows.map(() => `(${cols.map(() => '?').join(', ')})`).join(', ');
            const vals = usuarioRows.flatMap(row => cols.map(col => row[col as keyof typeof row]));
            await trx(`INSERT INTO pedidos_usuarios (${cols.join(', ')}) VALUES ${ph}`, vals);
          }
        })
      );
      pedidoCreado = true;

      const notificationData = await buildOrderNotificationData({
        pedidoId,
        codigo,
        clienteId: clienteId || '',
        meseroId,
        total: totalBasePedido + propinaNormalizada
      });
      sendNotificationToAll('new_order', { ...notificationData });

      const pushBody = buildOrderPushBody({
        codigo,
        clienteNombre: notificationData.cliente,
        total: totalBasePedido + propinaNormalizada
      });
      sendPushByRole('cajero', '¡NUEVO PEDIDO!', pushBody, { type: 'order_created' });
      sendPushByRole('administrador', '¡NUEVO PEDIDO!', pushBody, { type: 'order_created' });

      return {
        id: pedidoId,
        habitacion_auto_seleccionada: habitacionAutoSeleccionada,
        tiempo_auto_seleccionado: tiempoAutoSeleccionado
      };
    } catch (err) {
      if (baucherFilename && !pedidoCreado)
        await eliminarFotoBaucher(baucherFilename, 'order', { codigo: body.codigo });
      if (err instanceof z.ZodError || err instanceof BusinessError) throw err;
      logger.error('[OrderRepository] Error en create:', { codigo: body.codigo, err });
      throw new DatabaseError('Error al crear pedido', err);
    }
  }

  static async delete(id: string): Promise<void> {
    try {
      const pedido = await BaseRepository.findOne<Record<string, unknown>>(
        query,
        'pedidos',
        'id_pedido',
        id
      );
      if (!pedido) return;

      await withTransaction(async trx => {
        await trx('DELETE FROM detalle_pedidos WHERE pedido_id = ?', [id]);
        await trx('DELETE FROM pedidos_usuarios WHERE pedido_id = ?', [id]);
        await BaseRepository.delete(trx, 'pedidos', 'id_pedido', id);
      });

      sendNotificationToAll('order_deleted', {
        ...buildOrderDeletionNotificationData(id, String(pedido.mesero_id))
      });
    } catch (err) {
      logger.error('[OrderRepository] Error en delete:', { id, err });
      throw new DatabaseError(`Error al eliminar pedido ${id}`, err);
    }
  }

  /**
   * Nombre del archivo del baucher del pedido, o `null` si no tiene.
   *
   * La ruta que sirve la foto no puede consultar la tabla: el SQL vive acá y
   * ella solo traduce el resultado a una respuesta HTTP.
   */
  static async getBaucherFoto(id: string): Promise<string | null> {
    try {
      const rows = await query<Array<{ baucher_foto: string | null }>>(
        'SELECT baucher_foto FROM pedidos WHERE id_pedido = ?',
        [id]
      );
      return rows[0]?.baucher_foto ?? null;
    } catch (err) {
      logger.error('[OrderRepository] Error en getBaucherFoto:', { id, err });
      throw new DatabaseError(`Error al obtener el baucher del pedido ${id}`, err);
    }
  }

  static async paraVenta(id: string, tiempo: number, contexto: ContextoOperacion) {
    const trx = resolverTransaccion(contexto);
    const rows = await trx<PedidoParaVenta[]>(
      'SELECT * FROM pedidos WHERE id_pedido = ? FOR UPDATE',
      [id]
    );
    const details = rows.length ? await this.getDetail(id, trx) : [];
    // `getDetail` proyecta columnas crudas; el contrato de la venta vive en reglas.
    return ventaDesdePedido(rows[0], details as unknown as LineaPedido[], tiempo);
  }

  static async getDetail(
    id: string,
    execute: TransactionQuery = query
  ): Promise<Record<string, unknown>[]> {
    try {
      const rows = await execute<Record<string, unknown>[]>(
        `
      SELECT
        P.id_pedido, P.codigo, P.fecha_crea, P.subtotal, P.total, P.propina, P.total_comision, P.metodo_pago,
        P.baucher_foto,
        COALESCE((CAST(CL.nombre AS text) || CAST(' ' AS text) || CAST(CL.apellido AS text)), 'Sin cliente registrado') AS cliente,
        P.cliente_id,
        COALESCE(NULLIF(TRIM(CONCAT_WS(' ', NULLIF(U.nombre, ''), NULLIF(U.apellido, ''))), ''), NULLIF(TRIM(U.nick), '')) AS garzon,
        (SELECT STRING_AGG(U2.nick, ', ')
           FROM pedidos_usuarios PU
           INNER JOIN usuarios U2 ON U2.id_usuario = PU.usuario_id
          WHERE PU.pedido_id = P.id_pedido) AS anfitriona,
        (SELECT STRING_AGG(U2.id_usuario, ',')
         FROM pedidos_usuarios PU
         INNER JOIN usuarios U2 ON U2.id_usuario = PU.usuario_id
         WHERE PU.pedido_id = P.id_pedido) AS "anfitrionaIds",
        DP.id_detalle_pedido, DP.configuracion_venta, DP.producto_id, DP.precio, DP.cantidad, DP.comision, DP.subtotal AS subtotal_detalle,
        IP.nombre AS presentacion_nombre, COALESCE(IP.foto, PROD.foto) AS producto_foto,
        PROD.ml_shot, PROD.ml_shot_anfitriona,
        CONCAT_WS(' ', MP.nombre, MI.nombre) AS acompanamiento_nombre, COALESCE(MI.foto, MP.foto) AS acompanamiento_foto,
        CASE WHEN jsonb_typeof(DP.configuracion_venta->'acompanamiento_botella') = 'array' THEN (
          SELECT jsonb_agg(elem || jsonb_build_object(
            'nombre', CONCAT_WS(' ', MP2.nombre, MI2.nombre),
            'foto', COALESCE(MI2.foto, MP2.foto)))
          FROM jsonb_array_elements(DP.configuracion_venta->'acompanamiento_botella') elem
          LEFT JOIN inventario_presentaciones MI2 ON MI2.id = elem->>'presentacion_id'
          LEFT JOIN productos MP2 ON MP2.id_producto = MI2.producto_id
        ) END AS acompanamiento_botella_enriquecido,
        DP.genera_comision, PROD.nombre AS producto_nombre, C.nombre AS categoria, DP.hostess_id, DP.habitacion_id,
        (SELECT STRING_AGG(DPA.anfitriona_id, ',') FROM detalle_pedidos_anfitrionas DPA
         WHERE DPA.detalle_pedido_id = DP.id_detalle_pedido) AS anfitrionas_asignadas_ids,
        COALESCE((SELECT STRING_AGG(COALESCE(H.nick, H.nombre), ', ')
          FROM detalle_pedidos_anfitrionas DPA JOIN usuarios H ON H.id_usuario = DPA.anfitriona_id
          WHERE DPA.detalle_pedido_id = DP.id_detalle_pedido), HU.nick, HU.nombre) AS anfitrionas_asignadas_nombres
      FROM pedidos P
      LEFT JOIN clientes CL ON CL.id_cliente = P.cliente_id
      LEFT JOIN usuarios U ON U.id_usuario = P.mesero_id
      INNER JOIN detalle_pedidos DP ON DP.pedido_id = P.id_pedido
      INNER JOIN productos PROD ON PROD.id_producto = DP.producto_id
      LEFT JOIN inventario_presentaciones IP ON IP.id = DP.configuracion_venta->>'presentacion_id'
      LEFT JOIN inventario_presentaciones MI ON MI.id = COALESCE(
        DP.configuracion_venta->'acompanamiento_corto'->>'presentacion_id',
        DP.configuracion_venta->'acompanamiento_botella'->>'presentacion_id')
      LEFT JOIN productos MP ON MP.id_producto = MI.producto_id
      LEFT JOIN usuarios HU ON HU.id_usuario = DP.hostess_id
      LEFT JOIN categorias C ON C.id_categoria = PROD.categoria_id
      WHERE P.id_pedido = ?
    `,
        [id]
      );
      return rows.map(row => {
        const fields = saleInventoryFields(row);
        const enrich = (mixer: object | undefined) =>
          mixer
            ? { ...mixer, nombre: row.acompanamiento_nombre, foto: row.acompanamiento_foto }
            : undefined;
        return {
          ...row,
          ...fields,
          acompanamiento_corto: enrich(fields.acompanamiento_corto),
          acompanamiento_botella:
            row.acompanamiento_botella_enriquecido ?? enrich(fields.acompanamiento_botella)
        };
      });
    } catch (err) {
      logger.error('[OrderRepository] Error en getDetail:', { id, err });
      throw new DatabaseError(`Error al obtener detalle del pedido ${id}`, err);
    }
  }

  static async updateStatus(id: string, estado: number): Promise<OrderType | null> {
    try {
      await BaseRepository.update(query, 'pedidos', 'id_pedido', id, { estado });

      const results = await query<Record<string, unknown>[]>(
        `
      SELECT
        P.id_pedido,
        COALESCE((CAST(CL.nombre AS text) || CAST(' ' AS text) || CAST(CL.apellido AS text)), 'Sin cliente registrado') AS cliente,
        P.codigo,
        COALESCE(NULLIF(TRIM(CONCAT_WS(' ', NULLIF(U.nombre, ''), NULLIF(U.apellido, ''))), ''), NULLIF(TRIM(U.nick), '')) AS garzon,
        (SELECT STRING_AGG(U2.nick, ', ')
         FROM pedidos_usuarios PU
         INNER JOIN usuarios U2 ON U2.id_usuario = PU.usuario_id
         WHERE PU.pedido_id = P.id_pedido) AS nicks,
        P.subtotal, (COALESCE(P.total, 0) + COALESCE(P.propina, 0)) AS total, P.propina, P.estado, P.fecha_crea
      FROM pedidos P
      LEFT JOIN clientes CL ON CL.id_cliente = P.cliente_id
      LEFT JOIN usuarios U ON U.id_usuario = P.mesero_id
      WHERE P.id_pedido = ?
    `,
        [id]
      );

      if (results.length > 0) {
        const actualizado = this.mapOrderFromDB(results[0]);

        sendNotificationToAll('order_updated', {
          orderId: id,
          estado,
          codigo: actualizado?.codigo ?? null
        });
        return actualizado;
      }

      return null;
    } catch (err) {
      logger.error('[OrderRepository] Error en updateStatus:', { id, err });
      throw new DatabaseError(`Error al actualizar estado del pedido ${id}`, err);
    }
  }

  private static async buscarVentasActivasConHabitacion(
    anfitrionasIds: string[]
  ): Promise<VentaActivaConHabitacion[]> {
    try {
      if (!anfitrionasIds.length) return [];
      const placeholders = anfitrionasIds.map(() => '?').join(', ');
      return await query<VentaActivaConHabitacion[]>(
        `SELECT vu.usuario_id, v.id_venta, v.habitacion_id, h.nombre as habitacion_nombre, v.tiempo, v.codigo
       FROM ventas v
       INNER JOIN ventas_usuarios vu ON v.id_venta = vu.venta_id
       INNER JOIN habitaciones h ON v.habitacion_id = h.id_habitacion
       WHERE vu.usuario_id IN (${placeholders})
         AND v.habitacion_id IS NOT NULL AND v.tiempo > 0 AND v.estado = 2
         AND v.fecha_crea = (
           SELECT MAX(v2.fecha_crea) FROM ventas v2
           INNER JOIN ventas_usuarios vu2 ON v2.id_venta = vu2.venta_id
           WHERE vu2.usuario_id = vu.usuario_id
             AND v2.habitacion_id IS NOT NULL AND v2.tiempo > 0 AND v.estado = 2
         )
       ORDER BY v.fecha_crea DESC`,
        anfitrionasIds
      );
    } catch (err) {
      logger.error('[OrderRepository] Error en buscarVentasActivasConHabitacion:', { err });
      throw new DatabaseError('Error al buscar ventas activas con habitación', err);
    }
  }
}

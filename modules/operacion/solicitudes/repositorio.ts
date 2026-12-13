import { query, generateUUID } from '@/lib/database/db';
import { getNowInBusinessTimezone } from '@/lib/business/timezoneService';
import { NotFoundError, BusinessError, DatabaseError } from '@/lib/errors/errors';
import { logger } from '@/lib/utils/logger';
import { eliminarFotoBaucher, guardarFotoBaucher } from '@/lib/utils/image-utils';
import { esHabitacionSoloVentas } from '@/lib/business/habitaciones';
import { leerHabitacionParaServicio } from '../servicios/repositorio';
import { crearServicioEnUnidad } from '../servicios/creacion';
import { enUnaUnidad } from '@/lib/transaction/contract';
import { resolverTransaccion } from '@/lib/transaction/infrastructure';
import { ejecutarEfectosConfirmados } from '@/lib/transaction/effects';
import { obtenerServicioDetallado } from '../servicios/servicio';
import type { ServiceType } from '@/lib/business/schemas';

/** Campos que viajan al alta de una solicitud de servicio. */
export interface SolicitudServicioInput {
  cliente_id?: string | null;
  habitacion_id?: string | null;
  precio_servicio?: number | string | null;
  precio_habitacion?: number | string | null;
  comision_anfitriona?: number | string | null;
  anfitrionas_ids?: unknown;
  num_clientes?: number | string | null;
  metodo_pago?: string | null;
  tiempo?: number | string | null;
  total?: number | string | null;
  iva?: number | string | null;
  codigo?: string | null;
  device_date?: string;
  baucher_foto?: string | null;
  producto_incluido_presentacion_id?: string | null;
}

/**
 * Columnas de `solicitudes_servicios` que el repositorio proyecta. La lista
 * es explicita: el asterisco dejaba pasar al mapa cualquier columna nueva.
 */
const SQL_COLUMNAS_SOLICITUD = [
  'ss.id_solicitud',
  'ss.codigo',
  'ss.cliente_id',
  'ss.habitacion_id',
  'ss.precio_servicio',
  'ss.iva',
  'ss.precio_habitacion',
  'ss.comision_anfitriona',
  'ss.anfitrionas_ids',
  'ss.num_clientes',
  'ss.metodo_pago',
  'ss.tiempo',
  'ss.total',
  'ss.solicitado_por',
  'ss.estado',
  'ss.motivo_rechazo',
  'ss.procesado_por',
  'ss.fecha_solicitud',
  'ss.fecha_procesamiento',
  'ss.producto_incluido_presentacion_id',
  'ss.baucher_foto'
].join(', ');

export class ServiceRequestRepository {
  static async getAll(estado?: string) {
    try {
      let sql = `
      SELECT ${SQL_COLUMNAS_SOLICITUD},
             (CAST(u_sol.nombre AS text) || CAST(' ' AS text) || CAST(u_sol.apellido AS text)) as solicitado_por_nombre, u_sol.nick as solicitado_por_nick,
             (CAST(c.nombre AS text) || CAST(' ' AS text) || CAST(c.apellido AS text)) as cliente_nombre, h.nombre as habitacion_nombre
      FROM solicitudes_servicios ss
      LEFT JOIN usuarios u_sol ON ss.solicitado_por = u_sol.id_usuario
      LEFT JOIN clientes c ON ss.cliente_id = c.id_cliente
      LEFT JOIN habitaciones h ON ss.habitacion_id = h.id_habitacion
    `;
      const params: unknown[] = [];
      if (estado) {
        sql += ' WHERE ss.estado = ?';
        params.push(estado);
      }
      sql += ' ORDER BY ss.fecha_solicitud DESC';
      const res = await query<Record<string, unknown>[]>(sql, params);
      return res.map(s => ({
        ...s,
        anfitrionas_ids:
          typeof s.anfitrionas_ids === 'string' ? JSON.parse(s.anfitrionas_ids) : s.anfitrionas_ids
      }));
    } catch (err) {
      logger.error('[ServiceRequestRepository] Error en getAll:', { estado, err });
      throw new DatabaseError('Error al obtener solicitudes de servicio', err);
    }
  }

  static async create(data: SolicitudServicioInput, solicitadoPor: string) {
    // Una solicitud es el primer paso de un privado/servicio: no puede nacer
    // sobre una habitación que solo sirve para ventas.
    if (data.habitacion_id) {
      const [habitacion] = await query<
        { precio: number | null; comision_anfitriona: number | null; tiempo: number | null }[]
      >('SELECT precio, comision_anfitriona, tiempo FROM habitaciones WHERE id_habitacion = ?', [
        data.habitacion_id
      ]);
      if (!habitacion) throw new NotFoundError('Habitación', String(data.habitacion_id));
      if (esHabitacionSoloVentas(habitacion))
        throw new BusinessError(
          'Esta habitación solo está disponible para ventas con habitación',
          'ROOM_SALES_ONLY'
        );
    }
    let baucherFilename: string | null = null;
    let solicitudCreada = false;
    try {
      const id = generateUUID();
      const fecha = getNowInBusinessTimezone(data.device_date);

      // El pago con transferencia viaja con la foto del baucher: se guarda como
      // archivo (misma rutina que pedidos y entradas) y en la fila solo queda el
      // nombre. Si no se puede guardar, la solicitud no se crea: perder la foto
      // significaría perder la constancia del pago.
      baucherFilename = data.baucher_foto
        ? await guardarFotoBaucher(data.baucher_foto, 'order', { codigo: data.codigo })
        : null;

      await query(
        `
      INSERT INTO solicitudes_servicios
      (id_solicitud, cliente_id, habitacion_id, precio_servicio, precio_habitacion, comision_anfitriona, anfitrionas_ids,
       num_clientes, metodo_pago, tiempo, total, iva, solicitado_por, codigo, fecha_solicitud, producto_incluido_presentacion_id,
       baucher_foto)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
        [
          id,
          data.cliente_id || null,
          data.habitacion_id,
          data.precio_servicio || 0,
          data.precio_habitacion || 0,
          data.comision_anfitriona || 0,
          JSON.stringify(data.anfitrionas_ids),
          data.num_clientes || 1,
          data.metodo_pago,
          data.tiempo || 0,
          data.total || 0,
          data.iva || 0,
          solicitadoPor,
          data.codigo || null,
          fecha,
          data.producto_incluido_presentacion_id || null,
          baucherFilename
        ]
      );
      solicitudCreada = true;

      const info = await query<Record<string, unknown>[]>(
        `SELECT h.nombre as habitacion_nombre, (CAST(c.nombre AS text) || CAST(' ' AS text) || CAST(c.apellido AS text)) as cliente_nombre FROM habitaciones h LEFT JOIN clientes c ON ? = c.id_cliente WHERE h.id_habitacion = ?`,
        [data.cliente_id, data.habitacion_id]
      );
      return {
        id,
        habitacion_nombre: info[0]?.habitacion_nombre ?? null,
        cliente_nombre: info[0]?.cliente_nombre ?? null
      };
    } catch (err) {
      // La foto se escribe antes que la fila: si el alta no llegó a la base, el
      // archivo queda huérfano y hay que borrarlo. Con la solicitud creada se
      // conserva, aunque falle la lectura posterior: el archivo sí tiene fila
      // que lo referencie. Si la falla fue guardar la foto, no hay nada que borrar.
      if (baucherFilename && !solicitudCreada)
        await eliminarFotoBaucher(baucherFilename, 'order', { codigo: data.codigo });
      // El dominio explica mejor el error que el envoltorio de base de datos.
      if (err instanceof BusinessError) throw err;
      logger.error('[ServiceRequestRepository] Error en create:', { err });
      throw new DatabaseError('Error al crear solicitud de servicio', err);
    }
  }

  static async getPendingCount() {
    try {
      const res = await query<{ count: string | number }[]>(
        "SELECT COUNT(*) as count FROM solicitudes_servicios WHERE estado = 'pendiente'"
      );
      return Number(res[0]?.count || 0);
    } catch (err) {
      logger.error('[ServiceRequestRepository] Error en getPendingCount:', { err });
      throw new DatabaseError('Error al obtener conteo de solicitudes pendientes', err);
    }
  }

  static async getPendingServiceRequests(limit: number = 5) {
    try {
      const rows = await query<Record<string, unknown>[]>(
        `SELECT ss.id_solicitud, ss.codigo, ss.total, ss.fecha_solicitud,
             (CAST(c.nombre AS text) || CAST(' ' AS text) || CAST(c.apellido AS text)) as cliente_nombre, h.nombre as habitacion_nombre
      FROM solicitudes_servicios ss
      LEFT JOIN clientes c ON ss.cliente_id = c.id_cliente
      LEFT JOIN habitaciones h ON ss.habitacion_id = h.id_habitacion
      WHERE ss.estado = 'pendiente'
      ORDER BY ss.fecha_solicitud DESC
      LIMIT ?`,
        [limit]
      );
      // La forma es la del constructor de pendientes del panel: mismos campos,
      // mismos tipos y los mismos valores por defecto.
      return rows.map(s => ({
        id: String(s.id_solicitud),
        code: String(s.codigo || s.id_solicitud),
        title: s.habitacion_nombre || 'Sin habitación',
        subtitle: s.cliente_nombre || 'Sin cliente registrado',
        amount: Number(s.total || 0),
        createdAt: s.fecha_solicitud ?? '',
        href: '/orders',
        kind: 'service_request' as const
      }));
    } catch (err) {
      logger.error('[ServiceRequestRepository] Error en getPendingServiceRequests:', {
        limit,
        err
      });
      throw new DatabaseError('Error al obtener solicitudes de servicio pendientes', err);
    }
  }

  static async delete(id: string) {
    try {
      await query('DELETE FROM solicitudes_servicios WHERE id_solicitud = ?', [id]);
    } catch (err) {
      logger.error('[ServiceRequestRepository] Error en delete:', { id, err });
      throw new DatabaseError(`Error al eliminar solicitud de servicio ${id}`, err);
    }
  }

  static async getById(id: string): Promise<Record<string, unknown>> {
    try {
      const rows = await query<Record<string, unknown>[]>(
        `
      SELECT ${SQL_COLUMNAS_SOLICITUD},
             (CAST(u_sol.nombre AS text) || CAST(' ' AS text) || CAST(u_sol.apellido AS text)) as solicitado_por_nombre, u_sol.nick as solicitado_por_nick,
             (CAST(c.nombre AS text) || CAST(' ' AS text) || CAST(c.apellido AS text)) as cliente_nombre, h.nombre as habitacion_nombre
      FROM solicitudes_servicios ss
      LEFT JOIN usuarios u_sol ON ss.solicitado_por = u_sol.id_usuario
      LEFT JOIN clientes c ON ss.cliente_id = c.id_cliente
      LEFT JOIN habitaciones h ON ss.habitacion_id = h.id_habitacion
      WHERE ss.id_solicitud = ?
      LIMIT 1
    `,
        [id]
      );

      if (!rows.length) throw new NotFoundError('Solicitud de servicio', id);

      const row = rows[0];
      return {
        ...row,
        anfitrionas_ids:
          typeof row.anfitrionas_ids === 'string'
            ? JSON.parse(row.anfitrionas_ids)
            : row.anfitrionas_ids
      };
    } catch (err) {
      logger.error('[ServiceRequestRepository] Error en getById:', { id, err });
      if (err instanceof NotFoundError) throw err;
      throw new DatabaseError(`Error al obtener solicitud de servicio ${id}`, err);
    }
  }

  static async approve(
    id: string,
    processedBy: string,
    habitacionId?: string,
    montoEsperado?: number,
    productoIncluido?: string
  ) {
    const tareas: Array<() => void | Promise<void>> = [];
    const resultado = await enUnaUnidad(unidad =>
      unidad.ejecutar(async contexto => {
        const trx = resolverTransaccion(contexto);
        const rows = await trx<Record<string, unknown>[]>(
          `SELECT id_solicitud, estado, total, anfitrionas_ids, habitacion_id, cliente_id,
                  producto_incluido_presentacion_id, precio_habitacion, precio_servicio,
                  iva, tiempo, metodo_pago, baucher_foto
             FROM solicitudes_servicios WHERE id_solicitud = ? FOR UPDATE`,
          [id]
        );
        const solicitud = rows[0];
        if (!solicitud) throw new NotFoundError('Solicitud de servicio', id);
        if (solicitud.estado !== 'pendiente')
          throw new BusinessError(
            'La solicitud ya fue procesada',
            'SERVICE_REQUEST_ALREADY_PROCESSED'
          );
        if (montoEsperado !== undefined && Number(solicitud.total) !== montoEsperado)
          throw new BusinessError('El monto cambió; consulta el detalle nuevamente');
        const anfitrionasIds =
          typeof solicitud.anfitrionas_ids === 'string'
            ? JSON.parse(solicitud.anfitrionas_ids)
            : solicitud.anfitrionas_ids;
        if (!Array.isArray(anfitrionasIds) || !anfitrionasIds.length)
          throw new BusinessError(
            'La solicitud no tiene anfitrionas asignadas',
            'SERVICE_REQUEST_NO_HOSTESS'
          );
        const targetHabitacionId = String(habitacionId || solicitud.habitacion_id || '');
        if (!targetHabitacionId)
          throw new BusinessError(
            'La solicitud no tiene habitación válida',
            'SERVICE_REQUEST_NO_ROOM'
          );
        const room = await leerHabitacionParaServicio(targetHabitacionId, contexto);
        const total = Number(solicitud.total || 0);
        const iva = Number(solicitud.iva || 0);
        const created = await crearServicioEnUnidad(
          {
            cliente_id: solicitud.cliente_id ? String(solicitud.cliente_id) : null,
            clientes: solicitud.cliente_id ? [String(solicitud.cliente_id)] : [],
            habitacion_id: targetHabitacionId,
            producto_incluido_presentacion_id:
              Number(room?.comision_anfitriona || 0) > 0
                ? productoIncluido ||
                  (solicitud.producto_incluido_presentacion_id as string | null | undefined) ||
                  null
                : null,
            precio_habitacion: Number(solicitud.precio_habitacion || 0),
            precio_servicio: Number(solicitud.precio_servicio || 0),
            iva,
            sub_total: Math.max(0, total - iva),
            total,
            tiempo: Number(solicitud.tiempo || 0),
            metodo_pago: solicitud.metodo_pago as ServiceType['metodo_pago'],
            baucher_foto:
              typeof solicitud.baucher_foto === 'string' ? solicitud.baucher_foto : undefined,
            usuarios: anfitrionasIds.map(String)
          },
          processedBy,
          contexto,
          tarea => tareas.push(tarea)
        );
        await trx(
          `UPDATE solicitudes_servicios SET estado = 'aprobada', procesado_por = ?, fecha_procesamiento = ?, habitacion_id = ? WHERE id_solicitud = ?`,
          [processedBy, getNowInBusinessTimezone(), targetHabitacionId, id]
        );
        return {
          solicitud_id: id,
          servicio_id: created.id,
          codigo: created.codigo,
          habitacion_id: targetHabitacionId,
          tiempo: Number(solicitud.tiempo || 0),
          total
        };
      })
    );
    await ejecutarEfectosConfirmados(tareas);
    const servicio = await obtenerServicioDetallado(resultado.servicio_id);
    return {
      ...resultado,
      codigo: servicio?.codigo || resultado.codigo,
      habitacion_nombre: servicio?.habitacion_nombre || '',
      cliente_nombre: servicio?.cliente_nombre || '',
      anfitrionas: servicio?.anfitrionas_nombres || ''
    };
  }

  static async reject(
    id: string,
    processedBy: string,
    motivoRechazo: string,
    montoEsperado?: number
  ) {
    return enUnaUnidad(unidad =>
      unidad.ejecutar(async contexto => {
        const trx = resolverTransaccion(contexto);
        const rows = await trx<Record<string, unknown>[]>(
          'SELECT estado, total FROM solicitudes_servicios WHERE id_solicitud = ? FOR UPDATE',
          [id]
        );
        if (!rows[0]) throw new NotFoundError('Solicitud de servicio', id);
        if (rows[0].estado !== 'pendiente')
          throw new BusinessError(
            'La solicitud ya fue procesada',
            'SERVICE_REQUEST_ALREADY_PROCESSED'
          );
        if (montoEsperado !== undefined && Number(rows[0].total) !== montoEsperado)
          throw new BusinessError('El monto cambió; consulta el detalle nuevamente');
        await trx(
          `UPDATE solicitudes_servicios SET estado = 'rechazada', motivo_rechazo = ?, procesado_por = ?, fecha_procesamiento = ? WHERE id_solicitud = ?`,
          [motivoRechazo, processedBy, getNowInBusinessTimezone(), id]
        );
        return { id_solicitud: id, estado: 'rechazada', motivo_rechazo: motivoRechazo };
      })
    );
  }
}

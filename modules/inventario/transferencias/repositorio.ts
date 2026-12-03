/**
 * SQL de transferencias entre bodega y bar. Infraestructura privada del módulo:
 * nadie fuera de `modules/inventario` importa este archivo (§5).
 *
 * El traspaso crea el movimiento pendiente, reserva las unidades en tránsito y
 * guarda la configuración en la presentación para reutilizarla; la aceptación
 * las ingresa al bar y el rechazo las devuelve a la bodega.
 */
import { query, generateUUID, type TransactionQuery } from '@/lib/database/db';
import { getBarMlConfig, getTopeSimple } from '../bar/configuracion';
import { completarOpciones, parseOpcionesVenta, resolverBotella } from '../helpers';
import { ESTADO_UNIDAD_ACTIVA } from '../estados';
import { BusinessError, NotFoundError } from '@/lib/errors/errors';
import { getNowInBusinessTimezone } from '@/lib/business/timezoneService';
import { hoyDelNegocio } from '@/lib/business/vencimiento';
import { BaseRepository } from '@/lib/database/base-repository';
import { sincronizarStockTotal } from '../unidades/repositorio';
import type { TraspasoInput, TraspasoResultado } from '../contracts';
import type { TransferRecord } from '@/types/transfer';
import { TRANSFER_RESOLVE_PERMISSION } from '@/lib/constants/transferPermissions';
import { preciosCortoAnfitriona } from '@/lib/sales/hostessShortPrices';
/** Fila de `inventario_movimientos` y sus joins, tal como la leen los mapeos. */
interface FilaTransferencia {
  id: string;
  producto_id: string;
  presentacion_id: string | null;
  cantidad: number | string;
  fecha_crea: string | Date;
  /** `integer` en la base. */
  precio_venta: number | string | null;
  comision: number | string | null;
  opciones_venta: unknown;
  estado: string;
  usuario_id: string | null;
  aceptado_por: string | null;
  fecha_aceptacion: string | Date | null;
  producto_nombre?: string | null;
  presentacion_nombre?: string | null;
  usuario_nombre?: string | null;
  aceptado_nombre?: string | null;
  categoria_nombre?: string | null;
  pres_precio?: number | string | null;
  pres_comision?: number | string | null;
  producto_precio?: number | string | null;
  producto_comision?: number | string | null;
  ml_shot?: number | string | null;
  ml_shot_anfitriona?: number | string | null;
  max_anfitrionas?: number | null;
  ml_botella?: number | string | null;
}

interface FilaPermisoTransferencia {
  rol: string;
  autorizado: boolean;
}

/**
 * ¿Puede resolver traspasos este usuario? Mismo par que exigen las rutas de
 * `/api/transfers` y que gobierna los botones de la UI
 * (`useTransferPermissions`), leído de `lib/constants/transferPermissions`.
 *
 * El salto de administrador es el de `isAdministrator` del middleware: ese rol
 * pasa todo aunque su fila en `role_permissions` no incluya el par (la semilla
 * no lo concede). Antes acá se comparaba el nombre del rol
 * (`IN ('barman','administrador')`), lo que hacía que un rol distinto con
 * `products/accept_transfer` viera los botones y la API lo rechazara.
 *
 * Devuelve además si el usuario es administrador: ese rol puede aceptar un
 * traspaso que él mismo envió (el guard de auto-recepción sólo rige para el
 * resto de los roles).
 */
async function puedeResolverTransferencia(
  trx: TransactionQuery,
  usuarioId: string
): Promise<{ autorizado: boolean; esAdministrador: boolean }> {
  const filas = await trx<FilaPermisoTransferencia[]>(
    `SELECT LOWER(r.nombre) AS rol,
            EXISTS (
              SELECT 1 FROM role_permissions rp
               INNER JOIN permissions p ON p.id = rp.permission_id
               WHERE rp.role_id = r.id_rol
                 AND p.module = ? AND p.action = ? AND p.deleted_at IS NULL
            ) AS autorizado
       FROM usuarios u
       INNER JOIN roles r ON r.id_rol = u.rol_id
      WHERE u.id_usuario = ? AND u.estado = 1 AND r.estado = 1`,
    [TRANSFER_RESOLVE_PERMISSION.module, TRANSFER_RESOLVE_PERMISSION.action, usuarioId]
  );
  const fila = filas[0];
  if (!fila) return { autorizado: false, esAdministrador: false };
  const esAdministrador = fila.rol === 'administrador';
  return {
    autorizado: esAdministrador || Boolean(fila.autorizado),
    esAdministrador
  };
}

export async function traspasarAlBar(
  trx: TransactionQuery,
  input: TraspasoInput
): Promise<TraspasoResultado> {
  // Serializa traspasos del mismo producto, incluso entre distintas presentaciones.
  const producto = await trx<
    {
      id_producto: string;
      system_key: string | null;
      producto_nombre: string | null;
      presentacion_nombre: string | null;
    }[]
  >(
    `SELECT pr.id_producto, pr.nombre AS producto_nombre, c.system_key,
            p.nombre AS presentacion_nombre
       FROM productos pr
       LEFT JOIN categorias c ON c.id_categoria = pr.categoria_id
       LEFT JOIN inventario_presentaciones p ON p.id = ?
      WHERE pr.id_producto = ? FOR UPDATE OF pr`,
    [input.presentacion_id, input.producto_id]
  );
  if (!producto.length) throw new BusinessError('El producto no existe');
  // Un lote vencido no baja al bar: se queda en bodega hasta que se le da de
  // baja. Entre las que sí bajan sale primero la que vence antes, que es la que
  // hay que consumir antes de que se estropee.
  const candidatas = await trx<{ id: string }[]>(
    `SELECT u.id FROM inventario_unidades u
     LEFT JOIN inventario_presentaciones p ON p.id = u.presentacion_id
     WHERE u.producto_id = ? AND u.presentacion_id = ?
       AND u.estado = '${ESTADO_UNIDAD_ACTIVA}' AND u.ubicacion = 'almacen'
       AND (COALESCE(u.fecha_vencimiento, p.fecha_vencimiento) IS NULL
            OR COALESCE(u.fecha_vencimiento, p.fecha_vencimiento) >= ?)
     ORDER BY COALESCE(u.fecha_vencimiento, p.fecha_vencimiento) ASC NULLS LAST, u.fecha_crea ASC, u.codigo ASC
     LIMIT ?
     FOR UPDATE OF u`,
    [input.producto_id, input.presentacion_id, hoyDelNegocio(), input.cantidad]
  );
  if (candidatas.length < input.cantidad) {
    const vencidas = await trx<{ total: number | string }[]>(
      `SELECT COUNT(*)::int AS total FROM inventario_unidades uv
       LEFT JOIN inventario_presentaciones pv ON pv.id = uv.presentacion_id
       WHERE uv.producto_id = ? AND uv.presentacion_id = ?
         AND uv.estado = '${ESTADO_UNIDAD_ACTIVA}' AND uv.ubicacion = 'almacen'
         AND COALESCE(uv.fecha_vencimiento, pv.fecha_vencimiento) IS NOT NULL
         AND COALESCE(uv.fecha_vencimiento, pv.fecha_vencimiento) < ?`,
      [input.producto_id, input.presentacion_id, hoyDelNegocio()]
    );
    const totalVencidas = Number(vencidas?.[0]?.total ?? 0);
    throw new BusinessError(
      `Stock insuficiente en bodega: hay ${candidatas.length} y se pidieron ${input.cantidad}` +
        (totalVencidas > 0
          ? ` (${totalVencidas} botella(s) vencida(s) no se trasladan al bar)`
          : '')
    );
  }
  const ids = candidatas.map(r => String(r.id));
  const placeholders = ids.map(() => '?').join(',');
  if (!input.usuario_id)
    throw new BusinessError('Se requiere el usuario que realiza la transferencia');
  const movimientoId = generateUUID();
  // Si no se envían precio/comisión, reutiliza la configuración guardada de la presentación.
  let opciones = input.opciones_venta;
  let precioVenta = input.precio_venta;
  let comision = input.comision;
  if (!opciones || opciones.length === 0) {
    const presRows = await trx<
      {
        opciones_venta: unknown;
        precio_venta: number | string | null;
        comision: number | string | null;
      }[]
    >(
      'SELECT opciones_venta, precio_venta, comision FROM inventario_presentaciones WHERE id = ? LIMIT 1',
      [input.presentacion_id]
    );
    const guardadas =
      parseOpcionesVenta(presRows[0]?.opciones_venta) ??
      (presRows[0]
        ? [
            {
              tipo: 'botella' as const,
              precio: Number(presRows[0].precio_venta ?? 0),
              comision: Number(presRows[0].comision ?? 0)
            }
          ]
        : undefined);
    if (precioVenta === undefined && comision === undefined) {
      opciones = guardadas;
    } else {
      const botellaGuardada = guardadas?.find(option => option.tipo === 'botella');
      opciones = [
        {
          tipo: 'botella' as const,
          precio: Number(precioVenta ?? 0),
          comision: Number(comision ?? 0),
          colacion_habilitada: botellaGuardada?.colacion_habilitada ?? false,
          cover_habilitado: botellaGuardada?.cover_habilitado ?? false,
          ...(botellaGuardada?.ml_colacion ? { ml_colacion: botellaGuardada.ml_colacion } : {}),
          ...(botellaGuardada?.acompanamiento_colacion
            ? { acompanamiento_colacion: botellaGuardada.acompanamiento_colacion }
            : {})
        }
      ];
    }
  }
  if (!opciones || opciones.length === 0) {
    throw new BusinessError(
      'La presentación no tiene precio ni comisión configurados: indícalos para la primera transferencia'
    );
  }
  const botella = opciones.find(o => o.tipo === 'botella');
  if (botella?.cover_habilitado && producto[0].system_key !== 'bebidas_analcoholicas') {
    throw new BusinessError('El cover solo puede habilitarse para bebidas analcohólicas');
  }
  // Sin venta con anfitriona la botella vale lo que costará al venderse así: el
  // traspaso se registra a ese precio y sin comisión. Con ambos precios manda
  // el de anfitriona, que es el que se cobra al vender la botella completa.
  if (botella) {
    const conAnfitriona = Number(botella.precio ?? 0);
    precioVenta = conAnfitriona > 0 ? conAnfitriona : Number(botella.precio_sin_anfitriona ?? 0);
    comision = conAnfitriona > 0 ? Number(botella.comision ?? 0) : 0;
  } else {
    precioVenta = Number(opciones[0].precio ?? 0);
    comision = Number(opciones[0].comision ?? 0);
  }
  if (
    !Number.isFinite(precioVenta) ||
    precioVenta < 0 ||
    !Number.isFinite(comision) ||
    comision < 0
  ) {
    throw new BusinessError(
      'La presentación no tiene precio ni comisión configurados: indícalos para la primera transferencia'
    );
  }
  const opcionesVenta = JSON.stringify(opciones);
  await BaseRepository.update(trx, 'inventario_presentaciones', 'id', input.presentacion_id, {
    opciones_venta: opcionesVenta,
    precio_venta: Math.floor(precioVenta),
    comision: Math.floor(comision)
  });
  await BaseRepository.insert(trx, 'inventario_movimientos', {
    id: movimientoId,
    tipo: 'traspaso',
    estado: 'pendiente',
    opciones_venta: opcionesVenta,
    producto_id: input.producto_id,
    presentacion_id: input.presentacion_id,
    cantidad: input.cantidad,
    precio_venta: Math.floor(precioVenta),
    comision: Math.floor(comision),
    usuario_id: input.usuario_id,
    fecha_crea: getNowInBusinessTimezone()
  });
  await trx(
    `UPDATE inventario_unidades SET ubicacion = 'transito', transferencia_id = ? WHERE id IN (${placeholders})`,
    [movimientoId, ...ids]
  );
  await sincronizarStockTotal(trx, input.producto_id);
  const enBar = await trx<{ total: number | string | null }[]>(
    `SELECT COUNT(*) AS total FROM inventario_unidades
     WHERE presentacion_id = ? AND estado = '${ESTADO_UNIDAD_ACTIVA}' AND ubicacion = 'bar'`,
    [input.presentacion_id]
  );
  return {
    transferencia_id: movimientoId,
    trasladadas: input.cantidad,
    stock_bar: Number(enBar[0]?.total ?? 0),
    producto_nombre: producto[0]?.producto_nombre ?? null,
    presentacion_nombre: producto[0]?.presentacion_nombre ?? null
  };
}

export async function aceptarTransferencia(
  trx: TransactionQuery,
  id: string,
  usuarioId: string
): Promise<void> {
  const resolucion = await puedeResolverTransferencia(trx, usuarioId);
  if (!resolucion.autorizado)
    throw new BusinessError('No tienes permiso para aceptar la transferencia');
  const lookup = await trx<{ producto_id: string }[]>(
    "SELECT producto_id FROM inventario_movimientos WHERE id = ? AND tipo = 'traspaso'",
    [id]
  );
  if (!lookup.length) throw new NotFoundError('Transferencia', id);
  await trx('SELECT id_producto FROM productos WHERE id_producto = ? FOR UPDATE', [
    lookup[0].producto_id
  ]);
  const movements = await trx<FilaTransferencia[]>(
    "SELECT * FROM inventario_movimientos WHERE id = ? AND tipo = 'traspaso' FOR UPDATE",
    [id]
  );
  const movement = movements[0];
  if (!movement || movement.estado !== 'pendiente')
    throw new BusinessError('La transferencia ya fue procesada o no está pendiente');
  if (movement.usuario_id === usuarioId && !resolucion.esAdministrador)
    throw new BusinessError('La recepción debe confirmarla una persona distinta de quien envió');
  const units = await trx<{ id: string }[]>(
    `SELECT id FROM inventario_unidades WHERE transferencia_id = ? AND ubicacion = 'transito'
     AND estado = '${ESTADO_UNIDAD_ACTIVA}' AND producto_id = ? AND presentacion_id = ? FOR UPDATE`,
    [id, movement.producto_id, movement.presentacion_id]
  );
  if (units.length !== Number(movement.cantidad))
    throw new BusinessError('Las unidades reservadas no coinciden con la cantidad enviada');
  await trx(
    "UPDATE inventario_unidades SET ubicacion = 'bar', transferencia_id = NULL WHERE transferencia_id = ?",
    [id]
  );
  const opcionesAceptadas = parseOpcionesVenta(movement.opciones_venta);
  if (!opcionesAceptadas || opcionesAceptadas.length === 0)
    throw new BusinessError('La transferencia no contiene una configuración de venta válida');
  await BaseRepository.update(trx, 'inventario_movimientos', 'id', id, {
    estado: 'aceptada',
    aceptado_por: usuarioId,
    fecha_aceptacion: getNowInBusinessTimezone()
  });
}

export async function rechazarTransferencia(
  trx: TransactionQuery,
  id: string,
  usuarioId: string
): Promise<void> {
  const resolucion = await puedeResolverTransferencia(trx, usuarioId);
  if (!resolucion.autorizado)
    throw new BusinessError('No tienes permiso para rechazar la transferencia');
  const lookup = await trx<{ producto_id: string }[]>(
    "SELECT producto_id FROM inventario_movimientos WHERE id = ? AND tipo = 'traspaso'",
    [id]
  );
  if (!lookup.length) throw new NotFoundError('Transferencia', id);
  await trx('SELECT id_producto FROM productos WHERE id_producto = ? FOR UPDATE', [
    lookup[0].producto_id
  ]);
  const movements = await trx<FilaTransferencia[]>(
    "SELECT * FROM inventario_movimientos WHERE id = ? AND tipo = 'traspaso' FOR UPDATE",
    [id]
  );
  const movement = movements[0];
  if (!movement) throw new NotFoundError('Transferencia', id);
  if (movement.estado !== 'pendiente')
    throw new BusinessError('La transferencia ya fue procesada o no está pendiente');
  await trx(
    "UPDATE inventario_unidades SET ubicacion = 'almacen', transferencia_id = NULL WHERE transferencia_id = ?",
    [id]
  );
  await BaseRepository.update(trx, 'inventario_movimientos', 'id', id, {
    estado: 'rechazada',
    aceptado_por: usuarioId,
    fecha_aceptacion: getNowInBusinessTimezone()
  });
  await sincronizarStockTotal(trx, movement.producto_id);
}

/**
 * Historial de transferencias (o sólo las pendientes), con las opciones de venta
 * completadas desde presentación y producto. Lectura: va por el pool.
 */
export async function listarTransferencias(pendientesOnly = false): Promise<TransferRecord[]> {
  const rows = await query<FilaTransferencia[]>(
    `SELECT m.id, m.producto_id, m.cantidad, m.fecha_crea, m.precio_venta, m.comision, m.opciones_venta, m.estado, m.usuario_id, m.aceptado_por, m.fecha_aceptacion,
      COALESCE(p.nombre, 'Producto eliminado') AS producto_nombre,
      COALESCE(pr.nombre, 'Presentación eliminada') AS presentacion_nombre,
      COALESCE(u.nick, 'Sin usuario') AS usuario_nombre,
      receptor.nick AS aceptado_nombre,
      c.nombre AS categoria_nombre,
      pr.precio_venta AS pres_precio, pr.comision AS pres_comision,
      p.precio AS producto_precio, p.comision AS producto_comision, p.ml_shot,
      p.ml_shot_anfitriona, p.max_anfitrionas, pr.ml_botella
     FROM inventario_movimientos m
     LEFT JOIN productos p ON p.id_producto = m.producto_id
     LEFT JOIN inventario_presentaciones pr ON pr.id = m.presentacion_id
     LEFT JOIN categorias c ON c.id_categoria = p.categoria_id
     LEFT JOIN usuarios u ON u.id_usuario = m.usuario_id
     LEFT JOIN usuarios receptor ON receptor.id_usuario = m.aceptado_por
      WHERE m.tipo = 'traspaso' ${pendientesOnly ? "AND m.estado = 'pendiente'" : ''}
      ORDER BY (m.estado = 'pendiente') DESC, m.fecha_crea DESC, m.id DESC ${pendientesOnly ? '' : 'LIMIT 100'}`,
    []
  );
  const [{ shotMl }, topeSimple] = await Promise.all([getBarMlConfig(), getTopeSimple()]);
  const productIds = [...new Set(rows.map(row => row.producto_id).filter(Boolean))];
  const tiers = productIds.length
    ? await query<{ producto_id: string; anfitrionas: number; precio: number; comision: number }[]>(
        `SELECT producto_id, anfitrionas, precio, comision FROM producto_champagne_tiers WHERE producto_id IN (${productIds.map(() => '?').join(',')}) ORDER BY anfitrionas ASC`,
        productIds
      )
    : [];
  return rows.map(row => {
    const opcionesVenta =
      completarOpciones(
        row.opciones_venta,
        [
          { precio: Number(row.precio_venta ?? 0), comision: Number(row.comision ?? 0) },
          { precio: Number(row.pres_precio ?? 0), comision: Number(row.pres_comision ?? 0) },
          {
            precio: Number(row.producto_precio ?? 0),
            comision: Number(row.producto_comision ?? 0)
          }
        ],
        topeSimple
      ) ??
      (row.precio_venta !== null && row.precio_venta !== undefined
        ? [
            resolverBotella(
              { precio: 0, comision: 0 },
              [
                {
                  precio: Number(row.precio_venta ?? 0),
                  comision: Number(row.comision ?? 0)
                }
              ],
              topeSimple
            )
          ]
        : undefined);
    // El volumen por corto solo describe algo si el traspaso se configuró con venta
    // por cortos. Sin esa opción, el ml propio del producto (o el global) no aplica:
    // quien lo muestre haría creer al barman que esa bebida se sirve por corto.
    const opcionCorto = opcionesVenta?.find(opcion => opcion.tipo === 'shot');
    const vendeCortos =
      !!opcionCorto &&
      (Number(opcionCorto.precio) > 0 || preciosCortoAnfitriona(opcionCorto).length > 0);
    const mlShotCliente = !vendeCortos
      ? null
      : Number(row.ml_shot) > 0
        ? Number(row.ml_shot)
        : shotMl;
    const mlShotAnfitriona = !vendeCortos
      ? null
      : Number(row.ml_shot_anfitriona) > 0
        ? Number(row.ml_shot_anfitriona)
        : mlShotCliente;
    return {
      ...row,
      tiers: tiers
        .filter(tier => tier.producto_id === row.producto_id)
        .map(tier => ({
          anfitrionas: Number(tier.anfitrionas),
          precio: Number(tier.precio),
          comision: Number(tier.comision)
        })),
      ml_shot: mlShotCliente,
      ml_shot_anfitriona: mlShotAnfitriona,
      opciones_venta: opcionesVenta
    };
  }) as TransferRecord[];
}

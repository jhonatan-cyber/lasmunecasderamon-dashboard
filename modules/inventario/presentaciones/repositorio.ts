/**
 * Presentaciones: el formato en que se vende un producto (botella, caja,
 * shot, media) con su stock, su precio y su código de barras.
 * Infraestructura privada del módulo: nadie fuera de `modules/inventario`
 * importa este archivo (§5). Mismo SQL y mismas reglas que la capa heredada
 * (`PresentacionQueries`): este corte mueve código, no cambia comportamiento.
 */
import { query, generateUUID, withTransaction, type TransactionQuery } from '@/lib/database/db';
import { mapPresentacion } from '../helpers';
import { ESTADO_UNIDAD_ACTIVA } from '../estados';
import type { PresentacionRow } from '../tipos';
import type { NuevaPresentacionInput, PresentacionCamposInput } from '../contracts';
import { getNowInBusinessTimezone } from '@/lib/business/timezoneService';
import { resolverVencimiento } from '@/lib/business/vencimiento';
import { BaseRepository } from '@/lib/database/base-repository';
import { NotFoundError } from '@/lib/errors/errors';
import { sincronizarVencimientoProducto } from '../vencimientoProducto';
import { mlDesdeNombrePresentacion } from '@/lib/business/shotMl';

type Ejecutor = TransactionQuery | typeof query;

export async function listarPresentacionesPorProductos(
  productoIds: string[],
  trx: Ejecutor = query
): Promise<Record<string, PresentacionRow[]>> {
  const map: Record<string, PresentacionRow[]> = {};
  const ids = [...new Set(productoIds.filter(Boolean))];
  if (ids.length === 0) return map;
  const placeholders = ids.map(() => '?').join(',');
  const rows = await trx<Record<string, unknown>[]>(
    `SELECT p.*,
      (SELECT COUNT(*) FROM inventario_unidades u WHERE u.presentacion_id = p.id AND u.estado = '${ESTADO_UNIDAD_ACTIVA}' AND u.ubicacion = 'almacen') AS stock, (SELECT COUNT(*) FROM inventario_unidades u WHERE u.presentacion_id = p.id AND u.estado = '${ESTADO_UNIDAD_ACTIVA}' AND u.ubicacion = 'bar') AS stock_bar
     FROM inventario_presentaciones p
     WHERE p.producto_id IN (${placeholders})
     ORDER BY p.fecha_crea ASC, p.id ASC`,
    ids
  );
  for (const row of rows) {
    const pres = mapPresentacion(row);
    (map[pres.producto_id] ??= []).push(pres);
  }
  return map;
}

export async function listarPresentaciones(
  productoId: string,
  trx: Ejecutor = query
): Promise<PresentacionRow[]> {
  const rows = await trx<Record<string, unknown>[]>(
    `SELECT p.*,
      (SELECT COUNT(*) FROM inventario_unidades u WHERE u.presentacion_id = p.id AND u.estado = '${ESTADO_UNIDAD_ACTIVA}' AND u.ubicacion = 'almacen') AS stock, (SELECT COUNT(*) FROM inventario_unidades u WHERE u.presentacion_id = p.id AND u.estado = '${ESTADO_UNIDAD_ACTIVA}' AND u.ubicacion = 'bar') AS stock_bar,
      (SELECT COALESCE(SUM(u.ml_restante), 0) FROM inventario_unidades u WHERE u.presentacion_id = p.id AND u.estado = '${ESTADO_UNIDAD_ACTIVA}' AND u.ubicacion = 'bar') AS ml_abierta
     FROM inventario_presentaciones p
     WHERE p.producto_id = ?
     ORDER BY p.fecha_crea ASC, p.id ASC`,
    [productoId]
  );
  return rows.map(mapPresentacion);
}

export async function crearPresentacion(
  trx: TransactionQuery,
  data: NuevaPresentacionInput
): Promise<PresentacionRow> {
  const id = generateUUID();
  await BaseRepository.insert(trx, 'inventario_presentaciones', {
    id,
    producto_id: data.producto_id,
    nombre: data.nombre,
    ml_botella: mlDesdeNombrePresentacion(data.nombre),
    codigo_barras: data.codigo_barras?.trim() ? data.codigo_barras.trim() : null,
    precio_compra: data.precio_compra ?? 0,
    stock_minimo: data.stock_minimo ?? null,
    stock_maximo: data.stock_maximo ?? null,
    foto: data.foto || null,
    // Fechas de lote de esta presentación: si no viene el vencimiento, se
    // calcula con elaboración + duración.
    fecha_elaboracion: data.fecha_elaboracion ?? null,
    duracion_meses: data.duracion_meses ?? null,
    fecha_vencimiento: resolverVencimiento(data),
    fecha_crea: getNowInBusinessTimezone()
  });
  await sincronizarVencimientoProducto(trx, data.producto_id);
  const row = await BaseRepository.findOne<Record<string, unknown>>(
    trx,
    'inventario_presentaciones',
    'id',
    id
  );
  if (!row) throw new NotFoundError('Presentación', id);
  return mapPresentacion(row);
}

/** Conserva las presentaciones con historial y elimina las que no lo tienen. */
export async function eliminarPresentacion(id: string): Promise<'desactivada' | 'eliminada'> {
  return await withTransaction(async trx => {
    const [presentacion] = await trx<{ id: string; producto_id: string }[]>(
      'SELECT id, producto_id FROM inventario_presentaciones WHERE id = ? FOR UPDATE',
      [id]
    );
    if (!presentacion) throw new NotFoundError('Presentación', id);

    const [deps] = await trx<
      {
        movimientos: string;
        consumos: string;
        compras: string;
        ventas: string;
        colaciones: string;
        entradas: string;
        entradas_productos: string;
        reposicion: string;
        servicios: string;
        solicitudes: string;
      }[]
    >(
      `SELECT
         (SELECT COUNT(*) FROM inventario_movimientos WHERE presentacion_id = ?) AS movimientos,
         (SELECT COUNT(*) FROM inventario_movimiento_unidades mu
            INNER JOIN inventario_unidades u ON u.id = mu.unidad_id
           WHERE u.presentacion_id = ?) AS consumos,
         (SELECT COUNT(*) FROM detalle_compras WHERE presentacion_id = ?) AS compras,
         (SELECT COUNT(*) FROM detalle_ventas WHERE presentacion_id = ?) AS ventas,
         (SELECT COUNT(*) FROM colaciones WHERE presentacion_id = ?) AS colaciones,
         (SELECT COUNT(*) FROM entradas_clientes
           WHERE cover_presentacion_id = ? OR bebida_acompanamiento_presentacion_id = ?) AS entradas,
         (SELECT COUNT(*) FROM entradas_clientes_productos
           WHERE presentacion_id = ? OR acompanamiento_presentacion_id = ?) AS entradas_productos,
         (SELECT COUNT(*) FROM ordenes_reposicion WHERE presentacion_id = ?) AS reposicion,
         (SELECT COUNT(*) FROM servicios WHERE producto_incluido_presentacion_id = ?) AS servicios,
         (SELECT COUNT(*) FROM solicitudes_servicios WHERE producto_incluido_presentacion_id = ?) AS solicitudes`,
      [id, id, id, id, id, id, id, id, id, id, id, id]
    );

    const dependenciasHistoricas = [
      deps?.movimientos,
      deps?.consumos,
      deps?.compras,
      deps?.ventas,
      deps?.colaciones,
      deps?.entradas,
      deps?.entradas_productos,
      deps?.reposicion,
      deps?.servicios,
      deps?.solicitudes
    ];
    if (dependenciasHistoricas.some(valor => Number(valor) > 0)) {
      await BaseRepository.update(trx, 'inventario_presentaciones', 'id', id, { activa: false });
      return 'desactivada';
    }

    await BaseRepository.delete(trx, 'inventario_presentaciones', 'id', id);
    await sincronizarVencimientoProducto(trx, presentacion.producto_id);
    return 'eliminada';
  });
}

export async function obtenerPresentacion(id: string): Promise<PresentacionRow | null> {
  const row = await BaseRepository.findOne<Record<string, unknown>>(
    query,
    'inventario_presentaciones',
    'id',
    id
  );
  if (!row) return null;
  const withStock = await query<Record<string, unknown>[]>(
    `SELECT p.*,
      (SELECT COUNT(*) FROM inventario_unidades u WHERE u.presentacion_id = p.id AND u.estado = '${ESTADO_UNIDAD_ACTIVA}' AND u.ubicacion = 'almacen') AS stock, (SELECT COUNT(*) FROM inventario_unidades u WHERE u.presentacion_id = p.id AND u.estado = '${ESTADO_UNIDAD_ACTIVA}' AND u.ubicacion = 'bar') AS stock_bar
     FROM inventario_presentaciones p WHERE p.id = ? LIMIT 1`,
    [id]
  );
  return withStock.length > 0 ? mapPresentacion(withStock[0]) : null;
}

export async function actualizarFotoPresentacion(id: string, foto: string): Promise<void> {
  await BaseRepository.update(query, 'inventario_presentaciones', 'id', id, { foto });
}

export async function actualizarPresentacion(
  id: string,
  fields: PresentacionCamposInput
): Promise<void> {
  const data: Record<string, unknown> = {};
  if (fields.stock_minimo !== undefined) data.stock_minimo = fields.stock_minimo;
  if (fields.stock_maximo !== undefined) data.stock_maximo = fields.stock_maximo;
  if (fields.nombre !== undefined) data.nombre = fields.nombre;
  if (fields.codigo_barras !== undefined)
    data.codigo_barras = fields.codigo_barras?.trim() ? fields.codigo_barras.trim() : null;
  if (fields.precio_compra !== undefined) data.precio_compra = fields.precio_compra;
  if (fields.precio_venta !== undefined) data.precio_venta = fields.precio_venta;
  if (fields.comision !== undefined) data.comision = fields.comision;
  if (fields.opciones_venta !== undefined)
    data.opciones_venta = JSON.stringify(fields.opciones_venta);
  if (fields.ml_botella !== undefined) data.ml_botella = fields.ml_botella;

  // Fechas de lote: las que no llegan conservan su valor actual para poder
  // resolver el vencimiento con lo que ya estaba guardado.
  const tocaFechas =
    fields.fecha_elaboracion !== undefined ||
    fields.duracion_meses !== undefined ||
    fields.fecha_vencimiento !== undefined;
  let productoId: string | null = null;
  if (tocaFechas) {
    const actual = await obtenerPresentacion(id);
    if (!actual) throw new NotFoundError('Presentación', id);
    productoId = actual.producto_id;
    if (fields.fecha_elaboracion !== undefined) data.fecha_elaboracion = fields.fecha_elaboracion;
    if (fields.duracion_meses !== undefined) data.duracion_meses = fields.duracion_meses;
    data.fecha_vencimiento = resolverVencimiento({
      fecha_elaboracion:
        fields.fecha_elaboracion !== undefined
          ? fields.fecha_elaboracion
          : actual.fecha_elaboracion,
      duracion_meses:
        fields.duracion_meses !== undefined ? fields.duracion_meses : actual.duracion_meses,
      fecha_vencimiento:
        fields.fecha_vencimiento !== undefined ? fields.fecha_vencimiento : actual.fecha_vencimiento
    });
  }

  if (Object.keys(data).length === 0) return;
  const [presentacion] = await query<{ nombre: string }[]>(
    'SELECT nombre FROM inventario_presentaciones WHERE id = ? LIMIT 1',
    [id]
  );
  if (!presentacion) throw new NotFoundError('Presentación', id);
  data.ml_botella = mlDesdeNombrePresentacion(fields.nombre ?? presentacion.nombre);
  await BaseRepository.update(query, 'inventario_presentaciones', 'id', id, data);
  if (productoId) await sincronizarVencimientoProducto(query, productoId);
}

export async function buscarPresentacionPorCodigo(
  codigoBarras: string,
  trx: Ejecutor = query
): Promise<PresentacionRow | null> {
  const rows = await trx<Record<string, unknown>[]>(
    'SELECT * FROM inventario_presentaciones WHERE codigo_barras = ? LIMIT 1',
    [codigoBarras]
  );
  return rows.length > 0 ? mapPresentacion(rows[0]) : null;
}

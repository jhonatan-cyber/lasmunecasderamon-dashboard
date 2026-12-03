/**
 * Unidades físicas de una presentación: las botellas individuales con su
 * código interno. Infraestructura privada del módulo: nadie fuera de
 * `modules/inventario` importa este archivo (§5).
 *
 * Acá viven la generación de códigos y EAN, la impresión de etiquetas, los
 * cambios de estado y el recálculo de stock; el resto del módulo (bar,
 * transferencias, envases) usa `sincronizarStockTotal` para mantener
 * `productos.stock_almacen` consistente. Mismo SQL que la capa heredada
 * (`UnidadQueries`): este corte mueve código, no cambia comportamiento.
 */
import { query, withTransaction, generateUUID, type TransactionQuery } from '@/lib/database/db';
import { generarEan13Interno, mapUnidad } from '../helpers';
import { ESTADO_UNIDAD_ACTIVA, ESTADO_UNIDAD_INACTIVA } from '../estados';
import type { UnidadRow } from '../tipos';
import { BusinessError } from '@/lib/errors/errors';
import { getNowInBusinessTimezone } from '@/lib/business/timezoneService';
import { BaseRepository } from '@/lib/database/base-repository';

async function nextCodigos(trx: TransactionQuery, count: number): Promise<string[]> {
  const rows = await trx<Record<string, unknown>[]>(
    "SELECT nextval('inventario_sku_seq') AS seq FROM generate_series(1, ?)",
    [count]
  );
  return rows.map(r => `LM-${String(Number(r?.seq ?? 0)).padStart(6, '0')}`);
}

async function asignarBarrasUnicas(trx: TransactionQuery, count: number): Promise<string[]> {
  const result: string[] = [];
  const used = new Set<string>();
  let pending = count;
  for (let intento = 0; intento < 20 && pending > 0; intento++) {
    const candidates: string[] = [];
    while (candidates.length < pending) {
      const candidato = generarEan13Interno();
      if (!used.has(candidato) && !candidates.includes(candidato)) candidates.push(candidato);
    }
    const placeholders = candidates.map(() => '?').join(',');
    const rows = await trx<Record<string, unknown>[]>(
      `SELECT codigo_barras FROM inventario_unidades WHERE codigo_barras IN (${placeholders})`,
      candidates
    );
    const taken = new Set(rows.map(r => String(r.codigo_barras)));
    for (const candidato of candidates) {
      if (taken.has(candidato)) continue;
      used.add(candidato);
      result.push(candidato);
    }
    pending = count - result.length;
  }
  if (result.length < count) {
    throw new BusinessError('No se pudo generar un código de barras único');
  }
  return result;
}

async function asignarBarraUnica(trx: TransactionQuery, unidadId: string | null): Promise<string> {
  const [codigo] = await asignarBarrasUnicas(trx, 1);
  if (unidadId) {
    await BaseRepository.update(trx, 'inventario_unidades', 'id', unidadId, {
      codigo_barras: codigo
    });
  }
  return codigo;
}

export async function contarUnidades(
  trx: TransactionQuery,
  productoId: string,
  ubicacion: string = 'almacen'
): Promise<number> {
  const rows = await trx<Record<string, unknown>[]>(
    `SELECT COUNT(*) AS total FROM inventario_unidades WHERE producto_id = ? AND estado = '${ESTADO_UNIDAD_ACTIVA}' AND ubicacion = ?`,
    [productoId, ubicacion]
  );
  return Number(rows[0]?.total ?? 0);
}

export async function listarUnidadesActivasEnAlmacen(): Promise<
  Array<{
    presentacion_id: string;
    codigo: string | null;
    codigo_barras: string | null;
    fecha_unidad: string | null;
    fecha_presentacion: string | null;
  }>
> {
  return query(
    `SELECT u.presentacion_id, u.codigo, u.codigo_barras,
            u.fecha_vencimiento AS fecha_unidad,
            p.fecha_vencimiento AS fecha_presentacion
       FROM inventario_unidades u
       JOIN inventario_presentaciones p ON p.id = u.presentacion_id
      WHERE u.estado = '${ESTADO_UNIDAD_ACTIVA}'
        AND u.ubicacion = 'almacen'`
  );
}

export async function cambiarEstadoUnidades(
  trx: TransactionQuery,
  unidadIds: string[],
  estado: string,
  productoId: string
): Promise<void> {
  const ids = [...new Set(unidadIds.filter(Boolean))];
  if (ids.length === 0) return;
  const placeholders = ids.map(() => '?').join(',');
  await trx('SELECT id_producto FROM productos WHERE id_producto = ? FOR UPDATE', [productoId]);
  const seleccionadas = await trx<Array<{ id: string; producto_id: string }>>(
    `SELECT id, producto_id FROM inventario_unidades WHERE id IN (${placeholders}) FOR UPDATE`,
    ids
  );
  if (
    seleccionadas.length !== ids.length ||
    seleccionadas.some(unidad => unidad.producto_id !== productoId)
  ) {
    throw new BusinessError('Los códigos seleccionados deben pertenecer al producto');
  }
  await trx(
    `UPDATE inventario_unidades SET estado = ? WHERE producto_id = ? AND id IN (${placeholders})`,
    [estado, productoId, ...ids]
  );
}

/**
 * Baja manual de códigos activos. Sólo toca unidades vigentes: un código
 * vendido o ya inactivo no se puede "eliminar" otra vez, y una venta que
 * ocurra en paralelo hace fallar la operación en vez de pisarla.
 */
export async function eliminarUnidades(
  trx: TransactionQuery,
  unidadIds: string[],
  productoId: string
): Promise<number> {
  const ids = [...new Set(unidadIds.filter(Boolean))];
  if (ids.length === 0) return 0;
  const placeholders = ids.map(() => '?').join(',');
  await trx('SELECT id_producto FROM productos WHERE id_producto = ? FOR UPDATE', [productoId]);
  // Transferencias también bloquea producto -> movimiento -> unidades.
  const reservas = await trx<
    Array<{
      id: string;
      producto_id: string;
      presentacion_id: string;
      tipo: string;
      estado: string;
    }>
  >(
    `SELECT id, producto_id, presentacion_id, tipo, estado FROM inventario_movimientos
      WHERE id IN (SELECT transferencia_id FROM inventario_unidades WHERE id IN (${placeholders}))
      ORDER BY id FOR UPDATE`,
    ids
  );
  const seleccionadas = await trx<
    Array<{
      id: string;
      producto_id: string;
      presentacion_id: string | null;
      estado: string;
      ubicacion: string;
      transferencia_id: string | null;
    }>
  >(
    `SELECT id, producto_id, presentacion_id, estado, ubicacion, transferencia_id
       FROM inventario_unidades WHERE id IN (${placeholders}) ORDER BY id FOR UPDATE`,
    ids
  );
  if (
    seleccionadas.length !== ids.length ||
    seleccionadas.some(unidad => unidad.producto_id !== productoId)
  ) {
    throw new BusinessError('Los códigos seleccionados deben pertenecer al producto');
  }
  if (seleccionadas.some(unidad => unidad.estado !== ESTADO_UNIDAD_ACTIVA)) {
    throw new BusinessError('Solo se pueden eliminar códigos activos');
  }
  for (const unidad of seleccionadas) {
    const reserva = reservas.find(m => m.id === unidad.transferencia_id);
    if (
      reserva?.tipo === 'traspaso' &&
      reserva.estado === 'pendiente' &&
      reserva.producto_id === productoId &&
      reserva.presentacion_id === unidad.presentacion_id
    )
      throw new BusinessError(
        'No se pueden eliminar códigos reservados en una transferencia pendiente'
      );
    if (unidad.transferencia_id || !['almacen', 'bar'].includes(unidad.ubicacion))
      throw new BusinessError(
        'La ubicación o reserva del código es inconsistente; revisa la transferencia'
      );
  }
  // La baja no borra ml, origen ni movimientos de una botella parcialmente consumida.
  const actualizadas = await trx<Array<{ id: string }>>(
    `UPDATE inventario_unidades SET estado = ?
      WHERE producto_id = ? AND estado = ? AND transferencia_id IS NULL
        AND ubicacion IN ('almacen', 'bar') AND id IN (${placeholders}) RETURNING id`,
    [ESTADO_UNIDAD_INACTIVA, productoId, ESTADO_UNIDAD_ACTIVA, ...ids]
  );
  if (actualizadas.length !== ids.length)
    throw new BusinessError('Los códigos cambiaron durante la baja; actualiza el inventario');
  return actualizadas.length;
}

export async function listarUnidades(
  productoId: string,
  limit = 1000,
  ubicacion?: string,
  presentacionId?: string
): Promise<{ total: number; inactivas: number; unidades: UnidadRow[] }> {
  const total = presentacionId
    ? Number(
        (
          await query<Record<string, unknown>[]>(
            `SELECT COUNT(*) AS total FROM inventario_unidades WHERE producto_id = ? AND presentacion_id = ? AND estado = '${ESTADO_UNIDAD_ACTIVA}' AND ubicacion = 'almacen'`,
            [productoId, presentacionId]
          )
        )[0]?.total ?? 0
      )
    : await contarUnidades(query, productoId);
  const filtrosParams: unknown[] = [productoId];
  let whereFiltros = '';
  if (ubicacion) {
    whereFiltros = 'AND ubicacion = ?';
    filtrosParams.push(ubicacion);
  }
  if (presentacionId) {
    whereFiltros += ' AND presentacion_id = ?';
    filtrosParams.push(presentacionId);
  }
  const params = [...filtrosParams, limit];
  const rows = await query<Record<string, unknown>[]>(
    `SELECT inventario_unidades.*, (SELECT c.folio FROM compras c WHERE c.id = inventario_unidades.compra_id) AS compra_folio FROM inventario_unidades WHERE producto_id = ? ${whereFiltros} ORDER BY fecha_crea DESC, codigo DESC LIMIT ?`,
    params
  );
  const [inactivasRow] = await query<Record<string, unknown>[]>(
    `SELECT COUNT(*) AS total FROM inventario_unidades WHERE producto_id = ? ${whereFiltros} AND estado <> '${ESTADO_UNIDAD_ACTIVA}'`,
    filtrosParams
  );
  const inactivas = Number(inactivasRow?.total ?? 0);
  const unidades = rows.map(mapUnidad);
  // Backfill: unidades creadas antes de la migración 009 no tienen barra.
  let reparadas = false;
  for (const u of unidades) {
    if (!u.codigo_barras) {
      u.codigo_barras = await asignarBarraUnica(query, u.id);
      reparadas = true;
    }
  }
  if (reparadas) {
    const fresh = await query<Record<string, unknown>[]>(
      `SELECT inventario_unidades.*, (SELECT c.folio FROM compras c WHERE c.id = inventario_unidades.compra_id) AS compra_folio FROM inventario_unidades WHERE producto_id = ? ${whereFiltros} ORDER BY fecha_crea DESC, codigo DESC LIMIT ?`,
      [...filtrosParams, limit]
    );
    return { total, inactivas, unidades: fresh.map(mapUnidad) };
  }
  return { total, inactivas, unidades };
}

/** Marca los códigos como impresos; exige que todos sigan existiendo. */
export async function marcarImpresas(
  trx: TransactionQuery,
  ids: string[]
): Promise<{ id: string; fecha_impresion: string }[]> {
  const rows = await trx<Record<string, unknown>[]>(
    `SELECT id FROM inventario_unidades WHERE id IN (${ids.map(() => '?').join(',')}) FOR UPDATE`,
    ids
  );
  if (rows.length !== ids.length)
    throw new BusinessError('Algunos códigos ya no existen. Actualiza el inventario.');
  return await trx<{ id: string; fecha_impresion: string }[]>(
    `UPDATE inventario_unidades SET fecha_impresion = CURRENT_TIMESTAMP
     WHERE id IN (${ids.map(() => '?').join(',')}) RETURNING id, fecha_impresion`,
    ids
  );
}

export async function generarUnidades(
  trx: TransactionQuery,
  productoId: string,
  count: number,
  presentacionId?: string | null,
  compraId?: string | null,
  fechaVencimiento?: string | null
): Promise<{ id: string; codigo: string; codigo_barras: string }[]> {
  if (count <= 0) return [];
  const [codigos, barcodes] = await Promise.all([
    nextCodigos(trx, count),
    asignarBarrasUnicas(trx, count)
  ]);
  const fechaCrea = getNowInBusinessTimezone();
  const rows = codigos.map((codigo, i) => ({
    id: generateUUID(),
    producto_id: productoId,
    presentacion_id: presentacionId ?? null,
    codigo,
    codigo_barras: barcodes[i],
    ...(compraId ? { compra_id: compraId } : {}),
    // Vencimiento del lote: la compra lo informa por línea. Sin él, la unidad
    // no tiene fecha propia y hereda la de su presentación.
    fecha_vencimiento: fechaVencimiento ?? null,
    ubicacion: 'almacen',
    estado: 'almacen',
    fecha_crea: fechaCrea
  }));
  const columns = Object.keys(rows[0]).join(', ');
  const placeholders = rows
    .map(
      () =>
        `(${Object.keys(rows[0])
          .map(() => '?')
          .join(', ')})`
    )
    .join(', ');
  const values = rows.flatMap(row => Object.values(row));
  await trx(`INSERT INTO inventario_unidades (${columns}) VALUES ${placeholders}`, values);
  return rows.map(r => ({ id: r.id, codigo: r.codigo, codigo_barras: r.codigo_barras }));
}

export async function sincronizarStockTotal(
  trx: TransactionQuery,
  productoId: string
): Promise<number> {
  const total = await contarUnidades(trx, productoId);
  await BaseRepository.update(trx, 'productos', 'id_producto', productoId, {
    stock_almacen: total,
    fecha_mod: getNowInBusinessTimezone()
  });
  return total;
}

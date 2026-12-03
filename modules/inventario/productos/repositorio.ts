/**
 * SQL de productos y sus niveles de champán. Infraestructura privada del
 * módulo: nadie fuera de `modules/inventario` importa este archivo (§5).
 *
 * Este SQL vivía en `lib/repositories/ProductRepository.ts` y es el último
 *Agglomerado de escritura de `productos` fuera del módulo. El alta y la
 * edición ya delegaban las presentaciones y las unidades en la API pública
 * del propio módulo, pero a través del puente de transacción heredada porque
 * el producto se escribía en una transacción de la capa antigua. Con el SQL
 * aquí dentro, la operación es del módulo de punta a punta y el puente sobra.
 *
 * Mismo SQL, mismo mapeo y mismas reglas que el repositorio anterior: este
 * corte mueve código, no cambia comportamiento.
 */
import { query, generateUUID, withTransaction, type TransactionQuery } from '@/lib/database/db';
import { getNowInBusinessTimezone } from '@/lib/business/timezoneService';
import { ProductSchema, type ProductType } from '@/lib/business/schemas';
import { resolverVencimiento } from '@/lib/business/vencimiento';
import { formatFechaISO } from '@/lib/utils/fechaSql';
import { logger } from '@/lib/utils/logger';
import { BaseRepository } from '@/lib/database/base-repository';
import { ConflictError } from '@/lib/errors/errors';
import { crearPresentacion } from '../presentaciones/repositorio';
import { generarUnidades, sincronizarStockTotal } from '../unidades/repositorio';
import { ESTADO_UNIDAD_ACTIVA } from '../estados';

export interface NuevaPresentacionProducto {
  stock_minimo?: number | null;
  stock_maximo?: number | null;
  nombre: string;
  codigo_barras?: string | null;
  precio_compra?: number;
  foto?: string | null;
  cantidad?: number;
  /** Fechas del lote de esta presentación (ISO `YYYY-MM-DD`). */
  fecha_elaboracion?: string | null;
  duracion_meses?: number | null;
  fecha_vencimiento?: string | null;
}

/** Código generado para imprimir, que la respuesta de alta devuelve agrupado. */
export interface CodigoGenerado {
  id: string;
  codigo: string;
  codigo_barras: string;
}

function normalizeSearchText(value: string | null | undefined): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/** Fila de `productos` con los nombres que agregan los joins. */
interface FilaProducto {
  id_producto: string;
  codigo: string;
  nombre: string;
  categoria_id: string;
  precio: number | string | null;
  comision: number | string | null;
  descripcion: string | null;
  estado: number;
  stock_almacen?: number | string | null;
  foto?: string | null;
  display_order?: number | null;
  max_anfitrionas?: number | null;
  ml_shot?: number | null;
  ml_shot_anfitriona?: number | null;
  fecha_elaboracion?: string | Date | null;
  duracion_meses?: number | null;
  fecha_vencimiento?: string | Date | null;
  fecha_crea: string;
  fecha_mod?: string | null;
  categoria?: string | null;
  search_text?: string | null;
}

/** Producto con los datos de búsqueda que agregan listado y buscador. */
export type ProductoConDetalle = ProductType & {
  categoria?: string | null;
  search_text?: string | null;
  nombre?: string;
  precio?: number | string | null;
  comision?: number | string | null;
  id_producto?: string;
};

function mapProductFromDB(row: FilaProducto): ProductoConDetalle {
  return {
    ...ProductSchema.parse({
      id: row.id_producto,
      code: row.codigo,
      name: row.nombre,
      category_id: row.categoria_id,
      price: row.precio,
      commission: row.comision,
      description: row.descripcion,
      status: row.estado,
      stock_almacen: row.stock_almacen ?? 0,
      foto: row.foto,
      display_order: row.display_order,
      max_anfitrionas: row.max_anfitrionas ?? null,
      ml_shot: row.ml_shot ?? null,
      ml_shot_anfitriona: row.ml_shot_anfitriona ?? null,
      // Las columnas date llegan como `Date`: se normalizan a `YYYY-MM-DD`.
      fecha_elaboracion: formatFechaISO(row.fecha_elaboracion),
      duracion_meses: row.duracion_meses ?? null,
      fecha_vencimiento: formatFechaISO(row.fecha_vencimiento),
      created_at: row.fecha_crea,
      updated_at: row.fecha_mod
    }),
    categoria: row.categoria,
    search_text: row.search_text,
    nombre: row.nombre,
    precio: row.precio,
    comision: row.comision,
    id_producto: row.id_producto
  };
}

export async function listarProductos(categoryId?: string): Promise<ProductoConDetalle[]> {
  let where = 'WHERE 1=1';
  let params: unknown[] = [];
  if (categoryId && categoryId !== 'undefined' && categoryId !== 'NaN') {
    where = 'WHERE P.categoria_id = ?';
    params.push(categoryId);
  }
  const sql = `
      SELECT P.*, C.nombre AS categoria,
        (SELECT string_agg(concat_ws(' ', ip.nombre, ip.codigo_barras), ' ') FROM inventario_presentaciones ip WHERE ip.producto_id = P.id_producto) AS search_text
      FROM productos P
      INNER JOIN categorias C ON C.id_categoria = P.categoria_id
      ${where}
      ORDER BY P.categoria_id ASC, P.display_order ASC, P.id_producto ASC
    `;
  const results = await query<FilaProducto[]>(sql, params);
  return results.map(mapProductFromDB);
}

export async function obtenerProductoPorId(id: string): Promise<ProductType | null> {
  const row = await BaseRepository.findOne<FilaProducto>(query, 'productos', 'id_producto', id);
  return row ? mapProductFromDB(row) : null;
}

export async function obtenerProductoPorCodigoONombre(
  code: string,
  name: string,
  categoryId: string | number
): Promise<ProductType | null> {
  const results = await query<FilaProducto[]>(
    'SELECT * FROM productos WHERE (codigo = ? OR (LOWER(nombre) = LOWER(?) AND categoria_id = ?)) LIMIT 1',
    [code, name, categoryId]
  );
  return results.length > 0 ? mapProductFromDB(results[0]) : null;
}

/** Alta de producto con sus presentaciones y las unidades que se pidan. */
export async function crearProducto(
  trx: TransactionQuery,
  data: Partial<ProductType>,
  foto: string,
  presentaciones: NuevaPresentacionProducto[]
): Promise<{ id: string; codigos: CodigoGenerado[] }> {
  const id = generateUUID();
  const now = getNowInBusinessTimezone();
  // Sin foto global: el catálogo usa la foto de la primera presentación con imagen.
  const primeraFoto = presentaciones.find(p => p.foto)?.foto ?? null;
  const fotoProducto = foto && foto !== 'default.png' ? foto : (primeraFoto ?? 'default.png');

  const codigos: CodigoGenerado[] = [];
  await BaseRepository.insert(trx, 'productos', {
    id_producto: id,
    codigo: data.code,
    nombre: data.name,
    categoria_id: data.category_id,
    precio: data.price ?? 0,
    comision: data.commission ?? 0,
    descripcion: data.description || '',
    estado: data.status,
    stock_almacen: 0,
    ml_shot: data.ml_shot ?? null,
    ml_shot_anfitriona: data.ml_shot_anfitriona ?? null,
    // Fechas de lote: si no viene el vencimiento, se calcula con elaboración + duración.
    fecha_elaboracion: data.fecha_elaboracion ?? null,
    duracion_meses: data.duracion_meses ?? null,
    fecha_vencimiento: resolverVencimiento(data),
    foto: fotoProducto,
    fecha_crea: now
  });

  // Las presentaciones y las unidades son del mismo módulo: se escriben en esta
  // misma unidad, sin volver a pasar por la API pública ni por un puente.
  for (const p of presentaciones) {
    const creada = await crearPresentacion(trx, {
      producto_id: id,
      nombre: p.nombre,
      codigo_barras: p.codigo_barras,
      precio_compra: p.precio_compra,
      stock_minimo: p.stock_minimo,
      stock_maximo: p.stock_maximo,
      foto: p.foto,
      fecha_elaboracion: p.fecha_elaboracion,
      duracion_meses: p.duracion_meses,
      fecha_vencimiento: p.fecha_vencimiento
    });
    const cantidad = Math.max(0, Math.floor(p.cantidad ?? 0));
    if (cantidad > 0) {
      codigos.push(
        ...(await generarUnidades(
          trx,
          id,
          cantidad,
          creada.id,
          null,
          // Stock inicial del alta de producto: no hay lote, así que las
          // unidades siguen a la fecha de su presentación.
          null
        ))
      );
    }
  }

  await sincronizarStockTotal(trx, id);

  return { id, codigos };
}

/** Edición de producto. Sólo se tocan los campos enviados. */
export async function actualizarProducto(
  trx: TransactionQuery,
  id: string,
  data: Partial<ProductType>,
  foto?: string,
  presentacionesNuevas: NuevaPresentacionProducto[] = []
): Promise<void> {
  // El guard "este producto se administra desde Inventario" consultaba
  // inventario_presentaciones.producto_bar_id, una columna del diseño viejo
  // (inventario_productos) que ya no existe: el error lo tragaba el try/catch,
  // asi que nunca bloqueaba nada. Ademas hoy las presentaciones SE editan
  // desde el formulario de producto, con lo cual bloquear por tener
  // presentaciones romperia ese mismo flujo.
  const updateData: Record<string, unknown> = { fecha_mod: getNowInBusinessTimezone() };

  if (data.code !== undefined) updateData.codigo = data.code;
  if (data.name !== undefined) updateData.nombre = data.name;
  if (data.category_id !== undefined) updateData.categoria_id = data.category_id;
  if (data.price !== undefined) updateData.precio = data.price;
  if (data.commission !== undefined) updateData.comision = data.commission;
  if (data.max_anfitrionas !== undefined) updateData.max_anfitrionas = data.max_anfitrionas;
  if (data.ml_shot !== undefined) updateData.ml_shot = data.ml_shot;
  if (data.ml_shot_anfitriona !== undefined)
    updateData.ml_shot_anfitriona = data.ml_shot_anfitriona;
  // Fechas de lote: los tres campos viajan juntos y el vencimiento se guarda
  // resuelto (el informado a mano manda; si no, el calculado con la duración).
  if (data.fecha_elaboracion !== undefined) updateData.fecha_elaboracion = data.fecha_elaboracion;
  if (data.duracion_meses !== undefined) updateData.duracion_meses = data.duracion_meses;
  if (
    data.fecha_elaboracion !== undefined ||
    data.duracion_meses !== undefined ||
    data.fecha_vencimiento !== undefined
  ) {
    updateData.fecha_vencimiento = resolverVencimiento({
      fecha_elaboracion: data.fecha_elaboracion,
      duracion_meses: data.duracion_meses,
      fecha_vencimiento: data.fecha_vencimiento
    });
  }
  if (data.stock_almacen !== undefined) updateData.stock_almacen = data.stock_almacen;
  if (data.description !== undefined) updateData.descripcion = data.description;
  if (data.status !== undefined) {
    updateData.estado = data.status;
    // Un cambio manual de estado manda sobre la marca de la categoría: si el
    // usuario lo desactiva a mano, reactivar la categoría no debe revivirlo.
    updateData.desactivado_por_categoria = false;
  }
  if (foto !== undefined) {
    logger.debug('[inventario/productos] Updating foto:', foto);
    updateData.foto = foto;
  }

  const primeraFotoNueva = presentacionesNuevas.find(p => p.foto)?.foto ?? null;
  if (primeraFotoNueva && (foto === undefined || foto === 'default.png' || foto === '')) {
    updateData.foto = primeraFotoNueva;
  }

  await BaseRepository.update(trx, 'productos', 'id_producto', id, updateData);

  for (const p of presentacionesNuevas) {
    const creada = await crearPresentacion(trx, {
      producto_id: id,
      nombre: p.nombre,
      codigo_barras: p.codigo_barras,
      precio_compra: p.precio_compra,
      stock_minimo: p.stock_minimo,
      stock_maximo: p.stock_maximo,
      foto: p.foto,
      fecha_elaboracion: p.fecha_elaboracion,
      duracion_meses: p.duracion_meses,
      fecha_vencimiento: p.fecha_vencimiento
    });
    const cantidad = Math.max(0, Math.floor(p.cantidad ?? 0));
    if (cantidad > 0) {
      await generarUnidades(trx, id, cantidad, creada.id, null, null);
    }
  }

  await sincronizarStockTotal(trx, id);
}

export async function buscarProductos(term: string): Promise<ProductoConDetalle[]> {
  const normalizedTerm = normalizeSearchText(term);
  if (!normalizedTerm) return [];

  const searchTerm = term.trim();
  const termWithWildcards = `%${searchTerm}%`;
  const results = await query<FilaProducto[]>(
    `
      SELECT p.*, c.nombre as categoria
      FROM productos p
      LEFT JOIN categorias c ON p.categoria_id = c.id_categoria
      WHERE (LOWER(p.nombre) LIKE LOWER(?)
         OR LOWER(p.codigo) LIKE LOWER(?)
         OR LOWER(p.descripcion) LIKE LOWER(?)
         OR LOWER(c.nombre) LIKE LOWER(?)
         OR EXISTS (SELECT 1 FROM inventario_presentaciones ip WHERE ip.producto_id = p.id_producto AND (LOWER(ip.nombre) LIKE LOWER(?) OR LOWER(ip.codigo_barras) LIKE LOWER(?))))
         AND p.estado = 1
      ORDER BY p.nombre ASC
    `,
    [
      termWithWildcards,
      termWithWildcards,
      termWithWildcards,
      termWithWildcards,
      termWithWildcards,
      termWithWildcards
    ]
  );

  if (results.length > 0 && searchTerm === normalizedTerm) {
    return results.map(mapProductFromDB);
  }

  // Con acentos el LIKE no encuentra, así que se repasa el listado en memoria.
  const allProducts = await listarProductos();
  return allProducts.filter(product => {
    const haystack = [
      product.nombre,
      product.name,
      product.code,
      product.description,
      product.categoria,
      product.search_text
    ]
      .map(value => normalizeSearchText(value))
      .join(' ');

    return haystack.includes(normalizedTerm);
  });
}

export async function reordenarProductos(
  items: {
    id: string;
    display_order: number;
  }[]
): Promise<void> {
  const now = getNowInBusinessTimezone();
  for (const item of items) {
    await BaseRepository.update(query, 'productos', 'id_producto', item.id, {
      display_order: item.display_order,
      fecha_mod: now
    });
  }
}

export async function productoFotoEnUso(foto: string): Promise<boolean> {
  const rows = await query<Array<{ existe: number }>>(
    'SELECT 1 AS existe FROM productos WHERE foto = ? UNION ALL SELECT 1 AS existe FROM inventario_presentaciones WHERE foto = ? LIMIT 1',
    [foto, foto]
  );
  return rows.length > 0;
}

export async function sincronizarVencimientoDerivado(
  trx: TransactionQuery,
  productoId: string
): Promise<void> {
  await trx(
    `UPDATE productos
        SET fecha_vencimiento = COALESCE(
              (SELECT MIN(COALESCE(u.fecha_vencimiento, p.fecha_vencimiento))
                 FROM inventario_unidades u
                 JOIN inventario_presentaciones p ON p.id = u.presentacion_id
                WHERE p.producto_id = productos.id_producto
                  AND u.estado = '${ESTADO_UNIDAD_ACTIVA}'),
              (SELECT MIN(p.fecha_vencimiento)
                 FROM inventario_presentaciones p
                WHERE p.producto_id = productos.id_producto),
              fecha_vencimiento)
      WHERE id_producto = ?`,
    [productoId]
  );
}

/**
 * Cuenta las dependencias que impiden borrar un producto sin perder auditoría.
 * Son **contadores de dependencias**, no métricas de uso: `colaciones` dice
 * cuántas colaciones apuntan a este producto, no cuánta bebida se sirvió. Un
 * conteo es justo lo que la guarda necesita —una sola colación, aunque no
 * haya servido ni un ml, ya impide borrar sin perder el registro—, así que no
 * se cambia por una suma de ml.
 */
export async function eliminarProducto(id: string): Promise<void> {
  await withTransaction(async trx => {
    const [producto] = await trx<{ id_producto: string }[]>(
      'SELECT id_producto FROM productos WHERE id_producto = ? FOR UPDATE',
      [id]
    );
    if (!producto) return;

    const [deps] = await trx<
      {
        unidades: string;
        movimientos: string;
        compras: string;
        consumos: string;
        colaciones: string;
        entradas: string;
        entradas_productos: string;
        ventas: string;
        reposicion: string;
        servicios: string;
        solicitudes: string;
      }[]
    >(
      `SELECT
         (SELECT COUNT(*) FROM inventario_unidades WHERE producto_id = ?) AS unidades,
         (SELECT COUNT(*) FROM inventario_movimientos WHERE producto_id = ?) AS movimientos,
         (SELECT COUNT(*) FROM detalle_compras WHERE producto_id = ?) AS compras,
         (SELECT COUNT(*) FROM inventario_movimiento_unidades mu
            INNER JOIN inventario_unidades u ON u.id = mu.unidad_id
           WHERE u.producto_id = ?) AS consumos,
         (SELECT COUNT(*) FROM colaciones c
           WHERE EXISTS (
             SELECT 1 FROM inventario_presentaciones pr
              WHERE pr.id = c.presentacion_id AND pr.producto_id = ?
           )) AS colaciones,
         (SELECT COUNT(*) FROM entradas_clientes e
           WHERE EXISTS (
             SELECT 1 FROM inventario_presentaciones pr
              WHERE pr.id IN (e.cover_presentacion_id, e.bebida_acompanamiento_presentacion_id)
                AND pr.producto_id = ?
           )) AS entradas,
         (SELECT COUNT(*) FROM entradas_clientes_productos ecp
           WHERE EXISTS (
             SELECT 1 FROM inventario_presentaciones pr
              WHERE pr.id IN (ecp.presentacion_id, ecp.acompanamiento_presentacion_id)
                AND pr.producto_id = ?
           )) AS entradas_productos,
         (SELECT COUNT(*) FROM detalle_ventas dv
            INNER JOIN inventario_presentaciones pr ON pr.id = dv.presentacion_id
           WHERE pr.producto_id = ?) AS ventas,
         (SELECT COUNT(*) FROM ordenes_reposicion o
            INNER JOIN inventario_presentaciones pr ON pr.id = o.presentacion_id
           WHERE pr.producto_id = ?) AS reposicion,
         (SELECT COUNT(*) FROM servicios s
            INNER JOIN inventario_presentaciones pr ON pr.id = s.producto_incluido_presentacion_id
           WHERE pr.producto_id = ?) AS servicios,
         (SELECT COUNT(*) FROM solicitudes_servicios ss
            INNER JOIN inventario_presentaciones pr ON pr.id = ss.producto_incluido_presentacion_id
           WHERE pr.producto_id = ?) AS solicitudes`,
      [id, id, id, id, id, id, id, id, id, id, id]
    );

    const tieneDependencias = Object.values(deps ?? {}).some(valor => Number(valor) > 0);
    if (tieneDependencias) {
      throw new ConflictError(
        'No se puede eliminar el producto: tiene stock o historial asociado. Desactivalo en su lugar.'
      );
    }

    await BaseRepository.delete(trx, 'productos', 'id_producto', id);
  });
}

export async function obtenerNivelesChampagne(
  productoId: string
): Promise<{ anfitrionas: number; precio: number; comision: number }[]> {
  const rows = await query<
    {
      anfitrionas: number | string;
      precio: number | string | null;
      comision: number | string | null;
    }[]
  >(
    'SELECT anfitrionas, precio, comision FROM producto_champagne_tiers WHERE producto_id = ? ORDER BY anfitrionas ASC',
    [productoId]
  );
  return rows.map(r => ({
    anfitrionas: Number(r.anfitrionas),
    precio: Number(r.precio ?? 0),
    comision: Number(r.comision ?? 0)
  }));
}

export async function guardarNivelesChampagne(
  trx: TransactionQuery,
  productoId: string,
  tiers: { anfitrionas: number; precio: number; comision: number }[]
): Promise<void> {
  await trx('DELETE FROM producto_champagne_tiers WHERE producto_id = ?', [productoId]);
  for (const tier of tiers) {
    await BaseRepository.insert(trx, 'producto_champagne_tiers', {
      id: generateUUID(),
      producto_id: productoId,
      anfitrionas: tier.anfitrionas,
      precio: tier.precio,
      comision: tier.comision
    });
  }
}

/** Detecta si una presentación pertenece al producto (compras lo valida antes de mover stock). */
export async function productosPorIds(
  trx: TransactionQuery,
  productoIds: string[]
): Promise<{ id_producto: string; nombre: string }[]> {
  if (productoIds.length === 0) return [];
  const placeholders = productoIds.map(() => '?').join(',');
  return await trx<{ id_producto: string; nombre: string }[]>(
    `SELECT id_producto, nombre FROM productos WHERE id_producto IN (${placeholders})`,
    productoIds
  );
}

/** Presentaciones de la categoría analcohólicas o cigarrillos: venden sin comisión. */
export async function esPresentacionSimple(id: string): Promise<boolean> {
  const rows = await query<{ system_key: string | null }[]>(
    `SELECT c.system_key
       FROM inventario_presentaciones p
      INNER JOIN productos pr ON pr.id_producto = p.producto_id
      LEFT JOIN categorias c ON c.id_categoria = pr.categoria_id
      WHERE p.id = ?`,
    [id]
  );
  return ['bebidas_analcoholicas', 'cigarrillos'].includes(rows[0]?.system_key ?? '');
}

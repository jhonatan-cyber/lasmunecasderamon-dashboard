/**
 * Casos de uso de compras — API pública de servidor del módulo inventario.
 *
 * Registrar una compra es una operación de inventario: crea la cabecera y el
 * detalle, genera las unidades que ingresan a la bodega con su código, fija el
 * último costo de cada presentación y sincroniza el stock del producto. Todo
 * eso ocurre en una sola unidad de trabajo, y ahora dentro del módulo, así que
 * ya no hace falta el puente que adaptaba la transacción heredada.
 *
 * No hay efectos posteriores al commit: quien registra la compra imprime los
 * códigos que devuelve la propia respuesta, y el stock se lee bajo demanda.
 */
import { withTransaction } from '@/lib/database/db';
import { ValidationError, NotFoundError } from '@/lib/errors/errors';
import { resolverVencimiento } from '@/lib/business/vencimiento';
import { z } from 'zod';
import type { PurchaseCreate, PurchaseGeneratedCode, PurchaseRecord } from '@/types/purchase';
import { generarUnidades, sincronizarStockTotal } from '../unidades/repositorio';
import { listarPresentacionesPorProductos } from '../presentaciones/repositorio';
import type { PresentacionRow } from '../tipos';
import {
  actualizarPrecioCompraPresentacion,
  crearCompra,
  listarCompras,
  listarCodigosDeCompra,
  type CompraRow
} from './repositorio';
import { productosPorIds } from '../productos/repositorio';

const DetalleSchema = z.object({
  producto_id: z.string().min(1, 'producto_id es requerido'),
  presentacion_id: z.string().min(1, 'presentacion_id es requerida'),
  cantidad: z.preprocess(
    v => Number(v),
    z.number().int().min(1, 'Cantidad debe estar entre 1 y 1000').max(1000)
  ),
  precio_compra: z.preprocess(
    v => (v === undefined || v === null || v === '' ? 0 : Number(v)),
    z.number().int().min(0, 'El precio de compra no puede ser negativo').max(2147483647)
  ),
  // Fechas de lote por línea, opcionales y en formato ISO.
  fecha_elaboracion: z.preprocess(
    v => (v === undefined || v === null || v === '' ? null : v),
    z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha de elaboración inválida')
      .nullable()
      .optional()
  ),
  duracion_meses: z.preprocess(
    v => (v === undefined || v === null || v === '' ? null : Number(v)),
    z
      .number()
      .int('La duración debe ser un número de meses')
      .min(1, 'La duración debe ser al menos 1 mes')
      .max(1200, 'La duración no puede superar 1200 meses')
      .nullable()
      .optional()
  ),
  fecha_vencimiento: z.preprocess(
    v => (v === undefined || v === null || v === '' ? null : v),
    z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha de vencimiento inválida')
      .nullable()
      .optional()
  )
});

const CompraSchema = z.object({
  detalles: z.array(DetalleSchema).min(1, 'Agrega al menos un ítem').max(100),
  proveedor: z.string().max(120).nullish(),
  telefono: z.string().max(30).nullish(),
  observaciones: z.string().max(500).nullish(),
  metodo_pago: z.enum(['efectivo', 'tarjeta', 'transferencia']).default('efectivo')
});

/** Límite de PostgreSQL `integer`: totales y subtotales se guardan en esa columna. */
const MAX_INT4 = 2147483647;

/**
 * Registra una compra: valida el payload, guarda cabecera y detalle e ingresa
 * las unidades a la bodega. O se guarda todo, o no se guarda nada.
 */
export async function registrarCompra(
  input: PurchaseCreate,
  usuarioId?: string | null
): Promise<CompraRow & { codigos_generados: PurchaseGeneratedCode[] }> {
  const parsed = CompraSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Compra inválida: revisa cantidades y precios', parsed.error.issues);
  }
  if (!usuarioId) throw new ValidationError('Se requiere el usuario que registra la compra');

  const detalles = parsed.data.detalles.map(d => ({
    ...d,
    subtotal: d.cantidad * d.precio_compra,
    // Si no viene el vencimiento, se calcula con elaboración + duración.
    fecha_vencimiento: resolverVencimiento(d)
  }));
  const total = detalles.reduce((acc, d) => acc + d.subtotal, 0);

  // `detalle_compras.subtotal` y `compras.total` son `integer` en PostgreSQL.
  // Se valida antes de abrir la transacción para no generar unidades a medias.
  for (const detalle of detalles) {
    if (detalle.subtotal > MAX_INT4) {
      throw new ValidationError('El subtotal de una línea de compra supera el máximo permitido');
    }
    if (
      detalle.fecha_elaboracion &&
      detalle.fecha_vencimiento &&
      detalle.fecha_vencimiento < detalle.fecha_elaboracion
    ) {
      throw new ValidationError(
        'La fecha de vencimiento no puede ser anterior a la de elaboración'
      );
    }
  }
  if (total > MAX_INT4) {
    throw new ValidationError('El total de la compra supera el máximo permitido');
  }

  let compra!: CompraRow;
  // Códigos generados en esta compra, listos para imprimir (agrupables por producto).
  const codigosGenerados: PurchaseGeneratedCode[] = [];

  await withTransaction(async trx => {
    // Valida pertenencia antes de mover stock (consultas batch por IN).
    const productoIds = [...new Set(detalles.map(d => d.producto_id))];
    const nombresProducto = new Map<string, string>();
    let presentacionesMap: Record<string, PresentacionRow[]> = {};
    if (productoIds.length > 0) {
      const productoRows = await productosPorIds(trx, productoIds);
      const found = new Set(productoRows.map(r => String(r.id_producto)));
      for (const pid of productoIds) {
        if (!found.has(pid)) throw new NotFoundError('Producto', pid);
      }
      for (const row of productoRows) {
        nombresProducto.set(String(row.id_producto), String(row.nombre ?? ''));
      }
      presentacionesMap = await listarPresentacionesPorProductos(productoIds, trx);
      for (const d of detalles) {
        const validas = new Set(
          (presentacionesMap[d.producto_id] ?? [])
            .filter(p => p.activa !== false)
            .map(p => String(p.id))
        );
        if (!validas.has(String(d.presentacion_id))) {
          throw new ValidationError('La presentación no pertenece a este producto');
        }
      }
    }

    compra = await crearCompra(
      trx,
      {
        total,
        proveedor: parsed.data.proveedor ?? null,
        telefono: parsed.data.telefono ?? null,
        observaciones: parsed.data.observaciones ?? null,
        metodo_pago: parsed.data.metodo_pago,
        usuario_id: usuarioId
      },
      detalles
    );

    for (const d of detalles) {
      const presentacion = (presentacionesMap[d.producto_id] ?? []).find(
        p => String(p.id) === String(d.presentacion_id)
      );
      // El lote de la línea de compra es el vencimiento de las botellas que
      // entran: es el único dato de lote real que existe. Si la línea no
      // informa fecha, la unidad queda sin fecha propia y sigue a su
      // presentación, que es el mismo comportamiento de siempre.
      const generadas = await generarUnidades(
        trx,
        d.producto_id,
        d.cantidad,
        d.presentacion_id,
        compra.id,
        d.fecha_vencimiento ?? null
      );
      for (const unidad of generadas) {
        codigosGenerados.push({
          id: unidad.id,
          codigo: unidad.codigo,
          codigo_barras: unidad.codigo_barras,
          producto_id: d.producto_id,
          producto_nombre: nombresProducto.get(d.producto_id) || 'Producto',
          presentacion_id: d.presentacion_id,
          presentacion_nombre: presentacion?.nombre || 'Presentación',
          compra_folio: compra.folio
        });
      }
      // Último costo conocido por presentación (misma transacción).
      await actualizarPrecioCompraPresentacion(trx, d.presentacion_id, d.precio_compra);
    }
    // Un sync de stock por producto distinto (no por línea de detalle).
    for (const pid of productoIds) {
      await sincronizarStockTotal(trx, pid);
    }
  });

  return { ...compra, codigos_generados: codigosGenerados };
}

export async function listar(limit?: unknown): Promise<PurchaseRecord[]> {
  const n = Number(limit);
  return await listarCompras(Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), 500) : 100);
}

/** Códigos generados por una compra ya registrada. */
export async function obtenerCodigosCompra(compraId: string): Promise<PurchaseGeneratedCode[]> {
  if (!compraId) return [];
  return await listarCodigosDeCompra(compraId);
}

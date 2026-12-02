import { StockLimitsSchema, stockLimit } from '@/lib/business/stockLimits';
import { resolverVencimiento } from '@/lib/business/vencimiento';
import { ProductSchema, PresentacionSchema, type ProductType } from '@/lib/business/schemas';
import {
  aceptarTransferencia,
  rechazarTransferencia,
  traspasarAlBar
} from '@/modules/inventario/transferencias/servicio';
import {
  actualizarFotoPresentacion,
  actualizarPresentacion,
  buscarPresentacionPorCodigo,
  crearPresentacion,
  eliminarPresentacion,
  listarPresentaciones,
  listarPresentacionesPorProductos,
  obtenerPresentacion
} from '@/modules/inventario/presentaciones/servicio';
import {
  actualizarProducto,
  buscarProductos,
  crearProducto,
  eliminarProducto,
  esPresentacionSimple,
  guardarNivelesChampagne,
  listarProductos,
  obtenerNivelesChampagne,
  obtenerProductoPorCodigoONombre,
  obtenerProductoPorId,
  reordenarProductos,
  type NuevaPresentacionProducto as NewPresentacion
} from '@/modules/inventario/productos/servicio';
import {
  cambiarEstadoUnidades,
  eliminarUnidades,
  listarUnidades,
  registrarUnidades
} from '@/modules/inventario/unidades/servicio';
import {
  confirmarRecepcionEnvase,
  listarDevoluciones,
  verificarEnvase,
  verificarEnvases
} from '@/modules/inventario/envases/servicio';
import { esEstadoUnidadValido } from '@/modules/inventario/estados';
import {
  buscarMovimientosRecientes,
  listarMovimientos,
  listarMovimientosRecientes
} from '@/modules/inventario/movimientos/servicio';
import { listarParaVenta } from '@/modules/inventario/catalogo/servicio';
import { listarStockBar, obtenerResumenShots } from '@/modules/inventario/bar/servicio';
import { CategoryService } from '@/modules/inventario/categorias/servicio';
import { ConflictError, ValidationError, NotFoundError } from '@/lib/errors/errors';
import { z } from 'zod';
import {
  SaleOptionsSchema,
  ConfiguredSaleOptionsSchema
} from '@/lib/business/schemas/sale-options';

type ProductInput = z.input<typeof ProductSchema>;

/**
 * El stock de bodega es derivado: lo mantiene `sincronizarStockTotal` a partir
 * de las unidades. Aceptarlo en una escritura pública permite que el cliente
 * fije un número que se sobrescribe en la misma operación, así que se rechaza.
 */
function assertStockNoEditable(data: Record<string, unknown>) {
  if ('stock_almacen' in data && data.stock_almacen !== undefined) {
    throw new ValidationError(
      'El stock de bodega se calcula desde las unidades y no se edita directamente'
    );
  }
}

async function assertCategoryExists(categoryId: string): Promise<void> {
  if (!(await CategoryService.exists(categoryId))) {
    throw new ValidationError('La categoría seleccionada no existe');
  }
}

function parsePresentaciones(input: unknown, fotos?: (string | null)[]): NewPresentacion[] {
  if (input === undefined || input === null || input === '') return [];
  const raw = typeof input === 'string' ? JSON.parse(input) : input;
  const parsed = z.array(PresentacionSchema).safeParse(raw);
  if (!parsed.success) {
    throw new ValidationError(
      'Presentaciones inválidas: cada una requiere un nombre',
      parsed.error.issues
    );
  }
  return parsed.data.map((p, i) => ({
    nombre: p.nombre.trim(),
    codigo_barras: p.codigo_barras?.trim() ? p.codigo_barras.trim() : null,
    precio_compra: p.precio_compra ?? 0,
    stock_minimo: p.stock_minimo,
    stock_maximo: p.stock_maximo,
    foto: fotos?.[i] ?? p.foto ?? null,
    cantidad: p.cantidad ?? 0,
    // Sólo viajan si el usuario las informó: un alta sin fechas de lote deja
    // el payload igual que antes de esta funcionalidad.
    ...(p.fecha_elaboracion ? { fecha_elaboracion: p.fecha_elaboracion } : {}),
    ...(p.duracion_meses ? { duracion_meses: p.duracion_meses } : {}),
    ...(p.fecha_vencimiento ? { fecha_vencimiento: p.fecha_vencimiento } : {})
  }));
}

async function assertBarcodesAvailable(
  presentaciones: NewPresentacion[],
  excludePresentationId?: string
): Promise<void> {
  const vistos = new Set<string>();
  for (const p of presentaciones) {
    if (!p.codigo_barras) continue;
    if (vistos.has(p.codigo_barras)) {
      throw new ValidationError(`Código de barras duplicado: ${p.codigo_barras}`);
    }
    vistos.add(p.codigo_barras);
    const existente = await buscarPresentacionPorCodigo(p.codigo_barras);
    if (existente && existente.id !== excludePresentationId) {
      throw new ConflictError(
        `El código de barras ${p.codigo_barras} ya está registrado en otro producto`
      );
    }
  }
}

export class ProductService {
  static async createProduct(body: ProductInput, fotoName?: string) {
    const normalizedBody = {
      ...body,
      category_id:
        body.category_id ?? (body as ProductInput & { categoryId?: string | number }).categoryId
    };

    const validated = ProductSchema.parse(normalizedBody);
    await assertCategoryExists(validated.category_id);

    const existing = await obtenerProductoPorCodigoONombre(
      validated.code,
      validated.name,
      validated.category_id
    );

    if (existing) {
      throw new ConflictError(
        'Ya existe un producto con el mismo código o nombre en esta categoría'
      );
    }

    const foto = fotoName || body.foto || 'default.png';
    const presentaciones = parsePresentaciones(
      (body as Record<string, unknown>).presentaciones,
      (body as { presentacion_fotos?: (string | null)[] }).presentacion_fotos
    );
    await assertBarcodesAvailable(presentaciones);
    const created = await crearProducto(validated, foto, presentaciones);
    return created;
  }

  static async getAll(categoryId?: string | number) {
    return await listarProductos(categoryId?.toString());
  }

  static async getById(id: string | number) {
    return await obtenerProductoPorId(id.toString());
  }

  static async search(term: string) {
    return await buscarProductos(term);
  }

  static async update(id: string | number, data: Record<string, unknown>) {
    assertStockNoEditable(data);
    const validated = ProductSchema.partial().parse(data);
    if (validated.category_id !== undefined) await assertCategoryExists(validated.category_id);
    return await actualizarProducto(id.toString(), validated as Record<string, unknown>);
  }

  static async delete(id: string | number) {
    return await eliminarProducto(id.toString());
  }

  static async reorder(product_orders: Array<{ id: string; orden: number }>) {
    return await reordenarProductos(
      product_orders.map(p => ({ id: p.id, display_order: p.orden }))
    );
  }

  static async updateProduct(id: string, body: Partial<ProductInput>, fotoName?: string) {
    assertStockNoEditable(body as Record<string, unknown>);
    const normalizedBody = {
      ...body,
      category_id:
        body.category_id ||
        (body as Partial<ProductInput> & { categoryId?: string | number }).categoryId
    };

    const validated = ProductSchema.partial().parse(normalizedBody);
    if (validated.category_id !== undefined) await assertCategoryExists(validated.category_id);

    const currentProduct = await obtenerProductoPorId(id);
    const categoryId = validated.category_id || currentProduct?.category_id || '0';

    if (validated.code || validated.name) {
      const existing = await obtenerProductoPorCodigoONombre(
        validated.code || currentProduct?.code || '',
        validated.name || currentProduct?.name || '',
        categoryId
      );

      if (existing && String(existing.id) !== String(id)) {
        throw new ConflictError(
          'Ya existe otro producto con ese código o nombre en esta categoría'
        );
      }
    }

    const foto = fotoName || body.foto || currentProduct?.foto || 'default.png';
    const presentacionesNuevas = parsePresentaciones(
      (body as Record<string, unknown>).presentaciones,
      (body as { presentacion_fotos?: (string | null)[] }).presentacion_fotos
    );
    await assertBarcodesAvailable(presentacionesNuevas);
    return await actualizarProducto(id, { ...validated }, foto, presentacionesNuevas);
  }

  static async addPresentation(
    productoId: string,
    input: unknown
  ): Promise<{
    id: string;
    producto_id: string;
    nombre: string;
    codigo_barras: string | null;
    precio_compra: number;
    foto: string | null;
  }> {
    const parsed = PresentacionSchema.safeParse(
      typeof input === 'string' ? JSON.parse(input) : input
    );
    if (!parsed.success) {
      throw new ValidationError('Presentación inválida: requiere un nombre', parsed.error.issues);
    }
    const nombre = parsed.data.nombre.trim();
    const codigo_barras = parsed.data.codigo_barras?.trim() || null;
    const precio_compra = parsed.data.precio_compra ?? 0;
    const foto = parsed.data.foto || null;
    const producto = await obtenerProductoPorId(productoId);
    if (!producto) throw new NotFoundError('Producto', productoId);
    await assertBarcodesAvailable([{ nombre, codigo_barras, precio_compra }]);
    return await crearPresentacion({
      producto_id: productoId,
      nombre,
      codigo_barras,
      precio_compra,
      stock_minimo: parsed.data.stock_minimo,
      stock_maximo: parsed.data.stock_maximo,
      foto,
      fecha_elaboracion: parsed.data.fecha_elaboracion ?? null,
      duracion_meses: parsed.data.duracion_meses ?? null,
      fecha_vencimiento: parsed.data.fecha_vencimiento ?? null
    });
  }

  static async removePresentation(id: string): Promise<'desactivada' | 'eliminada'> {
    return await eliminarPresentacion(id);
  }

  static async updatePresentation(id: string, input: unknown): Promise<void> {
    const raw = typeof input === 'string' ? JSON.parse(input) : input;
    // Analcohólicas y cigarrillos venden sin comisión: su configuración de
    // opciones no exige comisión de botella con anfitriona.
    const simple = await esPresentacionSimple(id);
    const parsed = z
      .object({
        opciones_venta: (simple ? SaleOptionsSchema : ConfiguredSaleOptionsSchema).optional(),
        stock_minimo: stockLimit.optional(),
        stock_maximo: stockLimit.optional(),
        nombre: z.string().trim().min(1, 'Nombre de presentación requerido').max(100).optional(),
        codigo_barras: z
          .string()
          .trim()
          .max(50)
          .optional()
          .transform(v => (v === undefined || v === '' ? null : v)),
        precio_compra: z.preprocess(
          v => (v === undefined || v === null || v === '' ? undefined : Number(v)),
          z.number().int().min(0, 'El precio de compra no puede ser negativo').optional()
        ),
        precio_venta: z.preprocess(
          v => (v === undefined || v === null || v === '' ? undefined : Number(v)),
          z.number().int().min(0, 'El precio de venta no puede ser negativo').optional()
        ),
        comision: z.preprocess(
          v => (v === undefined || v === null || v === '' ? undefined : Number(v)),
          z.number().int().min(0, 'La comisión no puede ser negativa').optional()
        ),
        // Capacidad de la botella para las ventas por shot. '' la borra (se usa el
        // default de Configuraciones > Bar).
        ml_botella: z.preprocess(
          v => (v === undefined ? undefined : v === null || v === '' ? null : Number(v)),
          z
            .number()
            .int()
            .min(1, 'Los ml de la botella deben ser mayores a 0')
            .max(10000)
            .nullable()
            .optional()
        ),
        // Fechas del lote de esta presentación; '' las borra.
        fecha_elaboracion: z.preprocess(
          v => (v === undefined ? undefined : v === null || v === '' ? null : v),
          z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha de elaboración inválida')
            .nullable()
            .optional()
        ),
        duracion_meses: z.preprocess(
          v => (v === undefined ? undefined : v === null || v === '' ? null : Number(v)),
          z
            .number()
            .int('La duración debe ser un número de meses')
            .min(1, 'La duración debe ser al menos 1 mes')
            .max(1200, 'La duración no puede superar 1200 meses')
            .nullable()
            .optional()
        ),
        fecha_vencimiento: z.preprocess(
          v => (v === undefined ? undefined : v === null || v === '' ? null : v),
          z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha de vencimiento inválida')
            .nullable()
            .optional()
        )
      })
      .safeParse(raw);
    if (!parsed.success) {
      throw new ValidationError('Presentación inválida', parsed.error.issues);
    }
    const {
      nombre,
      codigo_barras,
      precio_compra,
      precio_venta,
      comision,
      ml_botella,
      opciones_venta,
      fecha_elaboracion,
      duracion_meses,
      fecha_vencimiento
    } = parsed.data;
    const rawObj = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const has = (k: string) => rawObj[k] !== undefined;
    if (
      !has('nombre') &&
      !has('codigo_barras') &&
      !has('precio_compra') &&
      !has('precio_venta') &&
      !has('comision') &&
      !has('opciones_venta') &&
      !has('ml_botella') &&
      !has('stock_minimo') &&
      !has('stock_maximo') &&
      !has('fecha_elaboracion') &&
      !has('duracion_meses') &&
      !has('fecha_vencimiento')
    ) {
      throw new ValidationError('Nada que actualizar');
    }
    if (has('codigo_barras') && codigo_barras) {
      await assertBarcodesAvailable(
        [{ nombre: nombre ?? 'x', codigo_barras, precio_compra: precio_compra ?? 0 }],
        id
      );
    }
    if (has('stock_minimo') || has('stock_maximo')) {
      const current = await obtenerPresentacion(id);
      StockLimitsSchema.parse({
        stock_minimo:
          parsed.data.stock_minimo !== undefined ? parsed.data.stock_minimo : current?.stock_minimo,
        stock_maximo:
          parsed.data.stock_maximo !== undefined ? parsed.data.stock_maximo : current?.stock_maximo
      });
    }
    if (has('fecha_elaboracion') || has('duracion_meses') || has('fecha_vencimiento')) {
      const current = await obtenerPresentacion(id);
      const elaboracion = has('fecha_elaboracion')
        ? fecha_elaboracion
        : (current?.fecha_elaboracion ?? null);
      // El vencimiento efectivo es el informado a mano o, si no, el calculado
      // con elaboración + duración: se compara contra ese y no contra el que
      // quedó guardado, que puede ser el de un lote anterior.
      const vencimiento = resolverVencimiento({
        fecha_elaboracion: elaboracion,
        duracion_meses: has('duracion_meses') ? duracion_meses : (current?.duracion_meses ?? null),
        fecha_vencimiento: has('fecha_vencimiento')
          ? fecha_vencimiento
          : (current?.fecha_vencimiento ?? null)
      });
      if (elaboracion && vencimiento && vencimiento < elaboracion) {
        throw new ValidationError(
          'La fecha de vencimiento no puede ser anterior a la de elaboración'
        );
      }
    }
    await actualizarPresentacion(id, {
      ...(has('stock_minimo') ? { stock_minimo: parsed.data.stock_minimo } : {}),
      ...(has('stock_maximo') ? { stock_maximo: parsed.data.stock_maximo } : {}),
      ...(opciones_venta !== undefined ? { opciones_venta } : {}),
      ...(has('nombre') ? { nombre: nombre as string } : {}),
      ...(has('codigo_barras') ? { codigo_barras: codigo_barras ?? null } : {}),
      ...(has('precio_compra') && precio_compra !== undefined ? { precio_compra } : {}),
      ...(has('precio_venta') && precio_venta !== undefined ? { precio_venta } : {}),
      ...(has('comision') && comision !== undefined ? { comision } : {}),
      ...(has('ml_botella') ? { ml_botella: ml_botella ?? null } : {}),
      ...(has('fecha_elaboracion') ? { fecha_elaboracion: fecha_elaboracion ?? null } : {}),
      ...(has('duracion_meses') ? { duracion_meses: duracion_meses ?? null } : {}),
      ...(has('fecha_vencimiento') ? { fecha_vencimiento: fecha_vencimiento ?? null } : {})
    });
  }

  static async updatePresentationFoto(id: string, foto: string): Promise<void> {
    if (!foto || typeof foto !== 'string') {
      throw new ValidationError('Foto es requerida');
    }
    // Escribir sólo la foto de ESTA presentación. Antes el valor se "adoptaba"
    // también para productos.foto cuando el producto seguía sin imagen, y el
    // fallback de render (presentacion -> producto) hacía ver la misma foto
    // en todas las presentaciones del producto. La foto del catálogo se
    // gestiona desde el propio formulario del producto.
    await actualizarFotoPresentacion(id, foto);
  }

  static async listPresentations(productoId: string) {
    return await listarPresentaciones(productoId);
  }

  static async listPresentationsMap(productoIds: string[]) {
    return await listarPresentacionesPorProductos(productoIds);
  }

  static async listUnits(productoId: string, presentacionId?: string) {
    return await listarUnidades(productoId, 1000, undefined, presentacionId);
  }

  static async listBarStock(productoId?: string, soloAcompanamientos = false) {
    return await listarStockBar(productoId, soloAcompanamientos);
  }

  static async listForSale(filters?: {
    category_id?: string;
    term?: string;
    solo_colaciones?: boolean;
    solo_cover?: boolean;
    solo_colaciones_analcoholicas?: boolean;
  }) {
    return await listarParaVenta(filters);
  }

  static async traspasarAlBar(
    productoId: string,
    presentacionId: string,
    cantidad: unknown,
    precioVenta: unknown,
    comision: unknown,
    usuarioId?: string | null,
    opcionesVenta?: unknown
  ): Promise<{ trasladadas: number; stock_bar: number }> {
    const cant = Number(cantidad);
    if (!Number.isInteger(cant) || cant < 1 || cant > 1000) {
      throw new ValidationError('Cantidad debe ser un número entre 1 y 1000');
    }
    const sinPrecioManual =
      opcionesVenta === undefined &&
      (precioVenta === undefined || precioVenta === null || precioVenta === '');
    const parsedOptions =
      opcionesVenta === undefined || opcionesVenta === null || opcionesVenta === ''
        ? undefined
        : SaleOptionsSchema.safeParse(opcionesVenta);
    if (parsedOptions && !parsedOptions.success) {
      throw new ValidationError(
        'Tipos de venta inválidos: indica un precio entero no negativo y una comisión opcional por tipo',
        parsedOptions.error.issues
      );
    }
    let options = parsedOptions?.success ? parsedOptions.data : undefined;
    const producto = await obtenerProductoPorId(productoId);
    if (!producto) throw new NotFoundError('Producto', productoId);
    const presentaciones = await listarPresentaciones(productoId);
    const presentacion = presentaciones.find(p => p.id === presentacionId);
    if (!presentacion) {
      throw new ValidationError('La presentación no pertenece a este producto');
    }
    if (presentacion.activa === false)
      throw new ValidationError('No se puede traspasar una presentación desactivada al bar');
    // Si ya hay configuración guardada (precio, comisión), reutilizarla sin pedirla manual.
    if (!options && sinPrecioManual) {
      const guardadas = Array.isArray(presentacion.opciones_venta)
        ? (presentacion.opciones_venta as {
            tipo: string;
            precio: unknown;
            comision: unknown;
          }[])
        : undefined;
      if (guardadas && guardadas.length > 0 && guardadas.some(o => Number(o.precio ?? 0) > 0)) {
        const reparsed = SaleOptionsSchema.safeParse(
          guardadas.map(o => ({
            tipo: o.tipo,
            precio: Number(o.precio ?? 0),
            comision: Number(o.comision ?? 0)
          }))
        );
        if (reparsed.success) options = reparsed.data;
      } else if (Number(presentacion.precio_venta ?? 0) > 0) {
        options = [
          {
            tipo: 'botella' as const,
            precio: Number(presentacion.precio_venta ?? 0),
            comision: Number(presentacion.comision ?? 0)
          }
        ];
      } else {
        throw new ValidationError(
          'La presentación aún no tiene precio configurado: indica precio y comisión para la primera transferencia'
        );
      }
    }
    const bottle = options?.find(option => option.tipo === 'botella');
    const pv = options ? (bottle?.precio ?? 0) : Number(precioVenta);
    if (!Number.isFinite(pv) || pv < 0) {
      throw new ValidationError('Precio de venta debe ser mayor o igual a 0');
    }
    const com = options
      ? (bottle?.comision ?? 0)
      : comision === undefined || comision === null || comision === ''
        ? 0
        : Number(comision);
    if (!Number.isFinite(com) || com < 0) {
      throw new ValidationError('Comisión debe ser mayor o igual a 0');
    }
    return await traspasarAlBar({
      producto_id: productoId,
      presentacion_id: presentacionId,
      cantidad: cant,
      precio_venta: Math.floor(pv),
      comision: Math.floor(com),
      ...(options ? { opciones_venta: options } : {}),
      usuario_id: usuarioId ?? null
    });
  }

  static async resolverTransferencia(
    transferenciaId: string,
    accion: unknown,
    usuarioId: unknown
  ): Promise<{ estado: string }> {
    if (!transferenciaId) throw new ValidationError('ID de transferencia es requerido');
    if (accion !== 'aprobar' && accion !== 'rechazar') {
      throw new ValidationError('Acción inválida: usa aprobar o rechazar');
    }
    if (!usuarioId || typeof usuarioId !== 'string') {
      throw new ValidationError('Se requiere el usuario que resuelve');
    }
    if (accion === 'aprobar') {
      await aceptarTransferencia(transferenciaId, usuarioId);
      return { estado: 'aceptada' };
    }
    await rechazarTransferencia(transferenciaId, usuarioId);
    return { estado: 'rechazada' };
  }

  static async listMovimientos(presentacionId: string) {
    return await listarMovimientos(presentacionId);
  }

  static async listMovimientosRecientes(limit?: unknown) {
    const n = Math.floor(Number(limit));
    return await listarMovimientosRecientes(Number.isFinite(n) && n > 0 ? Math.min(n, 500) : 100);
  }

  /**
   * Historial paginado del bar: filas del histórico con filtros de fecha, tipo
   * y texto, más el total del mismo filtro para paginar más allá de los
   * últimos movimientos.
   */
  static async buscarMovimientosRecientes(filtro: {
    desde?: string;
    hasta?: string;
    tipo?: string;
    q?: string;
    page?: number;
    limit?: number;
  }) {
    return await buscarMovimientosRecientes(filtro);
  }

  /** Resumen del panel de shots del bar (servidos hoy, restantes, por agotarse). */
  static async getShotsSummary() {
    return await obtenerResumenShots();
  }

  /**
   * Verifica un código escaneado contra nuestro inventario y, si el envase es
   * nuestro, está vacío y todavía no se entregó, lo marca como entregado al
   * bodega en el mismo paso (control bar → bodega, migración 032).
   */
  static async verifyAndReturnContainer(codigo: unknown, usuarioId: string | null) {
    return await verificarEnvase(codigo, usuarioId);
  }

  static async verifyAndReturnContainers(codigos: unknown[], usuarioId: string | null) {
    return await verificarEnvases(codigos, usuarioId);
  }

  /**
   * Confirma la recepción en bodega de un envase que el bar ya marcó como
   * entregado (segundo paso del control, migración 033).
   */
  static async confirmContainerReturn(codigo: unknown, usuarioId: string | null) {
    return await confirmarRecepcionEnvase(codigo, usuarioId);
  }

  /** Historial de envases entregados por el bar, lo más reciente primero. */
  static async listContainerReturns(limite?: number) {
    return await listarDevoluciones(limite);
  }

  /** Tramos de precio configurados del producto; sin tabla, arreglo vacío. */
  static async getChampagneTiers(productoId: string) {
    if (!productoId) throw new ValidationError('ID de producto es requerido');
    return await obtenerNivelesChampagne(String(productoId));
  }

  static async saveChampagneTiers(productoId: string, tiers: unknown) {
    if (!productoId) throw new ValidationError('ID de producto es requerido');
    const parsed = z
      .array(
        z.object({
          anfitrionas: z.preprocess(v => Number(v), z.number().int().min(1).max(20)),
          precio: z.preprocess(
            v => (v === undefined || v === null || v === '' ? 0 : Number(v)),
            z.number().int().min(0)
          ),
          comision: z.preprocess(
            v => (v === undefined || v === null || v === '' ? 0 : Number(v)),
            z.number().int().min(0)
          )
        })
      )
      .min(1, 'Se requiere al menos un tramo')
      .max(20)
      .safeParse(typeof tiers === 'string' ? JSON.parse(tiers) : tiers);
    if (!parsed.success) {
      throw new ValidationError('Tramos inválidos', parsed.error.issues);
    }
    const vistos = new Set<number>();
    for (const tier of parsed.data) {
      if (vistos.has(tier.anfitrionas)) {
        throw new ValidationError(`Tramo duplicado: ${tier.anfitrionas} anfitrionas`);
      }
      vistos.add(tier.anfitrionas);
    }
    await guardarNivelesChampagne(String(productoId), parsed.data);
    return parsed.data;
  }

  static async setUnitsEstado(
    productoId: string,
    unidadIds: unknown,
    estado: unknown
  ): Promise<number> {
    const ids = Array.isArray(unidadIds) ? unidadIds.map(String).filter(Boolean) : [];
    if (ids.length === 0 || ids.length > 1000) {
      throw new ValidationError('Debes seleccionar entre 1 y 1000 códigos');
    }
    if (!esEstadoUnidadValido(estado)) {
      throw new ValidationError('Estado inválido');
    }
    const producto = await obtenerProductoPorId(productoId);
    if (!producto) throw new NotFoundError('Producto', productoId);
    return await cambiarEstadoUnidades(productoId, ids, estado);
  }

  static async deleteUnits(productoId: string, unidadIds: unknown): Promise<number> {
    const ids = Array.isArray(unidadIds) ? unidadIds.map(String).filter(Boolean) : [];
    if (ids.length === 0 || ids.length > 1000) {
      throw new ValidationError('Debes seleccionar entre 1 y 1000 códigos');
    }
    const producto = await obtenerProductoPorId(productoId);
    if (!producto) throw new NotFoundError('Producto', productoId);
    return await eliminarUnidades(productoId, ids);
  }

  static async addUnits(
    productoId: string,
    presentacionId: string,
    cantidad: number
  ): Promise<{ codigo: string; codigo_barras: string }[]> {
    const unidades = Math.floor(Number(cantidad));
    if (!Number.isFinite(unidades) || unidades < 1 || unidades > 1000) {
      throw new ValidationError('Cantidad debe ser un número entre 1 y 1000');
    }
    const producto = await obtenerProductoPorId(productoId);
    if (!producto) throw new NotFoundError('Producto', productoId);
    const presentaciones = await listarPresentaciones(productoId);
    const presentacion = presentaciones.find(p => p.id === presentacionId);
    if (!presentacion) {
      throw new ValidationError('La presentación no pertenece a este producto');
    }
    if (presentacion.activa === false)
      throw new ValidationError('No se puede generar stock para una presentación desactivada');
    return await registrarUnidades({
      producto_id: productoId,
      cantidad: unidades,
      presentacion_id: presentacionId,
      // Alta manual desde el catálogo: no hay línea de compra que informe el
      // lote, así que las unidades quedan sin fecha propia y siguen a la de su
      // presentación.
      fecha_vencimiento: null
    });
  }
}

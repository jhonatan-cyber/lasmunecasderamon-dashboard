/**
 * Funciones puras del inventario: leer y componer opciones de venta, mapear filas crudas
 * a los tipos de `./tipos.ts` y generar códigos EAN internos. Sin SQL ni red, así
 * que se comparten por igual entre los módulos de dominio.
 *
 * Los estados de unidad viven en el módulo inventario
 * (`modules/inventario/estados.ts`), que es su dueño.
 */
import type { SaleOption } from '@/types/sale-options';
import { randomInt } from 'crypto';
import { copiarOpcionesDeBotella } from '@/lib/business/saleOptions';
import { formatFechaISO } from '@/lib/utils/fechaSql';
import type { DevolucionEnvaseUnidad, NivelPrecio, PresentacionRow, UnidadRow } from './tipos';

/**
 * Opción de venta tal como viene guardada (JSON o columna): sin validar, cada
 * campo puede faltar o traer otro tipo, y el mapeo los normaliza abajo.
 */
type OpcionVentaCruda = {
  tipo?: unknown;
  precio?: unknown;
  comision?: unknown;
  precio_sin_anfitriona?: unknown;
  precio_anfitriona?: unknown;
  precios_anfitriona?: unknown[];
  ml_acompanamiento_cliente?: unknown;
  ml_acompanamiento_anfitriona?: unknown;
  acompanamiento_cliente?: unknown;
  acompanamiento?: { tipo?: string; unidades?: unknown } | null;
};

export function parseOpcionesVenta(
  raw: unknown,
  fallback?: { precio_venta?: unknown; comision?: unknown }
): SaleOption[] | undefined {
  let value: unknown = raw;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    try {
      value = JSON.parse(trimmed);
    } catch {
      return undefined;
    }
  }
  if (Array.isArray(value)) {
    const options = (value as (OpcionVentaCruda | null)[])
      .filter((o): o is OpcionVentaCruda => o !== null && typeof o.tipo === 'string')
      .map(o => {
        const option: SaleOption = {
          tipo: o.tipo as SaleOption['tipo'],
          precio: Number(o.precio ?? 0),
          comision: Number(o.comision ?? 0)
        };
        if (option.tipo === 'botella' && Number(o.precio_sin_anfitriona) > 0)
          option.precio_sin_anfitriona = Number(o.precio_sin_anfitriona);
        // Flags de colación y de cover: la misma regla que aplica el cliente
        // (`lib/business/saleOptions`), para que el catálogo que ofrece la UI
        // sea exactamente el que el servidor valida.
        copiarOpcionesDeBotella(option, o);
        // Precio independiente para anfitrionas; no hereda el precio de cliente.
        const anfitriona = Number(o.precio_anfitriona ?? 0);
        if (o.tipo === 'shot') {
          if (o.ml_acompanamiento_cliente !== undefined)
            option.ml_acompanamiento_cliente = Number(o.ml_acompanamiento_cliente);
          if (o.ml_acompanamiento_anfitriona !== undefined)
            option.ml_acompanamiento_anfitriona = Number(o.ml_acompanamiento_anfitriona);
          if (typeof o.acompanamiento_cliente === 'boolean')
            option.acompanamiento_cliente = o.acompanamiento_cliente;
        }
        if (o.tipo === 'shot' && Number.isFinite(anfitriona) && anfitriona > 0) {
          option.precio_anfitriona = anfitriona;
        }
        if (o.tipo === 'shot' && Array.isArray(o.precios_anfitriona)) {
          option.precios_anfitriona = o.precios_anfitriona.map(precio => {
            const row = precio as { precio?: unknown; comision?: unknown };
            return {
              precio: Number(row.precio),
              comision: Number(row.comision ?? 0)
            };
          });
        }
        if (
          option.tipo === 'botella' &&
          o.acompanamiento &&
          (o.acompanamiento.tipo === undefined ||
            o.acompanamiento.tipo === 'gaseosa' ||
            o.acompanamiento.tipo === 'soda') &&
          Number.isInteger(Number(o.acompanamiento.unidades)) &&
          Number(o.acompanamiento.unidades) >= 0 &&
          Number(o.acompanamiento.unidades) <= 1000
        ) {
          option.acompanamiento = {
            tipo: o.acompanamiento.tipo,
            unidades: Number(o.acompanamiento.unidades)
          };
        }
        return option;
      });
    return options.length > 0 ? options : undefined;
  }
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'object') {
    const maybe = value as { opciones_venta?: unknown };
    if (maybe.opciones_venta !== undefined)
      return parseOpcionesVenta(maybe.opciones_venta, fallback);
    return undefined;
  }
  return undefined;
}

/**
 * Resuelve botella recorriendo niveles en orden (traspaso → … → producto)
 * para datos antiguos. Una opción configurada conserva su comisión, incluido 0.
 */
export function resolverBotella(
  opt: NivelPrecio,
  niveles: NivelPrecio[],
  _topeSimple = 10000
): SaleOption {
  const precio = [opt.precio, ...niveles.map(l => l.precio)].find(v => v > 0) ?? 0;
  const comisionBruta =
    opt.precio > 0 ? opt.comision : (niveles.find(l => l.precio > 0)?.comision ?? 0);
  return {
    tipo: 'botella',
    precio,
    comision: comisionBruta
  };
}

/** Aplica `resolverBotella` a la opción botella; shots pasan intactos. */
export function completarOpciones(
  raw: unknown,
  niveles: NivelPrecio[],
  topeSimple = 10000
): SaleOption[] | undefined {
  const parsed = parseOpcionesVenta(raw);
  if (!parsed) return undefined;
  return parsed.map(o => {
    if (o.tipo !== 'botella') return o;
    if (o.en_venta === false) {
      return {
        ...o,
        precio: 0,
        comision: 0,
        precio_sin_anfitriona: 0,
        acompanamiento: { unidades: 0 }
      };
    }
    return o.vender_con_anfitriona === false
      ? {
          ...o,
          precio: 0,
          comision: 0
        }
      : {
          ...o,
          ...resolverBotella({ precio: o.precio, comision: o.comision }, niveles, topeSimple)
        };
  });
}

export const mapPresentacion = (fila: object, topeSimple = 10000): PresentacionRow => {
  const row = fila as PresentacionRow;
  const niveles: NivelPrecio[] = [
    { precio: Number(row.precio_venta ?? 0), comision: Number(row.comision ?? 0) },
    { precio: Number(row.producto_precio ?? 0), comision: Number(row.producto_comision ?? 0) }
  ];
  // Cadena de visualización para botella: opción del traspaso → presentación → producto.
  const opciones = completarOpciones(row.opciones_venta, niveles, topeSimple) ?? [
    resolverBotella({ precio: 0, comision: 0 }, niveles, topeSimple)
  ];
  return {
    opciones_venta: opciones,
    id: row.id,
    producto_id: row.producto_id,
    activa: row.activa !== false,
    nombre: row.nombre,
    codigo_barras: row.codigo_barras ?? null,
    precio_compra: Number(row.precio_compra ?? 0),
    precio_venta: Number(row.precio_venta ?? 0),
    comision: Number(row.comision ?? 0),
    foto: row.foto ?? null,
    stock: Number(row.stock ?? 0),
    stock_minimo: row.stock_minimo ?? null,
    stock_maximo: row.stock_maximo ?? null,
    stock_bar: row.stock_bar !== undefined ? Number(row.stock_bar) : undefined,
    // Las columnas date llegan como `Date`: se normalizan a `YYYY-MM-DD`.
    fecha_elaboracion: formatFechaISO(row.fecha_elaboracion),
    duracion_meses:
      row.duracion_meses === null || row.duracion_meses === undefined
        ? null
        : Number(row.duracion_meses),
    fecha_vencimiento: formatFechaISO(row.fecha_vencimiento),
    ml_botella:
      row.ml_botella === null || row.ml_botella === undefined ? null : Number(row.ml_botella),
    ml_shot: row.ml_shot === null || row.ml_shot === undefined ? null : Number(row.ml_shot),
    ml_shot_anfitriona:
      row.ml_shot_anfitriona === null || row.ml_shot_anfitriona === undefined
        ? null
        : Number(row.ml_shot_anfitriona),
    ml_abierta: row.ml_abierta === undefined ? undefined : Number(row.ml_abierta ?? 0),
    ml_servidos: row.ml_servidos === undefined ? undefined : Number(row.ml_servidos ?? 0),
    max_anfitrionas:
      row.max_anfitrionas === null || row.max_anfitrionas === undefined
        ? null
        : Number(row.max_anfitrionas),
    producto_precio: Number(row.producto_precio ?? 0),
    producto_comision: Number(row.producto_comision ?? 0),
    producto_estado: row.producto_estado !== undefined ? Number(row.producto_estado) : undefined
  };
};

export const mapUnidad = (fila: object): UnidadRow => {
  const row = fila as UnidadRow;
  return {
    fecha_crea: row.fecha_crea ?? null,
    fecha_impresion: row.fecha_impresion ?? null,
    ubicacion: row.ubicacion ?? null,
    fecha_vencimiento: formatFechaISO(row.fecha_vencimiento),
    fecha_devolucion: row.fecha_devolucion ?? null,
    devuelto_por: row.devuelto_por ?? null,
    compra_id: row.compra_id ?? null,
    compra_folio: row.compra_folio ?? null,
    id: row.id,
    producto_id: row.producto_id,
    presentacion_id: row.presentacion_id ?? null,
    codigo: row.codigo,
    codigo_barras: row.codigo_barras ?? null,
    estado: row.estado
  };
};

export const mapearEnvase = (fila: object): DevolucionEnvaseUnidad => {
  const row = fila as DevolucionEnvaseUnidad;
  return {
    id: row.id,
    codigo: row.codigo,
    codigo_barras: row.codigo_barras ?? null,
    estado: row.estado,
    abierta_por_shots: row.abierta_por_shots === true,
    ml_merma: Number(row.ml_merma ?? 0),
    fecha_devolucion: row.fecha_devolucion ?? null,
    fecha_confirmacion: row.fecha_confirmacion ?? null,
    producto_nombre: row.producto_nombre ?? null,
    presentacion_nombre: row.presentacion_nombre ?? null,
    compra_folio: row.compra_folio ?? null
  };
};

/** `timestamp` llega como Date de pg; se muestra como fecha+hora local legible. */
export const fechaDevolucionLegible = (valor: string | Date): string => {
  const fecha = valor instanceof Date ? valor : new Date(String(valor));
  if (Number.isNaN(fecha.getTime())) return String(valor).slice(0, 16);
  return `${fecha.toLocaleDateString('es-CL')} ${fecha.toLocaleTimeString('es-CL', {
    hour: '2-digit',
    minute: '2-digit'
  })}`;
};

/** Prefijo GS1 reservado para códigos internos de tienda. */
export const EAN_PREFIJO_INTERNO = '29';

/** Dígito verificador EAN-13 para los primeros 12 dígitos. */
export function ean13CheckDigit(digitos12: string): number {
  let suma = 0;
  for (let i = 0; i < 12; i++) {
    const d = Number(digitos12[i]);
    suma += i % 2 === 0 ? d : d * 3;
  }
  return (10 - (suma % 10)) % 10;
}

/** Genera un EAN-13 interno válido y distinto por unidad. */
export function generarEan13Interno(): string {
  let base = EAN_PREFIJO_INTERNO;
  for (let i = 0; i < 10; i++) base += String(randomInt(0, 10));
  return base + String(ean13CheckDigit(base));
}

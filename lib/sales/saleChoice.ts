// Qué formas de venta ofrece una presentación del bar y qué precio y comisión lleva cada
// una. Lo comparten el modal de productos (venta por categoría) y el buscador rápido: antes
// cada uno resolvía la regla por su cuenta, y el buscador se quedaba solo con la botella.
import type { SaleOption, SaleType } from '@/types/sale-options';
import { parseSavedOptions } from '@/components/bar/transfer/transferOptions';
import { preciosCortoAnfitriona, esCortoAnfitriona } from './hostessShortPrices';
import type { ProductoDeVenta } from './productConfiguration';

/** Forma de venta elegida: botella entera o shot, a precio de cliente o de anfitriona. */
export type SaleChoice =
  SaleType | 'botella_sin_anfitriona' | 'shot_anfitriona' | `shot_anfitriona:${number}`;

export const esBotella = (value: string) =>
  value === 'botella' || value === 'botella_sin_anfitriona';

export interface OpcionVentaProducto {
  value: SaleChoice;
  /** Nombre sin precio: 'Botella', 'Shot' (o 'Shot cliente') y 'Shot anfitriona'. */
  nombre: string;
  precio: number;
  comision: number;
  esShot: boolean;
}

export interface VentaProductoResuelta {
  opciones: OpcionVentaProducto[];
  /** La presentación tiene precio de shot: se puede vender por ml. */
  tieneShot: boolean;
  /** Hay precio de anfitriona: quien vende elige a quién le cobra el shot. */
  tieneShotAnfitriona: boolean;
  /** Elección normalizada contra lo que el producto realmente ofrece. */
  tipoVenta: SaleChoice;
  esShot: boolean;
  precio: number;
  comision: number;
  /** Precio y comisión de la botella entera (la regla de anfitriona mira este precio). */
  precioBotella: number;
  comisionBotella: number;
  /** Tope de unidades: el shot sale de la botella abierta, así que no gasta botellas. */
  maxCantidad: number;
}

/**
 * Resuelve las opciones de venta de una presentación. `eleccion` es lo que eligió quien
 * vende; si el producto no ofrece esa forma (sin precio de anfitriona, sin shot), cae a la
 * más parecida en vez de romper.
 */
export function resolverVentaProducto(
  producto: ProductoDeVenta,
  eleccion?: SaleChoice
): VentaProductoResuelta {
  // `opciones_venta` puede venir como array o como el JSON que guarda
  // Configuraciones; sin parsear, el selector desaparecería del todo.
  const opcionesVenta: SaleOption[] = parseSavedOptions(producto?.opciones_venta) ?? [];
  const opcionShot = opcionesVenta.find(opcion => opcion.tipo === 'shot');
  const opcionBotella = opcionesVenta.find(opcion => opcion.tipo === 'botella');

  const precioBotella = Number(opcionBotella?.precio ?? producto?.precio ?? producto?.price ?? 0);
  const comisionBotella = Number(
    opcionBotella?.comision ?? producto?.comision ?? producto?.commission ?? 0
  );
  const precioShotCliente = Number(opcionShot?.precio ?? 0);
  const preciosAnfitriona = preciosCortoAnfitriona(opcionShot);
  const tieneShotCliente = Boolean(opcionShot && precioShotCliente > 0);
  const tieneShotAnfitriona = preciosAnfitriona.length > 0;
  const tieneShot = tieneShotCliente || tieneShotAnfitriona;
  const botellaHabilitada =
    opcionBotella?.en_venta !== false &&
    (opcionBotella?.en_venta === true || opcionBotella?.vender_con_anfitriona !== false) &&
    precioBotella > 0;

  const opciones: OpcionVentaProducto[] = [
    ...(botellaHabilitada && (opcionBotella || !tieneShot)
      ? [
          {
            value: 'botella' as SaleChoice,
            nombre:
              opcionBotella?.acompanamiento && opcionBotella.acompanamiento.unidades > 0
                ? `Botella · ${opcionBotella.acompanamiento.unidades} ${opcionBotella.acompanamiento.tipo ? (opcionBotella.acompanamiento.tipo === 'gaseosa' ? 'gaseosas' : 'sodas') : 'bebidas'}`
                : 'Botella',
            precio: precioBotella,
            comision: comisionBotella,
            esShot: false
          }
        ]
      : []),
    ...(opcionBotella?.en_venta !== false && Number(opcionBotella?.precio_sin_anfitriona) > 0
      ? [
          {
            value: 'botella_sin_anfitriona' as SaleChoice,
            nombre: 'Botella sin anfitriona',
            precio: Number(opcionBotella!.precio_sin_anfitriona),
            comision: 0,
            esShot: false
          }
        ]
      : []),
    ...(tieneShotCliente
      ? [
          {
            value: 'shot' as SaleChoice,
            nombre: tieneShotAnfitriona ? 'Corto cliente' : 'Corto',
            precio: precioShotCliente,
            comision: 0,
            esShot: true
          }
        ]
      : []),
    ...(tieneShotAnfitriona
      ? [
          ...preciosAnfitriona.map((row, index) => ({
            value: (index === 0 ? 'shot_anfitriona' : `shot_anfitriona:${index}`) as SaleChoice,
            nombre:
              preciosAnfitriona.length > 1
                ? `Corto anfitriona · $${row.precio.toLocaleString('es-CL')}`
                : 'Corto anfitriona',
            precio: row.precio,
            comision: row.comision,
            esShot: true
          }))
        ]
      : [])
  ];

  const tipoVenta: SaleChoice =
    eleccion &&
    (esCortoAnfitriona(eleccion) || eleccion === 'botella_sin_anfitriona') &&
    opciones.some(option => option.value === eleccion)
      ? eleccion
      : (eleccion === 'shot' || (eleccion && esCortoAnfitriona(eleccion))) && tieneShotCliente
        ? 'shot'
        : (opciones[0]?.value ?? 'botella');

  const elegida = opciones.find(opcion => opcion.value === tipoVenta) ?? opciones[0] ?? null;
  const maxCantidad = elegida?.esShot ? 99 : Number(producto?.stock_bar ?? 0);

  return {
    opciones,
    tieneShot,
    tieneShotAnfitriona,
    tipoVenta,
    esShot: elegida?.esShot ?? false,
    precio: elegida?.precio ?? 0,
    comision: elegida?.comision ?? 0,
    precioBotella,
    comisionBotella,
    maxCantidad
  };
}

/**
 * Sin unidades selladas solo queda la botella abierta: la presentación sigue a
 * la venta únicamente por cortos. La elección de botella se descarta aunque
 * esté configurada.
 */
export function resolverVentaEnBar(
  producto: ProductoDeVenta,
  eleccion?: SaleChoice
): VentaProductoResuelta {
  const stockBar = producto?.stock_bar;
  if (stockBar == null || Number(stockBar) > 0) return resolverVentaProducto(producto, eleccion);
  const soloCortos = (parseSavedOptions(producto?.opciones_venta) ?? []).filter(
    opcion => opcion.tipo === 'shot'
  );
  return resolverVentaProducto({ ...producto, opciones_venta: soloCortos }, eleccion);
}

/** Presentación listable en bar: con unidades selladas o con ml abiertos y corto configurado. */
export function puedeVenderseEnBar(producto: ProductoDeVenta): boolean {
  const stockBar = producto?.stock_bar;
  if (stockBar == null || Number(stockBar) > 0) return true;
  if (Number(producto?.ml_abierta ?? 0) <= 0) return false;
  return resolverVentaEnBar(producto).tieneShot;
}

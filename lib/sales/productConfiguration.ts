import { parseSavedOptions } from '@/components/bar/transfer/transferOptions';

/**
 * Datos mínimos de una presentación que consumen los helpers de venta. Es
 * estructural y todas las props son opcionales porque llegan catálogos de bar,
 * ventas guardadas y presentaciones con formas distintas.
 */
export interface ProductoDeVenta {
  shot_anfitriona?: boolean | null;
  tipo_venta?: string | null;
  opciones_venta?: unknown;
  precio?: number | string | null;
  price?: number | string | null;
  comision?: number | string | null;
  commission?: number | string | null;
  unidades_acompanamiento?: number | string | null;
  stock_bar?: number | string | null;
  ml_abierta?: number | string | null;
}

export function hostessMixerMl(product: ProductoDeVenta): number {
  return product.shot_anfitriona
    ? Number(
        (parseSavedOptions(product.opciones_venta) ?? []).find(option => option.tipo === 'shot')
          ?.ml_acompanamiento_anfitriona ?? 0
      )
    : 0;
}

export function clienteShortSinAcompanamiento(product: ProductoDeVenta): boolean {
  if (product.shot_anfitriona || product.tipo_venta !== 'shot') return false;
  const shot = (parseSavedOptions(product.opciones_venta) ?? []).find(
    option => option.tipo === 'shot'
  );
  return shot?.acompanamiento_cliente === false;
}
export function shortMixerConsumption(
  product: ProductoDeVenta
): { unidades: number } | { ml_por_corto: number } {
  const ml = hostessMixerMl(product);
  return product.shot_anfitriona ? { ml_por_corto: ml } : { unidades: 1 };
}
export function requiresShortMixer(product: ProductoDeVenta): boolean {
  return (
    product.tipo_venta === 'shot' &&
    !clienteShortSinAcompanamiento(product) &&
    (!product.shot_anfitriona || hostessMixerMl(product) > 0)
  );
}
export function bottleMixerUnits(product: ProductoDeVenta): number {
  const bottle = (parseSavedOptions(product.opciones_venta) ?? []).find(
    option => option.tipo === 'botella'
  );
  return Number(
    bottle ? (bottle.acompanamiento?.unidades ?? 0) : (product.unidades_acompanamiento ?? 0)
  );
}

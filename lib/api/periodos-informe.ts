import type { ReportService } from '@/modules/reportes';

/**
 * Los informes reciben un período cerrado y la query llega como string libre.
 * Estos guards son la frontera: normalizan sin `as any` y dejan que el tipo del
 * servicio marque el valor por omisión de cada pantalla.
 */
type PeriodoDeVentas = Parameters<typeof ReportService.getCashRegisterReport>[0];
type PeriodoDeComisiones = Parameters<typeof ReportService.getCommissionsReport>[0];

export function periodoDeVentas(valor: string | null): PeriodoDeVentas {
  switch (valor) {
    case 'yesterday':
    case 'week':
    case 'month':
    case 'custom':
      return valor;
    default:
      return 'today';
  }
}

export function periodoDeComisiones(valor: string | null): PeriodoDeComisiones {
  switch (valor) {
    case 'current_month':
    case 'last_month':
    case 'current_year':
    case 'last_year':
    case 'custom':
      return valor;
    default:
      return 'current_month';
  }
}

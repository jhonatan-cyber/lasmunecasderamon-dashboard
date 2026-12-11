import { totalCaja, efectivoNetoCaja, type CajaEfectivo } from '@/lib/business/cajaEfectivo';
import { buildShiftForecast } from './forecast';
import {
  buildAnomalies,
  buildFinancialSummary,
  buildRankings,
  buildTrend,
  type RankingRow
} from '@/modules/reportes/dashboard/calculos';

export type PendingDashboardItem = {
  id: string;
  code: string;
  title: string;
  subtitle: string;
  amount: number;
  createdAt: string;
  href: string;
  kind: 'order' | 'service_request';
};

type CajaStatsResultInput = {
  cajaId: string | null | undefined;
  cajaRow: Record<string, unknown> | null;
  cajaStats: {
    total_ventas?: unknown;
    cantidad_ventas?: unknown;
    total_servicios?: unknown;
    cantidad_servicios?: unknown;
    /** Totales por medio de pago del agregado de ventas (nombre del composite). */
    total_ventas_efectivo?: unknown;
    total_ventas_tarjeta?: unknown;
    total_ventas_transferencia?: unknown;
    /** Totales por medio de pago (nombre del resumen de caja). */
    total_efectivo?: unknown;
    total_tarjeta?: unknown;
    total_transferencia?: unknown;
  };
  /** Retiros de la caja, ya descontados de `cajas.efectivo`. */
  retiros?: number;
};

/** Convierte la fila cruda de `cajas` en lo que espera el calculo canonico del cajon. */
function comoCajaEfectivo(cajaRow: Record<string, unknown> | null): CajaEfectivo {
  const numero = (valor: unknown): number => parseFloat(String(valor ?? 0)) || 0;
  return {
    monto_apertura: numero(cajaRow?.monto_apertura),
    efectivo: numero(cajaRow?.efectivo),
    tarjeta: numero(cajaRow?.tarjeta),
    transferencia: numero(cajaRow?.transferencia),
    devolucion: numero(cajaRow?.devolucion),
    saldo_clientes_descontado: numero(cajaRow?.saldo_clientes_descontado)
  };
}

/**
 * Efectivo real del cajon: apertura mas el movimiento del turno.
 *
 * `cajas.efectivo` ya viene neto de retiros, anticipos y devoluciones, asi que no
 * se resta nada otra vez; solo quedan los saldos prepago pendientes. Es la misma
 * funcion que usa el modulo de caja, para que el panel y la app digan el mismo
 * numero.
 */
export function efectivoEnCaja(cajaRow: Record<string, unknown> | null): number {
  return efectivoNetoCaja(comoCajaEfectivo(cajaRow));
}

export function buildDashboardInsights({
  salesToday,
  salesYesterday,
  servicesToday,
  servicesYesterday,
  movementToday,
  movementYesterday,
  salesWeek,
  salesWeekPrevious,
  operationsWeek,
  operationsWeekPrevious,
  occupiedRooms,
  freeRooms,
  totalRooms,
  occupancyRate,
  servicesActive,
  expiringServices,
  pendingOrders,
  pendingServiceRequests,
  totalLoggedUsers,
  totalTeamMembers,
  teamCoverageRate,
  openCashRegisters,
  rankingRows,
  openingAmount,
  sales,
  services,
  tips,
  advances,
  returns,
  withdrawals,
  todaySalesSameTime,
  yesterdaySalesSameTime,
  elapsedMinutesToday
}: {
  salesToday: number;
  salesYesterday: number;
  servicesToday: number;
  servicesYesterday: number;
  movementToday: number;
  movementYesterday: number;
  salesWeek: number;
  salesWeekPrevious: number;
  operationsWeek: number;
  operationsWeekPrevious: number;
  occupiedRooms: number;
  freeRooms: number;
  totalRooms: number;
  occupancyRate: number;
  servicesActive: number;
  expiringServices: number;
  pendingOrders: number;
  pendingServiceRequests: number;
  totalLoggedUsers: number;
  totalTeamMembers: number;
  teamCoverageRate: number;
  openCashRegisters: number;
  rankingRows: RankingRow[];
  openingAmount: number;
  sales: number;
  services: number;
  tips: number;
  advances: number;
  returns: number;
  withdrawals: number;
  todaySalesSameTime: number;
  yesterdaySalesSameTime: number;
  elapsedMinutesToday: number;
}) {
  return {
    comparisons: {
      salesToday: buildTrend(salesToday, salesYesterday),
      servicesToday: buildTrend(servicesToday, servicesYesterday),
      movementToday: buildTrend(movementToday, movementYesterday),
      salesWeek: buildTrend(salesWeek, salesWeekPrevious),
      operationsWeek: buildTrend(operationsWeek, operationsWeekPrevious)
    },
    localStatus: {
      rooms: { occupied: occupiedRooms, free: freeRooms, total: totalRooms, occupancyRate },
      services: { active: servicesActive, expiringSoon: expiringServices },
      orders: { open: pendingOrders, serviceRequests: pendingServiceRequests },
      team: { active: totalLoggedUsers, total: totalTeamMembers, coverageRate: teamCoverageRate },
      cash: { openRegisters: openCashRegisters }
    },
    rankings: buildRankings(rankingRows),
    financialSummary: buildFinancialSummary({
      openingAmount,
      sales,
      services,
      tips,
      advances,
      returns,
      withdrawals
    }),
    forecast: {
      ...buildShiftForecast(),
      anomalies: buildAnomalies({
        todaySalesSameTime,
        yesterdaySalesSameTime,
        pendingOrders,
        expiringServices
      })
    }
  };
}

/** Fila cruda de pedido o solicitud de servicio que arma un pendiente. */
type PendingItemRow = {
  id?: unknown;
  id_solicitud?: unknown;
  codigo?: string | null;
  cliente_nombre?: string | null;
  mesero_nick?: string | null;
  mesero_nombre?: string | null;
  habitacion_nombre?: string | null;
  total?: number | string | null;
  fecha_crea?: string | null;
  fecha_solicitud?: string | null;
};

export function buildPendingDashboardItem(
  item: PendingItemRow,
  kind: 'order' | 'service_request'
): PendingDashboardItem {
  if (kind === 'order') {
    return {
      id: String(item.id),
      code: String(item.codigo || item.id),
      title: String(item.cliente_nombre || 'Sin cliente registrado'),
      subtitle: String(item.mesero_nick || item.mesero_nombre || 'Sin garzón asignado'),
      amount: Number(item.total || 0),
      createdAt: item.fecha_crea ?? '',
      href: '/orders',
      kind
    };
  }

  return {
    id: String(item.id_solicitud),
    code: String(item.codigo || item.id_solicitud),
    title: String(item.habitacion_nombre || 'Sin habitación'),
    subtitle: String(item.cliente_nombre || 'Sin cliente registrado'),
    amount: Number(item.total || 0),
    createdAt: item.fecha_solicitud ?? '',
    href: '/orders',
    kind
  };
}

export function buildCajaStatsResult({
  cajaId,
  cajaRow,
  cajaStats,
  retiros = 0
}: CajaStatsResultInput) {
  const numero = (valor: unknown): number => parseFloat(String(valor ?? 0)) || 0;
  // Los totales por medio de pago salen del agregado de ventas, que es la misma
  // fuente que usa el resumen de caja: no incluyen el monto de apertura.
  const primerValor = (...valores: unknown[]): number => {
    for (const valor of valores) {
      if (valor !== undefined && valor !== null) return numero(valor);
    }
    return 0;
  };

  return {
    caja_id: cajaId,
    monto_apertura: numero(cajaRow?.monto_apertura),
    // Plata fisica en el cajon (apertura + movimiento del turno, menos saldos prepago).
    efectivo_en_caja: efectivoEnCaja(cajaRow),
    // Cobrado por medio de pago: sin el monto de apertura.
    total_efectivo: primerValor(cajaStats.total_ventas_efectivo, cajaStats.total_efectivo),
    total_tarjeta: primerValor(cajaStats.total_ventas_tarjeta, cajaStats.total_tarjeta),
    total_transferencia: primerValor(
      cajaStats.total_ventas_transferencia,
      cajaStats.total_transferencia
    ),
    monto_retiros: retiros,
    total_anticipo: parseFloat(String(cajaRow?.anticipo || '0')),
    total_devolucion: parseFloat(String(cajaRow?.devolucion || '0')),
    total_comision: parseFloat(String(cajaRow?.comision || '0')),
    total_propina: parseFloat(String(cajaRow?.propina || '0')),
    total_iva: parseFloat(String(cajaRow?.iva || '0')),
    total_ventas: parseFloat(String(cajaStats.total_ventas || '0')),
    cantidad_ventas: parseInt(String(cajaStats.cantidad_ventas || '0')),
    total_servicios: parseFloat(String(cajaStats.total_servicios || '0')),
    cantidad_servicios: parseInt(String(cajaStats.cantidad_servicios || '0')),
    balance_total: totalCaja(comoCajaEfectivo(cajaRow)),
    tiempo_abierta_horas: cajaRow?.horas_abierta || 0,
    tiempo_abierta_minutos: cajaRow?.minutos_abierta || 0,
    fecha_apertura_raw: (cajaRow?.fecha_apertura as string | Date | null) || null,
    usuario_id_apertura: (cajaRow?.usuario_id_apertura as string | null) || null
  };
}

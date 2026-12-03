import { totalCaja } from '@/lib/business/cajaEfectivo';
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
  };
};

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

export function buildCajaStatsResult({ cajaId, cajaRow, cajaStats }: CajaStatsResultInput) {
  return {
    caja_id: cajaId,
    monto_apertura: parseFloat(String(cajaRow?.monto_apertura || '0')),
    efectivo_en_caja:
      parseFloat(String(cajaRow?.monto_apertura || '0')) +
      parseFloat(String(cajaRow?.efectivo || '0')),
    total_efectivo:
      parseFloat(String(cajaRow?.monto_apertura || '0')) +
      parseFloat(String(cajaRow?.efectivo || '0')),
    total_tarjeta: parseFloat(String(cajaRow?.tarjeta || '0')),
    total_transferencia: parseFloat(String(cajaRow?.transferencia || '0')),
    total_anticipo: parseFloat(String(cajaRow?.anticipo || '0')),
    total_devolucion: parseFloat(String(cajaRow?.devolucion || '0')),
    total_comision: parseFloat(String(cajaRow?.comision || '0')),
    total_propina: parseFloat(String(cajaRow?.propina || '0')),
    total_iva: parseFloat(String(cajaRow?.iva || '0')),
    total_ventas: parseFloat(String(cajaStats.total_ventas || '0')),
    cantidad_ventas: parseInt(String(cajaStats.cantidad_ventas || '0')),
    total_servicios: parseFloat(String(cajaStats.total_servicios || '0')),
    cantidad_servicios: parseInt(String(cajaStats.cantidad_servicios || '0')),
    balance_total: totalCaja(cajaRow),
    tiempo_abierta_horas: cajaRow?.horas_abierta || 0,
    tiempo_abierta_minutos: cajaRow?.minutos_abierta || 0,
    fecha_apertura_raw: (cajaRow?.fecha_apertura as string | Date | null) || null,
    usuario_id_apertura: (cajaRow?.usuario_id_apertura as string | null) || null
  };
}

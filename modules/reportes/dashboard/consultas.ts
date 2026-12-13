import { query } from '@/lib/database/db';
import { buildShiftForecast } from './forecast';
import { type StatsGeneralType } from '@/lib/business/schemas';
import {
  getNowInBusinessTimezone,
  getYesterdayInBusinessTimezone
} from '@/lib/business/timezoneService';
import { NotFoundError, DatabaseError } from '@/lib/errors/errors';
import { logger } from '@/lib/utils/logger';
import { TimerService } from '@/modules/operacion';
import { ServiceRequestService } from '@/modules/operacion';
import { RoomService } from '@/modules/operacion';
import { OrderService } from '@/modules/operacion';
import {
  buildDashboardInsights,
  buildCajaStatsResult,
  efectivoEnCaja
} from '@/modules/reportes/dashboard/infraestructura';
import type {
  CountRow,
  ComparisonRow,
  RankingRow,
  ActivityRow,
  HabitacionStatsRow,
  CajaRow,
  CajaStatsRow,
  GeneralCajaRow,
  TotalRow,
  RoleRow,
  UserRoleRow,
  SalesByMonthRow,
  SalesByWeekRow
} from '@/lib/database/rows';

type UserDashboardCountRow = { total: number };
type UserDashboardAttendanceRow = UserDashboardCountRow & { weeks: number };
type UserDashboardPendingRow = UserDashboardCountRow & {
  pending_count: number;
  pending_amount: number;
};
type UserDashboardCommissionRow = UserDashboardCountRow & {
  pending_count: number;
  sales_amount: number;
  services_amount: number;
};

/**
 * Estadísticas de caja que consumen `/caja/stats` y la app: o bien hay una caja
 * abierta (con su resumen del turno), o solo los conteos de cajas.
 */
export interface CajaGeneralStats {
  cajasAbiertas: number;
  cajasCerradas: number;
  totalCajas: number;
  cajaActiva: {
    id: string;
    montoApertura: number;
    efectivo: number;
    tarjeta: number;
    transferencia: number;
    anticipos: number;
    devoluciones: number;
    balanceCalculado: number;
    balanceTotal: number;
    retiros: number;
    horasAbierta: number;
    minutosAbierta: number;
  } | null;
  caja_id?: string;
  balance_total?: number;
  total_ventas?: number;
  cantidad_ventas?: number;
  promedio_venta?: number;
  total_servicios?: number;
  cantidad_servicios?: number;
  total_efectivo?: number;
  total_tarjeta?: number;
  total_transferencia?: number;
  total_propina?: number;
  total_comision?: number;
  total_iva?: number;
  monto_apertura?: number;
  efectivo_en_caja?: number;
  tiempo_abierta_horas?: number;
  tiempo_abierta_minutos?: number;
  fecha_apertura_raw?: string | Date | null;
  usuario_id_apertura?: string | null;
  retiros?: number;
}

/**
 * SQL de la comparativa (hoy contra ayer, semana actual contra la previa).
 *
 * Son dos agregados condicionales, no diez sub-consultas: una sola lectura de
 * `ventas` y una sola de `servicios`, con la ventana acotada por fecha en la
 * clausula WHERE para que el rango pueda usar indice.
 *
 * Los limites se calculan una vez en la CTE `rangos`. La semana previa es la
 * que termina el mismo dia en que arranca la actual, asi que los rangos de
 * semana se anclan en `ahora` y no en `ayer`: anclarlos en `ayer` desplaza
 * esa ventana una semana cuando el dia actual es lunes.
 */
export const COMPARISON_SQL = `WITH parametros AS (
  SELECT CAST(? AS timestamp) AS ahora, CAST(? AS timestamp) AS ayer
), rangos AS (
  SELECT
    p.ahora::date AS hoy,
    p.ayer::date AS dia_ayer,
    date_trunc('week', p.ahora::date) AS inicio_semana,
    date_trunc('week', p.ahora::date) - make_interval(days => CAST(7 AS integer)) AS inicio_semana_previa,
    date_trunc('week', p.ahora::date) + make_interval(days => CAST(7 AS integer)) AS fin_semana,
    p.ahora::date + (p.ahora::time - time '00:00') AS corte_hoy,
    p.ayer::date + (p.ahora::time - time '00:00') AS corte_ayer
  FROM parametros p
), agg_ventas AS (
  SELECT
    COALESCE(SUM(v.total - COALESCE(v.cargo_tarjeta, 0)) FILTER (
      WHERE v.fecha_crea >= r.hoy AND v.fecha_crea < r.hoy + make_interval(days => CAST(1 AS integer))
    ), 0) AS sales_today,
    COALESCE(SUM(v.total - COALESCE(v.cargo_tarjeta, 0)) FILTER (
      WHERE v.fecha_crea >= r.dia_ayer AND v.fecha_crea < r.dia_ayer + make_interval(days => CAST(1 AS integer))
    ), 0) AS sales_yesterday,
    COUNT(*) FILTER (
      WHERE v.fecha_crea >= r.inicio_semana AND v.fecha_crea < r.fin_semana
    ) AS sales_count_week,
    COUNT(*) FILTER (
      WHERE v.fecha_crea >= r.inicio_semana_previa AND v.fecha_crea < r.inicio_semana
    ) AS sales_count_previous_week,
    COALESCE(SUM(v.total - COALESCE(v.cargo_tarjeta, 0)) FILTER (
      WHERE v.fecha_crea >= r.inicio_semana AND v.fecha_crea < r.fin_semana
    ), 0) AS sales_total_week,
    COALESCE(SUM(v.total - COALESCE(v.cargo_tarjeta, 0)) FILTER (
      WHERE v.fecha_crea >= r.inicio_semana_previa AND v.fecha_crea < r.inicio_semana
    ), 0) AS sales_total_previous_week,
    COALESCE(SUM(v.total - COALESCE(v.cargo_tarjeta, 0)) FILTER (
      WHERE v.fecha_crea >= r.hoy AND v.fecha_crea <= r.corte_hoy
    ), 0) AS sales_same_time_today,
    COALESCE(SUM(v.total - COALESCE(v.cargo_tarjeta, 0)) FILTER (
      WHERE v.fecha_crea >= r.dia_ayer AND v.fecha_crea <= r.corte_ayer
    ), 0) AS sales_same_time_yesterday
  FROM ventas v
  CROSS JOIN rangos r
  WHERE v.estado IN (1, 2)
    AND v.fecha_crea >= r.inicio_semana_previa
    AND v.fecha_crea < r.fin_semana
), agg_servicios AS (
  SELECT
    COALESCE(SUM(s.total) FILTER (
      WHERE s.fecha_crea >= r.hoy AND s.fecha_crea < r.hoy + make_interval(days => CAST(1 AS integer))
    ), 0) AS services_today,
    COALESCE(SUM(s.total) FILTER (
      WHERE s.fecha_crea >= r.dia_ayer AND s.fecha_crea < r.dia_ayer + make_interval(days => CAST(1 AS integer))
    ), 0) AS services_yesterday
  FROM servicios s
  CROSS JOIN rangos r
  WHERE s.estado = 1
    AND s.fecha_crea >= r.dia_ayer
    AND s.fecha_crea < r.hoy + make_interval(days => CAST(1 AS integer))
)
SELECT
  v.sales_today,
  v.sales_yesterday,
  sv.services_today,
  sv.services_yesterday,
  v.sales_count_week,
  v.sales_count_previous_week,
  v.sales_total_week,
  v.sales_total_previous_week,
  v.sales_same_time_today,
  v.sales_same_time_yesterday
FROM agg_ventas v
CROSS JOIN agg_servicios sv`;

/**
 * Rol de cada marcador de COMPARISON_SQL, en el orden en que aparecen.
 *
 * Ahora son dos: `ahora` e `ayer`. Declarar el rol hace explicito que
 * parametro alimenta cada mitad de la comparativa.
 */
export const COMPARISON_PARAM_ROLES = ['comparacion_ahora', 'comparacion_ayer'] as const;

export type ComparisonParamRole = (typeof COMPARISON_PARAM_ROLES)[number];

/**
 * Resumen de asistencias del panel de un usuario: cuantas marcas tiene y en
 * cuantas semanas distintas hay marcas de dia laboral.
 *
 * El conteo de semanas se recorre semana por semana con un rango de fechas en
 * la clausula WHERE, para que cada semana se resuelva con el indice de
 * `(usuario_id, fecha)`. Antes se contaba sobre el numero de semana ISO
 * expresado como texto, que no se puede indexar.
 */
export const SQL_ASISTENCIAS_RESUMEN = `WITH semanas AS (
  SELECT generate_series(
    date_trunc('week', MIN(a.fecha)),
    date_trunc('week', MAX(a.fecha)),
    interval '1 week'
  ) AS inicio
  FROM asistencias a
  WHERE a.usuario_id = ? AND a.estado = 1 AND a.fecha_pago IS NULL
)
SELECT
  (SELECT COUNT(*) FROM asistencias a
    WHERE a.usuario_id = ? AND a.estado = 1 AND a.fecha_pago IS NULL) AS total,
  COUNT(*) FILTER (WHERE EXISTS (
    SELECT 1 FROM asistencias a
    WHERE a.usuario_id = ? AND a.estado = 1 AND a.fecha_pago IS NULL
      AND a.fecha >= s.inicio AND a.fecha < s.inicio + interval '1 week'
      AND (EXTRACT(DOW FROM a.fecha)::integer + 1) IN (3,4,5,6,7,1)
  )) AS weeks
FROM semanas s`;

/**
 * Parametros de la comparativa, en el orden del SQL.
 *
 * La hora del dia de la comparacion a la misma hora se toma de `ahora` en los
 * dos lados: lo que se compara es el movimiento de hoy hasta esta hora contra
 * el de ayer hasta la misma hora.
 */
export function buildComparisonParams(now: string, yesterday: string): string[] {
  return [now, yesterday];
}

export class StatsQueries {
  /**
   * Pronostico del turno: compared la caja abierta con la duracion media de las
   * ultimas cajas cerradas.
   *
   * La CTE de ingresos se limita a las cajas que entran en la comparacion (la
   * activa y las del historico) y se agrega por caja: antes recorria ventas y
   * servicios enteros y se materializaba dos veces.
   */
  static async getShiftForecast() {
    const rows = await query<Record<string, unknown>[]>(
      `WITH active AS (
        SELECT id_caja, fecha_apertura FROM cajas WHERE estado = 1
        ORDER BY fecha_apertura DESC LIMIT 1
      ), history AS (
        SELECT id_caja, fecha_apertura, fecha_cierre,
          EXTRACT(EPOCH FROM (fecha_cierre - fecha_apertura)) / 60 AS duration
        FROM cajas WHERE fecha_cierre > fecha_apertura AND estado <> 1
          AND fecha_cierre - fecha_apertura <= INTERVAL '24 hours'
        ORDER BY fecha_cierre DESC LIMIT 14
      ), revenue AS (
        SELECT caja_id, SUM(amount) AS amount
        FROM (
          SELECT caja_id, total - COALESCE(cargo_tarjeta, 0) AS amount
          FROM ventas
          WHERE estado IN (1, 2)
            AND caja_id IN (SELECT id_caja FROM active UNION SELECT id_caja FROM history)
          UNION ALL
          SELECT caja_id, total AS amount
          FROM servicios
          WHERE estado IN (1, 2)
            AND caja_id IN (SELECT id_caja FROM active UNION SELECT id_caja FROM history)
        ) ingresos
        GROUP BY caja_id
      )
      SELECT a.id_caja AS caja_id,
        EXTRACT(EPOCH FROM (CAST(? AS timestamp) - a.fecha_apertura)) / 60 AS elapsed_minutes,
        (SELECT AVG(duration) FROM history) AS expected_minutes,
        (SELECT COUNT(*) FROM history) AS history_count,
        COALESCE((SELECT SUM(amount) FROM revenue WHERE caja_id = a.id_caja), 0) AS current_revenue,
        COALESCE((SELECT SUM(amount) FROM revenue WHERE caja_id =
          (SELECT id_caja FROM history ORDER BY fecha_cierre DESC LIMIT 1)), 0) AS previous_revenue
      FROM active a`,
      [getNowInBusinessTimezone()]
    );
    return buildShiftForecast(rows[0]);
  }
  static async getDashboardAlerts(options?: {
    timers?: Array<{ tipoTransaccion: string; remainingTime?: number | string }>;
    rooms?: Awaited<ReturnType<typeof RoomService.getAll>>;
  }) {
    try {
      const { timers: preloadedTimers, rooms: preloadedRooms } = options || {};

      const [cashRegisterRows, pendingOrdersRows, rooms, pendingServiceRequests, timers] =
        await Promise.all([
          query<Record<string, unknown>[]>(
            `
          SELECT COUNT(*) as total
          FROM cajas
          WHERE estado = 1
        `
          ),
          query<Record<string, unknown>[]>(
            `
          SELECT COUNT(*) as total
          FROM pedidos
          WHERE estado = 1
        `
          ),
          preloadedRooms ? Promise.resolve(preloadedRooms) : RoomService.getAll(),
          ServiceRequestService.getPendingCount(),
          preloadedTimers ? Promise.resolve(preloadedTimers) : TimerService.getActive()
        ]);

      const activeCaja = Number(cashRegisterRows[0]?.total || 0);
      const pendingOrders = Number(pendingOrdersRows[0]?.total || 0);
      const occupiedRooms = rooms.filter(room => Number(room.status) === 2).length;
      const freeRooms = rooms.filter(room => Number(room.status) === 1).length;
      const totalRooms = rooms.length;
      const activeServices = timers.filter(timer => timer.tipoTransaccion !== 'pedido').length;
      const expiringServices = timers.filter(timer => {
        const remaining = Number(timer.remainingTime || 0);
        return remaining > 0 && remaining <= 15 * 60;
      }).length;

      return {
        alerts: {
          activeCaja: activeCaja > 0,
          pendingOrders: pendingOrders > 0,
          occupiedRooms: occupiedRooms > 0,
          pendingServiceRequests: pendingServiceRequests > 0,
          expiringServices: expiringServices > 0
        },
        summary: {
          occupiedRooms,
          freeRooms,
          totalRooms,
          activeServices,
          expiringServices,
          pendingOrders,
          pendingServiceRequests,
          // Misma definición que getDashboardComposite: todas las cajas con estado = 1.
          openRegisters: activeCaja
        }
      };
    } catch (err) {
      logger.error('[StatsQueries] Error en getDashboardAlerts:', { err });
      throw new DatabaseError('Error al obtener alertas del dashboard', err);
    }
  }

  static async getDashboardPendingItems() {
    try {
      const [orders, serviceRequests] = await Promise.all([
        this.getPendingOrders(5),
        ServiceRequestService.getPendingServiceRequests(5)
      ]);

      return {
        orders,
        serviceRequests
      };
    } catch (err) {
      logger.error('[StatsQueries] Error en getDashboardPendingItems:', { err });
      throw new DatabaseError('Error al obtener elementos pendientes del dashboard', err);
    }
  }

  /**
   * Helper: query comparativa (hoy vs ayer, esta semana vs anterior).
   * Reutilizado por getDashboardInsights y getDashboardComposite.
   */
  private static async runComparisonQuery(now: string, yesterday: string) {
    try {
      return await query<Record<string, unknown>[]>(
        COMPARISON_SQL,
        buildComparisonParams(now, yesterday)
      );
    } catch (err) {
      logger.error('[StatsQueries] Error en runComparisonQuery:', { err });
      throw new DatabaseError('Error al ejecutar query comparativa', err);
    }
  }

  /**
   * Helper: query de ranking (productos, habitaciones, staff).
   * Reutilizado por getDashboardInsights y getDashboardComposite.
   */
  private static async runRankingQuery(now: string, yesterday: string): Promise<RankingRow[]> {
    try {
      return await query<RankingRow[]>(
        `SELECT ranking_type, item_name, primary_value, secondary_value FROM (
          SELECT 'product' AS ranking_type, p.nombre AS item_name, SUM(dv.cantidad) AS primary_value, SUM(dv.sub_total) AS secondary_value
          FROM detalle_ventas dv
          INNER JOIN ventas v ON v.id_venta = dv.venta_id
          INNER JOIN productos p ON p.id_producto = dv.producto_id
          WHERE v.estado IN (1, 2) AND v.fecha_crea >= DATE(?) AND v.fecha_crea < (CAST(DATE(?) AS timestamp) + make_interval(days => CAST(1 AS integer)))
          GROUP BY p.id_producto, p.nombre
          UNION ALL
          SELECT 'room' AS ranking_type, room_activity.item_name, room_activity.operations_count AS primary_value, room_activity.total_generated AS secondary_value
          FROM (
            SELECT h.nombre AS item_name, COUNT(*) AS operations_count, SUM(activity.total) AS total_generated
            FROM (
              SELECT habitacion_id, total FROM servicios WHERE estado IN (1, 2) AND fecha_crea >= DATE(?) AND fecha_crea < (CAST(DATE(?) AS timestamp) + make_interval(days => CAST(1 AS integer)))
              UNION ALL
              SELECT habitacion_id, total FROM ventas WHERE estado IN (1, 2) AND fecha_crea >= DATE(?) AND fecha_crea < (CAST(DATE(?) AS timestamp) + make_interval(days => CAST(1 AS integer)))
            ) activity
            INNER JOIN habitaciones h ON h.id_habitacion = activity.habitacion_id
            GROUP BY h.id_habitacion, h.nombre
          ) room_activity
          UNION ALL
          SELECT 'staff' AS ranking_type, staff_activity.item_name, staff_activity.operations_count AS primary_value, staff_activity.total_generated AS secondary_value
          FROM (
            SELECT (CAST(u.nombre AS text) || CAST(' ' AS text) || CAST(u.apellido AS text)) AS item_name, COUNT(*) AS operations_count, SUM(staff_source.total) AS total_generated
            FROM (
              SELECT DISTINCT ds.usuario_id, s.id_servicio AS operation_id, s.total FROM detalle_servicios ds INNER JOIN servicios s ON s.id_servicio = ds.servicio_id WHERE s.estado IN (1, 2) AND s.fecha_crea >= DATE(?) AND s.fecha_crea < (CAST(DATE(?) AS timestamp) + make_interval(days => CAST(1 AS integer)))
              UNION ALL
              SELECT DISTINCT vu.usuario_id, v.id_venta AS operation_id, v.total - COALESCE(v.cargo_tarjeta, 0) AS total FROM ventas_usuarios vu INNER JOIN ventas v ON v.id_venta = vu.venta_id WHERE v.estado IN (1, 2) AND v.fecha_crea >= DATE(?) AND v.fecha_crea < (CAST(DATE(?) AS timestamp) + make_interval(days => CAST(1 AS integer)))
            ) staff_source
            INNER JOIN usuarios u ON u.id_usuario = staff_source.usuario_id
            GROUP BY u.id_usuario, u.nombre, u.apellido
          ) staff_activity
        ) rankings WHERE secondary_value > 0 OR primary_value > 0 ORDER BY ranking_type ASC, secondary_value DESC, primary_value DESC        `,
        [now, now, now, now, now, now, now, now, now, now]
      );
    } catch (err) {
      logger.error('[StatsQueries] Error en runRankingQuery:', { err });
      throw new DatabaseError('Error al ejecutar query de ranking', err);
    }
  }

  static async getDashboardInsights() {
    try {
      const now = getNowInBusinessTimezone();
      // Ayer por calendario: restar 24 horas no siempre da el dia anterior.
      const yesterday = getYesterdayInBusinessTimezone();
      const hoursElapsed = Number(now.slice(11, 13) || 0);
      const minutesElapsed = Number(now.slice(14, 16) || 0);
      const elapsedMinutesToday = Math.max(1, hoursElapsed * 60 + minutesElapsed);

      // OPTIMIZACIÓN: Las alerts ya incluyen activeServices y expiringServices del TimerService.
      // No necesitamos llamar a TimerService.getActive() 3 veces — alerts.summary basta.
      // getLoggedUsers() se mantiene porque alerts no lo incluye.
      const [comparisonsRows, rankingRows, alerts, totalLoggedUsers] = await Promise.all([
        this.runComparisonQuery(now, yesterday),
        this.runRankingQuery(now, yesterday),
        this.getDashboardAlerts(),
        this.getLoggedUsers().then(
          users =>
            users.anfitrionas.logueadas +
            users.garzones.logueadas +
            users.cajeros.logueadas +
            users.barman.logueadas
        )
      ]);

      const comparisonBase = comparisonsRows[0] || {};
      const movementToday =
        Number(comparisonBase.sales_today || 0) + Number(comparisonBase.services_today || 0);
      const movementYesterday =
        Number(comparisonBase.sales_yesterday || 0) +
        Number(comparisonBase.services_yesterday || 0);
      const occupancyRate =
        alerts.summary.totalRooms > 0
          ? Math.round((alerts.summary.occupiedRooms / alerts.summary.totalRooms) * 100)
          : 0;
      const yesterdaySalesSameTime = Number(comparisonBase.sales_same_time_yesterday || 0);
      const todaySalesSameTime = Number(comparisonBase.sales_same_time_today || 0);

      // Usar valores ya calculados por getDashboardAlerts en vez de re-consultar TimerRepository
      const servicesActive = alerts.summary.activeServices;
      const expiringServices = alerts.summary.expiringServices;

      const insights = buildDashboardInsights({
        salesToday: Number(comparisonBase.sales_today || 0),
        salesYesterday: Number(comparisonBase.sales_yesterday || 0),
        servicesToday: Number(comparisonBase.services_today || 0),
        servicesYesterday: Number(comparisonBase.services_yesterday || 0),
        movementToday,
        movementYesterday,
        salesWeek: Number(comparisonBase.sales_total_week || 0),
        salesWeekPrevious: Number(comparisonBase.sales_total_previous_week || 0),
        operationsWeek: Number(comparisonBase.sales_count_week || 0),
        operationsWeekPrevious: Number(comparisonBase.sales_count_previous_week || 0),
        occupiedRooms: alerts.summary.occupiedRooms,
        freeRooms: alerts.summary.freeRooms,
        totalRooms: alerts.summary.totalRooms,
        occupancyRate,
        servicesActive,
        expiringServices,
        pendingOrders: alerts.summary.pendingOrders,
        pendingServiceRequests: alerts.summary.pendingServiceRequests,
        totalLoggedUsers,
        totalTeamMembers: 0,
        teamCoverageRate: 0,
        // Alerts ya cuenta las cajas con estado = 1: misma cifra que el composite.
        openCashRegisters: alerts.summary.openRegisters,
        rankingRows,
        openingAmount: 0,
        sales: 0,
        services: 0,
        tips: 0,
        advances: 0,
        returns: 0,
        withdrawals: 0,
        todaySalesSameTime,
        yesterdaySalesSameTime,
        elapsedMinutesToday
      });
      const shiftForecast = await this.getShiftForecast();
      insights.forecast = {
        ...insights.forecast,
        ...shiftForecast,
        anomalies: [...shiftForecast.anomalies, ...insights.forecast.anomalies]
      };
      return insights;
    } catch (err) {
      logger.error('[StatsQueries] Error en getDashboardInsights:', { err });
      if (err instanceof NotFoundError) throw err;
      throw new DatabaseError('Error al obtener insights del dashboard', err);
    }
  }

  static async getRecentActivity(limit: number = 8) {
    try {
      const activities = await query<Record<string, unknown>[]>(
        `
      SELECT type, id, codigo, amount, date, user_id, estado FROM (
        SELECT 'venta' as type, id_venta as id, codigo, total as amount, fecha_crea as date, created_by as user_id, estado
        FROM ventas
        UNION ALL
        SELECT 'servicio' as type, id_servicio as id, codigo, total as amount, fecha_crea as date, created_by as user_id, estado
        FROM servicios
        UNION ALL
        SELECT 'anticipo' as type, id_anticipo as id, NULL as codigo, monto as amount, fecha_crea as date, usuario_id as user_id, estado
        FROM anticipos
        UNION ALL
        SELECT 'hora_extra' as type, id_hora_extra as id, NULL as codigo, total as amount, fecha_crea as date, usuario_id as user_id, estado
        FROM horas_extras
      ) act
      ORDER BY date DESC
      LIMIT ?
    `,
        [limit]
      );

      if (activities.length === 0) return [];

      const userIds = [...new Set(activities.map(a => a.user_id).filter(Boolean))];
      let usersMap: Record<string, Record<string, unknown>> = {};

      if (userIds.length > 0) {
        const placeholders = userIds.map(() => '?').join(',');
        const users = await query<
          {
            id_usuario: string;
            nick: string | null;
            nombre: string;
            apellido: string;
            foto: string | null;
          }[]
        >(
          `SELECT id_usuario, nick, nombre, apellido, foto FROM usuarios WHERE id_usuario IN (${placeholders})`,
          userIds
        );
        users.forEach(u => {
          usersMap[String(u.id_usuario)] = u;
        });
      }

      return activities.map(act => {
        const u = usersMap[String(act.user_id)] || {};
        return {
          type: act.type,
          id: String(act.id),
          code: act.codigo || String(act.id),
          amount: Number(act.amount || 0),
          date: act.date,
          estado: Number(act.estado),
          user: {
            id: String(act.user_id),
            nick: u.nick || 'sistema',
            name: u.nombre || 'Sistema',
            avatar: u.foto || null
          }
        };
      });
    } catch (err) {
      logger.error('[StatsQueries] Error en getRecentActivity:', { err });
      throw new DatabaseError('Error al obtener actividad reciente', err);
    }
  }

  static async getHabitacionesStats(cajaId: string) {
    try {
      return await query<Record<string, unknown>[]>(
        `
      SELECT
        COALESCE(SUM(s.precio_servicio), 0) as monto_servicio,
        COALESCE(SUM(s.precio_habitacion), 0) as monto_habitacion,
        COALESCE(SUM(s.iva), 0) as monto_iva,
        COALESCE(SUM(h.comision_anfitriona), 0) as comisiones_habitacion,
        COALESCE(SUM(s.precio_servicio + s.precio_habitacion + s.iva), 0) as total_generado
      FROM servicios s
      INNER JOIN habitaciones h ON h.id_habitacion = s.habitacion_id
      WHERE s.caja_id = ? AND s.estado IN (1, 2)
    `,
        [cajaId]
      );
    } catch (err) {
      logger.error('[StatsQueries] Error en getHabitacionesStats:', { cajaId, err });
      throw new DatabaseError(
        `Error al obtener estadísticas de habitaciones para caja ${cajaId}`,
        err
      );
    }
  }

  static async getCajaGeneralStats(): Promise<CajaGeneralStats> {
    try {
      const now = getNowInBusinessTimezone();

      const cajaRows = await query<Record<string, unknown>[]>(
        `SELECT id_caja, fecha_apertura, usuario_id_apertura, monto_apertura, efectivo,
              tarjeta, transferencia, comision, anticipo, devolucion, iva, propina,
              TRUNC(EXTRACT(EPOCH FROM (CAST(? AS timestamp) - CAST(fecha_apertura AS timestamp))) / 3600) as horas_abierta,
              TRUNC(EXTRACT(EPOCH FROM (CAST(? AS timestamp) - CAST(fecha_apertura AS timestamp))) / 60) % 60 as minutos_abierta
       FROM cajas WHERE estado = 1 ORDER BY fecha_apertura DESC LIMIT 1`,
        [now, now]
      );

      if (cajaRows.length === 0) {
        const generalData = await query<Record<string, unknown>[]>(
          `
        SELECT
          COUNT(CASE WHEN estado = 1 THEN 1 END) as cajas_abiertas,
          COUNT(CASE WHEN estado = 0 THEN 1 END) as cajas_cerradas,
          COUNT(*) as total_cajas
        FROM cajas
      `
        );
        const row = generalData[0] || {};
        return {
          cajasAbiertas: Number(row.cajas_abiertas || 0),
          cajasCerradas: Number(row.cajas_cerradas || 0),
          totalCajas: Number(row.total_cajas || 0),
          cajaActiva: null
        };
      }

      const cajaRow = cajaRows[0];
      const cajaId = cajaRow.id_caja;

      const [cajaStatsRows, withdrawalsRows, serviciosRows] = await Promise.all([
        query<Record<string, unknown>[]>(
          `SELECT
          COALESCE(SUM(v.total), 0) as total_ventas,
          COALESCE(COUNT(*), 0) as cantidad_ventas,
          COALESCE(AVG(total), 0) as promedio_venta,
          COALESCE(SUM(CASE WHEN metodo_pago = 'efectivo' THEN total ELSE 0 END), 0) as total_efectivo,
          COALESCE(SUM(CASE WHEN metodo_pago = 'tarjeta' THEN total ELSE 0 END), 0) as total_tarjeta,
          COALESCE(SUM(CASE WHEN metodo_pago = 'transferencia' THEN total ELSE 0 END), 0) as total_transferencia,
          COALESCE(SUM(v.propina), 0) as total_propina
        FROM ventas v
        WHERE v.caja_id = ? AND v.estado IN (1, 2)`,
          [cajaId]
        ),
        query<Record<string, unknown>[]>(
          `SELECT COALESCE(SUM(monto), 0) AS total FROM retiros_caja WHERE caja_id = ?`,
          [cajaId]
        ),
        query<Record<string, unknown>[]>(
          `SELECT COALESCE(COUNT(*), 0) as cantidad_servicios,
                COALESCE(SUM(total), 0) as total_servicios
         FROM servicios WHERE caja_id = ? AND estado = 1`,
          [cajaId]
        )
      ]);

      const cajaStats = cajaStatsRows[0] || {};
      const serviciosStats = serviciosRows[0] || {};
      const totalWithdrawals = Number(withdrawalsRows[0]?.total || 0);

      const balanceRow = await query<Record<string, unknown>[]>(
        `SELECT
        COALESCE(SUM(monto_apertura + efectivo + tarjeta + transferencia), 0) as balance_total
       FROM cajas WHERE id_caja = ?`,
        [cajaId]
      );

      const balanceTotal = Number(balanceRow[0]?.balance_total || 0);

      const cajaActiva = {
        id: String(cajaId),
        montoApertura: Number(cajaRow.monto_apertura || 0),
        efectivo: Number(cajaRow.efectivo || 0),
        tarjeta: Number(cajaRow.tarjeta || 0),
        transferencia: Number(cajaRow.transferencia || 0),
        anticipos: Number(cajaRow.anticipo || 0),
        devoluciones: Number(cajaRow.devolucion || 0),
        balanceCalculado: balanceTotal,
        balanceTotal: balanceTotal,
        retiros: totalWithdrawals,
        horasAbierta: Number(cajaRow.horas_abierta || 0),
        minutosAbierta: Number(cajaRow.minutos_abierta || 0)
      };

      // /caja/stats y la app móvil (hasOpenCaja).
      // Antes el query devolvía solo `cajaActiva` anidado y los endpoints
      // leían campos inexistentes (caja_id, fecha_apertura_raw...), por lo que
      // hasOpenCaja era SIEMPRE false aunque hubiera caja abierta.
      return {
        cajasAbiertas: 1,
        cajasCerradas: 0,
        totalCajas: 1,
        cajaActiva,
        caja_id: String(cajaId),
        balance_total: balanceTotal,
        total_ventas: Number(cajaStats.total_ventas || 0),
        cantidad_ventas: Number(cajaStats.cantidad_ventas || 0),
        promedio_venta: Number(cajaStats.promedio_venta || 0),
        total_servicios: Number(serviciosStats.total_servicios || 0),
        cantidad_servicios: Number(serviciosStats.cantidad_servicios || 0),
        total_efectivo: Number(cajaStats.total_efectivo || 0),
        total_tarjeta: Number(cajaStats.total_tarjeta || 0),
        total_transferencia: Number(cajaStats.total_transferencia || 0),
        total_propina: Number(cajaStats.total_propina || 0),
        total_comision: Number(cajaRow.comision || 0),
        total_iva: Number(cajaRow.iva || 0),
        monto_apertura: Number(cajaRow.monto_apertura || 0),
        // Misma definicion que el panel: apertura mas el movimiento del turno.
        efectivo_en_caja: efectivoEnCaja(cajaRow),
        tiempo_abierta_horas: Number(cajaRow.horas_abierta || 0),
        tiempo_abierta_minutos: Number(cajaRow.minutos_abierta || 0),
        fecha_apertura_raw: (cajaRow.fecha_apertura as string | Date | null) || null,
        usuario_id_apertura: (cajaRow.usuario_id_apertura as string | null) || null,
        retiros: totalWithdrawals
      };
    } catch (err) {
      logger.error('[StatsQueries] Error en getCajaGeneralStats:', { err });
      if (err instanceof NotFoundError) throw err;
      throw new DatabaseError('Error al obtener estadísticas generales de caja', err);
    }
  }

  static async getLoggedUsers() {
    try {
      const roles = await query<{ id_rol: string; nombre: string }[]>(
        `SELECT id_rol, nombre FROM roles`
      );
      const users = await query<
        {
          id_usuario: string;
          nick: string | null;
          estado: number | string;
          rol_id: string;
          logueado_en_local: number | string;
        }[]
      >(
        `SELECT u.id_usuario, u.nick, u.estado, u.rol_id, r.nombre as rol_nombre,
         CASE WHEN EXISTS (
           SELECT 1 FROM logins l
           WHERE l.usuario_id = u.id_usuario AND l.estado = 1 AND l.en_local = 1
         ) THEN 1 ELSE 0 END AS logueado_en_local
       FROM usuarios u
       INNER JOIN roles r ON r.id_rol = u.rol_id`
      );

      const filterByRole = (...roleNames: string[]) => {
        const roleIds = roles
          .filter(role => roleNames.includes(role.nombre.toLowerCase()))
          .map(role => role.id_rol);
        const roleUsers = users.filter(u => roleIds.includes(u.rol_id));
        const loggedUsers = roleUsers.filter(
          u => Number(u.estado) === 1 && Number(u.logueado_en_local) === 1
        );
        return {
          total: roleUsers.length,
          logueadas: loggedUsers.length,
          porcentaje: roleUsers.length
            ? Math.round((loggedUsers.length / roleUsers.length) * 100)
            : 0,
          usuarios: loggedUsers.map(u => ({ id_usuario: u.id_usuario, nick: u.nick }))
        };
      };

      return {
        anfitrionas: filterByRole('anfitriona'),
        garzones: filterByRole('garzon'),
        cajeros: filterByRole('cajero'),
        barman: filterByRole('barman')
      };
    } catch (err) {
      logger.error('[StatsQueries] Error en getLoggedUsers:', { err });
      throw new DatabaseError('Error al obtener usuarios logueados', err);
    }
  }

  /**
   * Ventas agregadas por mes de la ventana de doce meses.
   *
   * La ventana se acota por fecha: antes se agrupaba todo el historico y
   * despues se descartaba con el OFFSET, asi que el costo crecia con la
   * antiguedad de los datos. La ventana es la misma que usa la ruta para
   * rotular el ano, de modo que el desplazamiento por anos sigue significando
   * "los doce meses anteriores".
   *
   * El LIMIT 12 no cambia el resultado (la ventana son doce meses, asi que
   * nunca hay mas de doce grupos) pero evita que el plan ordena todas las
   * filas de la ventana antes de agregar: sin el, Postgres agrupaba por
   * ordenacion y el costo crecia con el volumen del mes.
   */
  static async getSalesByMonth(offset: number = 0) {
    try {
      const now = getNowInBusinessTimezone();
      return await query<
        { mes: string; cantidad_ventas: number | string; total_ventas: number | string }[]
      >(
        `
      WITH parametros AS (
        SELECT CAST(? AS timestamp) AS ahora, CAST(? AS integer) AS meses_atras
      ), ventana AS (
        SELECT
          date_trunc('month', p.ahora) - make_interval(months => p.meses_atras * 12 + 11) AS desde,
          date_trunc('month', p.ahora) - make_interval(months => p.meses_atras * 12) + make_interval(months => 1) AS hasta
        FROM parametros p
      )
      SELECT
        TO_CHAR(v.fecha_crea, 'YYYY-MM') as mes,
        COUNT(*) as cantidad_ventas,
        SUM(v.total) as total_ventas
      FROM ventas v
      CROSS JOIN ventana w
      WHERE v.estado IN (1, 2)
        AND v.fecha_crea >= w.desde
        AND v.fecha_crea < w.hasta
      GROUP BY TO_CHAR(v.fecha_crea, 'YYYY-MM')
      ORDER BY mes DESC
      LIMIT 12
    `,
        [now, offset]
      );
    } catch (err) {
      logger.error('[StatsQueries] Error en getSalesByMonth:', { offset, err });
      throw new DatabaseError('Error al obtener ventas por mes', err);
    }
  }

  static async getSalesByWeek(offset: number = 0) {
    try {
      // Cada dia se resuelve con un LATERAL que filtra por rango sobre la
      // columna de fecha, no con una conversion a dia: asi la consulta usa el
      // indice (estado, fecha_crea) en vez de un recorrido secuencial con una
      // condicion de join.
      const queryStr = `
      WITH dias AS (
        SELECT (CAST(DATE(?) AS timestamp) - make_interval(days => CAST((t.n + ? * 7) AS integer))) as d
        FROM generate_series(0, 6) AS t(n)
      )
      SELECT
        TO_CHAR(dias.d, 'YYYY-IW') as semana,
        TO_CHAR(dias.d, 'FMDay') as dia_semana,
        dias.d as fecha_inicio,
        (EXTRACT(ISODOW FROM dias.d)::integer - 1) as orden,
        COALESCE(agg.total, 0) as total,
        COALESCE(agg.cantidad, 0) as cantidad
      FROM dias
      LEFT JOIN LATERAL (
        SELECT
          COALESCE(SUM(v.total), 0) as total,
          COUNT(v.id_venta) as cantidad
        FROM ventas v
        WHERE v.estado IN (1, 2)
          AND v.fecha_crea >= dias.d
          AND v.fecha_crea < dias.d + make_interval(days => CAST(1 AS integer))
      ) agg ON true
      ORDER BY fecha_inicio ASC
    `;
      const now = getNowInBusinessTimezone();
      return await query<
        {
          semana: string;
          dia_semana: string;
          fecha_inicio: string;
          orden: number;
          total: number | string;
          cantidad: number | string;
        }[]
      >(queryStr, [now, offset]);
    } catch (err) {
      logger.error('[StatsQueries] Error en getSalesByWeek:', { offset, err });
      throw new DatabaseError('Error al obtener ventas por semana', err);
    }
  }

  static async getPendingOrders(limit: number) {
    try {
      const orders = await OrderService.getPending(limit);
      return orders
        .filter(order => Number(order.estado) === 1)
        .slice(0, limit)
        .map(order => ({
          id: String(order.id),
          code: order.codigo || String(order.id),
          title: order.cliente_nombre || 'Sin cliente registrado',
          subtitle: order.mesero_nick || order.mesero_nombre || 'Sin garzón asignado',
          amount: Number(order.total || 0),
          createdAt: order.fecha_crea,
          href: '/orders',
          kind: 'order' as const
        }));
    } catch (err) {
      logger.error('[StatsQueries] Error en getPendingOrders:', { limit, err });
      throw new DatabaseError('Error al obtener pedidos pendientes', err);
    }
  }

  static async getDashboardComposite() {
    try {
      const now = getNowInBusinessTimezone();
      // Ayer por calendario: restar 24 horas no siempre da el dia anterior.
      const yesterday = getYesterdayInBusinessTimezone();
      const hoursElapsed = Number(now.slice(11, 13) || 0);
      const minutesElapsed = Number(now.slice(14, 16) || 0);
      const elapsedMinutesToday = Math.max(1, hoursElapsed * 60 + minutesElapsed);

      const cajaRows = await query<Record<string, unknown>[]>(
        `SELECT id_caja, fecha_apertura, usuario_id_apertura, monto_apertura, efectivo,
              tarjeta, transferencia, comision, anticipo, devolucion, iva, propina,
              TRUNC(EXTRACT(EPOCH FROM (CAST(? AS timestamp) - CAST(fecha_apertura AS timestamp))) / 3600) as horas_abierta,
              TRUNC(EXTRACT(EPOCH FROM (CAST(? AS timestamp) - CAST(fecha_apertura AS timestamp))) / 60) % 60 as minutos_abierta
       FROM cajas WHERE estado = 1 ORDER BY fecha_apertura DESC`,
        [now, now]
      );
      // Sin LIMIT: la primera fila (la más reciente) manda los montos, y la cantidad
      // total es la misma que reporta getDashboardAlerts.
      const cajaRow: Record<string, unknown> | null = cajaRows[0] || null;
      const cajaId = (cajaRow?.id_caja as string | null | undefined) ?? null;

      const [
        cajaStatsRows,
        comparisonsRows,
        rankingRows,
        loggedUsers,
        timers,
        rooms,
        pendingServiceRequestsCount,
        pendingOrdersResult,
        withdrawalsRows,
        recentActivity,
        shiftForecast,
        pendingOrderItems,
        pendingServiceItems
      ] = await Promise.all([
        cajaId
          ? query<Record<string, unknown>[]>(
              `SELECT
              COALESCE(SUM(v.total), 0) as total_ventas, COUNT(v.id_venta) as cantidad_ventas,
              COALESCE(AVG(v.total), 0) as promedio_venta,
              COALESCE(SUM(CASE WHEN v.metodo_pago = 'efectivo' THEN v.total ELSE 0 END), 0) as total_ventas_efectivo,
              COALESCE(SUM(CASE WHEN v.metodo_pago = 'tarjeta' THEN v.total ELSE 0 END), 0) as total_ventas_tarjeta,
              COALESCE(SUM(CASE WHEN v.metodo_pago = 'transferencia' THEN v.total ELSE 0 END), 0) as total_ventas_transferencia,
              (SELECT COALESCE(SUM(total), 0) FROM servicios WHERE caja_id = ? AND estado = 1) as total_servicios,
              (SELECT COUNT(*) FROM servicios WHERE caja_id = ? AND estado = 1) as cantidad_servicios,
              (SELECT COALESCE(AVG(total), 0) FROM servicios WHERE caja_id = ? AND estado = 1) as promedio_servicio
            FROM ventas v
            WHERE v.caja_id = ? AND v.estado IN (1, 2)`,
              [cajaId, cajaId, cajaId, cajaId]
            )
          : Promise.resolve([
              {
                total_ventas: 0,
                cantidad_ventas: 0,
                promedio_venta: 0,
                total_ventas_efectivo: 0,
                total_ventas_tarjeta: 0,
                total_ventas_transferencia: 0,
                total_servicios: 0,
                cantidad_servicios: 0,
                promedio_servicio: 0
              }
            ]),

        this.runComparisonQuery(now, yesterday),

        this.runRankingQuery(now, yesterday),

        this.getLoggedUsers(),

        TimerService.getActive(),

        RoomService.getAll(),

        ServiceRequestService.getPendingCount(),

        query<Record<string, unknown>[]>(`SELECT COUNT(*) as total FROM pedidos WHERE estado = 1`),

        cajaId
          ? query<Record<string, unknown>[]>(
              `SELECT COALESCE(SUM(monto), 0) AS total FROM retiros_caja WHERE caja_id = ?`,
              [cajaId]
            )
          : Promise.resolve([{ total: 0 }]),

        // Ninguno depende de cajaId: se lanzan junto al lote principal en vez de en serie.
        this.getRecentActivity(8),

        this.getShiftForecast(),

        this.getPendingOrders(5),

        ServiceRequestService.getPendingServiceRequests(5)
      ]);

      const cajaStats = cajaStatsRows[0] || {};
      const occupiedRooms = rooms.filter(room => Number(room.status) === 2).length;
      const freeRooms = rooms.filter(room => Number(room.status) === 1).length;
      const totalRooms = rooms.length;
      const expiringServices = timers.filter(timer => {
        const remaining = Number(timer.remainingTime || 0);
        return remaining > 0 && remaining <= 15 * 60;
      }).length;

      const openCashRegisters = cajaRows.length;
      const pendingOrders = Number(pendingOrdersResult[0]?.total || 0);

      const comparisonBase = comparisonsRows[0] || {};
      const totalLoggedUsers =
        loggedUsers.anfitrionas.logueadas +
        loggedUsers.garzones.logueadas +
        loggedUsers.cajeros.logueadas +
        loggedUsers.barman.logueadas;
      const totalTeamMembers =
        loggedUsers.anfitrionas.total +
        loggedUsers.garzones.total +
        loggedUsers.cajeros.total +
        loggedUsers.barman.total;
      const servicesActive = timers.filter(timer => timer.tipoTransaccion !== 'pedido').length;
      const movementToday =
        Number(comparisonBase.sales_today || 0) + Number(comparisonBase.services_today || 0);
      const movementYesterday =
        Number(comparisonBase.sales_yesterday || 0) +
        Number(comparisonBase.services_yesterday || 0);
      const totalWithdrawals = Number(withdrawalsRows[0]?.total || 0);
      const occupancyRate = totalRooms > 0 ? Math.round((occupiedRooms / totalRooms) * 100) : 0;
      const teamCoverageRate =
        totalTeamMembers > 0 ? Math.round((totalLoggedUsers / totalTeamMembers) * 100) : 0;
      const yesterdaySalesSameTime = Number(comparisonBase.sales_same_time_yesterday || 0);
      const todaySalesSameTime = Number(comparisonBase.sales_same_time_today || 0);

      const insights = buildDashboardInsights({
        salesToday: Number(comparisonBase.sales_today || 0),
        salesYesterday: Number(comparisonBase.sales_yesterday || 0),
        servicesToday: Number(comparisonBase.services_today || 0),
        servicesYesterday: Number(comparisonBase.services_yesterday || 0),
        movementToday,
        movementYesterday,
        salesWeek: Number(comparisonBase.sales_total_week || 0),
        salesWeekPrevious: Number(comparisonBase.sales_total_previous_week || 0),
        operationsWeek: Number(comparisonBase.sales_count_week || 0),
        operationsWeekPrevious: Number(comparisonBase.sales_count_previous_week || 0),
        occupiedRooms,
        freeRooms,
        totalRooms,
        occupancyRate,
        servicesActive,
        expiringServices,
        pendingOrders,
        pendingServiceRequests: pendingServiceRequestsCount,
        totalLoggedUsers,
        totalTeamMembers,
        teamCoverageRate,
        openCashRegisters,
        rankingRows,
        openingAmount: Number(cajaRow?.monto_apertura || 0),
        sales: Number(cajaStats.total_ventas || 0),
        services: Number(cajaStats.total_servicios || 0),
        tips: Number(cajaRow?.propina || 0),
        advances: Number(cajaRow?.anticipo || 0),
        returns: Number(cajaRow?.devolucion || 0),
        withdrawals: totalWithdrawals,
        todaySalesSameTime,
        yesterdaySalesSameTime,
        elapsedMinutesToday
      });

      insights.localStatus.orders.open = pendingOrders;

      const cajaStatsResult = buildCajaStatsResult({
        cajaId,
        cajaRow,
        cajaStats,
        retiros: Number(withdrawalsRows[0]?.total || 0)
      });

      insights.forecast = {
        ...insights.forecast,
        ...shiftForecast,
        anomalies: [...shiftForecast.anomalies, ...insights.forecast.anomalies]
      };
      return {
        insights,
        cajaStats: cajaStatsResult,
        loggedUsers,
        timers,
        rooms,
        recentActivity,
        pendingServiceRequestsCount,
        pendingItems: {
          orders: pendingOrderItems,
          serviceRequests: pendingServiceItems,
          summary: {
            totalPendingOrders: pendingOrders,
            totalPendingServiceRequests: pendingServiceRequestsCount,
            totalVisibleItems: pendingOrderItems.length + pendingServiceItems.length
          }
        }
      };
    } catch (err) {
      logger.error('[StatsQueries] Error en getDashboardComposite:', { err });
      if (err instanceof NotFoundError) throw err;
      throw new DatabaseError('Error al obtener composite del dashboard', err);
    }
  }

  static async getUserDashboardSummary(userId: string, role: string) {
    try {
      const roleLower = role.toLowerCase();

      const userRes = await query<
        { sueldo: number | null; aporte: number | null; descuento: number | null }[]
      >('SELECT sueldo, aporte, descuento FROM usuarios WHERE id_usuario = ?', [userId]);
      if (userRes.length === 0) throw new NotFoundError('Usuario', userId);
      const userBase = userRes[0];

      const [
        asistenciaSummaryRows,
        anticiposSummaryRows,
        propinasSummaryRows,
        horasExtrasSummaryRows,
        pedidosSummaryRows,
        serviciosSummaryRows,
        comisionesSummaryRows
      ] = await Promise.all([
        query(SQL_ASISTENCIAS_RESUMEN, [userId, userId, userId]) as Promise<
          UserDashboardAttendanceRow[]
        >,
        query(
          `SELECT COUNT(*) AS total,
            COUNT(*) FILTER (WHERE estado = 1) AS pending_count,
            COALESCE(SUM(monto) FILTER (WHERE estado = 1), 0) AS pending_amount
          FROM anticipos
          WHERE usuario_id = ?`,
          [userId]
        ) as Promise<UserDashboardPendingRow[]>,
        query(
          `SELECT COUNT(*) AS total,
            COUNT(*) FILTER (WHERE DP.estado = 1) AS pending_count,
            COALESCE(SUM(DP.monto) FILTER (WHERE DP.estado = 1), 0) AS pending_amount
          FROM propinas P
          INNER JOIN detalle_propinas DP ON DP.propina_id = P.id_propina
          WHERE DP.usuario_id = ?`,
          [userId]
        ) as Promise<UserDashboardPendingRow[]>,
        query(
          `SELECT COUNT(*) AS total,
            COUNT(*) FILTER (WHERE estado = 1) AS pending_count,
            COALESCE(SUM(total) FILTER (WHERE estado = 1), 0) AS pending_amount
          FROM horas_extras
          WHERE usuario_id = ?`,
          [userId]
        ) as Promise<UserDashboardPendingRow[]>,
        roleLower === 'garzon'
          ? (query('SELECT COUNT(*) AS total FROM pedidos WHERE mesero_id = ?', [
              userId
            ]) as Promise<UserDashboardCountRow[]>)
          : (query(
              'SELECT COUNT(*) AS total FROM pedidos P INNER JOIN pedidos_usuarios PU ON P.id_pedido = PU.pedido_id WHERE PU.usuario_id = ?',
              [userId]
            ) as Promise<UserDashboardCountRow[]>),
        query(
          'SELECT COUNT(*) AS total FROM servicios S INNER JOIN detalle_servicios DS ON S.id_servicio = DS.servicio_id WHERE DS.usuario_id = ?',
          [userId]
        ) as Promise<UserDashboardCountRow[]>,
        query(
          `SELECT COUNT(*) AS total,
            COUNT(*) FILTER (WHERE DC.estado = 1 AND C.estado = 1) AS pending_count,
            COALESCE(SUM(DC.comision) FILTER (
              WHERE DC.estado = 1 AND C.estado = 1 AND C.venta_id IS NOT NULL
            ), 0) AS sales_amount,
            COALESCE(SUM(DC.comision) FILTER (
              WHERE DC.estado = 1 AND C.estado = 1 AND C.servicio_id IS NOT NULL
            ), 0) AS services_amount
           FROM detalle_comisiones DC
           INNER JOIN comisiones C ON C.id_comision = DC.comision_id
           WHERE DC.usuario_id = ?`,
          [userId]
        ) as Promise<UserDashboardCommissionRow[]>
      ]);

      const asistenciaSummary = asistenciaSummaryRows[0];
      const anticiposSummary = anticiposSummaryRows[0];
      const propinasSummary = propinasSummaryRows[0];
      const horasExtrasSummary = horasExtrasSummaryRows[0];
      const pedidosSummary = pedidosSummaryRows[0];
      const serviciosSummary = serviciosSummaryRows[0];
      const comisionesSummary = comisionesSummaryRows[0];

      const totalAnticiposPendientes = anticiposSummary.pending_amount;
      const totalPropinasPendientes = propinasSummary.pending_amount;
      const totalHorasExtrasPendientes = horasExtrasSummary.pending_amount;
      const totalAsistenciasCount = asistenciaSummary.total;
      const totalSueldoAsistencias = totalAsistenciasCount * (userBase.sueldo || 0);
      const totalAporteAsistencias = totalAsistenciasCount * (userBase.aporte || 0);
      const totalDescuentoAsistencias = asistenciaSummary.weeks * (userBase.descuento || 0);

      let totalACobrar = 0;

      if (roleLower === 'garzon') {
        const totalACobrarAsistencias =
          totalSueldoAsistencias - totalAporteAsistencias - totalDescuentoAsistencias;
        totalACobrar =
          totalACobrarAsistencias +
          totalPropinasPendientes +
          totalHorasExtrasPendientes -
          totalAnticiposPendientes;
      } else if (roleLower === 'anfitriona') {
        const totalACobrarAsistencias = Math.max(
          0,
          totalSueldoAsistencias - totalAporteAsistencias - totalDescuentoAsistencias
        );

        totalACobrar =
          totalACobrarAsistencias +
          comisionesSummary.sales_amount +
          comisionesSummary.services_amount -
          totalAnticiposPendientes;
      } else if (roleLower === 'cajero') {
        totalACobrar =
          totalSueldoAsistencias -
          totalAporteAsistencias -
          totalAnticiposPendientes +
          totalPropinasPendientes +
          totalHorasExtrasPendientes;
      }

      return {
        totalAsistencias: totalAsistenciasCount,
        totalAnticipos: anticiposSummary.total,
        totalPropinas: propinasSummary.total,
        totalHorasExtras: horasExtrasSummary.total,
        totalPedidos: pedidosSummary.total,
        totalComisiones: comisionesSummary.total,
        totalServicios: serviciosSummary.total,
        totalACobrar,
        anticiposPendientes: anticiposSummary.pending_count,
        propinasPendientes: propinasSummary.pending_count,
        horasExtrasPendientes: horasExtrasSummary.pending_count,
        comisionesPendientes: comisionesSummary.pending_count
      };
    } catch (err) {
      logger.error('[StatsQueries] Error en getUserDashboardSummary:', { userId, role, err });
      if (err instanceof NotFoundError) throw err;
      throw new DatabaseError(`Error al obtener resumen de dashboard para usuario ${userId}`, err);
    }
  }
}

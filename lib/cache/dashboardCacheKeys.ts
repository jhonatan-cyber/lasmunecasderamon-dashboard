/**
 * Claves y TTL de la caché del panel.
 *
 * Viven aparte de la fachada para que la prueba del contrato de la caché no
 * tenga que levantar Redis: solo importa las claves.
 */

/** Alcance del composite: qué secciones del panel ve quien lo pide. */
export type AlcanceComposite = 'completo' | 'operacional';

// Keys del caché para cada endpoint
export const DASHBOARD_CACHE_KEYS = {
  /**
   * El composite incluye el alcance: un composite con cifras de caja y otro
   * sin ellas nunca comparten la misma entrada de caché.
   */
  COMPOSITE: (alcance: AlcanceComposite) => `dashboard:composite:v2:${alcance}`,
  INSIGHTS: 'dashboard:insights',
  ALERTS: 'dashboard:alerts',
  PENDING_ITEMS: 'dashboard:pending-items',
  SALES_CHART: 'dashboard:sales-chart',
  STATS: 'dashboard:stats',
  RECENT_ACTIVITY: 'dashboard:recent-activity',
  LOGGED_USERS: 'dashboard:logged-users',
  SALES_BY_MONTH: (offset: number) => `dashboard:sales-by-month:${offset}`,
  SALES_BY_WEEK: (offset: number) => `dashboard:sales-by-week:${offset}`,
  USER_SUMMARY: (userId: string, role: string) =>
    `dashboard:user-summary:${encodeURIComponent(userId)}:${encodeURIComponent(role)}`,
  // Ventas por categoría dentro de una caja (/api/cash-register/ventas-*).
  SALES_CHART_BY_CAJA: (
    cajaId: string,
    tipo: 'barras' | 'champagne' | 'tragos-chicas' | 'productos'
  ) => `dashboard:sales-chart:${tipo}:${encodeURIComponent(cajaId)}`
} as const;

// TTLs por endpoint (en ms)
export const DASHBOARD_TTL = {
  COMPOSITE: 15_000, // 15s — el más costoso
  INSIGHTS: 15_000, // 15s — costoso
  ALERTS: 10_000, // 10s — cambia frecuentemente
  PENDING_ITEMS: 10_000, // 10s — cambios frecuentes
  SALES_CHART: 30_000, // 30s — datos históricos
  SALES_CHART_BY_CAJA: 15_000, // 15s — cambia con cada venta de la caja
  STATS: 15_000, // 15s — stats mensuales
  RECENT_ACTIVITY: 15_000, // 15s — actividad reciente
  LOGGED_USERS: 30_000, // 30s — rara vez cambia
  SALES_BY_MONTH: 30_000, // 30s — datos históricos
  SALES_BY_WEEK: 30_000, // 30s — datos históricos
  USER_SUMMARY: 15_000 // 15s — por usuario
} as const;

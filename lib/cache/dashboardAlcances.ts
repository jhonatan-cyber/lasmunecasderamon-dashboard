/**
 * Alcances de invalidacion de la cache del dashboard.
 *
 * Antes, cualquier escritura (de cualquier tabla) rotaba una generacion
 * global y mataba todas las entradas de la cache del dashboard. Con los
 * alcances, cada entrada declara de que datos depende y una escritura solo
 * invalida las entradas que dependen del dato que cambio.
 *
 * Un alcance es una etiqueta, no una tabla: una etiqueta puede cubrir varias
 * tablas y una tabla puede tocar varios alcances.
 */

/** Etiquetas de alcance conocidas del dashboard. */
export const DASHBOARD_ALCANCES = ['operaciones', 'caja', 'personal', 'habitaciones'] as const;

export type DashboardAlcance = (typeof DASHBOARD_ALCANCES)[number];

/**
 * Que dato del dashboard depende de cada clave.
 *
 * Se declara por prefijo de clave porque las claves dinamicas (por offset, por
 * caja o por usuario) se construyen en la ruta: asi la tabla de alcances no
 * tiene que duplicar esas funciones.
 */
const ALCANCES_POR_PREFIJO: ReadonlyArray<readonly [string, readonly DashboardAlcance[]]> = [
  ['dashboard:composite', DASHBOARD_ALCANCES],
  ['dashboard:insights', DASHBOARD_ALCANCES],
  ['dashboard:alerts', ['operaciones', 'caja', 'habitaciones']],
  ['dashboard:pending-items', ['operaciones']],
  ['dashboard:stats', ['caja', 'operaciones']],
  ['dashboard:recent-activity', ['operaciones', 'personal']],
  ['dashboard:logged-users', ['personal']],
  ['dashboard:sales-by-month', ['operaciones']],
  ['dashboard:sales-by-week', ['operaciones']],
  ['dashboard:user-summary', ['personal', 'operaciones']],
  ['dashboard:sales-chart', ['operaciones', 'caja']]
];

/**
 * Alcances de una clave del dashboard.
 *
 * Una clave desconocida depende de todos los alcances: es el comportamiento
 * seguro (se invalida de mas, nunca de menos).
 */
export function alcancesDeClave(clave: string): readonly DashboardAlcance[] {
  for (const [prefijo, alcances] of ALCANCES_POR_PREFIJO) {
    if (clave === prefijo || clave.startsWith(prefijo)) return alcances;
  }
  return DASHBOARD_ALCANCES;
}

/**
 * Tablas que no cambian ningun dato del dashboard.
 *
 * Los registros de auditoria y de diagnostico se escriben en cada peticion:
 * si contaran, la cache del dashboard se invalidaria sola y no serviria de nada.
 */
const TABLAS_SIN_IMPACTO = new Set([
  'audit_logs',
  'query_logs',
  'error_logs',
  'backups',
  '_migrations',
  '_postgres_migrations',
  'push_tokens',
  'notificaciones',
  'servicio_logs',
  'venta_logs',
  'biometric_events'
]);

/**
 * Alcances que toca cada tabla.
 *
 * Una tabla que no aparece en el mapa se considera desconocida y se trata
 * como si tocara todos los alcances.
 */
const ALCANCES_POR_TABLA: Record<string, readonly DashboardAlcance[]> = {
  // Operaciones del local: ventas, servicios, cuentas y sus detalles.
  ventas: ['operaciones'],
  servicios: ['operaciones'],
  cuentas: ['operaciones'],
  detalle_ventas: ['operaciones'],
  detalle_servicios: ['operaciones'],
  detalle_cuentas: ['operaciones'],
  detalle_pedidos: ['operaciones'],
  detalle_pedidos_anfitrionas: ['operaciones'],
  detalle_servicios_clientes: ['operaciones'],
  detalle_devoluciones_ventas: ['operaciones'],
  detalle_devoluciones_servicios: ['operaciones'],
  devoluciones_ventas: ['operaciones'],
  devoluciones_servicios: ['operaciones'],
  devoluciones_ventas_usuarios: ['operaciones'],
  pedidos: ['operaciones'],
  pedidos_usuarios: ['operaciones'],
  ventas_usuarios: ['operaciones'],
  anticipos: ['operaciones'],
  historial_anticipos: ['operaciones'],
  anticipo_historial: ['operaciones'],
  propinas: ['operaciones'],
  detalle_propinas: ['operaciones'],
  comisiones: ['operaciones'],
  detalle_comisiones: ['operaciones'],
  horas_extras: ['operaciones'],
  clientes: ['operaciones'],
  clientes_prepago_movimientos: ['operaciones'],
  productos: ['operaciones'],
  categorias: ['operaciones'],
  codigos: ['operaciones'],
  solicitudes_servicios: ['operaciones'],
  solicitudes_anulacion_ventas: ['operaciones'],
  solicitudes_anulacion_servicios: ['operaciones'],
  solicitudes_anulacion_cuentas: ['operaciones'],
  solicitudes_cierre_caja: ['operaciones'],
  solicitudes_anticipos: ['operaciones'],
  solicitudes_atencion: ['operaciones'],
  solicitudes_devolucion_saldo: ['operaciones'],

  // Caja: apertura, cierre y retiros.
  cajas: ['caja'],
  retiros_caja: ['caja'],

  // Personal: usuarios, roles y asistencia.
  usuarios: ['personal'],
  cuentas_usuarios: ['personal'],
  roles: ['personal'],
  permisos: ['personal'],
  permissions: ['personal'],
  role_permissions: ['personal'],
  logins: ['personal'],
  asistencias: ['personal'],
  gratificaciones: ['personal'],

  // Habitaciones: configuracion y estado guardado.
  habitaciones: ['habitaciones']
};

/**
 * Alcances que deben invalidarse tras escribir en las tablas indicadas.
 *
 * Si alguna tabla es desconocida se devuelven todos los alcances: es el
 * comportamiento seguro, el mismo que hoy con la generacion global.
 */
export function alcancesDeTablas(tablas: readonly string[]): readonly DashboardAlcance[] {
  if (tablas.length === 0) return DASHBOARD_ALCANCES;
  const afectados = new Set<DashboardAlcance>();
  for (const tabla of tablas) {
    if (TABLAS_SIN_IMPACTO.has(tabla)) continue;
    const alcances = ALCANCES_POR_TABLA[tabla];
    if (!alcances) return DASHBOARD_ALCANCES;
    for (const alcance of alcances) afectados.add(alcance);
  }
  if (afectados.size === 0) return [];
  return DASHBOARD_ALCANCES.filter(alcance => afectados.has(alcance));
}

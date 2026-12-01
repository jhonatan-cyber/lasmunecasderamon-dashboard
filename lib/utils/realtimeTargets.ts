import { INVENTORY_QUERY_TARGETS } from './inventoryQueries';
import type { UserPermissions } from '@/lib/middleware/auth';

const EVENT_TARGETS: Record<string, readonly string[]> = {
  stock_replenishment: ['notifications', '/api/notifications', '/api/purchases', 'dashboard'],
  // ─── Pedidos ────────────────────────────────────────────────────────────────
  new_order: ['orders', '/api/orders', 'dashboard', 'notifications'],
  order_updated: ['orders', '/api/orders', 'dashboard', 'notifications'],
  order_deleted: ['orders', '/api/orders', 'dashboard', 'notifications'],

  // ─── Servicios y habitaciones ───────────────────────────────────────────────
  new_service_request: [
    'servicios',
    '/api/services',
    '/api/service-requests',
    'rooms',
    '/api/rooms',
    '/api/accounts',
    'dashboard',
    'notifications'
  ],
  service_request_processed: [
    'servicios',
    '/api/services',
    '/api/service-requests',
    'notifications'
  ],
  service_request_deleted: ['servicios', '/api/services', '/api/service-requests', 'notifications'],
  service_changed: [
    'servicios',
    '/api/services',
    'rooms',
    '/api/rooms',
    'timers',
    '/api/accounts',
    'dashboard',
    'notifications'
  ],

  // ─── Temporizadores ─────────────────────────────────────────────────────────
  timers_updated: [
    'timers',
    'rooms',
    '/api/rooms',
    'servicios',
    '/api/services',
    '/api/accounts',
    'dashboard'
  ],
  timer_started: [
    'timers',
    'rooms',
    '/api/rooms',
    'servicios',
    '/api/services',
    '/api/accounts',
    'dashboard'
  ],
  timer_updated: [
    'timers',
    'rooms',
    '/api/rooms',
    'servicios',
    '/api/services',
    '/api/accounts',
    'dashboard'
  ],
  timer_stopped: [
    'timers',
    'rooms',
    '/api/rooms',
    'servicios',
    '/api/services',
    '/api/accounts',
    'dashboard'
  ],
  timer_warning_5m: ['/api/accounts', 'notifications'],
  timer_ended_event: [
    'timers',
    'rooms',
    '/api/rooms',
    'servicios',
    '/api/services',
    'sales',
    '/api/sales',
    '/api/accounts',
    'dashboard',
    'notifications'
  ],
  room_available: [
    'rooms',
    '/api/rooms',
    '/api/available-rooms',
    'servicios',
    '/api/services',
    '/api/accounts',
    'dashboard'
  ],

  // ─── Ventas, caja y anulaciones ─────────────────────────────────────────────
  updateSales: [
    'sales',
    '/api/sales',
    'rooms',
    '/api/rooms',
    'dashboard',
    'reports',
    '/api/reports',
    'cashRegister',
    '/api/cashregister',
    'commissions',
    '/api/commissions',
    'tips',
    '/api/tips',
    '/api/accounts'
  ],
  sale_cancelled: [
    'sales',
    '/api/sales',
    'rooms',
    '/api/rooms',
    'orders',
    '/api/orders',
    'servicios',
    '/api/services',
    'dashboard',
    'reports',
    '/api/reports',
    'cashRegister',
    '/api/cashregister',
    'commissions',
    '/api/commissions',
    'tips',
    '/api/tips'
  ],
  anulacion_processed: [
    'sales',
    '/api/sales',
    'rooms',
    '/api/rooms',
    'servicios',
    '/api/services',
    'orders',
    '/api/orders',
    'dashboard',
    'cashRegister',
    '/api/cashregister',
    'commissions',
    '/api/commissions',
    'tips',
    '/api/tips',
    'notifications'
  ],

  // ─── Entradas de clientes (puerta → barra) ─────────────────────────────────
  entrada_registrada: ['tickets', '/api/tickets', 'notifications'],
  entrada_actualizada: ['tickets', '/api/tickets', 'notifications'],

  // ─── Inventario, bar y bodega ───────────────────────────────────────────────
  categories_updated: INVENTORY_QUERY_TARGETS,
  transfers_updated: INVENTORY_QUERY_TARGETS,
  bar_shot_alert: ['/api/bar', 'products', '/api/products', 'notifications'],
  warehouse_container_alert: [
    '/api/bar',
    '/api/products/containers',
    'products',
    '/api/products',
    'notifications'
  ],
  container_return_pending: [
    '/api/products/containers',
    'products',
    '/api/products',
    'notifications'
  ],
  cleaning_updated: ['/api/cleaning'],
  configurations_updated: ['configurations', '/api/configurations', '/api/settings', 'dashboard'],

  // ─── Personas: usuarios, clientes, roles y presencia ────────────────────────
  profile_updated: ['users', '/api/users', 'auth', '/api/users/profile'],
  presence_updated: [
    'anfitrionas',
    '/api/hostesses',
    '/api/users/status',
    'logged-users-stats',
    'dashboard'
  ],
  'permissions-updated': ['auth', 'users', '/api/users', 'roles', '/api/roles', '/api/permissions'],
  'role-deleted': ['roles', '/api/roles', 'users', '/api/users', 'auth'],
  force_logout: ['auth'],

  // ─── Asistencia ─────────────────────────────────────────────────────────────
  attendance_registered: [
    'attendance',
    '/api/attendance',
    'anfitrionas',
    '/api/users/status',
    'logged-users-stats',
    'dashboard',
    'notifications'
  ],
  attendance_duplicate: [
    'attendance',
    '/api/attendance',
    '/api/users/status',
    'logged-users-stats'
  ],
  check_attendance: ['attendance', '/api/attendance'],

  // ─── Caja: cierre ───────────────────────────────────────────────────────────
  cash_register_closed: ['cashRegister', '/api/cashregister', 'dashboard'],

  // ─── Personal: anticipos, gratificaciones y nómina ─────────────────────────
  ANTICIPO_PROCESSED: ['advances', '/api/advances', 'payroll', '/api/payroll', 'dashboard'],
  anticipo_processed: ['advances', '/api/advances', 'payroll', '/api/payroll', 'dashboard'],
  anticipo_delivered: [
    'advances',
    '/api/advances',
    'payroll',
    '/api/payroll',
    'cashRegister',
    '/api/cashregister',
    'dashboard'
  ],
  new_anticipo_request: ['advances', '/api/advances', 'notifications', 'dashboard'],
  new_gratificacion_request: [
    'gratifications',
    '/api/gratifications',
    'notifications',
    'dashboard'
  ],
  gratificacion_processed: [
    'gratifications',
    '/api/gratifications',
    'payroll',
    '/api/payroll',
    'dashboard'
  ],

  // ─── Avisos operativos ──────────────────────────────────────────────────────
  security_alert: ['notifications'],
  assistance_request: ['notifications'],
  staff_call_accepted: ['notifications']
};

/**
 * `resource_updated` es la señal genérica de `withRoute` (una mutación auditada y exitosa).
 * El módulo del catálogo de permisos identifica qué consultas hay que refrescar; cubre de
 * una sola vez el CRUD de administración (productos, clientes, usuarios, roles, etc.).
 */
export const REALTIME_MODULE_TARGETS: Record<keyof UserPermissions, readonly string[]> = {
  roles: ['roles', '/api/roles', 'users', '/api/users', 'auth'],
  users: [
    'users',
    '/api/users',
    'employees',
    'anfitrionas',
    '/api/hostesses',
    'logged-users-stats',
    'dashboard',
    'roles',
    '/api/roles'
  ],
  sales: [
    'sales',
    '/api/sales',
    'reports',
    '/api/reports',
    'cashRegister',
    '/api/cashregister',
    'commissions',
    '/api/commissions',
    'tips',
    '/api/tips',
    'rooms',
    '/api/rooms',
    'dashboard'
  ],
  products: INVENTORY_QUERY_TARGETS,
  clients: ['clients', '/api/clients'],
  finances: [
    'advances',
    '/api/advances',
    'payroll',
    '/api/payroll',
    'cashRegister',
    '/api/cashregister',
    'dashboard'
  ],
  reports: ['reports', '/api/reports'],
  settings: ['configurations', '/api/configurations', '/api/settings', 'dashboard'],
  orders: ['orders', '/api/orders', 'dashboard'],
  advances: [
    'advances',
    '/api/advances',
    'payroll',
    '/api/payroll',
    'cashRegister',
    '/api/cashregister',
    'dashboard'
  ],
  commissions: ['commissions', '/api/commissions', 'payroll', '/api/payroll', 'dashboard'],
  payroll: ['payroll', '/api/payroll', 'cashRegister', '/api/cashregister', 'dashboard'],
  rooms: ['rooms', '/api/rooms', 'dashboard'],
  attendance: [
    'attendance',
    '/api/attendance',
    'anfitrionas',
    '/api/users/status',
    'logged-users-stats',
    'dashboard'
  ],
  overtime: ['/api/overtime', 'payroll', '/api/payroll'],
  tips: ['tips', '/api/tips', 'dashboard'],
  gratificaciones: [
    'gratifications',
    '/api/gratifications',
    'payroll',
    '/api/payroll',
    'dashboard'
  ],
  accounts: ['cuentas', '/api/accounts', 'rooms', '/api/rooms', 'dashboard'],
  categories: INVENTORY_QUERY_TARGETS,
  entradas: ['tickets', '/api/tickets'],
  returns: [
    'returns',
    '/api/returns',
    ...INVENTORY_QUERY_TARGETS,
    'sales',
    '/api/sales',
    'orders',
    '/api/orders',
    'servicios',
    '/api/services',
    'cuentas',
    '/api/accounts'
  ],
  private_rooms: [
    'servicios',
    '/api/services',
    'rooms',
    '/api/rooms',
    '/api/accounts',
    'dashboard'
  ],
  dashboard: ['dashboard'],
  quinchos: ['/api/quinchos', '/api/clients', '/api/accounts', 'dashboard']
};

export function matchesTarget(queryKey: readonly unknown[], targets: readonly string[]): boolean {
  if (targets.includes('*')) return true;
  const root = queryKey[0];
  if (typeof root !== 'string') return false;

  return targets.some(target => {
    if (!target.startsWith('/')) return root === target;
    return root === target || root.startsWith(`${target}?`) || root.startsWith(`${target}/`);
  });
}

const PRESENCE_TARGETS = [
  'users',
  '/api/users',
  'employees',
  'anfitrionas',
  '/api/hostesses',
  'logged-users-stats',
  '/api/stats/logged-users',
  'dashboard'
] as const;
const ATTENDANCE_TARGETS = [
  'attendance',
  '/api/attendance',
  'payroll',
  '/api/payroll',
  ...PRESENCE_TARGETS
] as const;
const SALES_EVENTS = new Set([
  'updateSales',
  'sale_cancelled',
  'anulacion_processed',
  'timer_ended_event'
]);

export function realtimeTargets(payload: {
  type?: string;
  data?: { module?: string; motivo?: string };
}): readonly string[] {
  const type = payload.type ?? '';
  const moduleKey = type === 'resource_updated' ? payload.data?.module : undefined;
  const moduleName = moduleKey?.toLowerCase();
  const targets =
    type === 'resource_updated'
      ? moduleName
        ? (REALTIME_MODULE_TARGETS[moduleName as keyof UserPermissions] ?? ['*'])
        : ['*']
      : (EVENT_TARGETS[type] ?? []);
  const extra: string[] = [];
  if (
    [
      'presence_updated',
      'attendance_registered',
      'attendance_duplicate',
      'check_attendance',
      'cash_register_closed'
    ].includes(type) ||
    moduleName === 'attendance'
  ) {
    extra.push(...ATTENDANCE_TARGETS);
  }
  if (
    SALES_EVENTS.has(type) ||
    ['new_order', 'order_updated', 'order_deleted'].includes(type) ||
    moduleName === 'sales' ||
    moduleName === 'orders'
  ) {
    extra.push(...INVENTORY_QUERY_TARGETS, 'cuentas', '/api/accounts');
  }
  if (moduleName === 'payroll' || moduleName === 'finances')
    extra.push(...ATTENDANCE_TARGETS, 'tips', '/api/tips', 'commissions', '/api/commissions');
  if (moduleName === 'accounts' || moduleName === 'private_rooms') extra.push('cuentas');
  if (moduleName === 'settings') extra.push(...ATTENDANCE_TARGETS, 'configurations');
  if (type === 'presence_updated' && payload.data?.motivo === 'cierre_caja')
    extra.push('cashRegister', '/api/cashregister', '/api/cash-register', 'tips', '/api/tips');
  if (targets.includes('/api/cashregister')) extra.push('/api/cash-register');
  return [...new Set([...targets, ...extra])];
}

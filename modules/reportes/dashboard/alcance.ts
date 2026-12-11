import { isAdministrator, type AuthenticatedUser } from '@/lib/middleware/auth';

/**
 * Alcance del composite del panel.
 *
 * - `completo`: incluye el estado de caja (apertura, efectivo en caja y balance).
 * - `operacional`: solo la operación del local, sin cifras de caja.
 */
export type DashboardAlcance = 'completo' | 'operacional';

/**
 * Qué alcanza a ver quien pide el composite.
 *
 * El estado de caja es del cajero: lo ve quien tiene permiso de caja
 * (`cash_register.view`, que en la matriz de permisos es `finances.read`).
 * El barman opera la barra y no la caja, así que su panel va sin cifras de
 * caja; el administrador tiene acceso implícito a todo.
 */
export function alcanceComposite(
  user: Pick<AuthenticatedUser, 'role' | 'permissions'>
): DashboardAlcance {
  if (isAdministrator(user)) return 'completo';
  return user.permissions?.finances?.read === true ? 'completo' : 'operacional';
}

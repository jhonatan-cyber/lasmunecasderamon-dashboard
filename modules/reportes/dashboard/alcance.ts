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
 * El estado de caja es del cajero, pero no es exclusivo suyo: la migración
 * `015_barman_ver_caja.sql` le da al barman `cash_register.view` para que pueda
 * verificar la caja abierta antes de vender, y ese par del catálogo es
 * `finances.read` en la matriz. Con ese permiso, el alcance es `completo`.
 *
 * El alcance `operacional` queda para los roles sin permiso de caja (garzón y
 * anfitriona): su composite no lleva cifras de caja. El panel del barman en el
 * dashboard es el de barra (`BarmanDashboard`), así que igual no ve esta
 * pantalla, pero la ruta le responde con lo que su permiso dice.
 */
export function alcanceComposite(
  user: Pick<AuthenticatedUser, 'role' | 'permissions'>
): DashboardAlcance {
  if (isAdministrator(user)) return 'completo';
  return user.permissions?.finances?.read === true ? 'completo' : 'operacional';
}

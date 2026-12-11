import { RedisDashboardCache } from './redisDashboardCache';
import { redisNamespace } from './redisKeys';
import { alcancesDeClave, type DashboardAlcance } from './dashboardAlcances';

const cache = new RedisDashboardCache(
  process.env.REDIS_URL || 'redis://127.0.0.1:6379',
  `lmr:dashboard:v1:${redisNamespace()}:`
);

/**
 * Fachada de la cache del dashboard.
 *
 * Cada clave declara de que dato depende: una escritura de personal no
 * invalida las series de ventas, y una de ventas no invalida el resumen de
 * personal. Las claves que no declaran alcances dependen de todo.
 */
export const DashboardCache = {
  getOrFetch: <T>(
    key: string,
    fetch: () => Promise<T>,
    ttlMs = 15000
  ): Promise<{ data: T; fromCache: boolean; cacheMs: number }> =>
    cache.getOrFetch(key, fetch, ttlMs, alcancesDeClave(key)),

  /**
   * Invalida los alcances indicados.
   *
   * Sin argumentos invalida todo (rota la version global); una lista vacia no
   * invalida nada.
   */
  invalidate: (alcances?: readonly DashboardAlcance[]): Promise<void> => cache.invalidate(alcances),

  close: (): void => cache.close()
};

/**
 * Invalida la cache del dashboard segun los alcances tocados.
 *
 * Sin alcances se invalida todo: es el comportamiento seguro cuando no se
 * sabe que dato cambio.
 */
export async function invalidateDashboardCache(
  alcances?: readonly DashboardAlcance[]
): Promise<void> {
  await DashboardCache.invalidate(alcances);
}

export { DASHBOARD_CACHE_KEYS, DASHBOARD_TTL } from './dashboardCacheKeys';

vi.unmock('@tanstack/react-query');

import { afterEach, describe, expect, it, vi } from 'vitest';
import { invalidateQueries, queryClient, queryKeys } from '@/lib/api/queryClient';

function decideRetry(failureCount: number, error: Error): boolean {
  const retry = queryClient.getDefaultOptions().queries?.retry;
  if (typeof retry !== 'function') throw new Error('La política de reintentos debe ser funcional');
  return retry(failureCount, error);
}

function retryDelay(attemptIndex: number, error: Error): number {
  const delay = queryClient.getDefaultOptions().queries?.retryDelay;
  if (typeof delay !== 'function') throw new Error('Debe configurarse una espera de reintento');
  return delay(attemptIndex, error);
}

function httpError(status: number): Error {
  return Object.assign(new Error(`HTTP ${status}`), { status });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('queryClient', () => {
  it('no reintenta errores 4xx salvo 408 y 429', () => {
    expect(decideRetry(0, httpError(400))).toBe(false);
    expect(decideRetry(0, httpError(499))).toBe(false);
    expect(decideRetry(0, httpError(408))).toBe(true);
    expect(decideRetry(0, httpError(429))).toBe(true);
  });

  it('limita los reintentos a tres para errores de servidor o sin estado HTTP', () => {
    expect(decideRetry(2, httpError(500))).toBe(true);
    expect(decideRetry(3, httpError(500))).toBe(false);
    expect(decideRetry(2, new Error('red'))).toBe(true);
    expect(decideRetry(3, new Error('sin estado'))).toBe(false);
  });

  it('usa espera exponencial con un máximo de treinta segundos', () => {
    expect(retryDelay(0, new Error('retry'))).toBe(1000);
    expect(retryDelay(4, new Error('retry'))).toBe(16000);
    expect(retryDelay(5, new Error('retry'))).toBe(30000);
  });

  it('compone claves estables para recursos y filtros', () => {
    const filters = { page: 2 };

    expect(queryKeys.users.list(filters)).toEqual(['users', 'list', filters]);
    expect(queryKeys.users.detail(7)).toEqual(['users', 'detail', 7]);
    expect(queryKeys.sales.stats()).toEqual(['sales', 'stats']);
    expect(queryKeys.products.categories()).toEqual(['products', 'categories']);
    expect(queryKeys.cashRegister.transactions()).toEqual(['cashRegister', 'transactions']);
    expect(queryKeys.reports.users()).toEqual(['reports', 'users']);
    expect(queryKeys.cuentas.detail('cuenta-1')).toEqual(['cuentas', 'detail', 'cuenta-1']);
    expect(queryKeys.servicios.temporales()).toEqual(['servicios', 'temporal']);
    expect(queryKeys.orders.list(filters)).toEqual(['orders', 'list', filters]);
    expect(queryKeys.rooms.detail(3)).toEqual(['rooms', 'detail', 3]);
    expect(queryKeys.categories.list(filters)).toEqual(['categories', 'list', filters]);
    expect(queryKeys.roles.list(filters)).toEqual(['roles', 'list', filters]);
    expect(queryKeys.tips.detalle('user-1')).toEqual(['tips', 'detalle', 'user-1']);
    expect(queryKeys.commissions.stats()).toEqual(['commissions', 'stats']);
    expect(queryKeys.attendance.stats()).toEqual(['attendance', 'stats']);
    expect(queryKeys.overtime.byUser(8)).toEqual(['overtime', 'user', 8]);
    expect(queryKeys.advances.balances(8)).toEqual(['advances', 'balances', 8]);
    expect(queryKeys.payroll.list(filters)).toEqual(['payroll', 'list', filters]);
    expect(queryKeys.gratifications.list(filters)).toEqual(['gratifications', 'list', filters]);
    expect(queryKeys.anfitrionas.disponibles()).toEqual(['anfitrionas', 'disponibles']);
    expect(queryKeys.timers.active()).toEqual(['timers', 'active']);
    expect(queryKeys.notifications.sse()).toEqual(['notifications', 'sse']);
    expect(queryKeys.dashboard.composite()).toEqual(['dashboard', 'composite']);
    expect(queryKeys.stats.salesByWeek(1)).toEqual(['stats', 'sales-by-week', 1]);
    expect(queryKeys.returns.services()).toEqual(['returns', 'services']);
    expect(queryKeys.auth.registerFirstUser()).toEqual(['auth', 'register-first-user']);
    expect(queryKeys.calendar.range('2026-01-01', '2026-01-31')).toEqual([
      'calendar',
      'range',
      '2026-01-01',
      '2026-01-31'
    ]);
    expect(queryKeys.reviews.lists()).toEqual(['reviews', 'list']);
  });

  it('invalida las claves raíz de todos los dominios', async () => {
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue();

    await Promise.all(Object.values(invalidateQueries).map(invalidateDomain => invalidateDomain()));

    expect(invalidate).toHaveBeenCalledTimes(Object.keys(invalidateQueries).length);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.users.all });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.dashboard.all });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.reviews.all });
  });
});

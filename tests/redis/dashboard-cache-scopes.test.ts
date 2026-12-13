import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { RedisDashboardCache } from '@/lib/cache/redisDashboardCache';

vi.mock('@/lib/utils/logger', () => ({
  logger: { warn: vi.fn() },
  setRequestId: vi.fn(),
  getRequestId: vi.fn(() => 'test-request-id'),
  clearRequestId: vi.fn()
}));

let direct: Redis;
let prefix: string;
let first: RedisDashboardCache;
let second: RedisDashboardCache;

beforeEach(async () => {
  prefix = `verification:dashboard-scopes:${randomUUID()}:`;
  direct = new Redis('redis://127.0.0.1:6379', { retryStrategy: () => null });
  await direct.ping();
  first = new RedisDashboardCache('redis://127.0.0.1:6379', prefix);
  second = new RedisDashboardCache('redis://127.0.0.1:6379', prefix);
});

afterEach(async () => {
  first.close();
  second.close();
  let cursor = '0';
  do {
    const [next, keys] = await direct.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 100);
    cursor = next;
    if (keys.length) await direct.del(...keys);
  } while (cursor !== '0');
  direct.disconnect();
  vi.restoreAllMocks();
});

it('rota solo los alcances indicados y deja vivas las claves de los demas', async () => {
  const ventas = vi.fn(async () => ({ total: 10 }));
  const personal = vi.fn(async () => ({ total: 20 }));

  await first.getOrFetch('dashboard:sales-by-month:0', ventas, 15000, ['operaciones']);
  await first.getOrFetch('dashboard:logged-users', personal, 15000, ['personal']);

  expect(
    (await second.getOrFetch('dashboard:sales-by-month:0', ventas, 15000, ['operaciones']))
      .fromCache
  ).toBe(true);
  expect(
    (await second.getOrFetch('dashboard:logged-users', personal, 15000, ['personal'])).fromCache
  ).toBe(true);

  await first.invalidate(['personal']);

  // La clave de personal murio: la de ventas sigue viva.
  expect(
    (await second.getOrFetch('dashboard:logged-users', personal, 15000, ['personal'])).fromCache
  ).toBe(false);
  expect(
    (await second.getOrFetch('dashboard:sales-by-month:0', ventas, 15000, ['operaciones']))
      .fromCache
  ).toBe(true);
});

it('sin argumentos invalida todo', async () => {
  const ventas = vi.fn(async () => ({ total: 10 }));
  const personal = vi.fn(async () => ({ total: 20 }));

  await first.getOrFetch('dashboard:sales-by-month:0', ventas, 15000, ['operaciones']);
  await first.getOrFetch('dashboard:logged-users', personal, 15000, ['personal']);

  await first.invalidate();

  expect(
    (await second.getOrFetch('dashboard:sales-by-month:0', ventas, 15000, ['operaciones']))
      .fromCache
  ).toBe(false);
  expect(
    (await second.getOrFetch('dashboard:logged-users', personal, 15000, ['personal'])).fromCache
  ).toBe(false);
});

it('no repuebla un alcance rotado mientras la consulta corria', async () => {
  let finish!: (value: string) => void;
  let started!: () => void;
  const waiting = new Promise<void>(resolve => {
    started = resolve;
  });
  const inFlight = first.getOrFetch(
    'dashboard:sales-by-month:0',
    () => {
      started();
      return new Promise<string>(resolve => {
        finish = resolve;
      });
    },
    15000,
    ['operaciones']
  );
  await waiting;
  await second.invalidate(['operaciones']);
  finish('old');
  await inFlight;

  expect(
    (
      await second.getOrFetch('dashboard:sales-by-month:0', async () => 'new', 15000, [
        'operaciones'
      ])
    ).fromCache
  ).toBe(false);
});

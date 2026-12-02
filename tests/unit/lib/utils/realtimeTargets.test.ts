import { describe, expect, it } from 'vitest';
import { createEmptyPermissions } from '@/lib/middleware/auth';
import {
  matchesTarget,
  realtimeTargets,
  REALTIME_MODULE_TARGETS
} from '@/lib/utils/realtimeTargets';

const CATALOGO_COLACIONES = ['/api/products/for-sale'];

describe('refresco en vivo del catálogo de colaciones', () => {
  it.each([
    { type: 'updateSales' },
    { type: 'transfers_updated' },
    { type: 'categories_updated' },
    { type: 'resource_updated', data: { module: 'products' } },
    { type: 'resource_updated', data: { module: 'sales' } }
  ])('reacciona al evento $type', payload => {
    expect(matchesTarget(CATALOGO_COLACIONES, realtimeTargets(payload))).toBe(true);
  });

  it('no reacciona a eventos ajenos al inventario del bar', () => {
    expect(
      matchesTarget(CATALOGO_COLACIONES, realtimeTargets({ type: 'attendance_registered' }))
    ).toBe(false);
  });

  it('mantiene destinos para todos los módulos de permisos', () => {
    expect(Object.keys(REALTIME_MODULE_TARGETS).sort()).toEqual(
      Object.keys(createEmptyPermissions()).sort()
    );
  });

  it('sincroniza configuraciones completas y el módulo de quinchos', () => {
    expect(
      matchesTarget(['configurations'], realtimeTargets({ type: 'configurations_updated' }))
    ).toBe(true);
    expect(
      matchesTarget(
        ['/api/quinchos/reservations'],
        realtimeTargets({ type: 'resource_updated', data: { module: 'QUINCHOS' } })
      )
    ).toBe(true);
  });

  it.each(['future_module', 'system'])('usa invalidación general para el módulo %s', module => {
    expect(
      matchesTarget(['some-query'], realtimeTargets({ type: 'resource_updated', data: { module } }))
    ).toBe(true);
  });

  it('reconcilia sin módulo incluso las consultas con clave no textual', () => {
    expect(matchesTarget([{ area: 'custom' }], realtimeTargets({ type: 'resource_updated' }))).toBe(
      true
    );
  });
});

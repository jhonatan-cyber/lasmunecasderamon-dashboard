import { beforeEach, describe, expect, it, vi } from 'vitest';

const queryMock = vi.hoisted(() => vi.fn());

vi.mock('@/lib/database/db', () => ({ query: queryMock }));
vi.mock('@/lib/utils/logger', () => ({ logger: { error: vi.fn() } }));
vi.mock('@/lib/business/shotMl', () => ({ resolveBotellaMlVisible: vi.fn() }));
vi.mock('@/modules/ventas/lecturas/mapeo', () => ({ mapSaleFromDB: vi.fn() }));

import { listarVentas } from '@/modules/ventas/lecturas/repositorio';

describe('listarVentas resumen por caja', () => {
  beforeEach(() => queryMock.mockReset());

  it('calcula el resumen usando la caja solicitada', async () => {
    queryMock
      .mockResolvedValueOnce([{ id_caja: 'caja-db' }])
      .mockResolvedValueOnce([{ total_ventas: 250 }]);

    await listarVentas({ tipo: 'resumen', caja_id: 'caja-web' });

    expect(queryMock).toHaveBeenLastCalledWith(expect.stringContaining('FROM ventas v'), [
      'caja-web'
    ]);
  });
});

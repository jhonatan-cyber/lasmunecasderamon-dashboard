import { beforeEach, describe, expect, it, vi } from 'vitest';

const queryMock = vi.hoisted(() => vi.fn());

vi.mock('@/lib/database/db', () => ({ query: queryMock }));
vi.mock('@/lib/utils/logger', () => ({ logger: { error: vi.fn() } }));

import { StatsQueries } from '@/modules/reportes/dashboard/consultas';

describe('pronostico del turno', () => {
  beforeEach(() => {
    queryMock.mockReset();
    queryMock.mockResolvedValue([]);
  });

  it('acota los ingresos a las cajas que entran en la comparacion', async () => {
    await StatsQueries.getShiftForecast();

    const sql = queryMock.mock.calls[0][0] as string;
    expect(sql).toContain(
      'AND caja_id IN (SELECT id_caja FROM active UNION SELECT id_caja FROM history)'
    );
    // Los ingresos se agregan por caja: la CTE es una fila por caja.
    expect(sql).toContain('GROUP BY caja_id');
  });

  it('no recorre ventas ni servicios sin filtro de caja', async () => {
    await StatsQueries.getShiftForecast();

    const sql = queryMock.mock.calls[0][0] as string;
    expect(sql).not.toContain('FROM ventas WHERE estado IN (1, 2)');
    expect(sql).not.toContain('FROM servicios WHERE estado IN (1, 2)');
  });
});

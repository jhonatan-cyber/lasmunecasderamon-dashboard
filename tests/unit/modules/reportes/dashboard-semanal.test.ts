import { beforeEach, describe, expect, it, vi } from 'vitest';

const queryMock = vi.hoisted(() => vi.fn());

vi.mock('@/lib/database/db', () => ({ query: queryMock }));
vi.mock('@/lib/utils/logger', () => ({ logger: { error: vi.fn() } }));

import { StatsQueries } from '@/modules/reportes/dashboard/consultas';

describe('orden del eje semanal', () => {
  beforeEach(() => queryMock.mockReset());

  it('ordena los dias por fecha y no por la etiqueta de semana', async () => {
    queryMock.mockResolvedValue([]);

    await StatsQueries.getSalesByWeek(0);

    const sql = queryMock.mock.calls[0][0] as string;
    expect(sql).toContain('ORDER BY fecha_inicio ASC');
    // Ordenar por la semana ISO descendente ponia el dia mas reciente primero
    // y partia la ventana en dos semanas al cruzar el cambio de semana.
    expect(sql).not.toContain('semana DESC');
  });
});

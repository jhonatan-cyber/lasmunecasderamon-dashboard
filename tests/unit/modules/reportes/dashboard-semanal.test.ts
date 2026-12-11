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

  it('resuelve cada dia con un rango sobre la columna de fecha', async () => {
    queryMock.mockResolvedValue([]);

    await StatsQueries.getSalesByWeek(0);

    const sql = queryMock.mock.calls[0][0] as string;
    // El LATERAL filtra por rango, de modo que la consulta puede apoyarse en
    // el indice (estado, fecha_crea) en vez de recorrer toda la tabla.
    expect(sql).toContain('LEFT JOIN LATERAL');
    expect(sql).toContain('v.fecha_crea >= dias.d');
    expect(sql).toContain('v.fecha_crea < dias.d + make_interval');
    // Convertir la columna a dia impediria usar el indice por fecha.
    expect(sql).not.toContain('DATE(v.fecha_crea)');
  });
});

describe('agregado mensual acotado por fecha', () => {
  beforeEach(() => queryMock.mockReset());

  it('limita la ventana a doce meses', async () => {
    queryMock.mockResolvedValue([]);

    await StatsQueries.getSalesByMonth(0);

    const sql = queryMock.mock.calls[0][0] as string;
    // La ventana son doce meses, asi que nunca hay mas de doce grupos: el
    // LIMIT no cambia el resultado y evita ordenar toda la ventana antes de
    // agregar.
    expect(sql).toContain('LIMIT 12');
    expect(sql).toContain('v.fecha_crea >= w.desde');
    expect(sql).toContain('v.fecha_crea < w.hasta');
  });
});

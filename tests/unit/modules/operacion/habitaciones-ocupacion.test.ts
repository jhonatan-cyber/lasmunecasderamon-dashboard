import { beforeEach, describe, expect, it, vi } from 'vitest';

const queryMock = vi.hoisted(() => vi.fn());

vi.mock('@/lib/database/db', () => ({
  query: queryMock,
  generateUUID: vi.fn(),
  withTransaction: vi.fn()
}));

import { RoomRepository } from '@/modules/operacion/habitaciones/repositorio';

function sqlDeLaUltimaConsulta(): string {
  const llamadas = queryMock.mock.calls;
  return String(llamadas[llamadas.length - 1][0]);
}

describe('ocupacion de habitaciones', () => {
  beforeEach(() => {
    queryMock.mockReset();
    queryMock.mockResolvedValue([]);
  });

  it('calcula el conjunto de ocupadas una sola vez por consulta', async () => {
    await RoomRepository.getAll();

    const sql = sqlDeLaUltimaConsulta();
    expect(sql).toContain('WITH ocupadas AS (');
    expect(sql).toContain('LEFT JOIN ocupadas o ON o.habitacion_id = h.id_habitacion');
    // Antes eran tres EXISTS correlados, evaluados una vez por habitacion.
    expect(sql).not.toContain('EXISTS (SELECT 1 FROM servicios');
    expect(sql).not.toContain('EXISTS (');
  });

  it('mantiene los estados que ocupan la habitacion', async () => {
    await RoomRepository.getAll();

    const sql = sqlDeLaUltimaConsulta();
    expect(sql).toContain('SELECT habitacion_id FROM servicios WHERE estado IN (2, 3)');
    expect(sql).toContain(
      'SELECT habitacion_id FROM ventas WHERE estado IN (2, 3) AND COALESCE(tiempo, 0) > 0'
    );
    expect(sql).toContain(
      'SELECT habitacion_id FROM cuentas WHERE estado = 1 AND COALESCE(tiempo_actual, tiempo) > 0'
    );
  });

  it('las disponibles excluyen las ocupadas y las ocupadas las incluyen', async () => {
    await RoomRepository.getAll('1');
    expect(sqlDeLaUltimaConsulta()).toContain('o.habitacion_id IS NULL');

    await RoomRepository.getAll('2');
    expect(sqlDeLaUltimaConsulta()).toContain('o.habitacion_id IS NOT NULL');
  });

  it('la consulta por identificador usa el mismo conjunto de ocupadas', async () => {
    await RoomRepository.getById('habitacion-1');

    const sql = sqlDeLaUltimaConsulta();
    expect(sql).toContain('WITH ocupadas AS (');
    expect(sql).toContain('WHERE h.id_habitacion = ?');
    expect(queryMock.mock.calls[0][1]).toEqual(['habitacion-1']);
  });
});

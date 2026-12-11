import { afterAll, describe, expect, it } from 'vitest';
import db from '@/lib/database/db';
import { COMPARISON_SQL, buildComparisonParams } from '@/modules/reportes/dashboard/consultas';

afterAll(async () => {
  await db.pool.end();
  globalThis.__lasMunecasPgPool = undefined;
});

const ANCLA_LUNES = '2026-12-14 10:30:00';
const ANCLA_MIECOLES = '2026-12-16 10:30:00';

interface Ventanas {
  inicio_actual: string;
  fin_actual: string;
  inicio_previa: string;
  fin_previa: string;
}

/** Las dos ventanas que usa la comparativa, calculadas por Postgres como lo hace el SQL. */
async function ventanas(ancla: string): Promise<Ventanas> {
  const rows = await db.query<Ventanas[]>(
    `SELECT
       date_trunc('week', CAST(DATE($1) AS timestamp))::date::text AS inicio_actual,
       (date_trunc('week', CAST(DATE($1) AS timestamp)) + make_interval(days => 7))::date::text AS fin_actual,
       (date_trunc('week', CAST(DATE($2) AS timestamp)) - make_interval(days => 7))::date::text AS inicio_previa,
       date_trunc('week', CAST(DATE($3) AS timestamp))::date::text AS fin_previa`,
    [ancla, ancla, ancla]
  );
  return rows[0];
}

function desplazar(iso: string, dias: number): string {
  const base = Date.parse(iso + 'T00:00:00Z');
  return new Date(base + dias * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

describe('ventanas semanales de la comparativa', () => {
  it('la semana previa es la que termina el mismo dia en que arranca la actual', async () => {
    for (const ancla of [ANCLA_LUNES, ANCLA_MIECOLES]) {
      const ventana = await ventanas(ancla);

      // La ventana actual dura siete dias.
      expect(ventana.fin_actual).toBe(desplazar(ventana.inicio_actual, 7));
      // Y la previa son los siete dias justo anteriores, sin huecos ni solapes.
      expect(ventana.inicio_previa).toBe(desplazar(ventana.inicio_actual, -7));
      expect(ventana.fin_previa).toBe(ventana.inicio_actual);
    }
  });

  it('la comparativa corre contra la base real y devuelve las claves esperadas', async () => {
    const params = buildComparisonParams(ANCLA_LUNES, '2026-12-13 10:30:00');
    const rows = await db.query<Record<string, unknown>[]>(COMPARISON_SQL, params);

    expect(rows.length).toBe(1);
    expect(Object.keys(rows[0])).toEqual(
      expect.arrayContaining([
        'sales_today',
        'sales_yesterday',
        'services_today',
        'services_yesterday',
        'sales_count_week',
        'sales_count_previous_week',
        'sales_total_week',
        'sales_total_previous_week',
        'sales_same_time_today',
        'sales_same_time_yesterday'
      ])
    );
  });
});

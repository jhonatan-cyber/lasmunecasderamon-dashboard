import { describe, expect, it } from 'vitest';
import {
  COMPARISON_PARAM_ROLES,
  COMPARISON_SQL,
  buildComparisonParams
} from '@/modules/reportes/dashboard/consultas';

const NOW = '2026-12-14 10:30:00'; // lunes
const AYER = '2026-12-13 10:30:00'; // domingo

/** Indices (base 0) de los marcadores que pertenecen a un alias del SQL. */
function indicesDe(alias: string): number[] {
  const fin = COMPARISON_SQL.indexOf('AS ' + alias);
  expect(fin).toBeGreaterThan(-1);
  const desde = COMPARISON_SQL.lastIndexOf('COALESCE((SELECT', fin);
  const antes = (COMPARISON_SQL.slice(0, desde).match(/\?/g) ?? []).length;
  const dentro = (COMPARISON_SQL.slice(desde, fin).match(/\?/g) ?? []).length;
  return Array.from({ length: dentro }, (_, i) => antes + i);
}

const ALIAS = [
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
];

describe('comparativa del dashboard', () => {
  it('el SQL y la lista de roles tienen el mismo numero de marcadores', () => {
    const marcadores = (COMPARISON_SQL.match(/\?/g) ?? []).length;
    expect(marcadores).toBe(22);
    expect(COMPARISON_PARAM_ROLES).toHaveLength(marcadores);
  });

  it('cada alias del SQL consume marcadores declarados y no queda ninguno sueltо', () => {
    const usados = new Set<number>();
    for (const alias of ALIAS) {
      for (const indice of indicesDe(alias)) {
        expect(indice).toBeLessThan(COMPARISON_PARAM_ROLES.length);
        usados.add(indice);
      }
    }
    expect(usados.size).toBe(COMPARISON_PARAM_ROLES.length);
  });

  it('los rangos de semana se anclan en now y no en yesterday', () => {
    const params = buildComparisonParams(NOW, AYER);
    for (const alias of [
      'sales_count_week',
      'sales_count_previous_week',
      'sales_total_week',
      'sales_total_previous_week'
    ]) {
      for (const indice of indicesDe(alias)) {
        expect(params[indice]).toBe(NOW);
      }
    }
  });

  it('ayer alimenta solo los bloques de ayer', () => {
    const params = buildComparisonParams(NOW, AYER);
    const conAyer = COMPARISON_PARAM_ROLES.filter((_, i) => params[i] === AYER);
    expect(conAyer).toEqual([
      'sales_ayer_desde',
      'sales_ayer_hasta',
      'servicios_ayer_desde',
      'servicios_ayer_hasta',
      'misma_hora_ayer_desde',
      'misma_hora_ayer_hasta'
    ]);
  });

  it('la hora de corte de la comparacion a la misma hora se toma de now', () => {
    const params = buildComparisonParams(NOW, AYER);
    const indices = indicesDe('sales_same_time_yesterday');
    expect(indices).toHaveLength(3);
    expect(params[indices[0]]).toBe(AYER);
    expect(params[indices[1]]).toBe(AYER);
    expect(params[indices[2]]).toBe(NOW);
  });
});

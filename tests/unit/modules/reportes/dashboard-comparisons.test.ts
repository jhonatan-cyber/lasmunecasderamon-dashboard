import { describe, expect, it } from 'vitest';
import {
  COMPARISON_PARAM_ROLES,
  COMPARISON_SQL,
  buildComparisonParams
} from '@/modules/reportes/dashboard/consultas';

const NOW = '2026-12-14 10:30:00'; // lunes
const AYER = '2026-12-13 10:30:00'; // domingo

describe('comparativa del dashboard', () => {
  it('el SQL y la lista de roles tienen el mismo numero de marcadores', () => {
    const marcadores = (COMPARISON_SQL.match(/\?/g) ?? []).length;
    expect(marcadores).toBe(COMPARISON_PARAM_ROLES.length);
  });

  it('la comparativa recibe el momento actual y el dia anterior', () => {
    expect(buildComparisonParams(NOW, AYER)).toEqual([NOW, AYER]);
    expect(COMPARISON_PARAM_ROLES).toEqual(['comparacion_ahora', 'comparacion_ayer']);
  });

  it('los rangos de semana se anclan en now y no en yesterday', () => {
    // La semana previa es la que termina el mismo dia en que arranca la actual:
    // derivarla de `ayer` la desplazaria una semana cuando el dia es lunes.
    expect(COMPARISON_SQL).toContain("date_trunc('week', p.ahora::date)");
    expect(COMPARISON_SQL).not.toContain("date_trunc('week', p.ayer::date)");
  });

  it('ayer alimenta solo el dia anterior', () => {
    // `ayer` solo aparece en el dia anterior y en el corte de esa misma hora.
    const usosDeAyer = COMPARISON_SQL.match(/p\.ayer/g) ?? [];
    expect(usosDeAyer).toHaveLength(2);
    expect(COMPARISON_SQL).toContain('p.ayer::date AS dia_ayer');
  });

  it('la hora de corte de la comparacion a la misma hora se toma de now', () => {
    // El corte se construye con la hora de `ahora` para los dos lados: lo que
    // se compara es el movimiento de hoy hasta esta hora contra el de ayer
    // hasta la misma hora.
    expect(COMPARISON_SQL).toContain('p.ahora::time');
    expect(COMPARISON_SQL).toContain('p.ayer::date + (p.ahora::time - time');
  });
});

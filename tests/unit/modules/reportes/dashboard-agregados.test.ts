import { describe, expect, it } from 'vitest';
import { COMPARISON_SQL } from '@/modules/reportes/dashboard/consultas';

/**
 * La comparativa del dashboard se resolvia con diez sub-consultas sobre
 * `ventas` y `servicios`, cada una con su propio rango y su propia
 * conversion de la columna de fecha. Estas pruebas fijan la forma agregada:
 * una sola lectura de cada tabla, con la ventana acotada por fecha.
 */
describe('comparativa agregada del dashboard', () => {
  it('lee ventas una sola vez y servicios una sola vez', () => {
    const lecturesVentas = COMPARISON_SQL.match(/FROM ventas/g) ?? [];
    const lecturasServicios = COMPARISON_SQL.match(/FROM servicios/g) ?? [];

    expect(lecturesVentas).toHaveLength(1);
    expect(lecturasServicios).toHaveLength(1);
  });

  it('no usa sub-consultas escalares', () => {
    expect(COMPARISON_SQL).not.toMatch(/\(SELECT/);
  });

  it('acota la ventana por fecha en la clausula WHERE', () => {
    expect(COMPARISON_SQL).toContain('v.fecha_crea >= r.inicio_semana_previa');
    expect(COMPARISON_SQL).toContain('v.fecha_crea < r.fin_semana');
    expect(COMPARISON_SQL).toContain('s.fecha_crea >= r.dia_ayer');
    expect(COMPARISON_SQL).toContain('s.fecha_crea < r.hoy');
  });

  it('expresa la comparacion a la misma hora sobre el valor ya acotado', () => {
    // El corte se calcula en la CTE de rangos, no comparando la hora del dia
    // de cada fila: asi el rango por fecha puede apoyarse en el indice.
    expect(COMPARISON_SQL).toContain('AS corte_hoy');
    expect(COMPARISON_SQL).toContain('AS corte_ayer');
    expect(COMPARISON_SQL).toContain('v.fecha_crea <= r.corte_hoy');
    expect(COMPARISON_SQL).toContain('v.fecha_crea <= r.corte_ayer');
    expect(COMPARISON_SQL).not.toMatch(/CAST\(v\.fecha_crea AS time\)/);
  });

  it('mantiene las diez magnitudes de la comparativa', () => {
    const alias = [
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

    for (const nombre of alias) {
      expect(COMPARISON_SQL).toContain('AS ' + nombre);
    }
  });
});

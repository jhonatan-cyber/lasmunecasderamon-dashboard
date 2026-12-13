import { describe, expect, it } from 'vitest';
import {
  construirEjeMensual,
  etiquetaDePeriodo,
  type FilaMensual
} from '@/components/dashboard/eje-mensual';

const fila = (mes: string, total: number): FilaMensual => ({
  mes,
  total,
  cantidad_ventas: 1
});

describe('eje mensual del grafico de ventas', () => {
  it('coloca cada mes en su ranura cuando la ventana es de un solo ano', () => {
    const filas = ['2026-01', '2026-02', '2026-03', '2026-12'].map(mes => fila(mes, 100));
    const eje = construirEjeMensual(filas, 50);

    expect(eje).toHaveLength(12);
    expect(eje[0]).toMatchObject({ label: 'ENE', ventas: 100 });
    expect(eje[1]).toMatchObject({ label: 'FEB', ventas: 100 });
    expect(eje[2]).toMatchObject({ label: 'MAR', ventas: 100 });
    expect(eje[11]).toMatchObject({ label: 'DIC', ventas: 100 });
    // Un mes sin ventas queda en cero, en su propia ranura.
    expect(eje[3]).toMatchObject({ label: 'ABR', ventas: 0 });
  });

  it('no pisa dos meses con el mismo nombre cuando la ventana cruza el cambio de ano', () => {
    const filas = [fila('2025-12', 999), fila('2026-12', 1200)];
    const eje = construirEjeMensual(filas, 100);

    // Una ranura por mes, en orden cronologico: el mes mas reciente no se pierde.
    expect(eje).toHaveLength(2);
    expect(eje.map(punto => punto.ventas)).toEqual([999, 1200]);
    expect(eje.reduce((suma, punto) => suma + punto.ventas, 0)).toBe(2199);
    expect(eje[0].anio).toBe('2025');
    expect(eje[1].anio).toBe('2026');
  });

  it('el encabezado declara el rango de anos cuando la ventana cruza el cambio', () => {
    expect(etiquetaDePeriodo([fila('2026-05', 1)], 2026)).toBe('AÑO 2026');
    expect(etiquetaDePeriodo([fila('2025-12', 1), fila('2026-12', 1)], 2026)).toBe('AÑO 2025 - 2026');
    expect(etiquetaDePeriodo([], 2026)).toBe('AÑO 2026');
  });
});

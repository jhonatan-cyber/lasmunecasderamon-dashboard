import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { DashboardPanel } from '@/components/dashboard/DashboardPanel';
import { formatRelativeTimestamp } from '@/components/dashboard/formatRelativeTimestamp';

const fuente = (relativa: string) => readFileSync(join(process.cwd(), relativa), 'utf8');

const USOS_DEL_PANEL = [
  'components/dashboard/ForecastInsights.tsx',
  'components/dashboard/TopPerformers.tsx',
  'components/dashboard/MiniSalesChart.tsx',
  'components/dashboard/DashboardView.tsx'
];

afterEach(cleanup);

describe('panel compartido del dashboard', () => {
  it('aplica la superficie comun a la tarjeta', () => {
    const { container } = render(<DashboardPanel>contenido</DashboardPanel>);

    const tarjeta = container.firstElementChild as HTMLElement;

    expect(tarjeta.className).toContain('rounded-2xl');
    expect(tarjeta.className).toContain('border-slate-200/60');
    expect(tarjeta.className).toContain('bg-white');
    expect(screen.getByText('contenido')).toBeInTheDocument();
  });

  it('expone titulo, descripcion y acciones', () => {
    render(
      <DashboardPanel title='Cierre Estimado' description='Por duracion historica' actions={<button>Actualizar</button>}>
        contenido
      </DashboardPanel>
    );

    expect(screen.getByText('Cierre Estimado')).toBeInTheDocument();
    expect(screen.getByText('Por duracion historica')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Actualizar' })).toBeInTheDocument();
  });

  it('los cuatro usos del panel migraron al componente compartido', () => {
    for (const ruta of USOS_DEL_PANEL) {
      const codigo = fuente(ruta);
      expect(codigo, ruta).toContain("from '@/components/dashboard/DashboardPanel'");
      expect(codigo, ruta).not.toContain('border-slate-200/60 bg-white');
    }
  });

  it('el tiempo relativo tiene una sola forma de salida', () => {
    const now = new Date('2026-11-25T12:00:00.000Z').getTime();

    expect(formatRelativeTimestamp('2026-11-25T11:56:00.000Z', now)).toBe('hace 4 min');
    expect(fuente('lib/utils/formatters.ts')).not.toContain('formatRelativeTime');
    expect(fuente('components/dashboard/RecentActivityCompact.tsx')).toContain(
      "from '@/components/dashboard/formatRelativeTimestamp'"
    );
  });

  it('la moneda del panel usa un solo formateador', () => {
    const codigo = fuente('components/dashboard/MiniSalesChart.tsx');

    expect(codigo).toContain('formatCurrencyCLP');
    expect(codigo).not.toContain('formatNumberCL');
  });
});

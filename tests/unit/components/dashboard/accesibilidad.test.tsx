import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const mocks = vi.hoisted(() => ({
  month: vi.fn(),
  week: vi.fn(),
  composite: undefined as unknown
}));

vi.mock('@/hooks/statistics/useSalesChart', () => ({
  useSalesByMonth: () => mocks.month(),
  useSalesByWeek: () => mocks.week()
}));

vi.mock('recharts', () => ({
  BarChart: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  Bar: () => null,
  XAxis: () => null,
  YAxis: () => null,
  CartesianGrid: () => null,
  Tooltip: () => null,
  ResponsiveContainer: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  AreaChart: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  Area: () => null,
  Cell: () => null
}));

vi.mock('@/hooks/statistics/useDashboardComposite', () => ({
  useDashboardComposite: () => ({ data: mocks.composite, isLoading: false, error: null })
}));

import MiniSalesChart from '@/components/dashboard/MiniSalesChart';
import LoggedUsersCards from '@/components/dashboard/LoggedUsersCards';
import { MetricCard } from '@/components/shared/MetricCard';

const consultaOk = (data: unknown) => ({
  data,
  isLoading: false,
  isFetching: false,
  error: null,
  refetch: vi.fn()
});

const fuente = (relativa: string) => readFileSync(join(process.cwd(), relativa), 'utf8');

beforeEach(() => {
  mocks.month.mockReturnValue(
    consultaOk({
      year: 2026,
      data: [{ mes: '2026-05', total: 100, cantidad_ventas: 2 }],
      summary: { totalVentas: 100, promedioMensual: 100 }
    })
  );
  mocks.week.mockReturnValue(consultaOk(null));
  mocks.composite = {
    loggedUsers: {
      anfitrionas: {
        logueadas: 1,
        total: 2,
        porcentaje: 50,
        usuarios: [{ id_usuario: '1', nick: 'persona' }]
      },
      garzones: { logueadas: 1, total: 2, porcentaje: 50, usuarios: [] },
      cajeros: { logueadas: 0, total: 1, porcentaje: 0, usuarios: [] },
      barman: { logueadas: 0, total: 1, porcentaje: 0, usuarios: [] }
    }
  };
});

afterEach(cleanup);

describe('accesibilidad del panel de dashboard', () => {
  it('el conmutador de modo declara su estado presionado', () => {
    render(<MiniSalesChart />);

    const mensual = screen.getByRole('button', { name: 'Mensual' });
    const semanal = screen.getByRole('button', { name: 'Semanal' });

    expect(mensual).toHaveAttribute('aria-pressed', 'true');
    expect(semanal).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(semanal);

    expect(screen.getByRole('button', { name: 'Mensual' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    expect(screen.getByRole('button', { name: 'Semanal' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('no deja atributos title nativos en las tarjetas de personal', () => {
    const { container } = render(<LoggedUsersCards />);

    expect(container.querySelectorAll('[title]')).toHaveLength(0);
    expect(screen.getByText('persona')).toBeInTheDocument();
  });

  it('las tarjetas de metricas no escalan al pasar el cursor', () => {
    const { container } = render(<MetricCard icon={<span />} label='Etiqueta' value='42' />);

    const conEscala = Array.from(container.querySelectorAll('*')).filter(elemento =>
      elemento.className.includes('hover:scale')
    );

    expect(conEscala).toHaveLength(0);
  });

  it('ninguna tarjeta ni chip del panel aplica una escala de hovered', () => {
    expect(fuente('components/shared/MetricCard.tsx')).not.toContain('hover:scale');
    expect(fuente('components/dashboard/LocalAndPending.tsx')).not.toContain('hover:scale');
  });

  it('los textos pequenos del panel usan un color con contraste suficiente', () => {
    const miniSales = fuente('components/dashboard/MiniSalesChart.tsx');
    const forecast = fuente('components/dashboard/ForecastInsights.tsx');

    expect(miniSales).not.toMatch(/text-\[(8|9)px\][^'"`]*text-slate-400/);
    expect(forecast).not.toMatch(/text-\[(8|9)px\][^'"`]*text-slate-400/);
  });
});

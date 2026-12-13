import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  month: vi.fn(),
  week: vi.fn(),
  weekEnabled: [] as boolean[]
}));

vi.mock('@/hooks/statistics/useSalesChart', () => ({
  useSalesByMonth: () => mocks.month(),
  useSalesByWeek: (_offset: number, enabled?: boolean) => {
    mocks.weekEnabled.push(enabled ?? true);
    return mocks.week();
  }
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

import MiniSalesChart from '@/components/dashboard/MiniSalesChart';

const consultaOk = (data: unknown) => ({
  data,
  isLoading: false,
  isFetching: false,
  error: null,
  refetch: vi.fn()
});

beforeEach(() => {
  mocks.weekEnabled = [];
  mocks.month.mockReturnValue(
    consultaOk({
      year: 2026,
      data: [{ mes: '2026-05', total: 100, cantidad_ventas: 2 }],
      summary: { totalVentas: 100, promedioMensual: 100 }
    })
  );
  mocks.week.mockReturnValue(consultaOk(null));
});
afterEach(cleanup);

describe('grafico de ventas', () => {
  it('muestra un aviso con reintento cuando la carga falla', () => {
    const refetch = vi.fn();
    mocks.month.mockReturnValue({
      data: undefined,
      isLoading: false,
      isFetching: false,
      error: new Error('fallo'),
      refetch
    });

    render(<MiniSalesChart />);

    expect(screen.getByRole('alert')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(refetch).toHaveBeenCalled();
  });

  it('no pide el modo que no se esta mirando', () => {
    render(<MiniSalesChart />);

    expect(mocks.weekEnabled.every(activo => activo === false)).toBe(true);
  });
});

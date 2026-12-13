import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  data: undefined as unknown,
  isLoading: false,
  error: null as unknown
}));

vi.mock('@/hooks/statistics/useDashboardComposite', () => ({
  useDashboardComposite: () => ({
    data: mocks.data,
    isLoading: mocks.isLoading,
    error: mocks.error
  })
}));

import CriticalMetrics from '@/components/dashboard/CriticalMetrics';

const tendencia = (percentChange: number) => ({
  current: 100,
  previous: 80,
  delta: 20,
  percentChange,
  direction: 'up' as const
});

beforeEach(() => {
  mocks.isLoading = false;
  mocks.error = null;
  mocks.data = {
    cajaStats: {
      monto_apertura: 20000,
      total_ventas: 150000,
      total_servicios: 40000,
      balance_total: 195000
    },
    insights: {
      comparisons: {
        salesToday: tendencia(12),
        servicesToday: tendencia(5),
        movementToday: tendencia(8)
      },
      localStatus: {
        orders: { open: 0 },
        services: { expiringSoon: 0 }
      }
    }
  };
});
afterEach(cleanup);

describe('alcance de las KPIs criticas', () => {
  it('declara que las ventas son de la caja abierta', () => {
    render(<CriticalMetrics />);

    expect(screen.getByText('Ventas de la caja')).toBeInTheDocument();
    expect(screen.getByText('Ventas cobradas en la caja abierta')).toBeInTheDocument();
  });

  it('declara que los servicios son los finalizados de la caja', () => {
    render(<CriticalMetrics />);

    expect(screen.getByText('Servicios realizados')).toBeInTheDocument();
    expect(screen.getByText('Servicios finalizados en la caja abierta')).toBeInTheDocument();
  });

  it('la variacion dice contra que se compara', () => {
    render(<CriticalMetrics />);

    expect(screen.getByLabelText('Variación de hoy contra ayer: 12%')).toBeInTheDocument();
  });

  it('el flujo de caja es el balance menos la apertura', () => {
    render(<CriticalMetrics />);

    expect(screen.getByText('Entradas del turno, sin el monto de apertura')).toBeInTheDocument();
    expect(screen.getByText('$175.000')).toBeInTheDocument();
  });
});

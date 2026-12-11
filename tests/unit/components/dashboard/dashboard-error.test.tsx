import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/hooks/statistics/useDashboardComposite', () => ({
  useDashboardComposite: () => ({
    data: undefined,
    isLoading: false,
    error: new Error('Fallo interno del servidor con detalle tecnico'),
    refetch: vi.fn()
  })
}));

import LoggedUsersCards from '@/components/dashboard/LoggedUsersCards';
import { DashboardError } from '@/components/dashboard/DashboardFeedback';

afterEach(cleanup);

describe('estado de error del panel', () => {
  it('el aviso de error ofrece reintento', () => {
    const reintentar = vi.fn();
    render(<DashboardError onRetry={reintentar}>No se pudo cargar.</DashboardError>);

    const boton = screen.getByRole('button', { name: 'Reintentar' });
    fireEvent.click(boton);

    expect(reintentar).toHaveBeenCalledOnce();
  });

  it('el error del personal se muestra una sola vez y sin el detalle tecnico', () => {
    render(<LoggedUsersCards />);

    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByText(/No se pudieron cargar las estadisticas/)).toBeInTheDocument();
    expect(screen.queryByText(/detalle tecnico/)).not.toBeInTheDocument();
  });
});

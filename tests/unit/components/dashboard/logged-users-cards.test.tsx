import { afterEach, describe, expect, it, vi } from 'vitest';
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

import LoggedUsersCards from '@/components/dashboard/LoggedUsersCards';

const rol = (logueadas: number, total: number) => ({
  logueadas,
  total,
  porcentaje: 50,
  usuarios: [{ id_usuario: '1', nick: 'persona' }]
});

afterEach(cleanup);

describe('tarjetas de personal en local', () => {
  it('muestran los datos que trae el composite', () => {
    mocks.data = {
      loggedUsers: {
        anfitrionas: rol(2, 4),
        garzones: rol(1, 3),
        cajeros: rol(1, 2),
        barman: rol(0, 1)
      }
    };

    render(<LoggedUsersCards />);

    expect(screen.getByText('Anfitrionas')).toBeInTheDocument();
    expect(screen.getByText('Garzones')).toBeInTheDocument();
    expect(screen.getByText('Cajeros')).toBeInTheDocument();
    expect(screen.getByText('Barman')).toBeInTheDocument();
  });

  it('no pide la ruta de personal: la informacion viene en el composite', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    mocks.data = {
      loggedUsers: {
        anfitrionas: rol(1, 2),
        garzones: rol(1, 2),
        cajeros: rol(1, 2),
        barman: rol(1, 2)
      }
    };

    render(<LoggedUsersCards />);

    const rutas = fetchMock.mock.calls.map(([url]) => String(url));
    expect(rutas.some(url => url.includes('/api/stats/logged-users'))).toBe(false);
    vi.unstubAllGlobals();
  });
});

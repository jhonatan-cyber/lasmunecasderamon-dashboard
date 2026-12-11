// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Alcance del composite del panel.
 *
 * Se mockean `withRoute` (para entregar un usuario con permisos concretos) y
 * la caché (para ver la clave que se compone). La lógica de alcance y el
 * servicio son reales: lo que se prueba es el contrato entre permisos,
 * payload y clave de caché.
 */

const mocks = vi.hoisted(() => ({
  usuario: { role: 'barman', permissions: {} } as {
    role: string;
    permissions: Record<string, Record<string, boolean>>;
  },
  getOrFetch: vi.fn(),
  getDashboardComposite: vi.fn()
}));

vi.mock('@/lib/api/withRoute', () => ({
  withRoute: (configOrHandler: unknown, maybeHandler?: unknown) => {
    const handler = (typeof configOrHandler === 'function' ? configOrHandler : maybeHandler) as (
      request: Request,
      contexto: unknown
    ) => Promise<Response>;
    return async (request: Request) => handler(request, { user: mocks.usuario, params: {} });
  }
}));

vi.mock('@/lib/cache/dashboardCache', async () => {
  const real = await import('@/lib/cache/dashboardCacheKeys');
  return {
    ...real,
    DashboardCache: { getOrFetch: mocks.getOrFetch }
  };
});

vi.mock('@/modules/reportes/dashboard/repositorio', () => ({
  StatsRepository: { getDashboardComposite: mocks.getDashboardComposite }
}));

import { GET } from '@/app/api/dashboard/composite/route';
import { DASHBOARD_CACHE_KEYS } from '@/lib/cache/dashboardCacheKeys';

const COMPOSITE = {
  insights: { localStatus: { cash: { openRegisters: 1 } } },
  cajaStats: { monto_apertura: 100000, efectivo_en_caja: 120000 },
  loggedUsers: {},
  timers: [],
  rooms: [],
  recentActivity: [],
  pendingItems: {}
};

const peticion = () => new Request('http://localhost/api/dashboard/composite');

beforeEach(() => {
  vi.clearAllMocks();
  mocks.usuario = { role: 'cajero', permissions: {} };
  mocks.getDashboardComposite.mockResolvedValue(COMPOSITE);
  mocks.getOrFetch.mockImplementation(async (clave: string, obtener: () => Promise<unknown>) => ({
    data: await obtener(),
    fromCache: false,
    cacheMs: 0
  }));
});

describe('alcance del composite del panel', () => {
  it('quien no tiene permiso de caja no recibe el estado de caja', async () => {
    mocks.usuario = {
      role: 'barman',
      permissions: { dashboard: { read: true }, finances: { read: false } }
    };

    const respuesta = await GET(peticion());
    const cuerpo = await respuesta.json();

    expect(cuerpo.data.cajaStats).toBeNull();
    expect(mocks.getDashboardComposite).toHaveBeenCalledTimes(1);
  });

  it('el alcance se deriva de los permisos del usuario', async () => {
    mocks.usuario = {
      role: 'cajero',
      permissions: { dashboard: { read: true }, finances: { read: true } }
    };

    const respuesta = await GET(peticion());
    const cuerpo = await respuesta.json();

    expect(cuerpo.data.cajaStats).toEqual(COMPOSITE.cajaStats);
  });

  it('el administrador tiene alcance completo aunque no traiga el permiso', async () => {
    mocks.usuario = { role: 'administrador', permissions: {} };

    const respuesta = await GET(peticion());
    const cuerpo = await respuesta.json();

    expect(cuerpo.data.cajaStats).toEqual(COMPOSITE.cajaStats);
  });

  it('los alcances no comparten la misma clave de caché', async () => {
    mocks.usuario = {
      role: 'barman',
      permissions: { dashboard: { read: true }, finances: { read: false } }
    };
    await GET(peticion());
    const claveOperacional = mocks.getOrFetch.mock.calls[0][0];

    mocks.usuario = {
      role: 'cajero',
      permissions: { dashboard: { read: true }, finances: { read: true } }
    };
    await GET(peticion());
    const claveCompleta = mocks.getOrFetch.mock.calls[1][0];

    expect(claveOperacional).toBe(DASHBOARD_CACHE_KEYS.COMPOSITE('operacional'));
    expect(claveCompleta).toBe(DASHBOARD_CACHE_KEYS.COMPOSITE('completo'));
    expect(claveOperacional).not.toBe(claveCompleta);
  });
});

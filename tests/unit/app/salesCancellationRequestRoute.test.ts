// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Adaptador HTTP de solicitudes de anulación de ventas.
 *
 * La ruta es pública porque la página de confirmación de WhatsApp abre con el token
 * del enlace y sin sesión. Ese permiso NO cubre `list=true`: la consulta del listado
 * devuelve el token de cada solicitud pendiente, y con un token cualquiera se puede
 * confirmar la anulación en `/api/sales/process-cancellation`. Si alguien vuelve a
 * dejar el listado sin sesión, estas pruebas fallan.
 */

const ventas = vi.hoisted(() => ({
  listarSolicitudesPendientes: vi.fn(),
  obtenerSolicitudPorToken: vi.fn()
}));
const auth = vi.hoisted(() => ({ getAuth: vi.fn() }));

vi.mock('@/lib/api/withRoute', () => ({
  withPublicRoute: (handler: unknown) => handler,
  withRoute: (configOrHandler: unknown, maybeHandler?: unknown) =>
    typeof configOrHandler === 'function' ? configOrHandler : maybeHandler
}));
vi.mock('@/modules/ventas', () => ventas);
vi.mock('@/lib/auth/auth-app', () => auth);

import { GET } from '@/app/api/sales/cancellation-request/route';

type Handler = (request: Request) => Promise<Response>;

const handler = GET as unknown as Handler;

function pedir(query: string) {
  return handler(new Request(`http://localhost/api/sales/cancellation-request${query}`));
}

const SOLICITUD = {
  id: 'sol-1',
  token: 'token-pendiente',
  codigo: 'VTA-001',
  cliente_nombre: 'Ana Pérez',
  estado: 'pendiente'
};

beforeEach(() => {
  vi.clearAllMocks();
  ventas.listarSolicitudesPendientes.mockResolvedValue([SOLICITUD]);
  ventas.obtenerSolicitudPorToken.mockResolvedValue([SOLICITUD]);
  auth.getAuth.mockResolvedValue(null);
});

describe('GET /api/sales/cancellation-request', () => {
  it('sin token ni list responde 400 y no toca la base', async () => {
    const response = await pedir('');

    expect(response.status).toBe(400);
    expect(ventas.listarSolicitudesPendientes).not.toHaveBeenCalled();
  });

  it('no entrega el listado de solicitudes sin sesión', async () => {
    const response = await pedir('?list=true');

    expect(response.status).toBe(401);
    expect(ventas.listarSolicitudesPendientes).not.toHaveBeenCalled();
  });

  it('entrega el listado a una sesión válida', async () => {
    auth.getAuth.mockResolvedValue({ id: 'user-1', role: 'administrador' });

    const response = await pedir('?list=true');
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.solicitudes).toEqual([SOLICITUD]);
  });

  it('sirve el detalle por token sin sesión, que es el enlace de WhatsApp', async () => {
    const response = await pedir('?token=token-pendiente');
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.solicitud).toEqual(SOLICITUD);
    expect(ventas.listarSolicitudesPendientes).not.toHaveBeenCalled();
  });

  it('responde 404 cuando el token ya se usó o no existe', async () => {
    ventas.obtenerSolicitudPorToken.mockResolvedValue([]);

    const response = await pedir('?token=token-vencido');

    expect(response.status).toBe(404);
  });
});

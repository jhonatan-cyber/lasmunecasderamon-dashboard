// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Resumen del usuario (`/api/users/me/stats`).
 *
 * Se mockean `withRoute` (auth y mapeo de errores) y los módulos: acá se prueba
 * que `totalAsistencias` cuenta marcas impagas (estado 1 y sin fecha de pago)
 * del mes en curso, no todas las filas que devuelve el detalle.
 */

const asistencia = vi.hoisted(() => ({ listarAsistenciasDeUsuario: vi.fn() }));
const personal = vi.hoisted(() => ({
  TipService: { getByUser: vi.fn() },
  getAnticipoBalances: vi.fn()
}));
const operacion = vi.hoisted(() => ({ ServiceService: { getByUser: vi.fn() } }));
const identidad = vi.hoisted(() => ({ obtenerResumenUsuario: vi.fn() }));

vi.mock('@/lib/api/withRoute', () => ({
  withRoute: (configOrHandler: unknown, maybeHandler?: unknown) => {
    const handler = (typeof configOrHandler === 'function' ? configOrHandler : maybeHandler) as (
      request: Request,
      contexto: unknown
    ) => Promise<Response>;
    return async (request: Request) => {
      try {
        return await handler(request, {
          user: { id: 'user-1', name: 'Ana', lastName: 'Pérez', nick: 'anita' },
          params: {}
        });
      } catch (error) {
        return ApiResponse.error(error as Error);
      }
    };
  }
}));
vi.mock('@/modules/asistencia', () => asistencia);
vi.mock('@/modules/personal', () => personal);
vi.mock('@/modules/operacion', () => operacion);
vi.mock('@/modules/identidad', () => identidad);

import { ApiResponse } from '@/lib/api/api-response';
import { GET } from '@/app/api/users/me/stats/route';

type Handler = (request: Request) => Promise<Response>;

const balances = {
  montoMaximo: 0,
  montoAsistencia: 0,
  montoComision: 0,
  montoComisionVenta: 0,
  montoComisionServicio: 0,
  montoPropina: 0,
  montoHorasExtras: 0,
  montoGratificaciones: 0,
  montoAnticipos: 0
};

beforeEach(() => {
  vi.clearAllMocks();
  asistencia.listarAsistenciasDeUsuario.mockResolvedValue([]);
  personal.TipService.getByUser.mockResolvedValue([]);
  personal.getAnticipoBalances.mockResolvedValue(balances);
  operacion.ServiceService.getByUser.mockResolvedValue([]);
  identidad.obtenerResumenUsuario.mockResolvedValue({
    nombre: 'Ana',
    apellido: 'Pérez',
    nick: 'anita'
  });
});

describe('GET /api/users/me/stats', () => {
  it('cuenta solo las marcas impagas del mes en curso', async () => {
    asistencia.listarAsistenciasDeUsuario.mockResolvedValue([
      { estado: 1, fecha_pago: null },
      { estado: '1', fecha_pago: null },
      { estado: 1, fecha_pago: '2026-12-01T10:00:00Z' },
      { estado: 0, fecha_pago: '2026-11-20T10:00:00Z' }
    ]);

    const response = await (GET as unknown as Handler)(
      new Request('http://localhost/api/users/me/stats')
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.data.stats.totalAsistencias).toBe(2);
    expect(asistencia.listarAsistenciasDeUsuario).toHaveBeenCalledWith(
      'user-1',
      'detalle',
      expect.any(String),
      expect.any(String)
    );
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';

vi.hoisted(() => {
  process.env.JWT_SECRET = 'test-secret-that-is-long-enough-for-validation';
});

vi.mock('@/lib/api/api-response', () => ({
  ApiResponse: {
    unauthorized: vi.fn(() => Response.json({ success: false }, { status: 401 })),
    forbidden: vi.fn(() => Response.json({ success: false }, { status: 403 })),
    validationError: vi.fn(() => Response.json({ success: false }, { status: 400 })),
    error: vi.fn(() => Response.json({ success: false }, { status: 500 }))
  }
}));

vi.mock('@/modules/auditoria/errores/servicio', () => ({
  ErrorLogService: { log: vi.fn().mockResolvedValue(undefined) }
}));

let mockAuthUser: any = null;
vi.mock('@/lib/auth/auth-app', () => ({
  getAuth: vi.fn().mockImplementation(() => mockAuthUser)
}));

vi.mock('@/lib/utils/logger', () => {
  const mocks = {
    error: vi.fn(),
    captureException: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn()
  };
  return {
    logger: mocks,
    auditLogger: {
      login: vi.fn(),
      logout: vi.fn(),
      dataAccess: vi.fn(),
      securityEvent: vi.fn(),
      error: vi.fn()
    },
    default: mocks,
    setRequestId: vi.fn(),
    getRequestId: vi.fn(() => 'test-request-id'),
    clearRequestId: vi.fn()
  };
});

vi.mock('@/lib/api/date-response', () => ({
  normalizeJsonResponseDates: (r: any) => r
}));

const sse = vi.hoisted(() => ({ sendNotificationToAll: vi.fn() }));
vi.mock('@/lib/api/sseService', () => sse);

vi.mock('next/server', () => ({
  NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) }
}));

import { withRoute, withPublicRoute } from '@/lib/api/withRoute';
import { ErrorLogService } from '@/modules/auditoria/errores/servicio';
import { ApiResponse } from '@/lib/api/api-response';
import { sendNotificationToAll } from '@/lib/api/sseService';

const okHandler = (_req: Request, _ctx: { params: any }) =>
  Promise.resolve(Response.json({ success: true }));

describe('withRoute middleware', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthUser = null;
  });

  describe('realtime invalidation', () => {
    it('notifies all modules after an authenticated write without a permission module', async () => {
      mockAuthUser = { id: 'admin-1', role: 'administrador', permissions: {} };
      const wrapped = withRoute({ auth: true, access: 'administrator' }, async () =>
        Response.json({ success: true })
      );

      const response = await wrapped(
        new Request('http://localhost/api/roles/setup', { method: 'POST' }),
        { params: {} }
      );

      expect(response.status).toBe(200);
      expect(sendNotificationToAll).toHaveBeenCalledWith('resource_updated', { module: 'system' });
    });

    it('does not notify for reads or failed writes', async () => {
      mockAuthUser = { id: 'admin-1', role: 'administrador', permissions: {} };
      const wrapped = withRoute(
        { auth: true, access: 'administrator' },
        async (_request, _context) => Response.json({ success: false }, { status: 409 })
      );

      await wrapped(new Request('http://localhost/api/roles/setup'), { params: {} });
      await wrapped(new Request('http://localhost/api/roles/setup', { method: 'POST' }), {
        params: {}
      });

      expect(sendNotificationToAll).not.toHaveBeenCalled();
    });
  });

  describe('withPublicRoute', () => {
    it('calls handler without auth', async () => {
      const wrapped = withPublicRoute(okHandler);
      const res = await wrapped(new Request('http://localhost/test'), { params: {} });
      await expect(res.json()).resolves.toEqual({ success: true });
    });

    it('reuses the incoming request ID in the response', async () => {
      const wrapped = withPublicRoute(okHandler);
      const res = await wrapped(
        new Request('http://localhost/test', { headers: { 'x-request-id': 'request-123' } }),
        { params: {} }
      );

      expect(res.headers.get('x-request-id')).toBe('request-123');
    });

    it('includes the request ID in early validation error responses', async () => {
      const wrapped = withPublicRoute(okHandler);
      const res = await wrapped(
        new Request('http://localhost/test', {
          method: 'POST',
          headers: {
            'content-type': 'text/plain',
            'x-request-id': 'validation-request-123'
          }
        }),
        { params: {} }
      );

      expect(res.status).toBe(400);
      expect(res.headers.get('x-request-id')).toBe('validation-request-123');
    });
  });

  describe('auth guard', () => {
    it('returns 401 when auth required but no user', async () => {
      const wrapped = withRoute({ auth: true, access: 'authenticated' }, okHandler);
      await wrapped(new Request('http://localhost/test'), { params: {} });
      expect(ApiResponse.unauthorized).toHaveBeenCalled();
    });

    it('passes user to handler when authenticated', async () => {
      mockAuthUser = { id: 'user-1', role: 'cajero', permissions: {} };
      const handler = vi.fn().mockResolvedValue(Response.json({ success: true }));
      const wrapped = withRoute({ auth: true, access: 'authenticated' }, handler as any);
      await wrapped(new Request('http://localhost/test'), { params: {} });
      expect(handler).toHaveBeenCalledWith(
        expect.any(Request),
        expect.objectContaining({ user: mockAuthUser })
      );
    });
  });

  describe('permission guard', () => {
    it.each(['read', 'write', 'process'] as const)(
      'bloquea advances.%s del barman con permisos antiguos',
      async action => {
        mockAuthUser = {
          id: 'barman-1',
          role: 'Barman',
          permissions: { advances: { read: true, write: true, process: true } }
        };
        const handler = vi.fn();
        const wrapped = withRoute({ auth: true, module: 'advances', action }, handler);
        await wrapped(new Request('http://localhost/api/advances'), { params: {} });
        expect(ApiResponse.forbidden).toHaveBeenCalled();
        expect(handler).not.toHaveBeenCalled();
      }
    );
    it('rechaza ventas del barman aunque tenga permisos antiguos', async () => {
      mockAuthUser = { id: 'barman-1', role: 'Barman', permissions: { sales: { write: true } } };
      const handler = vi.fn().mockResolvedValue(Response.json({ success: true }));
      const wrapped = withRoute({ auth: true, module: 'sales', action: 'write' }, handler);
      await wrapped(new Request('http://localhost/api/sales', { method: 'POST' }), { params: {} });
      expect(ApiResponse.forbidden).toHaveBeenCalled();
      expect(handler).not.toHaveBeenCalled();
    });

    it('permite al barman crear pedidos', async () => {
      mockAuthUser = { id: 'barman-1', role: 'Barman', permissions: { orders: { write: true } } };
      const wrapped = withRoute({ auth: true, module: 'orders', action: 'write' }, okHandler);
      const res = await wrapped(new Request('http://localhost/api/orders', { method: 'POST' }), {
        params: {}
      });
      await expect(res.json()).resolves.toEqual({ success: true });
      expect(ApiResponse.forbidden).not.toHaveBeenCalled();
    });

    it('returns 403 when user lacks module permission', async () => {
      mockAuthUser = {
        id: 'user-1',
        role: 'cajero',
        permissions: { users: { read: true, write: false, delete: false } }
      };
      const wrapped = withRoute({ auth: true, module: 'users', action: 'write' }, okHandler);
      await wrapped(new Request('http://localhost/test'), { params: {} });
      expect(ApiResponse.forbidden).toHaveBeenCalledWith('Permisos insuficientes');
    });

    it('calls handler when user has permission', async () => {
      mockAuthUser = {
        id: 'user-1',
        role: 'cajero',
        permissions: { users: { read: true, write: true, delete: false } }
      };
      const handler = vi.fn().mockResolvedValue(Response.json({ success: true }));
      const wrapped = withRoute({ auth: true, module: 'users', action: 'write' }, handler as any);
      await wrapped(new Request('http://localhost/test'), { params: {} });
      expect(handler).toHaveBeenCalled();
    });

    it('cash_register.view no concede acceso a los detalles de caja', async () => {
      mockAuthUser = {
        id: 'user-1',
        role: 'cajero',
        permissions: { finances: { read: true, write: false, delete: false, view_details: false } }
      };
      const handler = vi.fn().mockResolvedValue(Response.json({ success: true }));
      const wrapped = withRoute(
        { auth: true, module: 'finances', action: 'view_details' },
        handler
      );

      await wrapped(new Request('http://localhost/api/cash-register/bar-sales'), { params: {} });

      expect(ApiResponse.forbidden).toHaveBeenCalledWith('Permisos insuficientes');
      expect(handler).not.toHaveBeenCalled();
    });

    it('permite ver detalles de caja cuando el rol tiene view_details', async () => {
      mockAuthUser = {
        id: 'user-1',
        role: 'cajero',
        permissions: { finances: { read: true, write: false, delete: false, view_details: true } }
      };
      const handler = vi.fn().mockResolvedValue(Response.json({ success: true }));
      const wrapped = withRoute(
        { auth: true, module: 'finances', action: 'view_details' },
        handler
      );

      await wrapped(new Request('http://localhost/api/cash-register/bar-sales'), { params: {} });

      expect(handler).toHaveBeenCalled();
    });

    it('allows administrador role for any permission', async () => {
      mockAuthUser = {
        id: 'admin-1',
        role: 'administrador',
        permissions: { users: { read: true, write: false, delete: false } }
      };
      const handler = vi.fn().mockResolvedValue(Response.json({ success: true }));
      const wrapped = withRoute({ auth: true, module: 'users', action: 'write' }, handler as any);
      await wrapped(new Request('http://localhost/test'), { params: {} });
      expect(handler).toHaveBeenCalled();
    });
  });

  describe('admin-only guard', () => {
    it('rechaza a un rol distinto de administrador', async () => {
      mockAuthUser = { id: 'user-1', role: 'cajero', permissions: {} };
      const handler = vi.fn().mockResolvedValue(Response.json({ success: true }));
      const wrapped = withRoute({ auth: true, access: 'administrator' }, handler as any);
      await wrapped(new Request('http://localhost/test'), { params: {} });
      expect(ApiResponse.forbidden).toHaveBeenCalled();
      expect(handler).not.toHaveBeenCalled();
    });

    it('permite al administrador', async () => {
      mockAuthUser = { id: 'admin-1', role: 'administrador', permissions: {} };
      const handler = vi.fn().mockResolvedValue(Response.json({ success: true }));
      const wrapped = withRoute({ auth: true, access: 'administrator' }, handler as any);
      await wrapped(new Request('http://localhost/test'), { params: {} });
      expect(handler).toHaveBeenCalled();
    });

    it('deja pasar a cualquier rol en una ruta de sesion', async () => {
      mockAuthUser = { id: 'user-1', role: 'anfitriona', permissions: {} };
      const handler = vi.fn().mockResolvedValue(Response.json({ success: true }));
      const wrapped = withRoute({ auth: true, access: 'authenticated' }, handler as any);
      await wrapped(new Request('http://localhost/test'), { params: {} });
      expect(handler).toHaveBeenCalled();
    });
  });

  describe('error handling', () => {
    it('returns ZodError as validation error', async () => {
      const wrapped = withRoute({}, () =>
        Promise.reject(
          new ZodError([
            { code: 'invalid_type', expected: 'string', path: ['name'], message: 'Expected string' }
          ])
        )
      );
      await wrapped(new Request('http://localhost/test'), { params: {} });
      expect(ApiResponse.validationError).toHaveBeenCalled();
    });

    it('returns generic error for unknown errors', async () => {
      const wrapped = withRoute({}, () => Promise.reject(new Error('something broke')));
      const res = await wrapped(
        new Request('http://localhost/test', {
          headers: { 'x-request-id': 'error-request-123' }
        }),
        { params: {} }
      );

      expect(ApiResponse.error).toHaveBeenCalled();
      expect(res.status).toBe(500);
      expect(res.headers.get('x-request-id')).toBe('error-request-123');
    });

    it('logs DB connection errors without writing to ErrorLogService', async () => {
      const wrapped = withRoute({}, () => {
        const e = new Error('db down');
        (e as any).code = 'ECONNREFUSED';
        return Promise.reject(e);
      });
      await wrapped(new Request('http://localhost/test'), { params: {} });
      expect(ErrorLogService.log).not.toHaveBeenCalled();
    });
  });
});

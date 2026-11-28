import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useSales } from '@/hooks/cash-register/useSales';
import { showErrorToast } from '@/lib/utils/toastUtils';

vi.mock('@/hooks/shared/useGenericFetch', () => ({
  useGenericFetch: () => ({ data: [], isLoading: false, refetch: vi.fn(), setData: vi.fn() })
}));
vi.mock('@/lib/utils/toastUtils', () => ({ showErrorToast: vi.fn() }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
describe('error al generar una venta', () => {
  it('muestra el motivo real del backend en vez de un error genérico', async () => {
    const message = 'Hay anfitrionas seleccionadas que no estan logueadas en el local';
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({
          success: false,
          code: 'HOSTESS_NOT_LOGGED_IN',
          error: { code: 'HOSTESS_NOT_LOGGED_IN', message }
        })
      })
    );
    const { result } = renderHook(useSales);
    await act(async () => {
      await result.current.createVenta({
        metodo_pago: 'efectivo',
        propina: 0,
        sub_total: 20000,
        total: 20000,
        detalles: [
          {
            producto_id: 'prod',
            precio: 20000,
            comision: 4000,
            cantidad: 1,
            sub_total: 20000,
            hostess_id: 'anf'
          }
        ],
        usuarios: ['anf']
      });
    });
    expect(showErrorToast).toHaveBeenCalledExactlyOnceWith(message);
    expect(result.current.error).toBe(message);
  });

  it('reutiliza la clave al reintentar una venta y crea otra para una nueva venta', async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error('Respuesta perdida'))
      .mockResolvedValue({
        ok: true,
        json: async () => ({ success: true, data: { estado: 'pendiente' } })
      });
    vi.stubGlobal('fetch', fetch);
    const { result } = renderHook(useSales);
    const venta = {
      metodo_pago: 'efectivo' as const,
      propina: 0,
      sub_total: 20000,
      total: 20000,
      detalles: [
        { producto_id: 'prod', precio: 20000, cantidad: 1, sub_total: 20000, comision: 0 }
      ],
      usuarios: []
    };

    await act(async () => {
      await result.current.createVenta(venta);
    });
    await act(async () => {
      await result.current.createVenta(venta);
    });
    await act(async () => {
      await result.current.createVenta(venta);
    });

    const keys = fetch.mock.calls.map(call => {
      const headers = call[1]?.headers as Record<string, string>;
      return headers['x-idempotency-key'];
    });
    expect(keys[0]).toMatch(/^[A-Za-z0-9._:-]{8,64}$/);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[1]);
  });
});

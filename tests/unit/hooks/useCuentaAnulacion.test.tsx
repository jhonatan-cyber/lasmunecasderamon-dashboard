import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { toast } from 'sonner';
import type { CuentaWithDetails } from '@/types/cuenta';
import { useCuentaAnulacion } from '@/hooks/accounts/useCuentaAnulacion';

const timerMocks = vi.hoisted(() => ({
  getTimerByServicioId: vi.fn(),
  stopTimerByServicioId: vi.fn()
}));

vi.mock('@/contexts/TimerContext', () => ({ useTimer: () => timerMocks }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

type HookOptions = Parameters<typeof useCuentaAnulacion>[0];

const cuenta = (overrides: Partial<CuentaWithDetails> & { id?: string | number } = {}) =>
  ({
    id_cuenta: 'cuenta-1',
    codigo: 'CTA-1',
    total: 10000,
    cliente_id: 'cliente-1',
    cliente_nombre: 'Ana',
    usuarios: [{ usuario_nombre: 'Luna' }],
    ...overrides
  }) as CuentaWithDetails;

function renderAnulacion(overrides: Partial<HookOptions> = {}) {
  const options: HookOptions = {
    onRefresh: vi.fn(),
    onOrderStatusChange: vi.fn(),
    showConfirm: vi.fn().mockResolvedValue(true),
    ...overrides
  };
  return renderHook(() => useCuentaAnulacion(options));
}

function apiResponse(data: unknown, ok = true) {
  return { ok, json: async () => data };
}

function stubFetch(handler: () => unknown | Promise<unknown>) {
  const request = vi.fn(handler);
  vi.stubGlobal('fetch', request);
  return request;
}

beforeEach(() => {
  vi.clearAllMocks();
  timerMocks.getTimerByServicioId.mockReturnValue(null);
  timerMocks.stopTimerByServicioId.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('temporizadores de cuenta', () => {
  it('informa si no hay timer y pide confirmación antes de detener uno activo', async () => {
    const showConfirm = vi.fn().mockResolvedValue(false);
    const hook = renderAnulacion({ showConfirm });

    await act(async () => hook.result.current.handleFinalizarTemporizador(cuenta()));
    expect(toast.error).toHaveBeenCalledWith('La cuenta no tiene un temporizador activo');
    expect(showConfirm).not.toHaveBeenCalled();

    timerMocks.getTimerByServicioId.mockReturnValue({ id: 'timer-1' });
    await act(async () =>
      hook.result.current.handleFinalizarTemporizador(cuenta({ cliente_nombre: '' }))
    );
    expect(showConfirm).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Finalizar temporizador',
        confirmText: 'Sí, finalizar',
        type: 'question',
        message: expect.stringContaining('Cliente cliente-1')
      })
    );
    expect(timerMocks.stopTimerByServicioId).not.toHaveBeenCalled();
  });

  it('detiene timer con confirmación, ejecuta callbacks y maneja fallos', async () => {
    timerMocks.getTimerByServicioId.mockReturnValue({ id: 'timer-1' });
    const onRefresh = vi.fn();
    const onOrderStatusChange = vi.fn();
    const hook = renderAnulacion({ onRefresh, onOrderStatusChange });

    await act(async () => hook.result.current.handleFinalizarTemporizador(cuenta()));
    expect(timerMocks.stopTimerByServicioId).toHaveBeenCalledWith('cuenta-1');
    expect(toast.success).toHaveBeenCalledWith('Temporizador finalizado');
    expect(onRefresh).toHaveBeenCalledOnce();
    expect(onOrderStatusChange).toHaveBeenCalledOnce();

    timerMocks.stopTimerByServicioId.mockRejectedValueOnce(new Error('timer error'));
    await act(async () =>
      hook.result.current.handleFinalizarTemporizador(
        cuenta({ id_cuenta: undefined, id: 'legacy-id' })
      )
    );
    expect(timerMocks.stopTimerByServicioId).toHaveBeenCalledWith('legacy-id');
    expect(toast.error).toHaveBeenCalledWith('No se pudo finalizar el temporizador');
  });

  it('no detiene temporizadores cuando falta la cuenta y omite callbacks opcionales', async () => {
    timerMocks.getTimerByServicioId.mockReturnValue({ id: 'timer-1' });
    const showConfirm = vi.fn().mockResolvedValue(true);
    const hook = renderAnulacion({ showConfirm });

    await act(async () =>
      hook.result.current.handleFinalizarTemporizador(
        cuenta({ id_cuenta: undefined, id: 'legacy-id', usuarios: [] })
      )
    );

    expect(timerMocks.getTimerByServicioId).toHaveBeenCalledWith('legacy-id');
    expect(timerMocks.stopTimerByServicioId).toHaveBeenCalledWith('legacy-id');
    expect(toast.success).toHaveBeenCalledWith('Temporizador finalizado');
  });
});

describe('solicitar anulación', () => {
  it('bloquea cuentas con timer activo y abre el formulario para una cuenta disponible', async () => {
    timerMocks.getTimerByServicioId.mockReturnValue({ isActive: true });
    const hook = renderAnulacion();

    await act(async () => hook.result.current.handleSolicitarAnulacion(cuenta()));
    expect(toast.error).toHaveBeenCalledWith(
      'Finaliza el temporizador antes de solicitar la anulacion'
    );
    expect(hook.result.current.anulacionDialogOpen).toBe(false);

    timerMocks.getTimerByServicioId.mockReturnValue({ isActive: false });
    await act(async () =>
      hook.result.current.handleSolicitarAnulacion(cuenta({ id_cuenta: undefined, id: 2 }))
    );
    expect(timerMocks.getTimerByServicioId).toHaveBeenLastCalledWith('2');
    expect(hook.result.current.anulacionDialogOpen).toBe(true);
    expect(hook.result.current.cuentaParaAnular).toMatchObject({ id: 2 });
    expect(hook.result.current.motivoAnulacion).toBe('');
    expect(hook.result.current.parseMontoInput(hook.result.current.montoAnulacion)).toBe(10000);
  });

  it('valida cuenta, motivo, monto finito, importe positivo y tope de la cuenta', async () => {
    const hook = renderAnulacion();
    await act(async () => hook.result.current.handleConfirmarSolicitudAnulacion());
    expect(toast.error).not.toHaveBeenCalled();

    await act(async () => hook.result.current.handleSolicitarAnulacion(cuenta()));
    await act(async () => hook.result.current.handleConfirmarSolicitudAnulacion());
    expect(toast.error).toHaveBeenLastCalledWith('Debes ingresar el motivo de la anulacion');

    act(() => {
      hook.result.current.setMotivoAnulacion('  Error de cobro  ');
      hook.result.current.setMontoAnulacion('9'.repeat(400));
    });
    await act(async () => hook.result.current.handleConfirmarSolicitudAnulacion());
    expect(toast.error).toHaveBeenLastCalledWith('Debes ingresar un monto mayor a 0');

    act(() => hook.result.current.setMontoAnulacion('0'));
    await act(async () => hook.result.current.handleConfirmarSolicitudAnulacion());
    expect(toast.error).toHaveBeenLastCalledWith('Debes ingresar un monto mayor a 0');

    act(() => hook.result.current.setMontoAnulacion('10001'));
    await act(async () => hook.result.current.handleConfirmarSolicitudAnulacion());
    expect(toast.error).toHaveBeenLastCalledWith(
      'El monto no puede ser mayor al total de la cuenta'
    );
  });

  it('envía una solicitud válida, limpia los campos y refresca las vistas', async () => {
    const request = stubFetch(() => apiResponse({ success: true }));
    const onRefresh = vi.fn();
    const onOrderStatusChange = vi.fn();
    const hook = renderAnulacion({ onRefresh, onOrderStatusChange });
    await act(async () => hook.result.current.handleSolicitarAnulacion(cuenta()));
    act(() => {
      hook.result.current.setMotivoAnulacion('  Cobro duplicado ');
      hook.result.current.setMontoAnulacion('7500');
    });

    await act(async () => hook.result.current.handleConfirmarSolicitudAnulacion());

    expect(request).toHaveBeenCalledWith(
      '/api/accounts/cancellation',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          cuentaId: 'cuenta-1',
          clienteNombre: 'Ana',
          motivo: 'Cobro duplicado',
          monto: 7500
        })
      })
    );
    expect(toast.success).toHaveBeenCalledWith('La anulacion fue solicitada por WhatsApp');
    expect(hook.result.current.anulacionDialogOpen).toBe(false);
    expect(hook.result.current.cuentaParaAnular).toBeNull();
    expect(hook.result.current.montoAnulacion).toBe('');
    expect(hook.result.current.anulandoCuenta).toBe(false);
    expect(onRefresh).toHaveBeenCalledOnce();
    expect(onOrderStatusChange).toHaveBeenCalledOnce();
  });

  it('devuelve errores HTTP, mensajes alternativos y fallos no Error', async () => {
    const request = stubFetch(() => apiResponse({ message: 'Servicio no disponible' }, false));
    const hook = renderAnulacion();
    await act(async () => hook.result.current.handleSolicitarAnulacion(cuenta()));
    act(() => {
      hook.result.current.setMotivoAnulacion('Motivo');
      hook.result.current.setMontoAnulacion('100');
    });
    await act(async () => hook.result.current.handleConfirmarSolicitudAnulacion());
    expect(toast.error).toHaveBeenLastCalledWith('Servicio no disponible');

    request.mockImplementationOnce(async () => ({
      ok: false,
      json: async () => Promise.reject(new Error('JSON inválido'))
    }));
    await act(async () => hook.result.current.handleConfirmarSolicitudAnulacion());
    expect(toast.error).toHaveBeenLastCalledWith('No se pudo solicitar la anulacion');

    request.mockImplementationOnce(async () => Promise.reject('offline'));
    await act(async () => hook.result.current.handleConfirmarSolicitudAnulacion());
    expect(toast.error).toHaveBeenLastCalledWith('No se pudo solicitar la anulacion');
  });

  it('cierra el diálogo y limpia sus campos sin enviar una petición', async () => {
    const request = stubFetch(() => apiResponse({ success: true }));
    const hook = renderAnulacion();
    await act(async () => hook.result.current.handleSolicitarAnulacion(cuenta({ total: 0 })));
    act(() => hook.result.current.setMotivoAnulacion('Motivo'));

    act(() => hook.result.current.closeAnulacionDialog());

    expect(hook.result.current.anulacionDialogOpen).toBe(false);
    expect(hook.result.current.cuentaParaAnular).toBeNull();
    expect(hook.result.current.motivoAnulacion).toBe('');
    expect(hook.result.current.montoAnulacion).toBe('');
    expect(request).not.toHaveBeenCalled();
  });
});

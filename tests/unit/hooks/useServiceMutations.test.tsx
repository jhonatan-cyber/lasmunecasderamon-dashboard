import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { toast } from 'sonner';
import type { ServicioWithDetails } from '@/types/servicio';
import { useServiceMutations } from '@/hooks/services/useServiceMutations';

const timerMocks = vi.hoisted(() => ({
  startTemporaryTimer: vi.fn(),
  pauseTimerByServicioId: vi.fn(),
  resumeTimerByServicioId: vi.fn(),
  getTemporaryTimerByServicioId: vi.fn(),
  captureException: vi.fn()
}));

vi.mock('@/contexts/TimerContext', () => ({ useTimer: () => timerMocks }));
vi.mock('@/lib/utils/logger', () => ({
  default: { captureException: timerMocks.captureException }
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

type MutationProps = Parameters<typeof useServiceMutations>[0];

const defaultFormData = {
  precio_servicio: 10000,
  precio_habitacion: 5000,
  metodo_pago: 'efectivo',
  tiempo: 30,
  usuarios: ['host-1']
};

const service = (overrides: Partial<ServicioWithDetails> = {}) =>
  ({
    id: 'service-1',
    id_servicio: 'service-1',
    habitacion_id: 'room-1',
    habitacion_numero: '101',
    cliente_id: 'client-1',
    codigo: 'SRV-1',
    cliente_nombre: 'Ana',
    ...overrides
  }) as ServicioWithDetails;

function props(overrides: Partial<MutationProps> = {}): MutationProps {
  return {
    open: false,
    servicio: service(),
    onOpenChange: vi.fn(),
    ...overrides,
    formData: { ...defaultFormData, ...overrides.formData },
    pricing: {
      iva: 1500,
      subTotal: 15000,
      total: 16500,
      precioServicioTotal: 10000,
      precioHabitacionTotal: 5000,
      multiplicadorTiempo: 1,
      ...overrides.pricing
    }
  };
}

function apiResponse(data: unknown, ok = true) {
  return { ok, json: async () => data };
}

function stubFetch(
  handler: (
    url: string,
    init?: RequestInit
  ) => ReturnType<typeof apiResponse> | Promise<ReturnType<typeof apiResponse>>
) {
  const request = vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
    handler(String(input), init)
  );
  vi.stubGlobal('fetch', request);
  return request;
}

function mountMutations(initialProps: MutationProps = props()) {
  return renderHook((currentProps: MutationProps) => useServiceMutations(currentProps), {
    initialProps
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  timerMocks.getTemporaryTimerByServicioId.mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('fetchAnfitrionasParaEdicion', () => {
  it('mezcla anfitrionas disponibles con las ya asociadas sin duplicar ids', async () => {
    stubFetch(url => {
      if (url === '/api/hostesses/available') {
        return apiResponse({
          success: true,
          data: [
            { id_usuario: 1, nombre: 'Luna', nick: 'Luna' },
            { id: 3, nombre: 'Sol' }
          ]
        });
      }
      return apiResponse({
        success: true,
        data: {
          usuarios: [
            { id_usuario: 2, nombre: 'Ana', apellido: 'Paz', nick: 'Anita' },
            { id: 1, nombre: 'Luna' }
          ]
        }
      });
    });
    const { result } = mountMutations();

    await act(async () => {
      await expect(result.current.fetchAnfitrionasParaEdicion('service-1')).resolves.toEqual([
        '2',
        '1'
      ]);
    });

    expect(result.current.loadingAnfitrionas).toBe(false);
    expect(result.current.anfitrionasDisponibles).toHaveLength(3);
    expect(result.current.anfitrionasDisponibles[2]).toMatchObject({
      id_usuario: '2',
      name: 'Ana',
      lastName: 'Paz',
      estado: 1
    });
    expect(result.current.anfitrionasDelServicio).toEqual(['2', '1']);
  });

  it.each([
    [
      [1, null, ''],
      ['1', 'null']
    ],
    [' 1, 2, , 3 ', ['1', '2', '3']],
    [42, []],
    [undefined, []]
  ])('acepta listas heredadas de anfitrionas %j', async (rawIds, expected) => {
    stubFetch(url =>
      url === '/api/hostesses/available'
        ? apiResponse({ success: true, data: [] })
        : apiResponse({ success: true, data: { usuarios: [], anfitrionas_ids: rawIds } })
    );
    const { result } = mountMutations();

    await act(async () => {
      await expect(result.current.fetchAnfitrionasParaEdicion(4)).resolves.toEqual(expected);
    });
    expect(result.current.anfitrionasDisponibles).toEqual([]);
  });

  it('vacía el estado y registra errores si falla cualquiera de las respuestas', async () => {
    stubFetch(url =>
      url === '/api/hostesses/available'
        ? apiResponse({ success: false }, false)
        : apiResponse({ success: true, data: {} })
    );
    const { result } = mountMutations();

    await act(async () => {
      await expect(result.current.fetchAnfitrionasParaEdicion('service-1')).resolves.toEqual([]);
    });
    expect(result.current.anfitrionasDisponibles).toEqual([]);
    expect(result.current.anfitrionasDelServicio).toEqual([]);
    expect(result.current.loadingAnfitrionas).toBe(false);
    expect(toast.error).toHaveBeenCalledWith('No se pudieron cargar las anfitrionas disponibles');
    expect(timerMocks.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ context: 'EditServiceForm:fetchAnfitrionas' })
    );
  });
});

describe('temporizadores al abrir y cerrar el diálogo', () => {
  it('pausa el temporizador al abrir y lo reanuda al cerrar sin servicio temporal', () => {
    const onPauseMainTimer = vi.fn();
    const onResumeMainTimer = vi.fn();
    const initialProps = props({ open: true, onPauseMainTimer, onResumeMainTimer });
    const { rerender } = mountMutations(initialProps);

    expect(onPauseMainTimer).toHaveBeenCalledOnce();
    expect(timerMocks.pauseTimerByServicioId).toHaveBeenCalledWith('service-1');

    rerender({ ...initialProps, open: false });

    expect(onResumeMainTimer).toHaveBeenCalledOnce();
    expect(timerMocks.resumeTimerByServicioId).toHaveBeenCalledWith('service-1');
  });

  it('no reanuda el temporizador si ya existe un temporizador temporal', () => {
    timerMocks.getTemporaryTimerByServicioId.mockReturnValue({ id: 'temp-1' });
    const onResumeMainTimer = vi.fn();
    const initialProps = props({ open: true, onResumeMainTimer });
    const { rerender } = mountMutations(initialProps);

    rerender({ ...initialProps, open: false });

    expect(onResumeMainTimer).toHaveBeenCalledOnce();
    expect(timerMocks.getTemporaryTimerByServicioId).toHaveBeenCalledWith('service-1');
    expect(timerMocks.resumeTimerByServicioId).not.toHaveBeenCalled();
  });
});

describe('handleSave', () => {
  const invalidCases: Array<{
    servicio: MutationProps['servicio'];
    formData: Partial<MutationProps['formData']>;
    message: string | null;
  }> = [
    {
      servicio: null,
      formData: {},
      message: null
    },
    {
      servicio: service({ id_servicio: '', id: '' }),
      formData: {},
      message: 'No se pudo determinar el servicio principal'
    },
    {
      servicio: service(),
      formData: { precio_servicio: 0 },
      message: 'El precio del servicio debe ser mayor a 0'
    },
    {
      servicio: service(),
      formData: { precio_habitacion: -1 },
      message: 'El precio de la habitación debe ser mayor o igual a 0'
    },
    {
      servicio: service(),
      formData: { tiempo: 0 },
      message: 'El tiempo debe ser mayor a 0 minutos'
    },
    {
      servicio: service(),
      formData: { usuarios: [] },
      message: 'Debe seleccionar al menos una anfitriona'
    }
  ];

  it.each(invalidCases)(
    'rechaza valores no guardables antes de llamar a la API',
    async scenario => {
      const { result } = mountMutations(
        props({
          servicio: scenario.servicio,
          formData: { ...defaultFormData, ...scenario.formData }
        })
      );

      await act(async () => result.current.handleSave());

      if (scenario.message) expect(toast.error).toHaveBeenCalledWith(scenario.message);
      else expect(toast.error).not.toHaveBeenCalled();
      expect(result.current.isSaving).toBe(false);
    }
  );

  it('muestra errores del servidor, habitación ausente y fallos de red', async () => {
    stubFetch(() => apiResponse({ success: false, message: 'Servicio no creado' }, false));
    const failed = mountMutations();
    await act(async () => failed.result.current.handleSave());
    expect(toast.error).toHaveBeenCalledWith('Servicio no creado');

    const withoutRoom = mountMutations(
      props({
        servicio: service({ habitacion_id: null } as unknown as Partial<ServicioWithDetails>)
      })
    );
    await act(async () => withoutRoom.result.current.handleSave());
    expect(toast.error).toHaveBeenCalledWith(
      'No se pudo determinar la habitación del servicio principal'
    );

    stubFetch(() => Promise.reject(new Error('offline')));
    const network = mountMutations();
    await act(async () => network.result.current.handleSave());
    expect(toast.error).toHaveBeenCalledWith('Error general al procesar la solicitud');
    expect(timerMocks.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ context: 'EditServiceForm:saveServicio' })
    );
  });

  it('crea el servicio temporal, conserva idempotencia y finaliza el timer', async () => {
    vi.stubGlobal('crypto', { randomUUID: () => 'operation-key' });
    stubFetch(url => {
      if (url === '/api/hostesses/available') {
        return apiResponse({
          success: true,
          data: [
            { id_usuario: 'host-1', nick: 'Luna' },
            { id: 'host-2', nombre: 'María' }
          ]
        });
      }
      if (url === '/api/services/service-1') {
        return apiResponse({ success: true, data: { usuarios: [] } });
      }
      return apiResponse({ success: true, data: { id_servicio: 'temporary-1' } });
    });
    const onOpenChange = vi.fn();
    const onUpdate = vi.fn();
    const onTemporaryTimerComplete = vi.fn();
    const initialProps = props({
      open: true,
      servicio: service({
        cliente_id: null,
        cliente_nombre: '',
        habitacion_numero: ''
      } as unknown as Partial<ServicioWithDetails>),
      onOpenChange,
      onUpdate,
      onTemporaryTimerComplete,
      formData: {
        precio_servicio: 10000,
        precio_habitacion: 5000,
        metodo_pago: 'efectivo',
        tiempo: 30,
        usuarios: ['host-1', 'host-2', 'missing']
      }
    });
    const { result, rerender } = mountMutations(initialProps);
    await act(async () => {
      await result.current.fetchAnfitrionasParaEdicion('service-1');
    });

    await act(async () => result.current.handleSave());

    expect(timerMocks.startTemporaryTimer).toHaveBeenCalledOnce();
    const saveRequest = vi
      .mocked(fetch)
      .mock.calls.find(([url]) => String(url) === '/api/services/temporary');
    expect(JSON.parse(saveRequest?.[1]?.body as string)).toMatchObject({
      servicio_original_id: 'service-1',
      cliente_id: null,
      clientes: [],
      es_temporal: true,
      total_usuarios: 3
    });
    expect(saveRequest?.[1]?.headers).toMatchObject({ 'x-idempotency-key': 'operation-key' });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onUpdate).toHaveBeenCalledOnce();

    const callback = timerMocks.startTemporaryTimer.mock.calls[0]?.[6] as unknown;
    if (typeof callback !== 'function') throw new Error('No se registró la finalización del timer');
    await act(async () => callback());
    expect(onTemporaryTimerComplete).toHaveBeenCalledWith('Luna, María, Desconocida');
    expect(toast.success).toHaveBeenCalledWith(
      'Servicio temporal finalizado - Nuevo servicio completado'
    );
    expect(onUpdate).toHaveBeenCalledTimes(2);

    rerender({ ...initialProps, open: false });
    expect(timerMocks.resumeTimerByServicioId).not.toHaveBeenCalled();
    expect(result.current.isSaving).toBe(false);
  });

  it('bloquea un segundo guardado y el cierre mientras la petición sigue pendiente', async () => {
    let resolveResponse!: (value: ReturnType<typeof apiResponse>) => void;
    const request = stubFetch(
      () => new Promise<ReturnType<typeof apiResponse>>(resolve => (resolveResponse = resolve))
    );
    const onOpenChange = vi.fn();
    const { result } = mountMutations(props({ onOpenChange }));
    let firstSave!: Promise<void>;
    await act(async () => {
      firstSave = result.current.handleSave();
      await Promise.resolve();
      await result.current.handleSave();
      result.current.handleClose();
      resolveResponse(apiResponse({ success: false, message: 'falló' }, false));
      await firstSave;
    });

    expect(request).toHaveBeenCalledTimes(1);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(result.current.isSaving).toBe(false);
  });
});

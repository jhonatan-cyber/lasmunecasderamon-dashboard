import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { MouseEvent } from 'react';
import { toast } from 'sonner';
import { appEventBus } from '@/lib/utils/eventBus';
import { orderLineToSaleDetail } from '@/lib/sales/orderSale';
import { useOrderDetailModal } from '@/hooks/orders/useOrderDetailModal';

const mocks = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  captureException: vi.fn(),
  printSaleReceipt: vi.fn(),
  openSaleReceiptWindow: vi.fn<() => Window | null>(() => null),
  closeSaleReceiptWindow: vi.fn(),
  generateRandomCode: vi.fn(() => 'ACC-1')
}));

vi.mock('sonner', () => ({ toast: mocks }));
vi.mock('@/lib/utils/logger', () => ({ default: { captureException: mocks.captureException } }));
vi.mock('@/lib/utils/printSaleReceipt', () => ({
  closeSaleReceiptWindow: mocks.closeSaleReceiptWindow,
  openSaleReceiptWindow: mocks.openSaleReceiptWindow,
  printSaleReceipt: mocks.printSaleReceipt
}));
vi.mock('@/lib/utils/codeUtils', () => ({ generateRandomCode: mocks.generateRandomCode }));
vi.mock('@/lib/sales/orderSale', () => ({
  orderLineToSaleDetail: vi.fn((item: { precio?: number; cantidad?: number }) => ({
    ...item,
    sub_total: Number(item.precio || 0) * Number(item.cantidad || 0)
  }))
}));
vi.mock('@/components/orders/detail', () => ({
  getOrderRoomId: (room: { id?: string | number; id_habitacion?: string | number }) =>
    String(room.id ?? room.id_habitacion ?? ''),
  getOrderRoomName: (room: { name?: string; nombre?: string }) => room.name ?? room.nombre ?? ''
}));
vi.mock('@/components/orders/orderDetailUtils', () => ({
  extractHostessIds: (hostesses: unknown) =>
    Array.isArray(hostesses) ? hostesses.map(hostess => String(hostess)) : []
}));
vi.mock('@/components/orders/productModalRules', () => ({
  isChampagneProduct: (item: { categoria?: string }) => item.categoria === 'Champagne',
  isExpensiveDrink: (item: { precio?: number }) => Number(item.precio || 0) >= 50000
}));

type HookParams = Parameters<typeof useOrderDetailModal>[0];

function params(overrides: Partial<HookParams> = {}): HookParams {
  const { state, setters, derived, ...rest } = overrides;
  return {
    open: true,
    onClose: vi.fn(),
    detail: [
      {
        producto_nombre: 'Vino',
        cliente_id: 'client-1',
        cliente: 'Ana',
        precio: 12000,
        cantidad: 2,
        comision: 1000
      }
    ],
    orderId: 'order-1',
    orderCode: 'ORD-1',
    onVentaRegistrada: vi.fn(),
    onOrderStatusChange: vi.fn(),
    rooms: [],
    createVenta: vi.fn().mockResolvedValue({ success: false }),
    startTimer: vi.fn(),
    state: {
      isRegistering: false,
      metodoPago: 'efectivo',
      propina: 0,
      clienteSaldo: null,
      habitacionId: '',
      tiempoHabitacion: 0,
      showMetodoPagoError: false,
      confirmVentaModalOpen: false,
      ...state
    },
    setters: {
      setIsRegistering: vi.fn(),
      setMetodoPago: vi.fn(),
      setAgregarPropina: vi.fn(),
      setTiempoHabitacion: vi.fn(),
      setShowMetodoPagoError: vi.fn(),
      setConfirmVentaModalOpen: vi.fn(),
      ...setters
    },
    derived: {
      hasChampagneProducts: false,
      cantidadAnfitrionas: 0,
      maxAnfitrionas: 2,
      otherCommissionQuantity: 0,
      champagneLimit: 0,
      recargoAnfitrionas: 0,
      anfitrionasFinal: [],
      habitacionesActivas: [],
      ...derived
    },
    ...rest
  };
}

function mountHook(initialParams: HookParams = params()) {
  return renderHook((current: HookParams) => useOrderDetailModal(current), {
    initialProps: initialParams
  });
}

function apiResponse(data: unknown, ok = true) {
  return { ok, json: async () => data };
}

function stubFetch(handler: (url: string, init?: RequestInit) => unknown | Promise<unknown>) {
  const request = vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
    handler(String(input), init)
  );
  vi.stubGlobal('fetch', request);
  return request;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.openSaleReceiptWindow.mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('datos y cierre del pedido', () => {
  it('deriva productos especiales, habitación y cliente registrado desde el detalle', () => {
    const hook = mountHook(
      params({
        detail: [{ categoria: 'Champagne', precio: 60000, habitacion_id: 'room-1', cliente_id: 0 }]
      })
    );

    expect(hook.result.current).toMatchObject({
      hasChampagne: true,
      hasExpensiveDrinks: true,
      shouldShowRoomSelector: true,
      hasRoomSelectedInOrder: true
    });
    expect(hook.result.current.isClienteRegistrado()).toBe(true);
  });

  it.each([
    [{ cliente_id: null, cliente: 'Ana' }, true],
    [{ cliente_id: null, cliente: '0' }, true],
    [{ cliente_id: '', cliente: 'Cliente no registrado' }, false],
    [{ cliente_id: undefined, cliente: 'Sin cliente' }, false],
    [{ cliente_id: undefined, cliente: 'Sin cliente registrado' }, false],
    [{ cliente_id: null, cliente: '-' }, false],
    [{ cliente_id: null, cliente: '   ' }, false],
    [{ cliente_id: null, cliente: '' }, false]
  ])('clasifica correctamente al cliente %j', (customer, expected) => {
    const hook = mountHook(params({ detail: [customer] }));
    expect(hook.result.current.isClienteRegistrado()).toBe(expected);
  });

  it('cierra solo el pedido coincidente y retira el listener al desmontar', () => {
    const onClose = vi.fn();
    const hook = mountHook(params({ onClose, orderId: 'order-1' }));

    appEventBus.emit('closeOrderModal', { orderId: 'other-order' });
    expect(onClose).not.toHaveBeenCalled();
    appEventBus.emit('closeOrderModal', { orderId: 'order-1' });
    expect(onClose).toHaveBeenCalledOnce();

    hook.unmount();
    appEventBus.emit('closeOrderModal', { orderId: 'order-1' });
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe('validación de cobro', () => {
  it('exige método, saldo prepago, artículos y tiempo válido para la habitación', () => {
    const emptyMethod = params({ state: { ...params().state, metodoPago: '' } });
    mountHook(emptyMethod).result.current.handleRegistrarVenta();
    expect(toast.error).toHaveBeenCalledWith(
      'Selecciona el método de pago con el que cobra el pedido'
    );

    mountHook(
      params({ state: { ...params().state, metodoPago: 'prepago', clienteSaldo: 0 } })
    ).result.current.handleRegistrarVenta();
    expect(toast.error).toHaveBeenCalledWith(
      'El cliente del pedido no tiene saldo prepago disponible'
    );

    mountHook(params({ detail: [] })).result.current.handleRegistrarVenta();
    expect(toast.error).toHaveBeenCalledWith('No hay detalles del pedido');

    const setters = params().setters;
    mountHook(
      params({
        detail: [{ habitacion_id: 'room-1' }],
        state: { ...params().state, tiempoHabitacion: 1441 },
        setters
      })
    ).result.current.handleRegistrarVenta();
    expect(toast.error).toHaveBeenCalledWith('Indica un tiempo de uso entre 1 y 1440 minutos');
    expect(setters.setShowMetodoPagoError).toHaveBeenCalledWith(true);
  });

  it('abre la confirmación al aceptar un cobro válido e impide cobrar un pedido incompleto', async () => {
    const setters = params().setters;
    const event = { preventDefault: vi.fn() } as unknown as MouseEvent;
    mountHook(
      params({
        detail: [{ habitacion_id: 'room-1' }],
        state: { ...params().state, tiempoHabitacion: 1440 },
        setters
      })
    ).result.current.handleRegistrarVenta(event);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(setters.setConfirmVentaModalOpen).toHaveBeenCalledWith(true);

    const invalidSetters = params().setters;
    const invalid = mountHook(
      params({
        detail: [],
        orderId: null,
        state: { ...params().state, metodoPago: '' },
        setters: invalidSetters
      })
    );
    await act(async () => invalid.result.current.handleConfirmRegistrarVenta());
    expect(toast.error).toHaveBeenCalledWith('Error al registrar la venta');
    expect(invalidSetters.setIsRegistering).toHaveBeenLastCalledWith(false);
    expect(invalidSetters.setConfirmVentaModalOpen).toHaveBeenLastCalledWith(false);
  });

  it('cancela el diálogo de confirmación', () => {
    const setters = params().setters;
    mountHook(params({ setters })).result.current.handleCancelRegistrarVenta();
    expect(setters.setConfirmVentaModalOpen).toHaveBeenCalledWith(false);
  });

  it('detiene la confirmación final si el prepago no tiene saldo o el tiempo no es entero', async () => {
    const noBalance = mountHook(
      params({ state: { ...params().state, metodoPago: 'prepago', clienteSaldo: 0 } })
    );
    await act(async () => noBalance.result.current.handleConfirmRegistrarVenta());
    expect(noBalance.result.current.isRegistering).toBe(false);
    expect(toast.error).toHaveBeenCalledWith('Error al registrar la venta');

    const invalidTime = mountHook(
      params({
        detail: [{ habitacion_id: 'room-1' }],
        state: { ...params().state, tiempoHabitacion: 1.5 }
      })
    );
    await act(async () => invalidTime.result.current.handleConfirmRegistrarVenta());
    expect(toast.error).toHaveBeenLastCalledWith('Error al registrar la venta');
  });
});

describe('confirmar la venta', () => {
  it('registra el pago, avisa si el navegador bloquea el recibo y activa el timer de habitación', async () => {
    const createVenta = vi.fn().mockResolvedValue({
      success: true,
      data: { id: 'sale-1', codigo: 'SALE-1', fecha_crea: '2026-01-02' }
    });
    const startTimer = vi.fn();
    const onClose = vi.fn();
    const onVentaRegistrada = vi.fn();
    const setters = params().setters;
    const emit = vi.spyOn(appEventBus, 'emit');
    const detail = [
      {
        producto_nombre: 'Botella',
        producto_id: 'p-1',
        cliente_id: 'client-1',
        cliente: 'Ana',
        habitacion_id: 'room-1',
        anfitriona: 'Luna',
        garzon: 'Nico',
        precio: 20000,
        cantidad: 2,
        tipo_venta: 'shot'
      }
    ];
    const { result } = mountHook(
      params({
        detail,
        rooms: [{ id: 'room-1', name: 'Sala Norte' }],
        createVenta,
        startTimer,
        onClose,
        onVentaRegistrada,
        setters,
        state: { ...params().state, propina: 500, tiempoHabitacion: 45 },
        derived: { ...params().derived, anfitrionasFinal: ['Luna'] }
      })
    );

    await act(async () => result.current.handleConfirmRegistrarVenta());

    expect(createVenta).toHaveBeenCalledWith(
      expect.objectContaining({
        sub_total: 40000,
        total: 40500,
        propina: 500,
        usuarios: ['Luna'],
        habitacion_id: 'room-1',
        tiempo: 45
      })
    );
    expect(mocks.openSaleReceiptWindow).toHaveBeenCalledOnce();
    expect(toast.warning).toHaveBeenCalledWith(
      'Venta registrada. Permite ventanas emergentes para imprimir el ticket.'
    );
    expect(toast.success).toHaveBeenCalledWith(
      expect.stringContaining('Venta registrada con propina de')
    );
    expect(startTimer).toHaveBeenCalledWith(
      'sale-1',
      'room-1',
      'Sala Norte',
      45,
      'SALE-1',
      'Ana',
      'Luna',
      'venta',
      'Nico'
    );
    expect(emit).toHaveBeenCalledWith('updatePendingOrders', {
      type: 'order-processed',
      orderId: 'order-1'
    });
    expect(emit).toHaveBeenCalledWith('refreshNotifications');
    expect(emit).toHaveBeenCalledWith('ventaRegistrada');
    expect(onClose).toHaveBeenCalledOnce();
    expect(onVentaRegistrada).toHaveBeenCalledOnce();
    expect(setters.setIsRegistering).toHaveBeenLastCalledWith(false);
  });

  it('imprime un recibo si hay ventana y no inicia un timer si no se seleccionó habitación', async () => {
    const receipt = {} as Window;
    mocks.openSaleReceiptWindow.mockReturnValue(receipt);
    const createVenta = vi.fn().mockResolvedValue({ success: true, data: {} });
    const startTimer = vi.fn();
    const { result } = mountHook(
      params({
        createVenta,
        startTimer,
        state: { ...params().state, metodoPago: 'tarjeta', propina: 0 },
        detail: [
          {
            nombre: 'Producto alternativo',
            name: 'Nombre alternativo',
            precio: '500',
            cantidad: '3',
            tipo_venta: 'shot',
            comision: 0
          }
        ]
      })
    );

    await act(async () => result.current.handleConfirmRegistrarVenta());

    expect(mocks.printSaleReceipt).toHaveBeenCalledWith(
      receipt,
      expect.objectContaining({
        code: undefined,
        location: undefined,
        paymentMethod: 'tarjeta',
        origin: 'Pedido',
        lines: [
          expect.objectContaining({
            name: 'Producto alternativo',
            quantity: 3,
            unitPrice: 500,
            detail: 'Corto'
          })
        ]
      })
    );
    expect(mocks.closeSaleReceiptWindow).not.toHaveBeenCalled();
    expect(startTimer).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalledWith(expect.stringContaining('propina'));
  });

  it('cubre prepago, habitación heredada y campos opcionales del recibo', async () => {
    const receipt = {} as Window;
    mocks.openSaleReceiptWindow.mockReturnValue(receipt);
    vi.mocked(orderLineToSaleDetail).mockReturnValueOnce({
      sub_total: null
    } as unknown as ReturnType<typeof orderLineToSaleDetail>);
    const startTimer = vi.fn();
    const detail = [
      {
        habitacion_id: 'room-2',
        cliente_id: null,
        cliente: '',
        precio: undefined,
        cantidad: null,
        tipo_venta: 'botella',
        presentacion_nombre: ''
      },
      {
        habitacion_id: 'room-2',
        precio: 0,
        cantidad: 1,
        name: 'Producto alternativo',
        presentacion_nombre: 'Copa especial'
      },
      { habitacion_id: 'room-2', tipo_venta: 'shot' }
    ];
    const { result } = mountHook(
      params({
        orderId: 'order-2',
        detail,
        rooms: [{ id_habitacion: 'room-2', nombre: 'Sala Sur' }],
        createVenta: vi.fn().mockResolvedValue({
          success: true,
          data: { id_venta: 'sale-2', fecha_crea: null }
        }),
        startTimer,
        state: {
          ...params().state,
          metodoPago: 'prepago',
          clienteSaldo: 1000,
          tiempoHabitacion: 1
        }
      })
    );

    await act(async () => result.current.handleConfirmRegistrarVenta());

    expect(mocks.printSaleReceipt).toHaveBeenCalledWith(
      receipt,
      expect.objectContaining({
        code: undefined,
        customer: '',
        location: 'Sala Sur',
        lines: [
          expect.objectContaining({
            name: 'Producto',
            quantity: 0,
            unitPrice: 0,
            detail: 'Botella',
            subtotal: 0
          }),
          expect.objectContaining({ name: 'Producto alternativo', detail: 'Copa especial' }),
          expect.objectContaining({ name: 'Producto', detail: 'Corto' })
        ]
      })
    );
    expect(startTimer).toHaveBeenCalledWith(
      'sale-2',
      'room-2',
      'Sala Sur',
      1,
      'VENTA_order-2',
      'cliente sin registrar',
      '',
      'venta',
      undefined
    );
  });

  it('cierra un recibo al fallar, deja intacta una venta no confirmada y limpia el estado', async () => {
    const failed = mountHook(
      params({ createVenta: vi.fn().mockRejectedValue(new Error('fallo')) })
    );
    await act(async () => failed.result.current.handleConfirmRegistrarVenta());
    expect(mocks.closeSaleReceiptWindow).toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('Error al registrar la venta');

    const notCreated = mountHook(
      params({ createVenta: vi.fn().mockResolvedValue({ success: false }) })
    );
    await act(async () => notCreated.result.current.handleConfirmRegistrarVenta());
    expect(toast.success).not.toHaveBeenCalledWith('Venta registrada exitosamente');
  });

  it('cierra la ventana de forma segura si falla una notificación posterior a imprimir', async () => {
    const receipt = {} as Window;
    mocks.openSaleReceiptWindow.mockReturnValue(receipt);
    const { result } = mountHook(
      params({
        createVenta: vi.fn().mockResolvedValue({ success: true, data: {} }),
        onOrderStatusChange: () => {
          throw new Error('notificación fallida');
        }
      })
    );

    await act(async () => result.current.handleConfirmRegistrarVenta());

    expect(mocks.printSaleReceipt).toHaveBeenCalledOnce();
    expect(mocks.closeSaleReceiptWindow).toHaveBeenCalledWith(null);
    expect(toast.error).toHaveBeenCalledWith('Error al registrar la venta');
  });
});

describe('rechazar pedidos y registrar cuentas', () => {
  it('actualiza el estado y notifica el rechazo; presenta error si la API lo rechaza', async () => {
    const onClose = vi.fn();
    const onVentaRegistrada = vi.fn();
    const request = stubFetch(url =>
      url === '/api/orders/order-1' ? apiResponse({ success: true }) : apiResponse({})
    );
    const emit = vi.spyOn(appEventBus, 'emit');
    const hook = mountHook(params({ onClose, onVentaRegistrada }));

    await act(async () => hook.result.current.handleRechazarPedido());
    expect(request).toHaveBeenCalledWith(
      '/api/orders/order-1',
      expect.objectContaining({ method: 'PUT', body: JSON.stringify({ estado: 2 }) })
    );
    expect(emit).toHaveBeenCalledWith('updatePendingOrders', {
      type: 'order-deleted',
      orderId: 'order-1'
    });
    expect(toast.success).toHaveBeenCalledWith('Pedido rechazado exitosamente');
    expect(onClose).toHaveBeenCalledOnce();
    expect(onVentaRegistrada).toHaveBeenCalledOnce();

    stubFetch(() => apiResponse({}, false));
    const failed = mountHook(params({ orderId: null }));
    await act(async () => failed.result.current.handleRechazarPedido());
    expect(toast.error).toHaveBeenCalledWith('Error al rechazar el pedido');
  });

  it('registra una cuenta una sola vez, cambia el estado del pedido y distribuye comisiones', async () => {
    const request = stubFetch(url => {
      if (url === '/api/accounts') return apiResponse({ success: true });
      return apiResponse({ success: true });
    });
    const onClose = vi.fn();
    const onVentaRegistrada = vi.fn();
    const onOrderStatusChange = vi.fn();
    const setters = params().setters;
    const hook = mountHook(
      params({
        onClose,
        onVentaRegistrada,
        onOrderStatusChange,
        setters,
        derived: { ...params().derived, recargoAnfitrionas: 500, anfitrionasFinal: ['Luna'] }
      })
    );

    await act(async () => hook.result.current.handleRegistrarCuenta());
    await act(async () => hook.result.current.handleRegistrarCuenta());

    const accountRequests = request.mock.calls.filter(([url]) => String(url) === '/api/accounts');
    expect(accountRequests).toHaveLength(1);
    expect(JSON.parse(accountRequests[0][1]?.body as string)).toMatchObject({
      codigo: 'ACC-1',
      cliente_id: 'client-1',
      total_comision: 1500,
      sub_total: 24000,
      total: 24500,
      usuarios: ['Luna']
    });
    expect(toast.success).toHaveBeenCalledWith('Cuenta registrada exitosamente');
    expect(onClose).toHaveBeenCalledOnce();
    expect(onVentaRegistrada).toHaveBeenCalledOnce();
    expect(onOrderStatusChange).toHaveBeenCalledOnce();
    expect(setters.setIsRegistering).toHaveBeenLastCalledWith(false);
  });

  it('maneja errores al guardar la cuenta y registra por separado fallas de estado', async () => {
    stubFetch(url =>
      url === '/api/accounts'
        ? apiResponse({ success: false, message: 'No creada' })
        : apiResponse({ message: 'No se pudo actualizar' }, false)
    );
    const failed = mountHook(params());
    await act(async () => failed.result.current.handleRegistrarCuenta());
    expect(toast.error).toHaveBeenCalledWith('Error al registrar la cuenta');

    stubFetch(url =>
      url === '/api/accounts' ? apiResponse({ success: true }) : apiResponse({}, false)
    );
    const onClose = vi.fn();
    const completed = mountHook(params({ onClose }));
    await act(async () => completed.result.current.handleRegistrarCuenta());
    expect(mocks.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ context: 'OrderDetailModal:fetchDetail' })
    );
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('acepta cuentas sin cliente con habitación y maneja respuestas HTTP mal formadas', async () => {
    const request = stubFetch(url =>
      url === '/api/accounts' ? apiResponse({ success: true }) : apiResponse({ success: true })
    );
    const hook = mountHook(
      params({
        detail: [
          { habitacion_id: 'room-1', cliente_id: null, precio: 0, cantidad: 0, comision: 0 }
        ],
        rooms: [{ id: 'room-1' }],
        derived: { ...params().derived, recargoAnfitrionas: 0 }
      })
    );

    await act(async () => hook.result.current.handleRegistrarCuenta());

    const accountRequest = request.mock.calls.find(([url]) => String(url) === '/api/accounts');
    expect(JSON.parse(accountRequest?.[1]?.body as string)).toMatchObject({
      cliente_id: null,
      total_comision: 0,
      sub_total: 0,
      habitacion_id: 'room-1'
    });

    stubFetch(() => apiResponse({}, false));
    const rejected = mountHook(params());
    await act(async () => rejected.result.current.handleRegistrarCuenta());
    expect(toast.error).toHaveBeenCalledWith('Error al registrar la cuenta');

    stubFetch(() => apiResponse({ success: false }));
    const malformed = mountHook(params());
    await act(async () => malformed.result.current.handleRegistrarCuenta());
    expect(toast.error).toHaveBeenCalledWith('Error al registrar la cuenta');
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { appEventBus } from '@/lib/utils/eventBus';
import { announcePriority } from '@/lib/utils/audioUtils';
import { useNotifications } from '@/hooks/notifications/useNotifications';

type NotificationEvent = { type?: string; data?: Record<string, unknown> };

const session = vi.hoisted(() => ({
  user: { id: 1, role: 'cajero' } as { id: number; role: string } | null,
  pathname: '/orders',
  canApproveTransfers: false,
  routerPush: vi.fn(),
  handler: null as null | ((payload: NotificationEvent) => void)
}));
vi.unmock('@tanstack/react-query');
vi.mock('next/navigation', () => ({
  usePathname: () => session.pathname,
  useRouter: () => ({ push: session.routerPush })
}));
vi.mock('@/hooks/auth/useCurrentUser', () => ({ useCurrentUser: () => ({ user: session.user }) }));
vi.mock('@/hooks/auth/useUserPermissions', () => ({
  useUserPermissions: () => ({ hasPermission: () => session.canApproveTransfers })
}));
vi.mock('@/hooks/shared', () => ({
  useSharedSSE: (_url: string | null, handler: (payload: NotificationEvent) => void) => {
    session.handler = handler;
    return { reconnect: vi.fn() };
  }
}));
vi.mock('@/lib/utils/audioUtils', () => ({
  playNotificationSound: vi.fn(),
  announcePriority: vi.fn()
}));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }
}));
const clients: QueryClient[] = [];
function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  return function Provider({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}
beforeEach(() => {
  vi.clearAllMocks();
  session.user = { id: 1, role: 'cajero' };
  session.pathname = '/orders';
  session.canApproveTransfers = false;
  session.handler = null;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const client of clients.splice(0)) client.clear();
});

function stubPendingCounts() {
  const request = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ pedidosCount: 4, solicitudesCount: 2 })
  });
  vi.stubGlobal('fetch', request);
  return request;
}

function invokeAction(options: unknown) {
  if (!options || typeof options !== 'object' || !('action' in options)) return;
  const action = options.action;
  if (
    action &&
    typeof action === 'object' &&
    'onClick' in action &&
    typeof action.onClick === 'function'
  ) {
    action.onClick();
  }
}

describe('contadores de notificaciones', () => {
  it('separa los contadores de cada usuario', async () => {
    let count = 7;
    const request = vi.fn(async () => ({
      ok: true,
      json: async () => ({ pedidosCount: count, solicitudesCount: 2 })
    }));
    vi.stubGlobal('fetch', request);
    const { result, rerender } = renderHook(useNotifications, { wrapper: wrapper() });
    await waitFor(() => expect(result.current.pendingOrdersCount).toBe(7));
    count = 1;
    session.user = { id: 2, role: 'garzon' };
    rerender();
    await waitFor(() => expect(result.current.pendingOrdersCount).toBe(1));
    expect(request).toHaveBeenCalledTimes(2);
  });
  it.each(['salir', 'login'])('oculta los contadores al %s', async action => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ pedidosCount: 7, solicitudesCount: 2 })
      })
    );
    const { result, rerender } = renderHook(useNotifications, { wrapper: wrapper() });
    await waitFor(() => expect(result.current.pendingOrdersCount).toBe(7));
    if (action === 'salir') session.user = null;
    else session.pathname = '/login';
    rerender();
    expect(result.current.pendingOrdersCount).toBe(0);
    expect(result.current.pendingServiceRequestsCount).toBe(0);
  });
  it('un evento repetido conserva los contadores oficiales aunque el resultado no cambie', async () => {
    const request = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ pedidosCount: 3, solicitudesCount: 2 })
    });
    vi.stubGlobal('fetch', request);
    const { result } = renderHook(useNotifications, { wrapper: wrapper() });
    await waitFor(() => expect(result.current.pendingOrdersCount).toBe(3));
    await act(async () => {
      session.handler?.({
        type: 'new_order',
        data: { id: 1, codigo: '1', createdBy: 1, total: 10 }
      });
      session.handler?.({
        type: 'new_order',
        data: { id: 1, codigo: '1', createdBy: 1, total: 10 }
      });
    });
    await waitFor(() => expect(request.mock.calls.length).toBeGreaterThan(1));
    expect(result.current.pendingOrdersCount).toBe(3);
  });

  it('no conecta SSE ni consulta los contadores en rutas públicas o sin sesión', () => {
    const request = stubPendingCounts();
    session.pathname = '/login';
    const { result, rerender } = renderHook(useNotifications, { wrapper: wrapper() });
    expect(result.current.isConnected).toBe(false);
    expect(result.current.pendingOrdersCount).toBe(0);

    session.pathname = '/orders';
    session.user = null;
    rerender();
    expect(result.current.isConnected).toBe(false);
    expect(request).not.toHaveBeenCalled();
  });

  it('notifica asistencia, reposición, pedidos y entradas, y ejecuta las acciones', async () => {
    stubPendingCounts();
    const emit = vi.spyOn(appEventBus, 'emit');
    const { result } = renderHook(useNotifications, { wrapper: wrapper() });
    await waitFor(() => expect(result.current.pendingOrdersCount).toBe(4));

    await act(async () => {
      session.handler?.({
        type: 'attendance_registered',
        data: { origen: 'biometrico', user: { nombre: 'Ana', apellido: 'Díaz' } }
      });
      session.handler?.({
        type: 'attendance_duplicate',
        data: { origen: 'biometrico', user: {} }
      });
      session.handler?.({ type: 'attendance_registered', data: { origen: 'manual' } });
      session.handler?.({ type: 'stock_replenishment' });
      session.handler?.({
        type: 'new_order',
        data: {
          id: 8,
          codigo: 'P-8',
          cliente: 'Rosa',
          mesero: 'Nico',
          anfitriona: 'Luna',
          total: 25000,
          createdBy: 2
        }
      });
      session.handler?.({
        type: 'entrada_registrada',
        data: { id: 'entry-1', cantidad: 1, cliente_nombre: null, monto_total: 0 }
      });
    });

    expect(result.current.lastNotification).toMatchObject({ type: 'entrada_registrada' });
    expect(emit).toHaveBeenCalledWith('openOrderModal', { orderId: 8, codigo: 'P-8' });
    expect(announcePriority).not.toHaveBeenCalled();

    const stockAlert = vi
      .mocked((await import('sonner')).toast.warning)
      .mock.calls.find(([message]) => message === 'Stock bajo: hay productos por comprar');
    invokeAction(stockAlert?.[1]);
    const entryAlert = vi
      .mocked((await import('sonner')).toast.success)
      .mock.calls.find(([message]) => message === 'Nueva entrada en la puerta');
    invokeAction(entryAlert?.[1]);
    expect(session.routerPush).toHaveBeenCalledWith('/purchases/replenishment');
    expect(session.routerPush).toHaveBeenCalledWith('/tickets');
  });

  it('filtra avisos de pedidos y servicios por rol y autor, y muestra traspasos autorizados', async () => {
    stubPendingCounts();
    session.user = { id: 1, role: 'barman' };
    session.canApproveTransfers = true;
    const emit = vi.spyOn(appEventBus, 'emit');
    const { result, rerender } = renderHook(useNotifications, { wrapper: wrapper() });
    await waitFor(() => expect(result.current.pendingOrdersCount).toBe(4));

    await act(async () => {
      session.handler?.({
        type: 'transfers_updated',
        data: {
          action: 'created',
          cantidad: 1,
          usuario_id: '2',
          producto_nombre: 'Champán',
          presentacion_nombre: 'Botella'
        }
      });
      session.handler?.({
        type: 'transfers_updated',
        data: { action: 'created', usuario_id: '1' }
      });
      session.handler?.({
        type: 'new_service_request',
        data: { id: 5, createdBy: 1 }
      });
    });
    expect(result.current.lastNotification).toMatchObject({ type: 'new_service_request' });
    expect(emit).toHaveBeenCalledWith('updatePendingTransfers');
    expect(emit).toHaveBeenCalledWith('updateServiceRequests');

    const transferAlert = vi
      .mocked((await import('sonner')).toast.success)
      .mock.calls.find(([message]) => message === 'Nuevo traspaso pendiente');
    invokeAction(transferAlert?.[1]);
    expect(emit).toHaveBeenCalledWith('openBarPendingTransfers');
    expect(session.routerPush).toHaveBeenCalledWith('/bar?tab=pendientes');

    session.user = { id: 1, role: 'administrador' };
    rerender();
    await act(async () => {
      session.handler?.({
        type: 'new_order',
        data: { id: 9, codigo: 'P-9', cliente: 'Cliente', total: 0, createdBy: 1 }
      });
      session.handler?.({
        type: 'new_service_request',
        data: {
          id: 10,
          cliente: '',
          habitacion_nombre: '',
          habitacion_id: 'room-1',
          solicitado_por_nombre: '',
          solicitado_por_nick: 'Nico',
          total: 0,
          createdBy: 2
        }
      });
    });
    expect(result.current.lastNotification).toMatchObject({ type: 'new_service_request' });
  });

  it('avisa de devoluciones, timers y asistencia, y procesa cambios de pedidos y anulaciones', async () => {
    stubPendingCounts();
    session.user = { id: 1, role: 'administrador' };
    const emit = vi.spyOn(appEventBus, 'emit');
    const { result } = renderHook(useNotifications, { wrapper: wrapper() });
    await waitFor(() => expect(result.current.pendingOrdersCount).toBe(4));

    await act(async () => {
      session.handler?.({
        type: 'container_return_pending',
        data: { aprobables: 0, rechazados: 2 }
      });
      session.handler?.({ type: 'service_request_processed' });
      session.handler?.({ type: 'order_updated' });
      session.handler?.({ type: 'order_deleted', data: { orderId: 12 } });
      session.handler?.({ type: 'sale_cancelled', data: {} });
      session.handler?.({ type: 'timer_warning_5m', data: { room_name: 'Norte' } });
      session.handler?.({ type: 'timer_ended_event', data: { room_name: 'Sur' } });
      session.handler?.({
        type: 'service_assistance',
        data: { roomName: 'Centro', assistanceType: 'agua' }
      });
      session.handler?.({ type: 'anulacion_confirmada' });
      session.handler?.({ type: 'anulacion_rechazada' });
      session.handler?.({
        type: 'anulacion_processed',
        data: { accion: 'confirmar', tipo: 'venta', codigo: 'V-1', clienteNombre: 'Ana' }
      });
      session.handler?.({
        type: 'anulacion_processed',
        data: { accion: 'rechazar', tipo: 'servicio', codigo: 'S-1', clienteNombre: 'Luis' }
      });
      session.handler?.({
        type: 'anulacion_processed',
        data: { accion: 'confirmar', tipo: 'otro', codigo: 'X-1', clienteNombre: 'Eva' }
      });
    });

    expect(result.current.lastNotification).toMatchObject({ type: 'container_return_pending' });
    expect(announcePriority).toHaveBeenCalledTimes(3);
    expect(emit).toHaveBeenCalledWith('updateServiceRequests');
    expect(emit).toHaveBeenCalledWith('updatePendingOrders', {
      type: 'order-deleted',
      orderId: 12
    });
    expect(emit).toHaveBeenCalledWith('ventaRegistrada', {});

    const returnAlert = vi
      .mocked((await import('sonner')).toast.info)
      .mock.calls.find(([message]) => message === 'Lote de envases para revisar');
    invokeAction(returnAlert?.[1]);
    expect(session.routerPush).toHaveBeenCalledWith('/products/containers?batchId=');
  });

  it('adapta entradas para barra y reconoce roles anidados en solicitudes de servicio', async () => {
    stubPendingCounts();
    session.user = { id: 1, role: 'barman' };
    const { result, rerender } = renderHook(useNotifications, { wrapper: wrapper() });
    await waitFor(() => expect(result.current.pendingOrdersCount).toBe(4));
    await act(async () => {
      session.handler?.({
        type: 'entrada_registrada',
        data: { cantidad: 3, cliente_nombre: 'Juan', monto_total: 4500 }
      });
    });
    const entryAlert = vi
      .mocked((await import('sonner')).toast.success)
      .mock.calls.find(([message]) => message === '3 entradas en la puerta');
    invokeAction(entryAlert?.[1]);
    expect(session.routerPush).toHaveBeenCalledWith('/bar?tab=covers');

    session.user = { id: 1, role: 'cajero' };
    rerender();
    await act(async () => {
      session.handler?.({
        type: 'new_service_request',
        data: { id: 11, cliente: 'Cliente', createdBy: 2 }
      });
    });
    expect(result.current.lastNotification).toMatchObject({ type: 'new_service_request' });
  });
});

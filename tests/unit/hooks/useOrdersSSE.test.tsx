import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import { appEventBus } from '@/lib/utils/eventBus';
import { useOrdersSSE } from '@/hooks/orders/useOrdersSSE';

type OrderFrame = {
  type: string;
  data?: Record<string, unknown> | null;
  timestamp?: string;
} | null;

const sseState = vi.hoisted(() => ({
  url: null as string | null,
  onFrame: null as null | ((frame: OrderFrame) => void)
}));

vi.mock('@/hooks/shared', () => ({
  useSSE: (url: string, onFrame: (frame: OrderFrame) => void) => {
    sseState.url = url;
    sseState.onFrame = onFrame;
  }
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  sseState.url = null;
  sseState.onFrame = null;
});

describe('useOrdersSSE', () => {
  it('ignora marcos vacíos, conexión y tipos que no son de pedido', () => {
    const onOrderUpdate = vi.fn();
    const hook = renderHook(() => useOrdersSSE(onOrderUpdate));

    expect(hook.result.current).toBeNull();
    expect(sseState.url).toBe('/api/orders/sse');
    sseState.onFrame?.(null);
    sseState.onFrame?.({ type: 'connected' });
    sseState.onFrame?.({ type: 'sale_created', data: { id: 'sale-1' } });

    expect(onOrderUpdate).not.toHaveBeenCalled();
  });

  it('propaga pedidos nuevos y eliminados con valores por defecto', () => {
    const onOrderUpdate = vi.fn();
    renderHook(() => useOrdersSSE(onOrderUpdate));
    const emit = vi.spyOn(appEventBus, 'emit');

    sseState.onFrame?.({ type: 'new_order', data: { id: 8 }, timestamp: '2026-01-02T10:00:00Z' });
    sseState.onFrame?.({ type: 'order_deleted' });

    expect(onOrderUpdate).toHaveBeenNthCalledWith(1, {
      type: 'order-created',
      orderId: 8,
      timestamp: '2026-01-02T10:00:00Z'
    });
    expect(onOrderUpdate).toHaveBeenNthCalledWith(2, {
      type: 'order-deleted',
      orderId: '',
      timestamp: ''
    });
    expect(emit).toHaveBeenCalledWith('updatePendingOrders', {
      type: 'order-created',
      orderId: 8
    });
    expect(emit).toHaveBeenCalledWith('refreshNotifications');
  });

  it('cierra el pedido procesado y distingue pedidos actualizados o sin id', () => {
    const onOrderUpdate = vi.fn();
    renderHook(() => useOrdersSSE(onOrderUpdate));
    const emit = vi.spyOn(appEventBus, 'emit');

    sseState.onFrame?.({ type: 'order_updated', data: { estado: '0', orderId: 'order-1' } });
    sseState.onFrame?.({ type: 'order_updated', data: { estado: 1 } });
    sseState.onFrame?.({ type: 'new_order', data: null });

    expect(emit).toHaveBeenCalledWith('closeOrderModal', { orderId: 'order-1' });
    expect(onOrderUpdate).toHaveBeenNthCalledWith(1, {
      type: 'order-processed',
      orderId: 'order-1',
      timestamp: ''
    });
    expect(onOrderUpdate).toHaveBeenNthCalledWith(2, {
      type: 'order-created',
      orderId: '',
      timestamp: ''
    });
    expect(onOrderUpdate).toHaveBeenNthCalledWith(3, {
      type: 'order-created',
      orderId: '',
      timestamp: ''
    });
    expect(emit).toHaveBeenCalledTimes(7);
  });
});

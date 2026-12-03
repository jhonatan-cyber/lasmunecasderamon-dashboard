import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { useCategories, type Category } from '@/hooks/products/useCategories';

const hookState = vi.hoisted(() => ({
  initialCategories: [] as Array<{
    id: string;
    name: string;
    description: string;
    status: number;
    display_order?: number;
  }>,
  invalidateQueries: vi.fn()
}));

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: hookState.invalidateQueries })
}));
vi.mock('@/lib/api/queryClient', () => ({ queryKeys: { categories: { all: ['categories'] } } }));
vi.mock('@/hooks/shared/useGenericFetch', async () => {
  const { useState } = await import('react');
  return {
    useGenericFetch: () => {
      const [data, setData] = useState(hookState.initialCategories);
      const refetch = async () => {
        const response = await fetch('/api/categories', { method: 'GET' });
        const result = (await response.json()) as { data?: typeof hookState.initialCategories };
        const updated = Array.isArray(result.data) ? result.data : [];
        setData(updated);
        return { data: updated };
      };
      return { data, setData, isLoading: false, error: null, refetch };
    }
  };
});
vi.mock('@/hooks/shared/useGenericMutations', () => ({
  useGenericMutations: () => {
    const request = async (method: string, path: string, body?: string) => {
      const response = await fetch(`/api/categories${path}`, { method, body });
      const result = (await response.json()) as { success?: boolean; message?: string };
      if (!response.ok || result.success === false) {
        throw new Error(result.message || 'Error con categoría');
      }
      return result;
    };
    return {
      create: (data: unknown) => request('POST', '', JSON.stringify(data)),
      update: (data: { id: string }) => request('PUT', `?id=${encodeURIComponent(data.id)}`),
      remove: (id: string) => request('DELETE', `?id=${encodeURIComponent(id)}`),
      isLoading: false
    };
  }
}));
vi.mock('@/lib/utils/toastUtils', () => ({
  showSuccessToast: vi.fn(),
  showErrorToast: vi.fn()
}));

function jsonResponse(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

function category(id: string, overrides: Partial<Category> = {}): Category {
  return {
    id,
    name: `Categoría ${id}`,
    description: '',
    status: 1,
    ...overrides
  };
}

function stubFetch(
  items: Category[],
  respond: (url: string, init?: RequestInit) => Response | Promise<Response> = () =>
    jsonResponse({ success: true })
) {
  hookState.initialCategories = items;
  const request = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === '/api/categories' && (!init?.method || init.method === 'GET')) {
      return jsonResponse({ success: true, data: items });
    }
    return respond(url, init);
  });
  vi.stubGlobal('fetch', request);
  return request;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  hookState.initialCategories = [];
});

describe('filtrado y eventos de categorías', () => {
  it('maneja listas vacías, duplicados y búsqueda por nombre o descripción', async () => {
    stubFetch([
      category('1', { name: 'Bebidas', description: 'Botellas y copas' }),
      category('1', { name: 'Duplicada' }),
      category('2', { name: 'Comida', description: 'Platos calientes' })
    ]);
    const { result } = renderHook(useCategories);

    await waitFor(() => expect(result.current.filteredCategories).toHaveLength(2));
    act(() => result.current.setSearchTerm('  BEBIDAS '));
    expect(result.current.filteredCategories.map(item => item.id)).toEqual(['1']);
    act(() => result.current.setSearchTerm('calientes'));
    expect(result.current.filteredCategories.map(item => item.id)).toEqual(['2']);
    act(() => result.current.setSearchTerm('   '));
    expect(result.current.filteredCategories).toHaveLength(2);
  });

  it('devuelve una lista vacía cuando no hay categorías', () => {
    stubFetch([]);
    const { result } = renderHook(useCategories);
    expect(result.current.filteredCategories).toEqual([]);
  });

  it('actualiza de forma local la lista al recibir eventos de dominio', async () => {
    const request = stubFetch([category('1'), category('2')]);
    const { result } = renderHook(useCategories);
    await waitFor(() => expect(result.current.filteredCategories).toHaveLength(2));

    act(() =>
      window.dispatchEvent(
        new CustomEvent('categoriesUpdated', {
          detail: { action: 'created', id: '3', name: '' }
        })
      )
    );
    expect(result.current.filteredCategories[0]).toMatchObject({ id: '3', name: 'Sin nombre' });

    act(() =>
      window.dispatchEvent(
        new CustomEvent('categoriesUpdated', {
          detail: { action: 'updated', id: '1', name: null }
        })
      )
    );
    expect(result.current.filteredCategories.find(item => item.id === '1')?.name).toBe(
      'Categoría 1'
    );

    act(() =>
      window.dispatchEvent(
        new CustomEvent('categoriesUpdated', { detail: { action: 'deleted', id: '2' } })
      )
    );
    expect(result.current.filteredCategories.map(item => item.id)).toEqual(['3', '1']);

    act(() =>
      window.dispatchEvent(
        new CustomEvent('categoriesUpdated', {
          detail: { action: 'reordered', order: ['1', 'missing', '3'] }
        })
      )
    );
    expect(result.current.filteredCategories.map(item => item.id)).toEqual(['1', '3']);

    act(() =>
      window.dispatchEvent(
        new CustomEvent('categoriesUpdated', {
          detail: { action: 'activated', id: '1' }
        })
      )
    );
    expect(result.current.filteredCategories[0].status).toBe(1);
    act(() =>
      window.dispatchEvent(
        new CustomEvent('categoriesUpdated', {
          detail: { action: 'deactivated', id: '1' }
        })
      )
    );
    expect(result.current.filteredCategories[0].status).toBe(0);

    const getCount = () =>
      request.mock.calls.filter(([, init]) => !init?.method || init.method === 'GET').length;
    const beforeRefresh = getCount();
    act(() => window.dispatchEvent(new CustomEvent('categoriesUpdated')));
    await waitFor(() => expect(getCount()).toBeGreaterThan(beforeRefresh));
  });

  it('recarga ante eventos desconocidos o malformados y al desmontar quita el listener', async () => {
    const request = stubFetch([category('1')]);
    const { unmount } = renderHook(useCategories);

    const beforeUnknown = request.mock.calls.length;
    act(() =>
      window.dispatchEvent(new CustomEvent('categoriesUpdated', { detail: { action: 'unknown' } }))
    );
    await waitFor(() => expect(request.mock.calls.length).toBeGreaterThan(beforeUnknown));

    const beforeInvalid = request.mock.calls.length;
    const invalidDetail = new Proxy(
      {},
      {
        get() {
          throw new Error('malformed event');
        }
      }
    );
    act(() =>
      window.dispatchEvent(new CustomEvent('categoriesUpdated', { detail: invalidDetail }))
    );
    await waitFor(() => expect(request.mock.calls.length).toBeGreaterThan(beforeInvalid));

    unmount();
    const callsAfterUnmount = request.mock.calls.length;
    act(() =>
      window.dispatchEvent(
        new CustomEvent('categoriesUpdated', { detail: { action: 'created', id: '2' } })
      )
    );
    expect(request).toHaveBeenCalledTimes(callsAfterUnmount);
  });
});

describe('mutaciones optimistas de categorías', () => {
  it('activa y desactiva aplicando la categoría del servidor y usando fallback de éxito', async () => {
    stubFetch([category('1')], (url, init) => {
      if (init?.method === 'PATCH' && url.includes('action=activate')) {
        return jsonResponse({ success: true, message: 'Activada', category: { status: 1 } });
      }
      if (init?.method === 'PATCH') return jsonResponse({ success: true });
      return jsonResponse({ success: true });
    });
    const { result } = renderHook(useCategories);
    await waitFor(() => expect(result.current.filteredCategories).toHaveLength(1));

    await act(async () => {
      await expect(result.current.activateCategory('1')).resolves.toEqual({
        success: true,
        message: 'Activada'
      });
    });
    expect(result.current.filteredCategories[0].status).toBe(1);

    await act(async () => {
      await expect(result.current.deactivateCategory('1')).resolves.toMatchObject({
        success: true,
        message: undefined
      });
    });
  });

  it('revierte cambios ante respuesta HTTP fallida o error de red', async () => {
    let failReorderByNetwork = true;
    stubFetch([category('1'), category('2')], (url, init) => {
      if (init?.method === 'PATCH' && url.includes('action=activate')) {
        return jsonResponse({ success: false, message: 'Rechazada' });
      }
      if (init?.method === 'PATCH') {
        return jsonResponse({ success: false, message: 'Rechazada' }, 409);
      }
      if (init?.method === 'PUT' && failReorderByNetwork) throw new Error('red desconectada');
      if (init?.method === 'PUT')
        return jsonResponse({ success: false, message: 'Orden rechazado' });
      return jsonResponse({ success: true });
    });
    const { result } = renderHook(useCategories);
    await waitFor(() => expect(result.current.filteredCategories).toHaveLength(2));

    await act(async () => {
      await expect(result.current.activateCategory('1')).resolves.toMatchObject({
        success: false,
        message: 'Rechazada'
      });
      await expect(result.current.deactivateCategory('1')).resolves.toMatchObject({
        success: false,
        message: 'Rechazada'
      });
      await expect(
        result.current.reorderCategories([...result.current.filteredCategories].reverse())
      ).resolves.toMatchObject({
        success: false,
        message: 'red desconectada'
      });
      failReorderByNetwork = false;
      await expect(
        result.current.reorderCategories([...result.current.filteredCategories].reverse())
      ).resolves.toMatchObject({
        success: false,
        message: 'Orden rechazado'
      });
    });
    expect(result.current.filteredCategories.map(item => item.id)).toEqual(['1', '2']);
  });

  it('devuelve los errores de red para activar y desactivar y captura fallos CRUD', async () => {
    stubFetch([category('1')], (url, init) => {
      if (init?.method === 'PATCH') throw new Error('sin conexión');
      if (init?.method === 'POST' || init?.method === 'PUT' || init?.method === 'DELETE') {
        return jsonResponse({ success: false, message: 'No permitido' });
      }
      return jsonResponse({ success: true });
    });
    const { result } = renderHook(useCategories);
    await waitFor(() => expect(result.current.filteredCategories).toHaveLength(1));

    await act(async () => {
      await expect(result.current.activateCategory('1')).resolves.toMatchObject({
        success: false,
        message: 'sin conexión'
      });
      await expect(result.current.deactivateCategory('1')).resolves.toMatchObject({
        success: false,
        message: 'sin conexión'
      });
      await expect(
        result.current.createCategory({ name: 'Nueva', description: '' })
      ).resolves.toEqual({
        success: false,
        message: 'No permitido'
      });
      await expect(
        result.current.updateCategory('1', { name: 'Cambio', description: '' })
      ).resolves.toEqual({
        success: false,
        message: 'No permitido'
      });
      await expect(result.current.deleteCategory('1')).resolves.toEqual({
        success: false,
        message: 'No permitido'
      });
    });
  });

  it('el reordenamiento deduplica el orden optimista y conserva el orden confirmado', async () => {
    stubFetch([category('1'), category('2')], (url, init) => {
      if (url === '/api/categories/reorder' && init?.method === 'PUT') {
        return jsonResponse({ success: true, message: 'Ordenado' });
      }
      return jsonResponse({ success: true });
    });
    const { result } = renderHook(useCategories);
    await waitFor(() => expect(result.current.filteredCategories).toHaveLength(2));
    const order = [category('2'), category('2'), category('1')];

    await act(async () => {
      await expect(result.current.reorderCategories(order)).resolves.toEqual({
        success: true,
        message: 'Ordenado'
      });
    });
    expect(result.current.filteredCategories.map(item => item.id)).toEqual(['2', '1']);
  });
});

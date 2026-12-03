import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  calculatePagination,
  filterVentas,
  formatCurrency,
  getVentaDetails,
  solicitarAnulacionVenta,
  sortVentas
} from '@/lib/business/salesUtils';

type Venta = {
  id: string;
  codigo?: string;
  cliente_nombre?: string;
  habitacion_numero?: string;
  estado?: number | string;
  metodo_pago?: string;
  usuarios?: Array<{ nick?: string }>;
  detalles?: unknown[];
  fecha_crea?: string;
  total?: number | string;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('formato, filtros y paginación de ventas', () => {
  const ventas: Venta[] = [
    {
      id: '1',
      codigo: 'VTA-001',
      cliente_nombre: 'María López',
      habitacion_numero: '12',
      estado: '1',
      metodo_pago: 'efectivo',
      usuarios: [{ nick: 'Luna' }],
      detalles: []
    },
    {
      id: '2',
      codigo: 'VTA-002',
      cliente_nombre: 'José Pérez',
      habitacion_numero: '15',
      estado: 2,
      metodo_pago: 'tarjeta',
      usuarios: [{ nick: 'Sol' }]
    }
  ];

  it('formatea montos y filtra por código, cliente, habitación y anfitriona', () => {
    expect(formatCurrency(1234567)).toBe('1.234.567');
    expect(filterVentas(ventas, '', 'all', 'all')).toEqual(ventas);
    expect(filterVentas(ventas, 'vta-001', 'all', 'all')).toEqual([ventas[0]]);
    expect(filterVentas(ventas, 'MARÍA', 'all', 'all')).toEqual([ventas[0]]);
    expect(filterVentas(ventas, '15', 'all', 'all')).toEqual([ventas[1]]);
    expect(filterVentas(ventas, 'SOL', 'all', 'all')).toEqual([ventas[1]]);
    expect(filterVentas(ventas, 'no existe', 'all', 'all')).toEqual([]);
  });

  it('combina los filtros de estado y método de pago', () => {
    expect(filterVentas(ventas, '', '1', 'all')).toEqual([ventas[0]]);
    expect(filterVentas(ventas, '', 'all', 'tarjeta')).toEqual([ventas[1]]);
    expect(filterVentas(ventas, '', '1', 'tarjeta')).toEqual([]);
  });

  it('calcula páginas completas y parciales, incluso cuando no hay ventas', () => {
    expect(calculatePagination(ventas, 1, 1)).toEqual({
      totalItems: 2,
      totalPages: 2,
      paginatedVentas: [ventas[0]]
    });
    expect(calculatePagination(ventas, 2, 1).paginatedVentas).toEqual([ventas[1]]);
    expect(calculatePagination([], 1, 10)).toEqual({
      totalItems: 0,
      totalPages: 0,
      paginatedVentas: []
    });
  });
});

describe('solicitarAnulacionVenta', () => {
  it('envía los valores recibidos y aplica defaults a los campos opcionales', async () => {
    const request = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', request);

    await expect(solicitarAnulacionVenta('sale-1')).resolves.toEqual({ success: true });
    expect(request).toHaveBeenCalledWith(
      '/api/sales/cancellation',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          ventaId: 'sale-1',
          motivo: 'Solicitud de anulacion',
          monto: 0
        })
      })
    );

    request.mockResolvedValueOnce({ ok: true });
    await solicitarAnulacionVenta(2, 'motivo', 1500);
    expect(JSON.parse(request.mock.calls[1][1].body as string)).toEqual({
      ventaId: 2,
      motivo: 'motivo',
      monto: 1500
    });
  });

  it('usa el mensaje del servidor o un fallback cuando la respuesta HTTP falla', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce({
          ok: false,
          status: 409,
          statusText: 'Conflict',
          json: async () => ({ error: 'Ya procesada' })
        })
        .mockResolvedValueOnce({
          ok: false,
          status: 503,
          statusText: 'Unavailable',
          json: async () => ({})
        })
        .mockResolvedValueOnce({
          ok: false,
          status: 502,
          statusText: 'Bad Gateway',
          json: async () => {
            throw new Error('invalid json');
          },
          text: async () => 'respuesta no JSON'
        })
        .mockResolvedValueOnce({
          ok: false,
          status: 500,
          statusText: 'Server Error',
          json: async () => {
            throw new Error('invalid json');
          },
          text: async () => {
            throw new Error('socket cerrado');
          }
        })
    );

    await expect(solicitarAnulacionVenta(1)).resolves.toEqual({
      success: false,
      error: 'Ya procesada'
    });
    await expect(solicitarAnulacionVenta(2)).resolves.toEqual({
      success: false,
      error: 'Error 503: Unavailable'
    });
    await expect(solicitarAnulacionVenta(3)).resolves.toEqual({
      success: false,
      error: 'Error del servidor: 502'
    });
    await expect(solicitarAnulacionVenta(4)).resolves.toEqual({
      success: false,
      error: 'Error de conexion: 500'
    });
  });

  it('convierte fallos de red en un resultado de error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValueOnce(new Error('sin conexión')).mockRejectedValueOnce('offline')
    );

    await expect(solicitarAnulacionVenta(1)).resolves.toEqual({
      success: false,
      error: 'sin conexión'
    });
    await expect(solicitarAnulacionVenta(2)).resolves.toEqual({
      success: false,
      error: 'Error desconocido'
    });
  });
});

describe('getVentaDetails', () => {
  it('reutiliza una venta que ya trae detalles sin consultar la API', async () => {
    const venta = { id: '1', detalles: [] };
    const request = vi.fn();
    vi.stubGlobal('fetch', request);

    await expect(getVentaDetails('1', [venta])).resolves.toBe(venta);
    expect(request).not.toHaveBeenCalled();
  });

  it('consulta cuando faltan detalles y distingue respuesta correcta, HTTP fallido y excepción', async () => {
    const recovered = { id: '1', detalles: [{ id: 'item-1' }] };
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce({ ok: true, json: async () => ({ data: recovered }) })
        .mockResolvedValueOnce({ ok: false })
        .mockRejectedValueOnce(new Error('red'))
    );

    await expect(getVentaDetails('1', [])).resolves.toEqual(recovered);
    await expect(getVentaDetails('2', [])).resolves.toBeNull();
    await expect(getVentaDetails('3', [])).resolves.toBeNull();
  });

  it('conserva una venta encontrada si la API no logra enriquecer sus detalles', async () => {
    const partial = { id: '1' };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }));

    await expect(getVentaDetails('1', [partial])).resolves.toBe(partial);
  });
});

describe('sortVentas', () => {
  const ventas = [
    { id: '2', codigo: 'B', cliente_nombre: 'Bea', fecha_crea: '2026-02-01', total: '20' },
    { id: '1', codigo: 'A', cliente_nombre: 'Ana', fecha_crea: '2026-01-01', total: 10 }
  ];

  it.each(['fecha_crea', 'total', 'cliente_nombre', 'codigo', 'desconocido'])(
    'ordena por %s en ambas direcciones sin mutar el arreglo original',
    sortBy => {
      const original = [...ventas];
      expect(sortVentas(ventas, sortBy, 'asc')[0].id).toBe(sortBy === 'desconocido' ? '2' : '1');
      expect(sortVentas(ventas, sortBy, 'desc')[0].id).toBe('2');
      expect(ventas).toEqual(original);
    }
  );
});

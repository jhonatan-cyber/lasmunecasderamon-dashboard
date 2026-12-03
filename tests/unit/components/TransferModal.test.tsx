import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TransferModal, type BarStockItem } from '@/components/bar/TransferModal';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/hooks/shared/useConfigValue', () => ({
  useConfigValue: (_category: string, _key: string, defaultValue: unknown) => defaultValue
}));

const item: BarStockItem = {
  id: 'pres-1',
  producto_id: 'prod-1',
  producto_nombre: 'Whisky',
  producto_codigo: 'W1',
  producto_foto: null,
  nombre: '750 ml',
  codigo_barras: null,
  precio_compra: 10000,
  precio_venta: 20000,
  comision: 0,
  foto: null,
  stock: 5,
  stock_bar: 2,
  max_anfitrionas: 0
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// El modal también pide /api/configurations (ml por shot), así que se busca el POST
// de la transferencia en vez de asumir que es la primera llamada.
const postBody = (request: any) => {
  const call = request.mock.calls.find((args: any[]) => args[1]?.method === 'POST');
  return JSON.parse(call![1].body);
};

it('traspasa guardando el precio sin anfitriona y las bebidas por botella', async () => {
  const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
  vi.stubGlobal('fetch', request);
  const done = vi.fn();
  render(
    <TransferModal open item={{ ...item, comision: 5000 }} onOpenChange={vi.fn()} onDone={done} />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Modificar precios' }));
  fireEvent.change(screen.getByLabelText('Precio de botella sin anfitriona'), {
    target: { value: '15000' }
  });

  fireEvent.click(screen.getByLabelText('Incluir bebidas o acompañamiento'));
  fireEvent.change(screen.getByLabelText('Cantidad por botella'), {
    target: { value: '2' }
  });
  fireEvent.change(screen.getByLabelText('Unidades a transferir al bar'), {
    target: { value: '1' }
  });
  fireEvent.click(screen.getByRole('button', { name: 'Transferir' }));
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(postBody(request).opciones_venta).toContainEqual(
    expect.objectContaining({
      tipo: 'botella',
      precio_sin_anfitriona: 15000,
      acompanamiento: { unidades: 2 }
    })
  );
});

it('actualiza la ficha al editar y al volver a la configuración guardada', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) })
  );
  render(
    <TransferModal
      open
      item={{ ...item, comision: 5000 }}
      onOpenChange={vi.fn()}
      onDone={vi.fn()}
    />
  );
  fireEvent.change(screen.getByLabelText('Máximo de anfitrionas'), { target: { value: '3' } });
  expect(screen.getByText(/Config\. comisiones: máx\. 3 anf\./)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Modificar precios' }));
  fireEvent.change(screen.getByLabelText('Precio de botella con anfitriona'), {
    target: { value: '35000' }
  });
  expect(screen.queryByLabelText('Ml bebida analcohólica cliente')).not.toBeInTheDocument();
  const summary = screen.getByLabelText('Resumen de configuración');
  expect(summary).toHaveTextContent('35.000');

  fireEvent.click(screen.getByLabelText('Incluir bebidas o acompañamiento'));
  fireEvent.change(screen.getByLabelText('Cantidad por botella'), {
    target: { value: '2' }
  });
  expect(summary).toHaveTextContent('2 unidades por botella');
  fireEvent.change(screen.getByLabelText('Comisión'), { target: { value: '0' } });
  expect(screen.getByText(/Config\. comisiones: máx\. 0 anf\./)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Usar configuración guardada' }));
  expect(summary).toHaveTextContent('20.000');
  expect(summary).not.toHaveTextContent('35.000');
});

it('guarda el máximo de anfitrionas del producto antes de transferir', async () => {
  const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
  vi.stubGlobal('fetch', request);
  const done = vi.fn();
  render(
    <TransferModal open item={{ ...item, comision: 5000 }} onOpenChange={vi.fn()} onDone={done} />
  );
  fireEvent.change(screen.getByLabelText('Máximo de anfitrionas'), { target: { value: '3' } });
  await screen.findByLabelText('Precio con 3 anfitrionas');
  fireEvent.change(screen.getByLabelText('Precio con 3 anfitrionas'), {
    target: { value: '50000' }
  });
  fireEvent.change(screen.getByLabelText('Precio con 2 anfitrionas'), {
    target: { value: '40000' }
  });
  fireEvent.change(screen.getByLabelText('Comisión con 3 anfitrionas'), {
    target: { value: '5000' }
  });
  fireEvent.change(screen.getByLabelText('Unidades a transferir al bar'), {
    target: { value: '1' }
  });
  fireEvent.click(screen.getByRole('button', { name: 'Transferir' }));
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  const update = request.mock.calls.find(
    (args: any[]) => args[0] === '/api/products/prod-1' && args[1]?.method === 'PUT'
  );
  expect(JSON.parse(update![1].body)).toEqual({ max_anfitrionas: 3 });
  const tiers = request.mock.calls.find(
    (args: any[]) => args[0] === '/api/products/prod-1/tiers' && args[1]?.method === 'PUT'
  );
  expect(JSON.parse(tiers![1].body).tiers).toContainEqual({
    anfitrionas: 3,
    precio: 50000,
    comision: 5000
  });
});

it.each([0, 5000])('permite máximo opcional independiente de la comisión: %s', async commission => {
  const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
  vi.stubGlobal('fetch', request);
  const done = vi.fn();
  render(
    <TransferModal
      open
      item={{ ...item, comision: commission, max_anfitrionas: null }}
      onOpenChange={vi.fn()}
      onDone={done}
    />
  );
  if (commission > 0) expect(screen.getByLabelText(/ximo de anfitrionas/)).toHaveValue(null);
  else expect(screen.queryByLabelText(/ximo de anfitrionas/)).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Unidades a transferir al bar'), {
    target: { value: '1' }
  });
  fireEvent.click(screen.getByRole('button', { name: 'Transferir' }));
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  const update = request.mock.calls.find(
    (args: any[]) => args[0] === '/api/products/prod-1' && args[1]?.method === 'PUT'
  );
  expect(update).toBeUndefined();
});

it('detiene la transferencia si no se puede guardar el máximo de anfitrionas', async () => {
  const request = vi.fn(async (_url: string, options?: RequestInit) => ({
    ok: options?.method !== 'PUT',
    json: async () => ({ success: options?.method !== 'PUT' })
  }));
  vi.stubGlobal('fetch', request);
  render(
    <TransferModal
      open
      item={{ ...item, comision: 5000 }}
      onOpenChange={vi.fn()}
      onDone={vi.fn()}
    />
  );
  fireEvent.change(screen.getByLabelText('Máximo de anfitrionas'), { target: { value: '3' } });
  fireEvent.change(screen.getByLabelText('Unidades a transferir al bar'), {
    target: { value: '1' }
  });
  fireEvent.click(screen.getByRole('button', { name: 'Transferir' }));
  await waitFor(() =>
    expect(request.mock.calls.some(([, options]) => options?.method === 'PUT')).toBe(true)
  );
  await waitFor(() => expect(screen.getByRole('button', { name: 'Transferir' })).toBeEnabled());
  expect(request.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
});

it('agrega y guarda varios precios de anfitriona con comisiones independientes', async () => {
  const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
  vi.stubGlobal('fetch', request);
  const done = vi.fn();
  render(<TransferModal open item={item} onOpenChange={vi.fn()} onDone={done} />);
  fireEvent.click(screen.getByRole('button', { name: 'Modificar precios' }));
  fireEvent.click(screen.getByRole('button', { name: 'Corto · 50 ml' }));
  fireEvent.change(screen.getByLabelText('Precio corto cliente'), {
    target: { value: '3000' }
  });
  fireEvent.change(screen.getByLabelText('Precio corto anfitriona'), { target: { value: '6000' } });
  expect(screen.queryByLabelText('Ml bebida analcohólica cliente')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Ml bebida analcohólica anfitriona'), {
    target: { value: '150' }
  });
  fireEvent.change(screen.getByLabelText('Comisión corto anfitriona'), {
    target: { value: '1000' }
  });
  fireEvent.click(screen.getByRole('button', { name: 'Agregar' }));
  fireEvent.change(screen.getByLabelText('Precio corto anfitriona 2'), {
    target: { value: '8000' }
  });
  fireEvent.change(screen.getByLabelText('Comisión corto anfitriona 2'), {
    target: { value: '2000' }
  });
  fireEvent.click(screen.getByRole('button', { name: 'Agregar' }));
  fireEvent.click(screen.getByRole('button', { name: 'Quitar precio 3' }));
  expect(screen.queryByLabelText('Precio corto anfitriona 3')).not.toBeInTheDocument();
  const summary = screen.getByLabelText('Resumen de configuración');
  expect(summary).toHaveTextContent('Corto anfitriona 1: $6.000 · Comisión: $1.000');
  expect(summary).toHaveTextContent('Corto anfitriona 2: $8.000 · Comisión: $2.000');
  expect(summary).not.toHaveTextContent('Corto anfitriona 3:');
  fireEvent.change(screen.getByLabelText('Unidades a transferir al bar'), {
    target: { value: '1' }
  });
  fireEvent.click(screen.getByRole('button', { name: 'Transferir' }));
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(
    postBody(request).opciones_venta.find((option: any) => option.tipo === 'shot')
  ).toMatchObject({
    precio: 3000,
    comision: 0,
    ml_acompanamiento_anfitriona: 150,
    precios_anfitriona: [
      { precio: 6000, comision: 1000 },
      { precio: 8000, comision: 2000 }
    ]
  });
});

describe('tipos de venta al transferir', () => {
  it('reutiliza la configuración guardada sin pedir precio manual', async () => {
    const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
    vi.stubGlobal('fetch', request);
    const onDone = vi.fn();
    render(<TransferModal open item={item} onOpenChange={vi.fn()} onDone={onDone} />);
    expect(screen.getByText('Configuración guardada')).toBeInTheDocument();
    expect(screen.queryByLabelText('Precio de botella con anfitriona')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Unidades a transferir al bar'), {
      target: { value: '2' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Transferir' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    expect(postBody(request)).toEqual({
      producto_id: 'prod-1',
      presentacion_id: 'pres-1',
      cantidad: 2,
      opciones_venta: [
        {
          tipo: 'botella',
          precio: 20000,
          comision: 0,
          colacion_habilitada: false,
          cover_habilitado: false,
          acompanamiento: { unidades: 0 },
          vender_con_anfitriona: true
        }
      ]
    });
  });

  it('permite modificar precios tras ver la configuración guardada', async () => {
    const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
    vi.stubGlobal('fetch', request);
    const onDone = vi.fn();
    render(<TransferModal open item={item} onOpenChange={vi.fn()} onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Modificar precios' }));
    // El toggle muestra los ml por shot efectivos (producto o global).
    fireEvent.click(screen.getByRole('button', { name: 'Corto · 50 ml' }));
    fireEvent.change(screen.getByLabelText('Precio corto cliente'), {
      target: { value: '3000' }
    });
    fireEvent.change(screen.getByLabelText('Unidades a transferir al bar'), {
      target: { value: '2' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Transferir' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    expect(postBody(request)).toEqual({
      producto_id: 'prod-1',
      presentacion_id: 'pres-1',
      cantidad: 2,
      opciones_venta: [
        {
          tipo: 'botella',
          precio: 20000,
          comision: 0,
          colacion_habilitada: false,
          cover_habilitado: false,
          acompanamiento: { unidades: 0 },
          vender_con_anfitriona: true
        },
        {
          tipo: 'shot',
          precio: 3000,
          comision: 0,
          acompanamiento_cliente: true,
          precios_anfitriona: []
        }
      ]
    });
  });

  it('edita los ml por shot del producto al traspasar', async () => {
    const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
    vi.stubGlobal('fetch', request);
    const onDone = vi.fn();
    render(<TransferModal open item={item} onOpenChange={vi.fn()} onDone={onDone} />);
    // Sin shot activo los inputs de ml permanecen ocultos.
    expect(screen.queryByLabelText('Ml corto cliente')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Ml corto anfitriona')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Modificar precios' }));
    expect(screen.queryByLabelText('Ml corto cliente')).not.toBeInTheDocument();
    // Al activar el shot aparecen el precio único y los dos inputs de ml.
    fireEvent.click(screen.getByRole('button', { name: 'Corto · 50 ml' }));
    expect(screen.getByLabelText('Ml corto cliente')).toHaveValue('');
    expect(screen.getByLabelText('Ml corto anfitriona')).toHaveValue('');
    fireEvent.change(screen.getByLabelText('Ml corto cliente'), { target: { value: '75' } });
    // El label del tipo de venta refleja el valor editado al instante.
    expect(screen.getByRole('button', { name: 'Corto · 75 ml' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Ml corto anfitriona'), { target: { value: '40' } });
    expect(screen.getByRole('button', { name: 'Corto · 75 ml · Anf 40 ml' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Precio corto cliente'), {
      target: { value: '3000' }
    });
    fireEvent.change(screen.getByLabelText('Unidades a transferir al bar'), {
      target: { value: '2' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Transferir' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    const putCall = request.mock.calls.find((args: any[]) => args[1]?.method === 'PUT');
    expect(putCall![0]).toBe('/api/products/prod-1');
    expect(JSON.parse(putCall![1].body)).toEqual({ ml_shot: 75, ml_shot_anfitriona: 40 });
    expect(postBody(request)).toEqual({
      producto_id: 'prod-1',
      presentacion_id: 'pres-1',
      cantidad: 2,
      opciones_venta: [
        {
          tipo: 'botella',
          precio: 20000,
          comision: 0,
          colacion_habilitada: false,
          cover_habilitado: false,
          acompanamiento: { unidades: 0 },
          vender_con_anfitriona: true
        },
        {
          tipo: 'shot',
          precio: 3000,
          comision: 0,
          acompanamiento_cliente: true,
          precios_anfitriona: []
        }
      ]
    });
  });

  it('pide precio manual solo cuando no hay configuración y exige al menos un tipo', () => {
    const sinConfig: BarStockItem = {
      ...item,
      precio_venta: 0,
      comision: 0,
      opciones_venta: undefined
    };
    render(<TransferModal open item={sinConfig} onOpenChange={vi.fn()} onDone={vi.fn()} />);
    expect(screen.getByLabelText('Precio de botella con anfitriona')).toBeInTheDocument();
    expect(screen.queryByText('Configuración guardada')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Botella' }));
    expect(screen.getByRole('button', { name: 'Transferir' })).toBeDisabled();
  });

  it('guarda precios y ml distintos para cliente y anfitriona', async () => {
    const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
    vi.stubGlobal('fetch', request);
    const onDone = vi.fn();
    render(<TransferModal open item={item} onOpenChange={vi.fn()} onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Modificar precios' }));
    // Sin shot activo no se piden ni el precio ni los ml del shot.
    expect(screen.queryByLabelText('Precio corto cliente')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Corto · 50 ml' }));
    expect(screen.getByLabelText('Precio corto cliente')).toBeInTheDocument();
    expect(screen.getByLabelText('Ml corto cliente')).toBeInTheDocument();
    expect(screen.getByLabelText('Ml corto anfitriona')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Precio corto cliente'), {
      target: { value: '3000' }
    });
    fireEvent.change(screen.getByLabelText('Ml corto cliente'), { target: { value: '50' } });
    fireEvent.change(screen.getByLabelText('Ml corto anfitriona'), { target: { value: '30' } });
    fireEvent.change(screen.getByLabelText('Precio corto anfitriona'), {
      target: { value: '5000' }
    });
    fireEvent.change(screen.getByLabelText('Unidades a transferir al bar'), {
      target: { value: '1' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Transferir' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    // Precio único para ambas audiencias; ml distintos por audiencia.
    expect(postBody(request)).toEqual({
      producto_id: 'prod-1',
      presentacion_id: 'pres-1',
      cantidad: 1,
      opciones_venta: [
        {
          tipo: 'botella',
          precio: 20000,
          comision: 0,
          colacion_habilitada: false,
          cover_habilitado: false,
          acompanamiento: { unidades: 0 },
          vender_con_anfitriona: true
        },
        {
          tipo: 'shot',
          precio: 3000,
          comision: 0,
          acompanamiento_cliente: true,
          precio_anfitriona: 5000,
          precios_anfitriona: [{ precio: 5000, comision: 0 }]
        }
      ]
    });
    const putCall = request.mock.calls.find(
      (args: any[]) => args[1]?.method === 'PUT' && JSON.parse(args[1].body).ml_shot !== undefined
    );
    expect(JSON.parse(putCall![1].body)).toEqual({ ml_shot: 50, ml_shot_anfitriona: 30 });
  });

  it('sin ml de anfitriona el shot usa el ml de cliente', async () => {
    const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
    vi.stubGlobal('fetch', request);
    const onDone = vi.fn();
    render(<TransferModal open item={item} onOpenChange={vi.fn()} onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Modificar precios' }));
    fireEvent.click(screen.getByRole('button', { name: 'Corto · 50 ml' }));
    fireEvent.change(screen.getByLabelText('Precio corto cliente'), {
      target: { value: '3000' }
    });
    fireEvent.change(screen.getByLabelText('Ml corto cliente'), { target: { value: '50' } });
    fireEvent.change(screen.getByLabelText('Unidades a transferir al bar'), {
      target: { value: '1' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Transferir' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    const shot = postBody(request).opciones_venta.find((o: any) => o.tipo === 'shot');
    expect(shot).toEqual({
      tipo: 'shot',
      precio: 3000,
      comision: 0,
      acompanamiento_cliente: true,
      precios_anfitriona: []
    });
    const putCall = request.mock.calls.find(
      (args: any[]) => args[1]?.method === 'PUT' && JSON.parse(args[1].body).ml_shot !== undefined
    );
    expect(JSON.parse(putCall![1].body)).toEqual({ ml_shot: 50, ml_shot_anfitriona: null });
  });

  it('conserva los precios distintos al reutilizar la configuración', async () => {
    const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
    vi.stubGlobal('fetch', request);
    const onDone = vi.fn();
    const conAnfitriona: BarStockItem = {
      ...item,
      opciones_venta: [
        {
          tipo: 'botella',
          precio: 20000,
          comision: 0,
          colacion_habilitada: false,
          cover_habilitado: false,
          acompanamiento: { unidades: 0 },
          vender_con_anfitriona: true
        },
        {
          tipo: 'shot',
          precio: 3000,
          comision: 0,
          precio_anfitriona: 2000,
          precios_anfitriona: [{ precio: 2000, comision: 0 }]
        }
      ]
    };
    render(<TransferModal open item={conAnfitriona} onOpenChange={vi.fn()} onDone={onDone} />);
    expect(screen.getByText('Anfitriona $2.000 · Comisión $0')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Unidades a transferir al bar'), {
      target: { value: '1' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Transferir' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    expect(postBody(request).opciones_venta.find((option: any) => option.tipo === 'shot')).toEqual({
      tipo: 'shot',
      precio: 3000,
      comision: 0,
      precio_anfitriona: 2000,
      precios_anfitriona: [{ precio: 2000, comision: 0 }]
    });
  });

  it('envía precio 0 cuando el precio de botella con anfitriona queda en blanco', async () => {
    const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
    vi.stubGlobal('fetch', request);
    const onDone = vi.fn();
    render(
      <TransferModal
        open
        item={{ ...item, precio_venta: 0, comision: 0, opciones_venta: undefined }}
        onOpenChange={vi.fn()}
        onDone={onDone}
      />
    );
    expect(screen.getByLabelText('Precio de botella con anfitriona')).toHaveValue('');
    fireEvent.change(screen.getByLabelText('Unidades a transferir al bar'), {
      target: { value: '1' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Transferir' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    expect(postBody(request).opciones_venta).toContainEqual(
      expect.objectContaining({ tipo: 'botella', precio: 0, comision: 0 })
    );
  });

  it('transfiere sin anfitriona al desactivar el check', async () => {
    const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
    vi.stubGlobal('fetch', request);
    const onDone = vi.fn();
    render(
      <TransferModal
        open
        item={{ ...item, comision: 5000 }}
        onOpenChange={vi.fn()}
        onDone={onDone}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Modificar precios' }));
    fireEvent.click(screen.getByLabelText('Vender con anfitriona'));
    expect(screen.queryByLabelText('Precio de botella con anfitriona')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Unidades a transferir al bar'), {
      target: { value: '1' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Transferir' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    expect(postBody(request).opciones_venta).toContainEqual(
      expect.objectContaining({ tipo: 'botella', precio: 0, comision: 0 })
    );
  });
});

it('pide los ml de la colación cuando el producto no tiene corto de anfitriona', async () => {
  const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
  vi.stubGlobal('fetch', request);
  const done = vi.fn();
  render(
    <TransferModal
      open
      item={{
        ...item,
        opciones_venta: [
          {
            tipo: 'botella',
            precio: 20000,
            comision: 0,
            colacion_habilitada: true,
            acompanamiento: { unidades: 2 }
          }
        ]
      }}
      onOpenChange={vi.fn()}
      onDone={done}
    />
  );
  await screen.findByText('Configuración guardada');

  fireEvent.change(screen.getByLabelText('Ml de la colación'), { target: { value: '350' } });
  fireEvent.change(screen.getByLabelText('Ml de acompañamiento'), { target: { value: '150' } });
  fireEvent.change(screen.getByLabelText('Unidades a transferir al bar'), {
    target: { value: '1' }
  });
  fireEvent.click(screen.getByRole('button', { name: 'Transferir' }));

  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(postBody(request).opciones_venta[0]).toMatchObject({
    tipo: 'botella',
    colacion_habilitada: true,
    ml_colacion: 350,
    acompanamiento_colacion: { unidades: 2, ml: 150 }
  });
});

it('usa los ml del corto de anfitriona sin volver a pedirlos cuando ya están configurados', async () => {
  const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
  vi.stubGlobal('fetch', request);
  const done = vi.fn();
  render(
    <TransferModal
      open
      item={{
        ...item,
        ml_shot: 50,
        ml_shot_anfitriona: 70,
        opciones_venta: [
          { tipo: 'botella', precio: 20000, comision: 0, colacion_habilitada: true },
          {
            tipo: 'shot',
            precio: 3000,
            comision: 0,
            ml_acompanamiento_anfitriona: 150,
            precios_anfitriona: [{ precio: 2500, comision: 0 }]
          }
        ]
      }}
      onOpenChange={vi.fn()}
      onDone={done}
    />
  );
  const resumen = await screen.findByLabelText('Colación configurada en el corto');
  expect(resumen).toHaveTextContent('70 ml');
  expect(resumen).toHaveTextContent('150 ml');
  // El bloque ya no repite un título ni el aviso de dónde salen los ml.
  expect(screen.queryByText('Colación')).not.toBeInTheDocument();
  expect(screen.queryByText(/Se usan los ml configurados/)).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Ml de la colación')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Ml de acompañamiento')).not.toBeInTheDocument();

  fireEvent.change(screen.getByLabelText('Unidades a transferir al bar'), {
    target: { value: '1' }
  });
  fireEvent.click(screen.getByRole('button', { name: 'Transferir' }));

  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(postBody(request).opciones_venta[0]).toMatchObject({
    tipo: 'botella',
    colacion_habilitada: true,
    ml_colacion: 70,
    acompanamiento_colacion: { unidades: 1, ml: 150 }
  });
});

it('pide el acompañamiento cuando el corto no lo tiene configurado', async () => {
  const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
  vi.stubGlobal('fetch', request);
  const done = vi.fn();
  render(
    <TransferModal
      open
      item={{
        ...item,
        ml_shot_anfitriona: 70,
        opciones_venta: [
          { tipo: 'botella', precio: 20000, comision: 0, colacion_habilitada: true },
          {
            tipo: 'shot',
            precio: 3000,
            comision: 0,
            precios_anfitriona: [{ precio: 2500, comision: 0 }]
          }
        ]
      }}
      onOpenChange={vi.fn()}
      onDone={done}
    />
  );
  const ml = await screen.findByLabelText('Ml de la colación');
  expect(ml).toHaveValue('');
  expect(ml).toHaveAttribute('placeholder', '70');
  expect(screen.getByLabelText('Ml de acompañamiento')).toHaveValue('');
  expect(screen.queryByText('Colación')).not.toBeInTheDocument();
  expect(screen.queryByText(/Se toman los ml del corto de anfitriona/)).not.toBeInTheDocument();

  fireEvent.change(screen.getByLabelText('Unidades a transferir al bar'), {
    target: { value: '1' }
  });
  fireEvent.click(screen.getByRole('button', { name: 'Transferir' }));

  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  const botella = postBody(request).opciones_venta[0];
  expect(botella).toMatchObject({ tipo: 'botella', ml_colacion: 70 });
  expect(botella.acompanamiento_colacion).toBeUndefined();
});

it('permite configurar y enviar los ml de colación de una bebida analcohólica', async () => {
  const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
  vi.stubGlobal('fetch', request);
  const done = vi.fn();
  render(
    <TransferModal
      open
      item={{
        ...item,
        categoria_nombre: 'Bebidas analcohólicas',
        precio_venta: 2000,
        comision: 0,
        opciones_venta: [
          {
            tipo: 'botella',
            precio: 2000,
            comision: 0,
            colacion_habilitada: true,
            ml_colacion: 250
          }
        ]
      }}
      onOpenChange={vi.fn()}
      onDone={done}
    />
  );
  const ml = await screen.findByLabelText('Ml de la colación');
  expect(ml).toHaveValue('250');
  fireEvent.change(ml, { target: { value: '300' } });
  fireEvent.change(screen.getByLabelText('Unidades a transferir al bar'), {
    target: { value: '1' }
  });
  fireEvent.click(screen.getByRole('button', { name: 'Transferir' }));
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(postBody(request).opciones_venta[0]).toMatchObject({
    tipo: 'botella',
    colacion_habilitada: true,
    ml_colacion: 300
  });
});

it('permite habilitar una bebida analcohólica para corto anfitriona', async () => {
  const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
  vi.stubGlobal('fetch', request);
  const done = vi.fn();
  render(
    <TransferModal
      open
      item={{
        ...item,
        categoria_nombre: 'Bebidas analcohólicas',
        opciones_venta: [
          {
            tipo: 'botella',
            precio: 2000,
            comision: 0,
            corto_anfitriona_habilitado: false
          }
        ]
      }}
      onOpenChange={vi.fn()}
      onDone={done}
    />
  );
  const checkbox = screen.getByLabelText('Habilitar bebida para corto anfitriona');
  const colacion = screen.getByLabelText('Habilitar bebida para colación');
  const usageGroup = screen.getByRole('region', { name: 'Usos adicionales de la bebida' });
  const sale = screen.getByLabelText('Poner la bebida a la venta');
  const cover = screen.getByLabelText('Habilitar bebida para cover de clientes');
  expect(usageGroup).toContainElement(checkbox);
  expect(usageGroup).toContainElement(colacion);
  expect(usageGroup).toContainElement(sale);
  expect(usageGroup).toContainElement(cover);
  expect(checkbox).not.toBeChecked();
  expect(colacion).not.toBeChecked();
  expect(sale).toBeChecked();
  expect(cover).not.toBeChecked();
  fireEvent.click(colacion);
  expect(colacion).toBeChecked();
  expect(checkbox).not.toBeChecked();
  fireEvent.click(checkbox);
  expect(colacion).toBeChecked();
  fireEvent.click(sale);
  expect(sale).not.toBeChecked();
  expect(cover).not.toBeChecked();
  fireEvent.click(cover);
  expect(cover).toBeChecked();
  fireEvent.change(screen.getByLabelText('Unidades a transferir al bar'), {
    target: { value: '1' }
  });
  fireEvent.click(screen.getByRole('button', { name: 'Transferir' }));
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(postBody(request).opciones_venta[0]).toMatchObject({
    tipo: 'botella',
    corto_anfitriona_habilitado: true
  });
});

it('oculta la configuración de venta para bebida analcohólica deshabilitada', async () => {
  const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
  vi.stubGlobal('fetch', request);
  const done = vi.fn();
  render(
    <TransferModal
      open
      item={{
        ...item,
        categoria_nombre: 'Bebidas analcohólicas',
        opciones_venta: [
          {
            tipo: 'botella',
            precio: 2900,
            comision: 500,
            precio_sin_anfitriona: 2400,
            vender_con_anfitriona: true,
            acompanamiento: { tipo: 'soda', unidades: 2 },
            en_venta: false,
            cover_habilitado: true
          }
        ]
      }}
      onOpenChange={vi.fn()}
      onDone={done}
    />
  );

  expect(await screen.findByLabelText('Poner la bebida a la venta')).not.toBeChecked();
  const usageGroup = screen.getByRole('region', { name: 'Usos adicionales de la bebida' });
  expect(screen.queryByText('Configuración de venta')).not.toBeInTheDocument();
  expect(usageGroup).toHaveTextContent('Venta');
  expect(usageGroup).not.toHaveTextContent('Venta por botella');
  expect(screen.queryByText('Precio de botella')).not.toBeInTheDocument();
  expect(
    screen.queryByText('Esta bebida está desactivada para la venta por botella.')
  ).not.toBeInTheDocument();

  expect(screen.queryByLabelText('Resumen de configuración')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Unidades a transferir al bar'), {
    target: { value: '1' }
  });
  expect(screen.queryByText('$0 c/u')).not.toBeInTheDocument();
  expect(screen.queryByText('$0', { selector: 'p' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Transferir' }));
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(postBody(request).opciones_venta[0]).toMatchObject({
    precio: 0,
    comision: 0,
    precio_sin_anfitriona: 0,
    vender_con_anfitriona: false,
    acompanamiento: { unidades: 0 },
    en_venta: false
  });
});

it('oculta el valor del pie al desactivar la venta tras editar precios', async () => {
  const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
  vi.stubGlobal('fetch', request);
  const done = vi.fn();
  render(
    <TransferModal
      open
      item={{
        ...item,
        categoria_nombre: 'Bebidas analcohólicas',
        opciones_venta: [{ tipo: 'botella', precio: 2000, comision: 0 }]
      }}
      onOpenChange={vi.fn()}
      onDone={done}
    />
  );

  await screen.findByRole('button', { name: 'Modificar precios' });
  fireEvent.click(screen.getByRole('button', { name: 'Modificar precios' }));
  const venta = screen.getByLabelText('Poner la bebida a la venta');
  expect(venta).toBeChecked();
  fireEvent.click(venta);
  expect(venta).not.toBeChecked();
  fireEvent.change(screen.getByLabelText('Unidades a transferir al bar'), {
    target: { value: '4' }
  });

  expect(screen.queryByText('$2.000 c/u')).not.toBeInTheDocument();
  expect(screen.queryByText('$8.000')).not.toBeInTheDocument();
  expect(screen.getByText('Quedarán 1 en bodega · 6 en el bar')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Transferir' }));
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(postBody(request).opciones_venta[0]).toMatchObject({
    tipo: 'botella',
    precio: 0,
    comision: 0,
    en_venta: false
  });
});

it('simplifica los títulos de venta para bebidas analcohólicas', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) })
  );
  render(
    <TransferModal
      open
      item={{
        ...item,
        categoria_nombre: 'Bebidas analcohólicas',
        opciones_venta: [
          {
            tipo: 'botella',
            precio: 12000,
            comision: 0,
            vender_con_anfitriona: false,
            en_venta: true
          }
        ]
      }}
      onOpenChange={vi.fn()}
      onDone={vi.fn()}
    />
  );

  expect(await screen.findByText('Precio de botella')).toBeInTheDocument();
  expect(screen.queryByText('Configuración de venta')).not.toBeInTheDocument();
  expect(screen.queryByText('Configuración guardada')).not.toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Precio' })).not.toBeInTheDocument();
  expect(screen.queryByText('Venta por botella')).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Modificar precios' }));
  expect(screen.getByLabelText('Precio de botella')).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Precio' })).not.toBeInTheDocument();
  expect(screen.queryByText('Venta por botella')).not.toBeInTheDocument();
});

it('conserva los usos habilitados al volver a activar la venta por botella', async () => {
  const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
  vi.stubGlobal('fetch', request);
  const done = vi.fn();
  render(
    <TransferModal
      open
      item={{
        ...item,
        categoria_nombre: 'Bebidas analcohólicas',
        precio_venta: 20000,
        opciones_venta: [
          {
            tipo: 'botella',
            precio: 20000,
            comision: 5000,
            en_venta: false,
            cover_habilitado: true,
            colacion_habilitada: true,
            corto_anfitriona_habilitado: false
          }
        ]
      }}
      onOpenChange={vi.fn()}
      onDone={done}
    />
  );

  const sale = await screen.findByLabelText('Poner la bebida a la venta');
  const cover = screen.getByLabelText('Habilitar bebida para cover de clientes');
  const colacion = screen.getByLabelText('Habilitar bebida para colación');
  const hostess = screen.getByLabelText('Habilitar bebida para corto anfitriona');
  expect(sale).not.toBeChecked();
  expect(cover).toBeChecked();
  expect(colacion).toBeChecked();
  expect(hostess).not.toBeChecked();

  fireEvent.click(sale);
  expect(sale).toBeChecked();
  expect(cover).toBeChecked();
  expect(colacion).toBeChecked();
  expect(hostess).not.toBeChecked();

  fireEvent.change(screen.getByLabelText('Unidades a transferir al bar'), {
    target: { value: '1' }
  });
  fireEvent.click(screen.getByRole('button', { name: 'Transferir' }));
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(postBody(request).opciones_venta[0]).toMatchObject({
    en_venta: true,
    cover_habilitado: true,
    colacion_habilitada: true,
    corto_anfitriona_habilitado: false
  });
});

it('guarda y reutiliza unidades de bebida por botella', async () => {
  const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
  vi.stubGlobal('fetch', request);
  const done = vi.fn();
  const view = render(<TransferModal open item={item} onOpenChange={vi.fn()} onDone={done} />);
  fireEvent.click(screen.getByRole('button', { name: 'Modificar precios' }));

  fireEvent.click(screen.getByLabelText('Incluir bebidas o acompañamiento'));
  fireEvent.change(screen.getByLabelText('Cantidad por botella'), {
    target: { value: '3' }
  });
  fireEvent.change(screen.getByLabelText('Unidades a transferir al bar'), {
    target: { value: '1' }
  });
  fireEvent.click(screen.getByRole('button', { name: 'Transferir' }));
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  const options = postBody(request).opciones_venta;
  expect(options[0].acompanamiento).toEqual({ unidades: 3 });
  view.unmount();
  request.mockClear();
  done.mockClear();
  render(
    <TransferModal
      open
      item={{ ...item, opciones_venta: options }}
      onOpenChange={vi.fn()}
      onDone={done}
    />
  );
  expect(screen.getByText('Incluye 3 unidades de bebida por botella')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Unidades a transferir al bar'), {
    target: { value: '2' }
  });
  fireEvent.click(screen.getByRole('button', { name: 'Transferir' }));
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(postBody(request).opciones_venta).toEqual(options);
});

it.each([
  [0, true],
  [1000, true],
  [0, false],
  [1000, false]
] as const)(
  'oculta el limite sin comision de botella y aplica el defecto para corto: %s, botella %s',
  async (commission, bottle) => {
    const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
    vi.stubGlobal('fetch', request);
    const done = vi.fn();
    render(
      <TransferModal
        open
        item={{
          ...item,
          max_anfitrionas: 0,
          opciones_venta: [
            ...(bottle ? [{ tipo: 'botella' as const, precio: 20000, comision: 0 }] : []),
            {
              tipo: 'shot',
              precio: 3000,
              comision: 0,
              precios_anfitriona: [{ precio: 6000, comision: commission }]
            }
          ]
        }}
        onOpenChange={vi.fn()}
        onDone={done}
      />
    );
    expect(screen.queryByLabelText(/ximo de anfitrionas/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Unidades a transferir al bar'), {
      target: { value: '1' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Transferir' }));
    await waitFor(() => expect(done).toHaveBeenCalledOnce());
    const update = request.mock.calls.find(
      (args: any[]) => args[0] === '/api/products/prod-1' && args[1]?.method === 'PUT'
    );
    if (commission > 0) expect(JSON.parse(update![1].body)).toEqual({ max_anfitrionas: 1 });
    else expect(update).toBeUndefined();
  }
);

it('ignora el limite anterior al quitar la comision de botella', async () => {
  const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
  vi.stubGlobal('fetch', request);
  const done = vi.fn();
  render(
    <TransferModal open item={{ ...item, comision: 5000 }} onOpenChange={vi.fn()} onDone={done} />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Modificar precios' }));
  fireEvent.change(screen.getByLabelText(/ximo de anfitrionas/), { target: { value: '0' } });
  fireEvent.change(screen.getByLabelText('Comisión'), { target: { value: '' } });
  expect(screen.queryByLabelText(/ximo de anfitrionas/)).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Unidades a transferir al bar'), {
    target: { value: '1' }
  });
  fireEvent.click(screen.getByRole('button', { name: 'Transferir' }));
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(postBody(request).opciones_venta).toEqual([
    {
      tipo: 'botella',
      precio: 20000,
      comision: 0,
      colacion_habilitada: false,
      cover_habilitado: false,
      acompanamiento: { unidades: 0 },
      vender_con_anfitriona: true
    }
  ]);
  expect(request.mock.calls.some((args: any[]) => args[1]?.method === 'PUT')).toBe(false);
});

it('ajusta las unidades con el stepper y el atajo "Usar todo"', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) })
  );
  render(
    <TransferModal open item={{ ...item, stock: 4 }} onOpenChange={vi.fn()} onDone={vi.fn()} />
  );
  const cantidad = screen.getByLabelText('Unidades a transferir al bar');
  expect(cantidad).toHaveValue('');
  expect(screen.getByRole('button', { name: 'Restar una unidad' })).toBeDisabled();

  fireEvent.click(screen.getByRole('button', { name: 'Sumar una unidad' }));
  expect(cantidad).toHaveValue('1');
  expect(screen.getByRole('button', { name: 'Restar una unidad' })).toBeDisabled();

  for (let i = 0; i < 4; i += 1) {
    fireEvent.click(screen.getByRole('button', { name: 'Sumar una unidad' }));
  }
  expect(cantidad).toHaveValue('4');
  expect(screen.getByRole('button', { name: 'Sumar una unidad' })).toBeDisabled();

  fireEvent.click(screen.getByRole('button', { name: 'Restar una unidad' }));
  expect(cantidad).toHaveValue('3');

  fireEvent.click(screen.getByRole('button', { name: 'Usar todo' }));
  expect(cantidad).toHaveValue('4');
});

it('resume en el pie las unidades y el valor a transferir', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) })
  );
  render(<TransferModal open item={item} onOpenChange={vi.fn()} onDone={vi.fn()} />);
  await screen.findByText('Configuración guardada');

  expect(screen.getByText('Sin unidades seleccionadas')).toBeInTheDocument();
  expect(screen.getByText('Quedarán 5 en bodega · 2 en el bar')).toBeInTheDocument();
  expect(screen.queryByText('$40.000')).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Sumar una unidad' }));
  fireEvent.click(screen.getByRole('button', { name: 'Sumar una unidad' }));
  expect(screen.getByText('2 unidades')).toBeInTheDocument();
  expect(screen.getByText('$20.000 c/u')).toBeInTheDocument();
  expect(screen.getByText('$40.000')).toBeInTheDocument();
  expect(screen.getByText('Quedarán 3 en bodega · 4 en el bar')).toBeInTheDocument();
});

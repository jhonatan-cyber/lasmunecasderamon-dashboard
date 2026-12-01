'use client';
import React from 'react';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  Harness,
  distributeMixer,
  presentacionesDePrueba,
  product,
  renderExpanded,
  selectMixer
} from './sale-product-modal-harness';

vi.mock('next/image', () => ({
  default: ({ src, alt, onError }: React.ImgHTMLAttributes<HTMLImageElement>) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} onError={onError} />
  )
}));
vi.mock('@/hooks/shared/useConfigValue', () => ({ useConfigValue: () => 50 }));
vi.mock('@/components/orders', () => ({
  HostessMultiSelect: () => null,
  getActiveHostesses: () => [],
  getChampagneHostessLimit: () => 1,
  hasCommission: () => false,
  isChampagneProduct: () => false,
  getExplicitMaxAnfitrionas: () => null
}));
vi.mock('@/components/shared/selects', () => ({ IndividualHostessSelect: () => null }));

beforeEach(() => vi.stubGlobal('fetch', vi.fn().mockResolvedValue(presentacionesDePrueba)));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/**
 * Formato de venta de `SaleProductModal`: qué viaja en el payload al agregar al
 * carrito. Las vistas (tabla/tarjetas, buscador de bebida) viven en
 * `SaleProductModal-vistas.test.tsx`; ambos archivos comparten
 * `./sale-product-modal-harness` y existen separados para no superar el
 * presupuesto de 30 s por archivo (ver `DurationBudgetReporter`).
 */
it('duplica el acompañamiento requerido al seleccionar dos botellas', async () => {
  await renderExpanded(
    <Harness
      productos={[
        {
          ...product,
          opciones_venta: [
            {
              tipo: 'botella',
              precio: 50000,
              comision: 5000,
              acompanamiento: { unidades: 4 }
            }
          ]
        }
      ]}
      onAdd={vi.fn()}
    />
  );

  fireEvent.click(
    screen.getByRole('button', { name: /^Botella(?! sin anfitriona).*aumentar cantidad/ })
  );
  fireEvent.click(
    screen.getByRole('button', { name: /^Botella(?! sin anfitriona).*aumentar cantidad/ })
  );

  expect(screen.getByText('Reparte 8 unidades para 2 botellas · asignado 0/8')).toBeInTheDocument();
});

it('vende botella sin anfitriona al precio adicional con las bebidas configuradas', async () => {
  const add = vi.fn();
  await renderExpanded(
    <Harness
      productos={[
        {
          ...product,
          opciones_venta: [
            {
              tipo: 'botella',
              precio: 50000,
              comision: 5000,
              precio_sin_anfitriona: 35000,
              acompanamiento: { unidades: 3 }
            }
          ]
        }
      ]}
      onAdd={add}
    />
  );
  fireEvent.click(
    screen.getByRole('button', { name: /Botella sin anfitriona.*aumentar cantidad/ })
  );
  fireEvent.click(
    screen.getByRole('button', { name: /Botella sin anfitriona.*aumentar cantidad/ })
  );
  expect(screen.getByText('Reparte 6 unidades para 2 botellas · asignado 0/6')).toBeInTheDocument();
  await distributeMixer();
  expect(
    screen.getByText('Reparto completo · 6 unidades para 2 botellas (3 por botella)')
  ).toBeInTheDocument();
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Agregar producto' }));
  });
  expect(add).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      tipo_venta: 'botella',
      botella_anfitriona: false,
      cantidad: 2,
      precio: 35000,
      comision: 0,
      selectedHostesses: [],
      acompanamiento_botella: expect.arrayContaining([
        expect.objectContaining({ presentacion_id: 'sprite', unidades: 3 })
      ]),
      acompanamiento_corto: undefined
    })
  );
});

it.each(['botella', 'botella_sin_anfitriona'])(
  'con bebida cero oculta selector y no agrega bebida: %s',
  async format => {
    const add = vi.fn();
    await renderExpanded(
      <Harness
        productos={[
          {
            ...product,
            unidades_acompanamiento: 9,
            opciones_venta: [
              {
                tipo: 'botella',
                precio: 50000,
                comision: 5000,
                precio_sin_anfitriona: 35000,
                acompanamiento: { unidades: 0 }
              }
            ]
          }
        ]}
        onAdd={add}
      />
    );
    fireEvent.click(
      screen.getByRole('button', {
        name:
          format === 'botella'
            ? /^Botella(?! sin anfitriona).*aumentar cantidad/
            : /Botella sin anfitriona.*aumentar cantidad/
      })
    );
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Agregar producto' }));
    });
    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({
        tipo_venta: 'botella',
        acompanamiento_botella: undefined,
        unidades_acompanamiento: 0,
        cantidad: 1
      })
    );
  }
);

it('requiere cantidad y permite agregar una botella con comisión sin anfitrionas', async () => {
  const add = vi.fn();
  await renderExpanded(
    <Harness
      productos={[
        {
          ...product,
          comision: 2000,
          opciones_venta: [{ tipo: 'botella', precio: 4000, comision: 2000 }]
        }
      ]}
      onAdd={add}
    />
  );
  const button = screen.getByRole('button', { name: 'Agregar producto' });
  expect(button).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Botella: aumentar cantidad' }));
  expect(button).toBeEnabled();
  await act(async () => {
    fireEvent.click(button);
  });
  expect(add).toHaveBeenCalledWith(expect.objectContaining({ selectedHostesses: [] }));
});

it('ofrece el shot al precio de anfitriona como formato independiente', async () => {
  const add = vi.fn();
  const conAnfitriona = {
    ...product,
    opciones_venta: [
      { tipo: 'botella', precio: 4000, comision: 0 },
      { tipo: 'shot', precio: 1000, comision: 0, precio_anfitriona: 800 }
    ]
  };
  await renderExpanded(<Harness productos={[conAnfitriona]} onAdd={add} />);

  // Con precio de anfitriona el shot se parte en dos opciones, cada una con su precio.
  expect(screen.getByText('Corto cliente · 50 ml y 1 unidad de bebida')).toBeInTheDocument();
  expect(screen.getByText('Corto anfitriona · 50 ml')).toBeInTheDocument();
  fireEvent.click(
    screen.getByRole('button', { name: 'Corto anfitriona · 50 ml: aumentar cantidad' })
  );
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Agregar producto' }));
  });

  // Sigue siendo un shot por ml, solo cambia el precio que se cobra: la marca viaja
  // al detalle de la venta para poder separarlo en reportes y cierre de caja.
  expect(add).toHaveBeenLastCalledWith(
    expect.objectContaining({ tipo_venta: 'shot', shot_anfitriona: true, precio: 800 })
  );
});

it('mantiene una sola opción de shot cuando no hay precio de anfitriona', async () => {
  await renderExpanded(<Harness productos={[product]} onAdd={vi.fn()} />);
  expect(screen.getByText('Corto · 50 ml y 1 unidad de bebida')).toBeInTheDocument();
  expect(screen.queryByText('Corto anfitriona · 50 ml')).not.toBeInTheDocument();
});

const conComisiones = {
  ...product,
  opciones_venta: [
    { tipo: 'botella', precio: 4000, comision: 1000 },
    { tipo: 'shot', precio: 1000, comision: 0 }
  ]
};

it('solo permite seleccionar anfitrionas en el formato con comisión', async () => {
  await renderExpanded(<Harness productos={[conComisiones]} onAdd={vi.fn()} />);
  expect(screen.getByText('Sin comisión')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Corto · 50 ml: aumentar cantidad' }));
  expect(screen.getByText('Sin comisión')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Botella: aumentar cantidad' }));
  await selectMixer();
  expect(document.querySelector('[data-sale-format="botella"]')).not.toHaveTextContent(
    'Sin comisión'
  );
  expect(screen.getByRole('button', { name: 'Agregar producto' })).toBeEnabled();
});

it('ofrece anfitriona opcional al vender el shot con comisión', async () => {
  const shotConComision = {
    ...product,
    opciones_venta: [
      { tipo: 'botella', precio: 4000, comision: 0 },
      { tipo: 'shot', precio: 1000, comision: 500 }
    ]
  };
  await renderExpanded(<Harness productos={[shotConComision]} onAdd={vi.fn()} />);
  expect(screen.getByRole('button', { name: 'Agregar producto' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Corto · 50 ml: aumentar cantidad' }));
  await selectMixer();
  expect(screen.getByRole('button', { name: 'Agregar producto' })).toBeEnabled();
});

it('muestra las unidades en carrito junto a los contadores independientes de formatos', async () => {
  const conAnfitriona = {
    ...product,
    opciones_venta: [
      { tipo: 'botella', precio: 4000, comision: 0 },
      { tipo: 'shot', precio: 1000, comision: 0, precio_anfitriona: 800 }
    ]
  };
  await renderExpanded(
    <Harness
      productos={[conAnfitriona]}
      onAdd={vi.fn()}
      // En el carrito hay shots servidos a precio de anfitriona.
      productosEnCarrito={[
        { id: 'presentation-1', tipo_venta: 'shot', shot_anfitriona: true, cantidad: 2 }
      ]}
    />
  );

  // La cantidad en carrito es un total del producto, independiente del formato.
  expect(screen.getByText('En carrito')).toBeInTheDocument();
  const cartCount = screen.getByText('2');
  expect(cartCount).toHaveClass('rounded-full');
  expect(cartCount.parentElement).toHaveClass('whitespace-nowrap');

  expect(screen.getByText('Corto cliente · 50 ml y 1 unidad de bebida')).toBeInTheDocument();
});

// La bebida elegida viaja en el payload: lo que importa aquí es el campo de
// acompañamiento resultante, no la vista del selector.
it.each([
  [
    'Botella · 3 bebidas',
    'acompanamiento_botella',
    { unidades: 3 },
    'Reparto completo · 6 unidades para 2 botellas (3 por botella)',
    1
  ],
  ['Corto cliente · 50 ml', 'acompanamiento_corto', { unidades: 1 }, 'Consumo: 1 unidades', 2],
  ['Corto anfitriona · 50 ml', 'acompanamiento_corto', { ml_por_corto: 150 }, 'Consumo: 150 ml', 2]
])(
  'elige la bebida de %s dentro del modal antes de agregar',
  async (label, field, consumption, expectedText, expectedCount) => {
    const add = vi.fn();
    await renderExpanded(
      <Harness
        productos={[
          {
            ...product,
            opciones_venta: [
              { tipo: 'botella', precio: 4000, comision: 0, acompanamiento: { unidades: 3 } },
              {
                tipo: 'shot',
                precio: 1000,
                comision: 0,
                precio_anfitriona: 800,
                ml_acompanamiento_anfitriona: 150
              }
            ]
          }
        ]}
        onAdd={add}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: `${label}: aumentar cantidad` }));
    fireEvent.click(screen.getByRole('button', { name: `${label}: aumentar cantidad` }));
    expect(screen.getByRole('button', { name: 'Agregar producto' })).toBeDisabled();
    if (String(field) === 'acompanamiento_botella') await distributeMixer();
    else await selectMixer();
    expect(screen.getAllByText(String(expectedText))).toHaveLength(Number(expectedCount));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Agregar producto' }));
    });
    const saborEsperado = { presentacion_id: 'sprite', ...(consumption as object) };
    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({
        cantidad: label.startsWith('Botella') ? 2 : 1,
        [String(field)]:
          String(field) === 'acompanamiento_botella'
            ? expect.arrayContaining([expect.objectContaining(saborEsperado)])
            : expect.objectContaining(saborEsperado)
      })
    );
  }
);

it('lista acompañamientos habilitados para corto anfitriona, aunque no estén habilitados para colación', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        data: [
          {
            id: 'disabled-mixer',
            producto_nombre: 'Bebida deshabilitada',
            nombre: '350 ml',
            stock_bar: 20,
            opciones_venta: [
              {
                tipo: 'botella',
                precio: 2000,
                comision: 0,
                cover_habilitado: false,
                corto_anfitriona_habilitado: false,
                colacion_habilitada: true
              }
            ]
          },
          {
            id: 'enabled-mixer',
            producto_nombre: 'Bebida habilitada',
            nombre: '350 ml',
            stock_bar: 20,
            opciones_venta: [
              {
                tipo: 'botella',
                precio: 2000,
                comision: 0,
                cover_habilitado: true,
                corto_anfitriona_habilitado: true,
                colacion_habilitada: false
              }
            ]
          }
        ]
      })
    })
  );
  await renderExpanded(
    <Harness
      productos={[
        {
          ...product,
          opciones_venta: [
            {
              tipo: 'shot',
              precio: 1000,
              comision: 0,
              precio_anfitriona: 800,
              ml_acompanamiento_anfitriona: 150
            }
          ]
        }
      ]}
      onAdd={vi.fn()}
    />
  );

  fireEvent.click(
    screen.getByRole('button', { name: 'Corto anfitriona · 50 ml: aumentar cantidad' })
  );
  const mixer = await screen.findByRole('combobox', {
    name: /Corto anfitriona/
  });
  await waitFor(() => expect(mixer).toBeEnabled());
  fireEvent.click(mixer);

  expect(await screen.findByRole('option', { name: /Bebida habilitada/ })).toBeInTheDocument();
  expect(screen.queryByRole('option', { name: /Bebida deshabilitada/ })).not.toBeInTheDocument();
});

it('para cortos cliente ofrece bebidas a la venta o habilitadas para cover', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        data: [
          {
            id: 'on-sale',
            producto_nombre: 'A la venta',
            nombre: '350 ml',
            stock_bar: 20,
            opciones_venta: [{ tipo: 'botella', en_venta: true, cover_habilitado: false }]
          },
          {
            id: 'cover-enabled',
            producto_nombre: 'Con cover',
            nombre: '350 ml',
            stock_bar: 20,
            producto_estado: 1,
            opciones_venta: [{ tipo: 'botella', en_venta: false, cover_habilitado: true }]
          },
          {
            id: 'not-eligible',
            producto_nombre: 'No elegible',
            nombre: '350 ml',
            stock_bar: 20,
            opciones_venta: [{ tipo: 'botella', en_venta: false, cover_habilitado: false }]
          }
        ]
      })
    })
  );
  await renderExpanded(
    <Harness
      productos={[
        {
          ...product,
          opciones_venta: [{ tipo: 'shot', precio: 1000, comision: 0 }]
        }
      ]}
      onAdd={vi.fn()}
    />
  );

  fireEvent.click(screen.getByRole('button', { name: /Corto.*aumentar cantidad/ }));
  const mixer = await screen.findByRole('combobox', { name: /Corto/ });
  await waitFor(() => expect(mixer).toBeEnabled());
  fireEvent.click(mixer);

  expect(await screen.findByRole('option', { name: /A la venta/ })).toBeInTheDocument();
  expect(await screen.findByRole('option', { name: /Con cover/ })).toBeInTheDocument();
  expect(screen.queryByRole('option', { name: /No elegible/ })).not.toBeInTheDocument();
});

it.each([
  ['botella', /^Botella(?! sin anfitriona).*aumentar cantidad/],
  ['botella_sin_anfitriona', /Botella sin anfitriona.*aumentar cantidad/]
])('filtra acompañamientos de %s por venta o cover', async (_format, buttonName) => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        data: [
          {
            id: 'on-sale',
            producto_nombre: 'A la venta',
            nombre: '350 ml',
            stock_bar: 20,
            opciones_venta: [{ tipo: 'botella', en_venta: true, cover_habilitado: false }]
          },
          {
            id: 'cover-enabled',
            producto_nombre: 'Con cover',
            nombre: '350 ml',
            stock_bar: 20,
            opciones_venta: [{ tipo: 'botella', en_venta: false, cover_habilitado: true }]
          },
          {
            id: 'not-eligible',
            producto_nombre: 'No elegible',
            nombre: '350 ml',
            stock_bar: 20,
            opciones_venta: [{ tipo: 'botella', en_venta: false, cover_habilitado: false }]
          }
        ]
      })
    })
  );
  await renderExpanded(
    <Harness
      productos={[
        {
          ...product,
          opciones_venta: [
            {
              tipo: 'botella',
              precio: 50000,
              comision: 5000,
              precio_sin_anfitriona: 35000,
              acompanamiento: { unidades: 1 }
            }
          ]
        }
      ]}
      onAdd={vi.fn()}
    />
  );

  fireEvent.click(screen.getByRole('button', { name: buttonName }));
  const mixer = await screen.findByRole('combobox', { name: /Agregar sabor/ });
  await waitFor(() => expect(mixer).toBeEnabled());
  fireEvent.click(mixer);

  expect(await screen.findByRole('option', { name: /A la venta/ })).toBeInTheDocument();
  expect(await screen.findByRole('option', { name: /Con cover/ })).toBeInTheDocument();
  expect(screen.queryByRole('option', { name: /No elegible/ })).not.toBeInTheDocument();
});

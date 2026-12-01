'use client';
import React from 'react';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  expandAll,
  Harness,
  presentacionesDePrueba,
  product,
  renderProductModal,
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
 * Vistas de `SaleProductModal`: tabla/tarjetas, plegado de detalles y búsqueda
 * de la bebida de acompañamiento. Los formatos de venta y su payload viven en
 * `SaleProductModal.test.tsx`; ambos archivos comparten
 * `./sale-product-modal-harness` y existen separados para no superar el
 * presupuesto de 30 s por archivo (ver `DurationBudgetReporter`).
 */
describe('vistas de productos en nueva venta', () => {
  it.each(['tabla', 'tarjetas'] as const)(
    'despliega el producto al hacer clic en cualquier zona de la vista de %s',
    async vista => {
      await renderProductModal(<Harness productos={[product]} onAdd={vi.fn()} />);

      if (vista === 'tarjetas') {
        fireEvent.click(screen.getByRole('radio', { name: 'Ver como tarjetas' }));
      }

      const productName = screen.getByText(product.nombre);
      const productContainer =
        vista === 'tabla' ? screen.getByRole('row') : productName.closest('.overflow-hidden');

      expect(
        screen.getByRole('button', { name: `Mostrar detalles de ${product.nombre}` })
      ).toHaveAttribute('aria-expanded', 'false');
      fireEvent.click(productContainer!);

      expect(
        screen.getByRole('button', { name: `Ocultar detalles de ${product.nombre}` })
      ).toHaveAttribute('aria-expanded', 'true');
    }
  );

  it('mantiene la tabla habitual y permite quitar sus tarjetas en el modo plano', async () => {
    const defaultView = await renderProductModal(<Harness productos={[product]} onAdd={vi.fn()} />);
    const defaultTable = screen.getByRole('table', { name: 'Productos en bar' });
    const defaultRow = screen.getByRole('row');
    expect(defaultTable).toHaveClass('rounded-2xl', 'border', 'overflow-hidden');
    expect(defaultRow).toHaveClass('rounded-2xl', 'border', 'bg-card');
    defaultView.unmount();

    await renderProductModal(
      <Harness productos={[product]} onAdd={vi.fn()} productCardVariant='plain' />
    );
    const plainTable = screen.getByRole('table', { name: 'Productos en bar' });
    const plainRow = screen.getByRole('row');
    expect(plainTable).not.toHaveClass('rounded-2xl', 'border', 'shadow-sm');
    expect(plainRow).not.toHaveClass('rounded-2xl', 'border', 'bg-card');
  });

  it('mantiene la tarjeta habitual y permite ocultarla en el modo plano', async () => {
    const defaultView = await renderProductModal(<Harness productos={[product]} onAdd={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Ver como tarjetas' }));
    const defaultContainer = screen.getByText(product.nombre).closest('.overflow-hidden')!;
    expect(defaultContainer).toHaveClass('rounded-2xl', 'border', 'bg-card', 'shadow-xs');
    defaultView.unmount();

    await renderProductModal(
      <Harness productos={[product]} onAdd={vi.fn()} productCardVariant='plain' />
    );
    fireEvent.click(screen.getByRole('radio', { name: 'Ver como tarjetas' }));
    const plainContainer = screen.getByText(product.nombre).closest('.overflow-hidden')!;
    expect(plainContainer).not.toHaveClass('rounded-2xl', 'border', 'bg-card', 'shadow-xs');
  });

  it('cancelar limpia cantidades y bebidas sin agregar al carrito', async () => {
    const add = vi.fn();
    const close = vi.fn();
    await renderExpanded(<Harness productos={[product]} onAdd={add} onClose={close} />);
    fireEvent.click(screen.getByRole('button', { name: 'Corto · 50 ml: aumentar cantidad' }));
    await selectMixer();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(close).toHaveBeenCalledTimes(1);
    expect(add).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Agregar producto' })).toBeDisabled();
    expandAll();
    fireEvent.click(screen.getByRole('button', { name: 'Corto · 50 ml: aumentar cantidad' }));
    expect(screen.getByRole('combobox')).not.toHaveTextContent('Sprite');
    expect(screen.getByRole('button', { name: 'Agregar producto' })).toBeDisabled();
  });

  it('pliega la información, conserva la selección y muestra el importe encima de agregar', async () => {
    const add = vi.fn();
    await renderExpanded(
      <Harness
        productos={[
          {
            ...product,
            categoria: 'Licores',
            producto_nombre: 'Whisky',
            presentacion_nombre: '750 ml',
            modalCantidades: { shot: 2 }
          }
        ]}
        onAdd={add}
      />
    );
    await selectMixer();
    const amount = screen.getByText('$2.000');
    const button = screen.getByRole('button', { name: 'Agregar producto' });
    expect(amount.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const collapseButton = screen.getByRole('button', {
      name: `Ocultar detalles de ${product.nombre}`
    });
    fireEvent.pointerMove(collapseButton, { pointerType: 'mouse' });
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Ocultar detalles');
    fireEvent.click(collapseButton);
    expect(screen.getByText('Licores')).toBeInTheDocument();
    expect(screen.getByText('Whisky')).toBeInTheDocument();
    expect(screen.getByText('750 ml')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Agregar producto' })).toBeEnabled();
    fireEvent.click(screen.getByRole('radio', { name: 'Ver como tarjetas' }));
    fireEvent.click(screen.getByRole('button', { name: `Mostrar detalles de ${product.nombre}` }));
    screen
      .getAllByRole('combobox')
      .forEach(selector => expect(selector).toHaveTextContent('Sprite'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Agregar producto' }));
    });
    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({
        cantidad: 1,
        acompanamiento_corto: expect.objectContaining({ presentacion_id: 'sprite' })
      })
    );
  });
  it('oculta los detalles de cada producto al abrir el modal', async () => {
    await renderProductModal(
      <Harness
        productos={[
          {
            ...product,
            categoria: 'Licores',
            producto_nombre: 'Whisky',
            presentacion_nombre: '750 ml'
          }
        ]}
        onAdd={vi.fn()}
      />
    );
    const toggle = screen.getByRole('button', { name: `Mostrar detalles de ${product.nombre}` });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Formato y cantidad')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Botella: aumentar cantidad' })
    ).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(screen.getByText('Formato y cantidad')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Botella: aumentar cantidad' })).toBeInTheDocument();
  });

  it('busca la bebida en el selector shadcn junto al producto', async () => {
    const add = vi.fn();
    await renderExpanded(
      <Harness productos={[{ ...product, modalCantidades: { shot: 1 } }]} onAdd={add} />
    );
    await waitFor(() => expect(screen.getByRole('combobox')).toBeEnabled());
    fireEvent.click(screen.getByRole('combobox'));
    const search = await screen.findByPlaceholderText('Buscar bebida o presentación…');
    expect(
      screen.queryByRole('option', { name: /Sin stock|Stock negativo/ })
    ).not.toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'sprite' } });
    expect(screen.queryByRole('option', { name: /Coca-Cola/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: /Sprite/ }));
    screen
      .getAllByRole('combobox')
      .forEach(selector => expect(selector).toHaveTextContent('Sprite'));
    expect(screen.getByRole('combobox')).toHaveTextContent('Stock: 20 unidades');
    expect(screen.getByRole('img', { name: 'Sprite · 350 ml' })).toHaveAttribute(
      'src',
      '/api/images/products/sprite.webp?sin_fondo=1&recorte=2'
    );
    expect(screen.getByText('Formato y cantidad')).toBeInTheDocument();
    expect(screen.getByText('Bebida')).toBeInTheDocument();
    expect(screen.queryByText('Anfitrionas')).not.toBeInTheDocument();
  });
  it('incluye bebidas con stock cero y ml abiertos suficientes para corto anfitriona', async () => {
    await renderExpanded(
      <Harness
        productos={[
          {
            ...product,
            opciones_venta: [
              {
                tipo: 'shot',
                precio: 1000,
                precio_anfitriona: 800,
                comision: 0,
                ml_acompanamiento_anfitriona: 150
              }
            ],
            modalCantidades: { shot_anfitriona: 1 }
          }
        ]}
        onAdd={vi.fn()}
      />
    );
    await waitFor(() => expect(screen.getByRole('combobox')).toBeEnabled());
    fireEvent.click(screen.getByRole('combobox'));
    expect(await screen.findByRole('option', { name: /Sprite/ })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Sin stock/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Stock negativo/ })).not.toBeInTheDocument();
  });
  it('conserva la cantidad del buscador al abrir la selección de bebida', async () => {
    const add = vi.fn();
    await renderExpanded(
      <Harness productos={[{ ...product, modalCantidades: { shot: 2 } }]} onAdd={add} />
    );
    await selectMixer();
    expect(screen.getAllByText('Consumo: 1 unidades')).toHaveLength(2);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Agregar producto' }));
    });
    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({
        cantidad: 1,
        tipo_venta: 'shot',
        acompanamiento_corto: expect.objectContaining({ presentacion_id: 'sprite', unidades: 1 })
      })
    );
  });
  it('conserva cantidades independientes al cambiar de tabla a tarjetas y agrega los formatos elegidos', async () => {
    const add = vi.fn();
    const close = vi.fn();
    await renderExpanded(<Harness productos={[product]} onAdd={add} onClose={close} />);
    expect(screen.getByRole('table')).toBeInTheDocument();
    const photo = screen.getByRole('img', { name: product.nombre });
    expect(photo).toHaveAttribute(
      'src',
      '/api/images/products/producto.webp?sin_fondo=1&recorte=2'
    );
    fireEvent.error(photo);
    expect(photo).toHaveAttribute('src', '/api/images/products/default.png');
    fireEvent.click(screen.getByRole('button', { name: 'Botella: aumentar cantidad' }));
    fireEvent.click(screen.getByRole('button', { name: 'Corto · 50 ml: aumentar cantidad' }));
    await selectMixer();
    fireEvent.click(screen.getByRole('radio', { name: 'Ver como tarjetas' }));
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getAllByText('1')).toHaveLength(2);
    expect(screen.getByRole('img', { name: product.nombre })).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Agregar producto' }));
    });
    expect(add).toHaveBeenCalledTimes(2);
    expect(close).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Agregar producto' })).toBeDisabled();
    expect(screen.getAllByRole('button', { name: 'Agregar producto' })).toHaveLength(1);
    expect(add).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ id: product.id, tipo_venta: 'botella', precio: 4000, cantidad: 1 })
    );
    expect(add).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        id: product.id,
        tipo_venta: 'shot',
        shot_anfitriona: false,
        precio: 1000,
        cantidad: 1
      })
    );
    fireEvent.click(screen.getByRole('radio', { name: 'Ver como tabla' }));
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Agregar producto' })).toBeDisabled();
  });

  it('adapta las columnas al espacio disponible y expande productos con bebida o anfitriona', async () => {
    const simpleBottle = {
      ...product,
      id: 'simple',
      nombre: 'Botella simple',
      opciones_venta: [{ tipo: 'botella', precio: 4000, comision: 0 }]
    };
    await renderExpanded(<Harness productos={[simpleBottle, product]} onAdd={vi.fn()} />);
    const controls = screen.getByTestId('product-search-view-controls');
    expect(controls).toContainElement(
      screen.getByRole('textbox', { name: 'Buscar producto en esta categoría' })
    );
    expect(controls).toContainElement(screen.getByRole('radio', { name: 'Ver como tabla' }));
    const table = screen.getByRole('table', { name: 'Productos en bar' });
    expect(
      table.classList.contains('grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))]')
    ).toBe(true);
    const rows = screen.getAllByRole('row');
    expect(rows[0].classList.contains('col-span-full')).toBe(false);
    expect(rows[1].classList.contains('col-span-full')).toBe(true);

    await act(async () => {
      fireEvent.click(screen.getByRole('radio', { name: 'Ver como tarjetas' }));
    });
    const cardsGrid = Array.from(document.querySelectorAll('[class]')).find(element => {
      const className = element.getAttribute('class') || '';
      return className.includes('grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))]');
    });
    expect(
      cardsGrid?.classList.contains('grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))]')
    ).toBe(true);
    const cards = Array.from(cardsGrid?.children ?? []);
    expect(cards[0].classList.contains('col-span-full')).toBe(false);
    expect(cards[1].classList.contains('col-span-full')).toBe(true);
    expect(screen.getByRole('img', { name: 'Botella simple' })).toBeInTheDocument();
  });

  it('lista presentaciones con stock o con botella abierta vendible por cortos', async () => {
    await renderExpanded(
      <Harness
        productos={[
          { ...product, id: 'con-stock', nombre: 'Con stock', stock_bar: 3 },
          { ...product, id: 'sin-stock', nombre: 'Sin stock', stock_bar: 0 },
          { ...product, id: 'negativo', nombre: 'Stock negativo', stock_bar: -1 },
          { ...product, id: 'abierta', nombre: 'Abierta', stock_bar: 0, ml_abierta: 800 }
        ]}
        onAdd={vi.fn()}
      />
    );

    expect(screen.getByText('Con stock')).toBeInTheDocument();
    expect(screen.getByText('Abierta')).toBeInTheDocument();
    expect(screen.queryByText('Sin stock')).not.toBeInTheDocument();
    expect(screen.queryByText('Stock negativo')).not.toBeInTheDocument();
    expect(screen.getByText('2 presentaciones disponibles en bar')).toBeInTheDocument();
  });

  it('vende una botella abierta solo por cortos', async () => {
    await renderExpanded(
      <Harness
        productos={[
          { ...product, id: 'abierta', nombre: 'Abierta', stock_bar: 0, ml_abierta: 800 }
        ]}
        onAdd={vi.fn()}
      />
    );

    expect(screen.getByText('Sin botellas selladas · solo cortos')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Corto.*aumentar cantidad$/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Botella.*aumentar cantidad$/ })).toBeNull();
  });

  it('muestra todos los productos disponibles sin limitar la lista a cinco', async () => {
    const products = Array.from({ length: 7 }, (_, index) => ({
      ...product,
      id: `simple-${index}`,
      nombre: `Producto simple ${index + 1}`,
      opciones_venta: [{ tipo: 'botella', precio: 4000, comision: 0 }]
    }));

    await renderExpanded(<Harness productos={products} onAdd={vi.fn()} />);

    expect(screen.getAllByRole('row')).toHaveLength(7);
    expect(screen.getByRole('img', { name: 'Producto simple 7' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'pagination' })).not.toBeInTheDocument();
  });

  it('limpia la búsqueda con el botón de icono dentro del campo', async () => {
    await renderExpanded(<Harness productos={[product]} onAdd={vi.fn()} />);
    const search = screen.getByRole('textbox', {
      name: 'Buscar producto en esta categoría'
    });

    fireEvent.change(search, { target: { value: 'cerveza' } });
    const clearButton = screen.getByRole('button', { name: 'Limpiar búsqueda' });

    expect(search).toHaveValue('cerveza');
    expect(clearButton.parentElement).toContainElement(clearButton);
    fireEvent.click(clearButton);
    expect(search).toHaveValue('');
  });
});

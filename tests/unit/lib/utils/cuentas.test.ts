import { describe, expect, it } from 'vitest';
import { groupCuentaDetalles, summarizeCuentaDetalles } from '@/lib/utils/cuentas';

describe('groupCuentaDetalles', () => {
  it('agrupa por producto con precedencia de id, producto_id y nombre alternativo', () => {
    const grouped = groupCuentaDetalles([
      { id_producto: 7, producto_id: 8, producto: 'Vino', cantidad: 1 },
      { producto_id: 8, producto: 'Vino', cantidad: 2 },
      { producto: 'Vino', cantidad: 3 },
      { nombre: 'Sin identificador', cantidad: 4 }
    ]);

    expect(grouped.map(item => item.agrupacionKey)).toEqual(['7', '8', 'Vino', 'detalle-3']);
  });

  it('suma cantidades y montos, conservando anfitrionas sin duplicar identidades iguales', () => {
    const grouped = groupCuentaDetalles([
      {
        id_producto: 'p1',
        cantidad: 2,
        sub_total: 1000,
        comision: 100,
        hostess_id: 'h1',
        hostess_nick: 'Luna'
      },
      {
        id_producto: 'p1',
        cantidad: 3,
        sub_total: 1500,
        comision: 150,
        hostess_id: 'h1',
        hostess_nick: 'Luna'
      },
      {
        id_producto: 'p1',
        cantidad: 1,
        sub_total: 500,
        comision: 50,
        hostess_id: 'h2',
        hostess_nick: 'Sol'
      }
    ]);

    expect(grouped).toEqual([
      {
        id_producto: 'p1',
        cantidad: 6,
        sub_total: 3000,
        comision: 300,
        hostess_id: 'h1,h2',
        hostess_nick: 'Luna, Sol',
        agrupacionKey: 'p1'
      }
    ]);
  });

  it('usa arreglos vacíos y normaliza importes ausentes a cero', () => {
    expect(groupCuentaDetalles()).toEqual([]);
    expect(
      groupCuentaDetalles([
        { producto: 'agua' },
        { producto: 'agua', cantidad: 0, sub_total: 0, comision: 0 }
      ])
    ).toEqual([
      {
        producto: 'agua',
        cantidad: 0,
        sub_total: 0,
        comision: 0,
        agrupacionKey: 'agua'
      }
    ]);
  });
});

describe('summarizeCuentaDetalles', () => {
  it('resume artículos agrupados, productos únicos, subtotal y comisión', () => {
    expect(
      summarizeCuentaDetalles([
        { id_producto: 1, cantidad: 1, sub_total: 1000, comision: 100 },
        { id_producto: 1, cantidad: 2, sub_total: 2000, comision: 200 },
        { producto: 'otro', sub_total: 500 }
      ])
    ).toMatchObject({ uniqueProductCount: 2, totalSubTotal: 3500, totalComision: 300 });
    expect(summarizeCuentaDetalles().groupedDetalles).toEqual([]);
  });
});

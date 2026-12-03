import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useCuentaFormLogic } from '@/hooks/accounts/useCuentaFormLogic';

describe('useCuentaFormLogic', () => {
  it('inicia un formulario vacío y valida cada requisito', () => {
    const { result } = renderHook(useCuentaFormLogic);

    expect(result.current.getFormData()).toEqual({
      codigo: '',
      cliente_id: '',
      habitacion_id: null,
      sub_total: 0,
      total_comision: 0,
      total: 0,
      detalles: []
    });
    expect(result.current.validateForm()).toBe(false);

    act(() => result.current.setCodigo(' CTA-1 '));
    expect(result.current.validateForm()).toBe(false);
    act(() => result.current.setClienteId('client-1'));
    expect(result.current.validateForm()).toBe(false);
  });

  it('rechaza cantidades y precios no positivos, y agrega una línea nueva', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1234);
    const { result } = renderHook(useCuentaFormLogic);
    const detail = {
      producto_id: 'p-1',
      precio: 1000,
      cantidad: 2,
      sub_total: 2000,
      comision: 100
    };

    expect(result.current.addDetalle({ ...detail, cantidad: 0 })).toBe(false);
    expect(result.current.addDetalle({ ...detail, precio: 0 })).toBe(false);
    expect(result.current.detalles).toEqual([]);

    act(() => {
      expect(result.current.addDetalle(detail)).toBe(true);
    });
    expect(result.current.detalles).toEqual([{ ...detail, id: 1234 }]);
  });

  it('combina el mismo producto y calcula subtotal, comisión y total', () => {
    const { result } = renderHook(useCuentaFormLogic);
    const first = {
      producto_id: 1,
      precio: 2500,
      cantidad: 2,
      sub_total: 5000,
      comision: 200
    };

    act(() => {
      result.current.addDetalle(first);
    });
    act(() => {
      result.current.addDetalle({ ...first, cantidad: 3, sub_total: 7500, comision: 100 });
    });

    expect(result.current.detalles).toHaveLength(1);
    expect(result.current.detalles[0]).toMatchObject({ cantidad: 5, sub_total: 12500 });
    expect(result.current.calculateSubTotal()).toBe(12500);
    expect(result.current.calculateTotalComision()).toBe(1000);
    expect(result.current.calculateTotal()).toBe(13500);
    expect(result.current.total).toBe(13500);
  });

  it('actualiza precio o cantidad, mantiene el subtotal cuando no cambian esos campos y elimina por índice', () => {
    const { result } = renderHook(useCuentaFormLogic);
    act(() => {
      result.current.setDetalles([
        {
          id: 'line-1',
          producto_id: 'p-1',
          precio: 1000,
          cantidad: 2,
          sub_total: 2000,
          comision: 0
        },
        { id: 'line-2', producto_id: 'p-2', precio: 500, cantidad: 1, sub_total: 500, comision: 25 }
      ]);
    });

    act(() => result.current.updateDetalle(0, { precio: 1500 }));
    expect(result.current.detalles[0].sub_total).toBe(3000);
    act(() => result.current.updateDetalle(0, { cantidad: 3 }));
    expect(result.current.detalles[0].sub_total).toBe(4500);
    act(() => result.current.updateDetalle(0, { id: 'changed' }));
    expect(result.current.detalles[0]).toMatchObject({ id: 'changed', sub_total: 4500 });

    act(() => result.current.removeDetalle(1));
    expect(result.current.detalles).toHaveLength(1);
    expect(result.current.detalles[0].producto_id).toBe('p-1');
  });

  it('acepta los datos completos, expone totales y serializa habitación opcional', () => {
    const { result } = renderHook(useCuentaFormLogic);
    act(() => {
      result.current.setCodigo('CTA-1');
      result.current.setClienteId('client-1');
      result.current.setHabitacionId('room-1');
      result.current.setDetalles([
        { producto_id: 'p-1', precio: 1000, cantidad: 2, sub_total: 2000, comision: 100 }
      ]);
    });

    expect(result.current.validateForm()).toBe(true);
    expect(result.current.getFormData()).toMatchObject({
      codigo: 'CTA-1',
      cliente_id: 'client-1',
      habitacion_id: 'room-1',
      sub_total: 2000,
      total_comision: 200,
      total: 2200
    });

    act(() => result.current.setHabitacionId(''));
    expect(result.current.getFormData().habitacion_id).toBeNull();
  });

  it('detecta artículos inválidos y reinicia todos los campos', () => {
    const { result } = renderHook(useCuentaFormLogic);
    act(() => {
      result.current.setCodigo('CTA-1');
      result.current.setClienteId('client-1');
      result.current.setLoading(true);
      result.current.setDetalles([
        { producto_id: 'p-1', precio: 0, cantidad: 1, sub_total: 0, comision: 0 }
      ]);
    });

    expect(result.current.validateForm()).toBe(false);
    act(() => result.current.resetForm());

    expect(result.current.codigo).toBe('');
    expect(result.current.clienteId).toBe('');
    expect(result.current.habitacionId).toBe('');
    expect(result.current.detalles).toEqual([]);
    expect(result.current.loading).toBe(false);
    expect(result.current.validateForm()).toBe(false);
  });
});

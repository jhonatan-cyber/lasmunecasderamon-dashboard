import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { usePrivateRoomSummary } from '@/hooks/private-rooms/usePrivateRoomSummary';

type SummaryParams = Parameters<typeof usePrivateRoomSummary>[0];

const defaultFormData: SummaryParams['formData'] = {
  clientes: [],
  usuarios: [],
  habitacion_id: '',
  precio_servicio: 0,
  metodo_pago: 'efectivo',
  iva: 0,
  tiempo: 30
};

type SummaryOverrides = Omit<Partial<SummaryParams>, 'formData'> & {
  formData?: Partial<SummaryParams['formData']>;
};

function renderSummary(overrides: SummaryOverrides = {}) {
  const { formData, ...rest } = overrides;
  const options: SummaryParams = {
    formData: { ...defaultFormData, ...formData },
    clientes: rest.clientes ?? [],
    anfitrionas: rest.anfitrionas ?? [],
    habitaciones: rest.habitaciones ?? [],
    precioHabitacion: rest.precioHabitacion ?? 5000,
    total: rest.total ?? 10000,
    pagosMixtos: rest.pagosMixtos ?? []
  };
  return renderHook(() => usePrivateRoomSummary(options));
}

describe('resumen de sala privada sin selecciones', () => {
  it('usa valores vacíos, limita pagos prepago y calcula la tarjeta', () => {
    const { result } = renderSummary();

    expect(result.current).toMatchObject({
      selectedRoom: undefined,
      selectedClientData: null,
      selectedClientName: '',
      selectedHostessNames: '',
      hasComision: undefined,
      isServicePriceLocked: false,
      maxHostesses: 10,
      maxClients: 4,
      disabledPaymentMethods: ['prepago'],
      precioHabitacionBoleta: 5000
    });
    expect(result.current.desgloseTarjeta).toEqual({ venta: 5000, propina: 5000 });
    expect(result.current.clientesConSaldo).toEqual([]);
  });

  it('encuentra habitación y cliente por ids alternativos, con anfitrionas disponibles', () => {
    const { result } = renderSummary({
      formData: {
        clientes: ['c-1', 'c-2'],
        usuarios: ['h-1', 'h-2', 'missing'],
        habitacion_id: 'room-1'
      },
      habitaciones: [
        {
          id: 'room-1',
          precio: '30000',
          comision_anfitriona: '1200',
          tiempo: '60'
        }
      ],
      clientes: [{ id_cliente: 'c-1', nombre: 'Ana', apellido: 'Paz', saldo: 1000 }],
      anfitrionas: [
        { id_usuario: 'h-1', nick: 'Luna', nombre: 'Luna' },
        { id: 'h-2', nombre: 'María' }
      ],
      precioHabitacion: 9000
    });

    expect(result.current.selectedRoom).toMatchObject({ id: 'room-1' });
    expect(result.current.selectedClientData).toMatchObject({ id_cliente: 'c-1' });
    expect(result.current.selectedClientName).toBe('Ana Paz');
    expect(result.current.selectedHostessNames).toBe('Luna, María');
    expect(result.current.hasComision).toBe(true);
    expect(result.current.isServicePriceLocked).toBe(true);
    expect(result.current.maxHostesses).toBe(2);
    expect(result.current.maxClients).toBe(1);
    expect(result.current.precioHabitacionBoleta).toBe(18000);
    expect(result.current.clientesConSaldo).toEqual([
      { clienteId: 'c-1', nombre: 'Ana Paz', saldo: 1000 }
    ]);
    expect(result.current.disabledPaymentMethods).toEqual([]);
  });

  it('usa múltiplos por cantidad y duración cuando la habitación no cobra comisión', () => {
    const { result } = renderSummary({
      formData: {
        clientes: ['c-1'],
        usuarios: ['h-1', 'h-2'],
        habitacion_id: 'room-2'
      },
      habitaciones: [{ id_habitacion: 'room-2', price: 2500, comision_anfitriona: 0, time: '60' }],
      precioHabitacion: 2500
    });

    expect(result.current.hasComision).toBe(false);
    expect(result.current.isServicePriceLocked).toBe(false);
    expect(result.current.maxHostesses).toBe(10);
    expect(result.current.maxClients).toBe(4);
    expect(result.current.precioHabitacionBoleta).toBe(10000);
  });
});

describe('clientes y comisiones de la sala', () => {
  it('filtra saldos no positivos y aplica nombres alternativos y fallback', () => {
    const { result } = renderSummary({
      formData: { clientes: ['c-1', 'c-2', 'c-3', 'c-4', 'missing'], usuarios: ['h-1', 'missing'] },
      clientes: [
        { id_cliente: 'c-1', nombre: 'Ana', saldo: '100' },
        { id: 'c-2', name: 'Bea', lastName: 'Sol', saldo: 0 },
        { id: 'c-3', saldo: -10 },
        { id: 'c-4', nombre: '', name: '', apellido: '', lastName: '', saldo: 'invalid' }
      ],
      anfitrionas: [{ id: 'h-1', nick: '', nombre: 'Luna' }]
    });

    expect(result.current.selectedClientName).toBe('Ana');
    expect(result.current.selectedHostessNames).toBe('Luna');
    expect(result.current.clientesConSaldo).toEqual([
      { clienteId: 'c-1', nombre: 'Ana', saldo: 100 }
    ]);
    expect(result.current.disabledPaymentMethods).toEqual([]);
  });

  it('usa nombre Cliente cuando el registro existe sin datos de nombre y conserva cupos no negativos', () => {
    const { result } = renderSummary({
      formData: {
        clientes: ['c-1', 'c-2', 'c-3', 'c-4'],
        usuarios: ['h-1', 'h-2', 'h-3'],
        habitacion_id: 'room-3'
      },
      habitaciones: [{ id: 'room-3', precio: 40000, comision_anfitriona: 1 }],
      clientes: [
        { id: 'c-1', nombre: '', name: '', apellido: '', lastName: '', saldo: 50 },
        { id: 'c-2', saldo: 25 }
      ],
      anfitrionas: [{ id_usuario: 'h-1', nombre: '' }]
    });

    expect(result.current.selectedClientName).toBe('Cliente');
    expect(result.current.selectedHostessNames).toBe('');
    expect(result.current.maxHostesses).toBe(0);
    expect(result.current.maxClients).toBe(1);
    expect(result.current.precioHabitacionBoleta).toBe(5000);
    expect(result.current.clientesConSaldo).toEqual([
      { clienteId: 'c-1', nombre: 'Cliente', saldo: 50 },
      { clienteId: 'c-2', nombre: 'Cliente', saldo: 25 }
    ]);
  });

  it('acepta precios alternativos y omite habitación sin tiempo doble', () => {
    const { result } = renderSummary({
      formData: { habitacion_id: 'room-4', usuarios: ['h-1'], clientes: [] },
      habitaciones: [{ id: 'room-4', price: 0, comision_anfitriona: 5, tiempo: 30 }],
      precioHabitacion: 1300
    });

    expect(result.current.isServicePriceLocked).toBe(false);
    expect(result.current.hasComision).toBe(true);
    expect(result.current.precioHabitacionBoleta).toBe(1300);
  });
});

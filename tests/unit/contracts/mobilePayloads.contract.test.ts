import { describe, expect, it } from 'vitest';
import { OrderCreateSchema } from '@/lib/business/schemas/order';
import { ServiceCreateSchema } from '@/lib/business/schemas/service';
import { ServiceRequestCreateSchema } from '@/lib/business/schemas/service-request';

const BAUCHER_FOTO = 'data:image/jpeg;base64,SG9sYQ==';

function crearPedido(metodoPago: 'efectivo' | 'tarjeta' | 'transferencia') {
  return {
    codigo: 'PEDIDO01',
    meseroId: 'u-garzon',
    subtotal: 10000,
    total: 12000,
    totalComision: 0,
    propina: 2000,
    metodoPago,
    ...(metodoPago === 'transferencia' ? { baucher_foto: BAUCHER_FOTO } : {}),
    detalles: [
      {
        productoId: 'prod-1',
        precio: 10000,
        cantidad: 1,
        subtotal: 10000,
        comision: 0,
        generaComision: 0,
        selectedHostesses: []
      }
    ]
  };
}

function crearServicio(
  metodo_pago: 'efectivo' | 'tarjeta' | 'transferencia' | 'prepago' | 'mixto'
) {
  return {
    codigo: 'SERVICIO01',
    fecha_crea: '2026-11-28T12:00:00.000Z',
    cliente_id: null,
    clientes: [],
    habitacion_id: 'hab-1',
    producto_incluido_presentacion_id: null,
    precio_habitacion: 0,
    precio_servicio: 10000,
    iva: 1900,
    sub_total: 10000,
    total: 11900,
    tiempo: 30,
    metodo_pago,
    usuarios: ['host-1'],
    ...(metodo_pago === 'transferencia' ? { baucher_foto: BAUCHER_FOTO } : {})
  };
}

function crearSolicitudServicio(
  metodo_pago: 'efectivo' | 'tarjeta' | 'transferencia' | 'prepago' | 'mixto'
) {
  return {
    codigo: 'SOLICITUD01',
    cliente_id: 123,
    clientes: [123],
    habitacion_id: 7,
    producto_incluido_presentacion_id: null,
    precio_servicio: 20000,
    precio_habitacion: 50000,
    comision_anfitriona: 0,
    usuarios: [7],
    anfitrionas_ids: [7],
    metodo_pago,
    ...(metodo_pago === 'transferencia' ? { baucher_foto: BAUCHER_FOTO } : {}),
    tiempo: 60,
    total: 70000,
    iva: 0,
    num_clientes: 1
  };
}

describe('contrato de pedidos móviles con el dashboard', () => {
  it.each(['efectivo', 'tarjeta', 'transferencia'] as const)(
    'acepta pedidos pagados con %s',
    metodoPago => {
      const payload = crearPedido(metodoPago);
      const parsed = OrderCreateSchema.safeParse(payload);

      expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
    }
  );

  it('rechaza transferencia si falta la foto del baucher', () => {
    const { baucher_foto: _omitido, ...payload } = crearPedido('transferencia');

    expect(OrderCreateSchema.safeParse(payload).success).toBe(false);
  });
});

describe('contrato de servicios móviles con el dashboard', () => {
  it.each(['efectivo', 'tarjeta', 'transferencia', 'prepago', 'mixto'] as const)(
    'acepta servicios pagados con %s',
    metodo_pago => {
      const payload = crearServicio(metodo_pago);
      const parsed = ServiceCreateSchema.safeParse(payload);

      expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
    }
  );

  it('rechaza transferencia si falta la foto del baucher', () => {
    const { baucher_foto: _omitido, ...payload } = crearServicio('transferencia');

    expect(ServiceCreateSchema.safeParse(payload).success).toBe(false);
  });
});

describe('contrato de solicitudes de servicio móviles con el dashboard', () => {
  it.each(['efectivo', 'tarjeta', 'transferencia', 'prepago', 'mixto'] as const)(
    'acepta solicitudes pagadas con %s',
    metodo_pago => {
      const parsed = ServiceRequestCreateSchema.safeParse(crearSolicitudServicio(metodo_pago));

      expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
    }
  );

  it('rechaza solicitudes sin habitación o anfitrionas', () => {
    const {
      habitacion_id: _habitacion,
      usuarios: _usuarios,
      ...payload
    } = crearSolicitudServicio('efectivo');

    expect(ServiceRequestCreateSchema.safeParse(payload).success).toBe(false);
  });

  it('exige y conserva el baucher para una transferencia', () => {
    const payloadCompleto = crearSolicitudServicio('transferencia');
    const parsed = ServiceRequestCreateSchema.safeParse(payloadCompleto);
    const { baucher_foto: _omitido, ...payloadSinBaucher } = payloadCompleto;

    expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
    if (parsed.success) expect(parsed.data.baucher_foto).toBe(BAUCHER_FOTO);
    expect(ServiceRequestCreateSchema.safeParse(payloadSinBaucher).success).toBe(false);
  });
});

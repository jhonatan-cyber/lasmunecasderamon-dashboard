import { describe, expect, it } from 'vitest';
import {
  buildCajaStatsResult,
  efectivoEnCaja
} from '@/modules/reportes/dashboard/infraestructura';

const CAJA = {
  monto_apertura: 20000,
  efectivo: 100000,
  tarjeta: 50000,
  transferencia: 25000,
  devolucion: 0,
  saldo_clientes_descontado: 0
};

describe('magnitudes de caja del dashboard', () => {
  it('el efectivo en caja es la apertura mas el movimiento del turno', () => {
    expect(efectivoEnCaja(CAJA)).toBe(120000);
  });

  it('los saldos prepago pendientes se descuentan del cajon', () => {
    expect(efectivoEnCaja({ ...CAJA, saldo_clientes_descontado: 5000 })).toBe(115000);
  });

  it('los totales por medio de pago no incluyen la apertura', () => {
    const resultado = buildCajaStatsResult({
      cajaId: 'caja-1',
      cajaRow: CAJA,
      cajaStats: {
        total_ventas: 175000,
        cantidad_ventas: 10,
        total_servicios: 0,
        cantidad_servicios: 0,
        total_ventas_efectivo: 100000,
        total_ventas_tarjeta: 50000,
        total_ventas_transferencia: 25000
      },
      retiros: 5000
    });

    expect(resultado.total_efectivo).toBe(100000);
    expect(resultado.total_tarjeta).toBe(50000);
    expect(resultado.total_transferencia).toBe(25000);
    expect(resultado.efectivo_en_caja).toBe(120000);
    expect(resultado.monto_apertura).toBe(20000);
    expect(resultado.monto_retiros).toBe(5000);
    expect(resultado.balance_total).toBe(195000);
  });

  it('acepta tambien el nombre de total_efectivo del resumen de caja', () => {
    const resultado = buildCajaStatsResult({
      cajaId: 'caja-1',
      cajaRow: CAJA,
      cajaStats: {
        total_efectivo: 100000,
        total_tarjeta: 50000,
        total_transferencia: 25000
      }
    });

    expect(resultado.total_efectivo).toBe(100000);
    expect(resultado.total_tarjeta).toBe(50000);
    expect(resultado.total_transferencia).toBe(25000);
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  trx: vi.fn(),
  generateUUID: vi.fn(() => '00000000-0000-4000-8000-000000000001'),
  sendNotificationToAll: vi.fn(),
  prepararLectura: vi.fn(),
  listarArticulos: vi.fn(),
  listarStock: vi.fn(),
  listarTransito: vi.fn(),
  listarMovimientos: vi.fn(),
  crearArticulo: vi.fn(),
  inicializarStockArticulo: vi.fn(),
  buscarArticuloDeMovimiento: vi.fn(),
  bloquearArticulo: vi.fn(),
  obtenerMovimientoParaResolver: vi.fn(),
  resolverMovimiento: vi.fn(),
  obtenerArticuloParaOperar: vi.fn(),
  sumarStock: vi.fn(),
  descontarStock: vi.fn(),
  crearMovimiento: vi.fn()
}));

vi.mock('@/lib/database/db', () => ({
  withTransaction: mocks.transaction,
  generateUUID: mocks.generateUUID
}));
vi.mock('@/lib/api/sseService', () => ({ sendNotificationToAll: mocks.sendNotificationToAll }));
vi.mock('@/modules/inventario/limpieza/repositorio', () => ({
  prepararLectura: mocks.prepararLectura,
  listarArticulos: mocks.listarArticulos,
  listarStock: mocks.listarStock,
  listarTransito: mocks.listarTransito,
  listarMovimientos: mocks.listarMovimientos,
  crearArticulo: mocks.crearArticulo,
  inicializarStockArticulo: mocks.inicializarStockArticulo,
  buscarArticuloDeMovimiento: mocks.buscarArticuloDeMovimiento,
  bloquearArticulo: mocks.bloquearArticulo,
  obtenerMovimientoParaResolver: mocks.obtenerMovimientoParaResolver,
  resolverMovimiento: mocks.resolverMovimiento,
  obtenerArticuloParaOperar: mocks.obtenerArticuloParaOperar,
  sumarStock: mocks.sumarStock,
  descontarStock: mocks.descontarStock,
  crearMovimiento: mocks.crearMovimiento
}));

import { BusinessError, NotFoundError } from '@/lib/errors/errors';
import { listarLimpieza, operarLimpieza } from '@/modules/inventario/limpieza/servicio';
import type { OperacionLimpieza } from '@/lib/business/limpieza';

const almacen = { id: 'user-almacen', role: 'Almacenero' };
const barman = { id: 'user-bar', role: 'Barman' };
const caja = { id: 'user-caja', role: 'Cajero' };
const idArticulo = '00000000-0000-4000-8000-000000000010';
const idCreado = '00000000-0000-4000-8000-000000000001';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.transaction.mockImplementation(async callback => callback(mocks.trx));
  mocks.listarArticulos.mockResolvedValue([]);
  mocks.listarStock.mockResolvedValue([]);
  mocks.listarTransito.mockResolvedValue([]);
  mocks.listarMovimientos.mockResolvedValue([]);
  mocks.crearArticulo.mockResolvedValue([{ id: idArticulo }]);
  mocks.buscarArticuloDeMovimiento.mockResolvedValue([{ articulo_id: idArticulo }]);
  mocks.obtenerMovimientoParaResolver.mockResolvedValue([
    {
      tipo: 'traspaso',
      estado: 'pendiente',
      articulo_id: idArticulo,
      origen: 'almacen',
      destino: 'bar',
      cantidad: '2'
    }
  ]);
  mocks.obtenerArticuloParaOperar.mockResolvedValue([{ unidad: 'litro' }]);
  mocks.descontarStock.mockResolvedValue([{ cantidad: 2 }]);
});

describe('listarLimpieza', () => {
  it('rechaza roles sin ubicaciones de limpieza y no abre una transacción', async () => {
    await expect(listarLimpieza({ id: 'guest', role: 'Garzon' })).rejects.toMatchObject({
      statusCode: 403
    });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it('combina artículos, stock, tránsito y acceso con valores numéricos normalizados', async () => {
    mocks.listarArticulos.mockResolvedValue([
      { id: idArticulo, nombre: 'Detergente', unidad: 'litro', minimo: 1 }
    ]);
    mocks.listarStock.mockResolvedValue([
      { articulo_id: idArticulo, ubicacion: 'almacen', cantidad: '4' },
      { articulo_id: idArticulo, ubicacion: 'bar', cantidad: '2' }
    ]);
    mocks.listarTransito.mockResolvedValue([{ articulo_id: idArticulo, cantidad: '3' }]);
    mocks.listarMovimientos.mockResolvedValue([{ id: 'mov-1' }]);

    await expect(listarLimpieza(almacen)).resolves.toMatchObject({
      articulos: [
        {
          id: idArticulo,
          stock: { almacen: 4, bar: 2, caja: 0, local: 0 },
          en_transito: 3
        }
      ],
      movimientos: [{ id: 'mov-1' }],
      acceso: { gestionar: true }
    });
    expect(mocks.listarMovimientos).toHaveBeenCalledWith(mocks.trx, true, [
      'almacen',
      'bar',
      'caja',
      'local'
    ]);
  });

  it('entrega ubicaciones limitadas para el personal de barra', async () => {
    await listarLimpieza(barman);

    expect(mocks.listarMovimientos).toHaveBeenCalledWith(mocks.trx, false, ['bar']);
  });
});

describe('operarLimpieza: permisos y artículos', () => {
  it('impide administrar artículos a un rol operativo', async () => {
    const operation: OperacionLimpieza = {
      tipo: 'articulo',
      nombre: 'Jabón',
      unidad: 'unidad',
      minimo: 0
    };

    await expect(operarLimpieza(operation, barman)).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it('crea un artículo y prepara stock inicial en todas las ubicaciones', async () => {
    const operation: OperacionLimpieza = {
      tipo: 'articulo',
      nombre: 'Jabón',
      unidad: 'unidad',
      minimo: 2
    };

    await expect(operarLimpieza(operation, almacen)).resolves.toEqual({ id: idCreado });
    expect(mocks.crearArticulo).toHaveBeenCalledWith(mocks.trx, {
      id: idCreado,
      nombre: 'Jabón',
      unidad: 'unidad',
      minimo: 2,
      creadoPor: almacen.id
    });
    expect(mocks.inicializarStockArticulo).toHaveBeenCalledWith(mocks.trx, idCreado, [
      'almacen',
      'bar',
      'caja',
      'local'
    ]);
    expect(mocks.sendNotificationToAll).toHaveBeenCalledWith('cleaning_updated', {
      tipo: 'articulo'
    });
  });

  it('rechaza nombres duplicados sin crear stock', async () => {
    mocks.crearArticulo.mockResolvedValue([]);

    await expect(
      operarLimpieza({ tipo: 'articulo', nombre: 'Jabón', unidad: 'unidad', minimo: 0 }, almacen)
    ).rejects.toBeInstanceOf(BusinessError);
    expect(mocks.inicializarStockArticulo).not.toHaveBeenCalled();
  });

  it('deniega ingresos a un rol operativo y los registra en almacén para administración', async () => {
    const operation: OperacionLimpieza = {
      tipo: 'ingreso',
      articulo_id: idArticulo,
      cantidad: 4,
      proveedor: 'Proveedor',
      costo_unitario: 100,
      nota: 'Reposición'
    };

    await expect(operarLimpieza(operation, caja)).rejects.toMatchObject({ statusCode: 403 });
    await expect(operarLimpieza(operation, almacen)).resolves.toMatchObject({
      id: expect.any(String)
    });
    expect(mocks.sumarStock).toHaveBeenCalledWith(mocks.trx, idArticulo, 'almacen', 4);
    expect(mocks.crearMovimiento).toHaveBeenCalledWith(
      mocks.trx,
      expect.arrayContaining([idArticulo, 'ingreso', 4, null, 'almacen', 'aceptado'])
    );
  });
});

describe('operarLimpieza: traspasos y consumos', () => {
  const transfer: OperacionLimpieza = {
    tipo: 'traspaso',
    articulo_id: idArticulo,
    cantidad: 2,
    origen: 'bar',
    destino: 'almacen',
    nota: 'Devolución'
  };

  it('rechaza traspasos hacia la misma ubicación y los que exceden el alcance del rol', async () => {
    await expect(
      operarLimpieza({ ...transfer, origen: 'bar', destino: 'bar' }, barman)
    ).rejects.toBeInstanceOf(BusinessError);
    await expect(
      operarLimpieza({ ...transfer, origen: 'almacen', destino: 'local' }, barman)
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it('registra traspasos permitidos como pendientes y rechaza consumos fuera de ubicación', async () => {
    await operarLimpieza(transfer, barman);
    expect(mocks.descontarStock).toHaveBeenCalledWith(mocks.trx, idArticulo, 'bar', 2);
    expect(mocks.crearMovimiento).toHaveBeenCalledWith(
      mocks.trx,
      expect.arrayContaining([idArticulo, 'traspaso', 2, 'bar', 'almacen', 'pendiente'])
    );

    const consumption: OperacionLimpieza = {
      tipo: 'consumo',
      articulo_id: idArticulo,
      cantidad: 1,
      origen: 'almacen',
      nota: 'Uso del producto'
    };
    await expect(operarLimpieza(consumption, barman)).rejects.toMatchObject({ statusCode: 403 });
  });

  it('valida cantidades enteras para unidades y paquetes y reporta stock insuficiente', async () => {
    mocks.obtenerArticuloParaOperar.mockResolvedValue([{ unidad: 'paquete' }]);
    const consumption: OperacionLimpieza = {
      tipo: 'consumo',
      articulo_id: idArticulo,
      cantidad: 1.5,
      origen: 'caja',
      nota: 'Consumo regular'
    };

    await expect(operarLimpieza(consumption, caja)).rejects.toBeInstanceOf(BusinessError);
    expect(mocks.descontarStock).not.toHaveBeenCalled();

    mocks.descontarStock.mockResolvedValue([]);
    await expect(operarLimpieza({ ...consumption, cantidad: 1 }, caja)).rejects.toThrow(
      'Stock insuficiente en el origen'
    );
  });

  it('rechaza artículos ausentes antes de registrar una operación', async () => {
    mocks.obtenerArticuloParaOperar.mockResolvedValue([]);
    const consumption: OperacionLimpieza = {
      tipo: 'consumo',
      articulo_id: idArticulo,
      cantidad: 1,
      origen: 'caja',
      nota: 'Consumo regular'
    };

    await expect(operarLimpieza(consumption, caja)).rejects.toBeInstanceOf(NotFoundError);
    expect(mocks.crearMovimiento).not.toHaveBeenCalled();
  });
});

describe('operarLimpieza: resolver traspaso', () => {
  const resolve: OperacionLimpieza = {
    tipo: 'resolver',
    id: '00000000-0000-4000-8000-000000000020',
    accion: 'aceptar'
  };

  it('rechaza referencias y movimientos que ya no están pendientes', async () => {
    mocks.buscarArticuloDeMovimiento.mockResolvedValueOnce([]);
    await expect(operarLimpieza(resolve, barman)).rejects.toBeInstanceOf(NotFoundError);

    mocks.obtenerMovimientoParaResolver.mockResolvedValueOnce([
      {
        tipo: 'consumo',
        estado: 'aceptado',
        articulo_id: idArticulo,
        origen: 'almacen',
        destino: 'bar'
      }
    ]);
    await expect(operarLimpieza(resolve, barman)).rejects.toBeInstanceOf(BusinessError);
  });

  it('rechaza movimientos incompletos o dirigidos fuera de las ubicaciones del actor', async () => {
    mocks.obtenerMovimientoParaResolver.mockResolvedValueOnce([
      {
        tipo: 'traspaso',
        estado: 'pendiente',
        articulo_id: idArticulo,
        origen: null,
        destino: 'bar'
      }
    ]);
    await expect(operarLimpieza(resolve, barman)).rejects.toThrow('Traspaso inválido');

    mocks.obtenerMovimientoParaResolver.mockResolvedValueOnce([
      {
        tipo: 'traspaso',
        estado: 'pendiente',
        articulo_id: idArticulo,
        origen: 'almacen',
        destino: 'caja'
      }
    ]);
    await expect(operarLimpieza(resolve, barman)).rejects.toMatchObject({ statusCode: 403 });
  });

  it.each([
    ['aceptar', 'aceptado', 'bar'],
    ['rechazar', 'rechazado', 'almacen']
  ] as const)('resuelve con acción %s y suma stock en %s', async (accion, estado, ubicacion) => {
    const operation: OperacionLimpieza = { ...resolve, accion };

    await expect(operarLimpieza(operation, barman)).resolves.toEqual({
      id: resolve.id,
      estado
    });
    expect(mocks.bloquearArticulo).toHaveBeenCalledWith(mocks.trx, idArticulo);
    expect(mocks.sumarStock).toHaveBeenCalledWith(mocks.trx, idArticulo, ubicacion, 2);
    expect(mocks.resolverMovimiento).toHaveBeenCalledWith(mocks.trx, resolve.id, estado, barman.id);
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ProductService } from '@/modules/inventario/productos/fachada';
import { ConflictError } from '@/lib/errors/errors';

const productHarness = vi.hoisted(() => ({
  traspasarAlBar: vi.fn().mockResolvedValue({ trasladadas: 3, stock_bar: 8 }),
  aceptarTransferencia: vi.fn().mockResolvedValue(undefined),
  rechazarTransferencia: vi.fn().mockResolvedValue(undefined),
  verificarEnvase: vi.fn(),
  confirmarRecepcionEnvase: vi.fn(),
  listarDevoluciones: vi.fn().mockResolvedValue([]),
  buscarPresentacionPorCodigo: vi.fn().mockResolvedValue(null),
  crearPresentacion: vi.fn(),
  actualizarPresentacion: vi.fn().mockResolvedValue(undefined),
  actualizarFotoPresentacion: vi.fn().mockResolvedValue(undefined),
  eliminarPresentacion: vi.fn().mockResolvedValue(undefined),
  obtenerPresentacion: vi.fn().mockResolvedValue(null),
  listarPresentaciones: vi.fn().mockResolvedValue([]),
  listarPresentacionesPorProductos: vi.fn().mockResolvedValue({}),
  listarProductos: vi.fn().mockResolvedValue([]),
  buscarProductos: vi.fn().mockResolvedValue([]),
  eliminarProducto: vi.fn().mockResolvedValue(undefined),
  reordenarProductos: vi.fn().mockResolvedValue(undefined),
  listarUnidades: vi.fn().mockResolvedValue({ total: 0, unidades: [] }),
  registrarUnidades: vi.fn().mockResolvedValue([]),
  eliminarUnidades: vi.fn().mockResolvedValue(1),
  cambiarEstadoUnidades: vi.fn().mockResolvedValue(4),
  esEstadoUnidadValido: (v: unknown) => v === 'almacen' || v === 'inactivo',
  listarStockBar: vi.fn().mockResolvedValue([]),
  obtenerResumenShots: vi.fn(),
  listarParaVenta: vi.fn().mockResolvedValue([]),
  exists: vi.fn().mockResolvedValue(true),
  listarMovimientos: vi.fn().mockResolvedValue([]),
  listarMovimientosRecientes: vi.fn().mockResolvedValue([]),
  obtenerProductoPorCodigoONombre: vi.fn(),
  obtenerProductoPorId: vi.fn(),
  crearProducto: vi.fn(),
  actualizarProducto: vi.fn(),
  obtenerNivelesChampagne: vi.fn().mockResolvedValue([]),
  guardarNivelesChampagne: vi.fn().mockResolvedValue(undefined),
  esPresentacionSimple: vi.fn().mockResolvedValue(false)
}));
vi.mock('@/modules/inventario', () => productHarness);
vi.mock('@/modules/inventario/transferencias/servicio', () => productHarness);
vi.mock('@/modules/inventario/presentaciones/servicio', () => productHarness);
vi.mock('@/modules/inventario/productos/servicio', () => productHarness);
vi.mock('@/modules/inventario/unidades/servicio', () => productHarness);
vi.mock('@/modules/inventario/envases/servicio', () => productHarness);
vi.mock('@/modules/inventario/movimientos/servicio', () => productHarness);
vi.mock('@/modules/inventario/catalogo/servicio', () => productHarness);
vi.mock('@/modules/inventario/bar/servicio', () => productHarness);
vi.mock('@/modules/inventario/categorias/servicio', () => ({
  CategoryService: { exists: productHarness.exists }
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  setRequestId: vi.fn(),
  getRequestId: vi.fn(() => 'test-request-id'),
  clearRequestId: vi.fn()
}));

import {
  aceptarTransferencia,
  actualizarPresentacion,
  buscarPresentacionPorCodigo,
  cambiarEstadoUnidades,
  crearPresentacion,
  eliminarUnidades,
  actualizarFotoPresentacion,
  listarPresentacionesPorProductos,
  listarProductos,
  buscarProductos,
  eliminarProducto,
  reordenarProductos,
  listarUnidades,
  listarStockBar,
  listarParaVenta,
  listarMovimientosRecientes,
  obtenerPresentacion,
  listarPresentaciones,
  rechazarTransferencia,
  registrarUnidades,
  traspasarAlBar,
  obtenerNivelesChampagne,
  obtenerProductoPorCodigoONombre,
  obtenerProductoPorId,
  guardarNivelesChampagne,
  crearProducto,
  actualizarProducto
} from '@/modules/inventario';

const validProduct = {
  code: 'PROD-001',
  name: 'Whisky Premium',
  category_id: 'cat-1',
  price: 15000,
  commission: 2000,
  status: 1
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('ProductService.createProduct', () => {
  it('lanza ConflictError si ya existe un producto con el mismo código/nombre', async () => {
    vi.mocked(obtenerProductoPorCodigoONombre).mockResolvedValue({ id: 'existing-1' } as any);

    await expect(ProductService.createProduct(validProduct)).rejects.toThrow(ConflictError);
    await expect(ProductService.createProduct(validProduct)).rejects.toThrow(
      'mismo código o nombre'
    );
  });

  it('crea el producto si no existe duplicado', async () => {
    vi.mocked(obtenerProductoPorCodigoONombre).mockResolvedValue(null);
    vi.mocked(crearProducto).mockResolvedValue({ id: 'new-1', ...validProduct } as any);

    const result = await ProductService.createProduct(validProduct, 'foto.jpg');

    expect(crearProducto).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'PROD-001', name: 'Whisky Premium' }),
      'foto.jpg',
      []
    );
    expect(result).toMatchObject({ id: 'new-1' });
  });

  it('usa default.png si no se pasa fotoName', async () => {
    vi.mocked(obtenerProductoPorCodigoONombre).mockResolvedValue(null);
    vi.mocked(crearProducto).mockResolvedValue({ id: 'new-1' } as any);

    await ProductService.createProduct(validProduct);

    expect(crearProducto).toHaveBeenCalledWith(expect.anything(), 'default.png', []);
  });

  it('normaliza category_id desde categoryId', async () => {
    vi.mocked(obtenerProductoPorCodigoONombre).mockResolvedValue(null);
    vi.mocked(crearProducto).mockResolvedValue({ id: 'new-1' } as any);

    const bodyWithCategoryId = {
      ...validProduct,
      category_id: undefined as any,
      categoryId: 'cat-2'
    };
    await ProductService.createProduct(bodyWithCategoryId);

    expect(obtenerProductoPorCodigoONombre).toHaveBeenCalledWith(
      'PROD-001',
      'Whisky Premium',
      'cat-2'
    );
  });

  it('pasa presentaciones con stock por fila al repositorio', async () => {
    vi.mocked(obtenerProductoPorCodigoONombre).mockResolvedValue(null);
    vi.mocked(crearProducto).mockResolvedValue({ id: 'new-1' } as any);

    await ProductService.createProduct({
      ...validProduct,
      presentaciones: [
        { nombre: '500 ml', codigo_barras: '7801111111111', precio_compra: 5000, cantidad: 3 },
        { nombre: '750 ml', codigo_barras: '7801234567890', precio_compra: 8000, cantidad: 2 }
      ]
    } as any);

    expect(crearProducto).toHaveBeenCalledWith(expect.anything(), 'default.png', [
      {
        nombre: '500 ml',
        codigo_barras: '7801111111111',
        precio_compra: 5000,
        stock_minimo: null,
        stock_maximo: null,
        foto: null,
        cantidad: 3
      },
      {
        nombre: '750 ml',
        codigo_barras: '7801234567890',
        precio_compra: 8000,
        stock_minimo: null,
        stock_maximo: null,
        foto: null,
        cantidad: 2
      }
    ]);
  });

  it('parsea presentaciones serializadas, prioriza fotos subidas y conserva datos de lote', async () => {
    vi.mocked(obtenerProductoPorCodigoONombre).mockResolvedValue(null);
    vi.mocked(crearProducto).mockResolvedValue({ id: 'new-1' } as any);

    await ProductService.createProduct({
      ...validProduct,
      presentaciones: JSON.stringify([
        {
          nombre: ' 750 ml ',
          codigo_barras: ' 7801111111111 ',
          fecha_elaboracion: '2026-01-01',
          duracion_meses: '12',
          foto: 'original.jpg'
        }
      ]),
      presentacion_fotos: ['subida.jpg']
    } as any);

    expect(crearProducto).toHaveBeenCalledWith(expect.anything(), 'default.png', [
      expect.objectContaining({
        nombre: '750 ml',
        codigo_barras: '7801111111111',
        cantidad: 0,
        precio_compra: 0,
        foto: 'subida.jpg',
        fecha_elaboracion: '2026-01-01',
        duracion_meses: 12
      })
    ]);
  });

  it('rechaza códigos de barras duplicados en la misma carga', async () => {
    vi.mocked(obtenerProductoPorCodigoONombre).mockResolvedValue(null);

    await expect(
      ProductService.createProduct({
        ...validProduct,
        presentaciones: [
          { nombre: '500 ml', codigo_barras: '111' },
          { nombre: '750 ml', codigo_barras: '111' }
        ]
      } as any)
    ).rejects.toThrow('duplicado');

    expect(crearProducto).not.toHaveBeenCalled();
  });

  it('rechaza un código de barras ya registrado en otro producto', async () => {
    vi.mocked(obtenerProductoPorCodigoONombre).mockResolvedValue(null);
    vi.mocked(buscarPresentacionPorCodigo).mockResolvedValue({
      id: 'pres-1',
      producto_id: 'otro-producto',
      activa: true,
      nombre: '750 ml',
      codigo_barras: '7801234567890',
      precio_compra: 8000,
      precio_venta: 0,
      comision: 0,
      foto: null,
      stock: 2
    });

    await expect(
      ProductService.createProduct({
        ...validProduct,
        presentaciones: [{ nombre: '750 ml', codigo_barras: '7801234567890' }]
      } as any)
    ).rejects.toThrow('ya está registrado en otro producto');

    expect(crearProducto).not.toHaveBeenCalled();
  });

  it('permite conservar el código al editar la misma presentación', async () => {
    vi.mocked(obtenerProductoPorId).mockResolvedValue({ id: 'prod-1' } as any);
    vi.mocked(obtenerProductoPorCodigoONombre).mockResolvedValue(null);
    vi.mocked(actualizarProducto).mockResolvedValue({ id: 'prod-1' } as any);
    vi.mocked(buscarPresentacionPorCodigo).mockResolvedValue({
      id: 'pres-1',
      producto_id: 'prod-1',
      activa: true,
      nombre: '750 ml',
      codigo_barras: '7801234567890',
      precio_compra: 8000,
      precio_venta: 0,
      comision: 0,
      foto: null,
      stock: 2
    });

    await expect(
      ProductService.updatePresentation('pres-1', {
        nombre: '750 ml',
        codigo_barras: '7801234567890'
      } as any)
    ).resolves.not.toThrow();
  });

  it('rechaza el código de otra presentación aunque sea del mismo producto', async () => {
    vi.mocked(buscarPresentacionPorCodigo).mockResolvedValue({
      id: 'pres-otra',
      producto_id: 'prod-1',
      activa: true,
      nombre: '500 ml',
      codigo_barras: '7801234567890',
      precio_compra: 5000,
      precio_venta: 0,
      comision: 0,
      foto: null,
      stock: 1
    });

    await expect(
      ProductService.updatePresentation('pres-1', {
        nombre: '750 ml',
        codigo_barras: '7801234567890'
      } as any)
    ).rejects.toThrow('ya está registrado');
  });

  it('actualiza nombre y precio de la presentación', async () => {
    vi.mocked(buscarPresentacionPorCodigo).mockResolvedValue(null);

    await ProductService.updatePresentation('pres-1', {
      nombre: '750 ml premium',
      precio_compra: 9000
    } as any);

    expect(vi.mocked(actualizarPresentacion)).toHaveBeenCalledWith('pres-1', {
      nombre: '750 ml premium',
      precio_compra: 9000
    });
  });

  it('guarda la opción botella de una presentación conservando su opción shot', async () => {
    const opciones = [
      { tipo: 'botella', precio: 20000, comision: 4000 },
      { tipo: 'shot', precio: 2500, comision: 0, precio_anfitriona: 3000 }
    ];
    await ProductService.updatePresentation('pres-750', {
      precio_venta: 20000,
      comision: 4000,
      opciones_venta: opciones
    });
    expect(actualizarPresentacion).toHaveBeenCalledWith('pres-750', {
      precio_venta: 20000,
      comision: 4000,
      opciones_venta: opciones
    });
    expect(actualizarProducto).not.toHaveBeenCalled();
  });
});

describe('ProductService champagne tiers', () => {
  it('devuelve los tramos guardados', async () => {
    const rows = [{ anfitrionas: 2, precio: 120000, comision: 40000 }];
    vi.mocked(obtenerNivelesChampagne).mockResolvedValue(rows as any);

    await expect(ProductService.getChampagneTiers('prod-1')).resolves.toEqual(rows);
  });

  it('devuelve arreglo vacío si no hay tramos configurados', async () => {
    vi.mocked(obtenerNivelesChampagne).mockResolvedValue([]);

    await expect(ProductService.getChampagneTiers('prod-1')).resolves.toEqual([]);
  });

  it('guarda tramos válidos y rechaza duplicados', async () => {
    vi.mocked(guardarNivelesChampagne).mockResolvedValue(undefined);

    await ProductService.saveChampagneTiers('prod-1', [
      { anfitrionas: 1, precio: 120000, comision: 40000 },
      { anfitrionas: 2, precio: 120000, comision: 40000 }
    ]);

    expect(guardarNivelesChampagne).toHaveBeenCalledWith('prod-1', [
      { anfitrionas: 1, precio: 120000, comision: 40000 },
      { anfitrionas: 2, precio: 120000, comision: 40000 }
    ]);

    await expect(
      ProductService.saveChampagneTiers('prod-1', [
        { anfitrionas: 2, precio: 1, comision: 0 },
        { anfitrionas: 2, precio: 2, comision: 0 }
      ])
    ).rejects.toThrow('duplicado');
  });
});

describe('ProductService.addUnits', () => {
  it('genera códigos vinculados a la presentación', async () => {
    vi.mocked(obtenerProductoPorId).mockResolvedValue({ id: 'prod-1' } as any);
    vi.mocked(listarPresentaciones).mockResolvedValue([
      {
        id: 'pres-1',
        producto_id: 'prod-1',
        activa: true,
        nombre: '750 ml',
        codigo_barras: null,
        precio_compra: 8000,
        precio_venta: 0,
        comision: 0,
        foto: null,
        stock: 2
      }
    ]);
    vi.mocked(registrarUnidades).mockResolvedValue([
      { id: 'u3', codigo: 'LM-000003', codigo_barras: '2900000000034' },
      { id: 'u4', codigo: 'LM-000004', codigo_barras: '2900000000041' }
    ]);

    const result = await ProductService.addUnits('prod-1', 'pres-1', 2);

    expect(registrarUnidades).toHaveBeenCalledWith({
      producto_id: 'prod-1',
      cantidad: 2,
      presentacion_id: 'pres-1',
      // Alta manual: no hay lote, así que las unidades siguen a la presentación.
      fecha_vencimiento: null
    });
    expect(result).toEqual([
      { id: 'u3', codigo: 'LM-000003', codigo_barras: '2900000000034' },
      { id: 'u4', codigo: 'LM-000004', codigo_barras: '2900000000041' }
    ]);
  });

  it('rechaza cantidades fuera de rango', async () => {
    await expect(ProductService.addUnits('prod-1', 'pres-1', 0)).rejects.toThrow('entre 1 y 1000');
    await expect(ProductService.addUnits('prod-1', 'pres-1', 1001)).rejects.toThrow(
      'entre 1 y 1000'
    );
    expect(registrarUnidades).not.toHaveBeenCalled();
  });

  it('rechaza una presentación de otro producto', async () => {
    vi.mocked(obtenerProductoPorId).mockResolvedValue({ id: 'prod-1' } as any);
    vi.mocked(listarPresentaciones).mockResolvedValue([]);

    await expect(ProductService.addUnits('prod-1', 'pres-ajena', 3)).rejects.toThrow(
      'no pertenece a este producto'
    );
    expect(registrarUnidades).not.toHaveBeenCalled();
  });

  it('rechaza generar stock para una presentación desactivada', async () => {
    vi.mocked(obtenerProductoPorId).mockResolvedValue({ id: 'prod-1' } as any);
    vi.mocked(listarPresentaciones).mockResolvedValue([
      {
        id: 'pres-1',
        producto_id: 'prod-1',
        activa: false,
        nombre: '750 ml',
        codigo_barras: null,
        precio_compra: 0,
        precio_venta: 0,
        comision: 0,
        foto: null,
        stock: 0
      }
    ]);

    await expect(ProductService.addUnits('prod-1', 'pres-1', 1)).rejects.toThrow(
      'presentación desactivada'
    );
    expect(registrarUnidades).not.toHaveBeenCalled();
  });

  it('rechaza cantidades fraccionarias sin mover existencias', async () => {
    await expect(ProductService.traspasarAlBar('prod-1', 'pres-1', 1.5, 15000, 0)).rejects.toThrow(
      'entre 1 y 1000'
    );
    expect(traspasarAlBar).not.toHaveBeenCalled();
  });
});

describe('ProductService.setUnitsEstado', () => {
  it('desactiva los códigos seleccionados', async () => {
    vi.mocked(obtenerProductoPorId).mockResolvedValue({ id: 'prod-1' } as any);

    const total = await ProductService.setUnitsEstado('prod-1', ['u-1', 'u-2'], 'inactivo');

    expect(cambiarEstadoUnidades).toHaveBeenCalledWith('prod-1', ['u-1', 'u-2'], 'inactivo');
    expect(total).toBe(4);
  });

  it('rechaza estados inválidos y listas vacías', async () => {
    await expect(ProductService.setUnitsEstado('prod-1', ['u-1'], 'vendido')).rejects.toThrow(
      'Estado inválido'
    );
    await expect(ProductService.setUnitsEstado('prod-1', [], 'inactivo')).rejects.toThrow(
      'entre 1 y 1000'
    );
    expect(cambiarEstadoUnidades).not.toHaveBeenCalled();
  });
});

describe('ProductService.traspasarAlBar', () => {
  it('guarda botella y shot con importes independientes y comisión opcional', async () => {
    vi.mocked(obtenerProductoPorId).mockResolvedValue({ id: 'prod-1' } as any);
    vi.mocked(listarPresentaciones).mockResolvedValue([{ id: 'pres-1' }] as any);
    await ProductService.traspasarAlBar('prod-1', 'pres-1', 2, undefined, undefined, 'user-1', [
      { tipo: 'botella', precio: 25000, comision: 1500 },
      { tipo: 'shot', precio: 3000 }
    ]);
    expect(traspasarAlBar).toHaveBeenCalledWith(
      expect.objectContaining({
        cantidad: 2,
        precio_venta: 25000,
        comision: 1500,
        opciones_venta: [
          { tipo: 'botella', precio: 25000, comision: 1500 },
          { tipo: 'shot', precio: 3000, comision: 0 }
        ]
      })
    );
  });

  it('permite solo shot sin reutilizar su precio como precio de botella', async () => {
    vi.mocked(obtenerProductoPorId).mockResolvedValue({ id: 'prod-1' } as any);
    vi.mocked(listarPresentaciones).mockResolvedValue([{ id: 'pres-1' }] as any);
    await ProductService.traspasarAlBar('prod-1', 'pres-1', 1, undefined, undefined, 'user-1', [
      { tipo: 'shot', precio: 2000 }
    ]);
    expect(traspasarAlBar).toHaveBeenCalledWith(
      expect.objectContaining({
        precio_venta: 0,
        comision: 0,
        opciones_venta: [{ tipo: 'shot', precio: 2000, comision: 0 }]
      })
    );
  });

  it.each([
    [],
    [{ tipo: 'copa', precio: 1000 }],
    [{ tipo: 'shot' }],
    [{ tipo: 'shot', precio: -1 }],
    [{ tipo: 'shot', precio: 1.5 }],
    [{ tipo: 'shot', precio: 1000, comision: -1 }],
    [
      { tipo: 'shot', precio: 1000 },
      { tipo: 'shot', precio: 2000 }
    ]
  ])('rechaza opciones inválidas antes de mover stock: %j', async (...entries) => {
    await expect(
      ProductService.traspasarAlBar('prod-1', 'pres-1', 1, undefined, undefined, 'user-1', entries)
    ).rejects.toThrow('Tipos de venta');
    expect(traspasarAlBar).not.toHaveBeenCalled();
  });
  const presConStock = [
    {
      id: 'pres-1',
      producto_id: 'prod-1',
      activa: true,
      nombre: '750 ml',
      codigo_barras: null,
      precio_compra: 8000,
      precio_venta: 0,
      comision: 0,
      foto: null,
      stock: 5
    }
  ];

  it('traspasa con precio y comisión válidos', async () => {
    vi.mocked(obtenerProductoPorId).mockResolvedValue({ id: 'prod-1' } as any);
    vi.mocked(listarPresentaciones).mockResolvedValue(presConStock);

    const result = await ProductService.traspasarAlBar(
      'prod-1',
      'pres-1',
      3,
      15000,
      2000,
      'user-1'
    );

    expect(traspasarAlBar).toHaveBeenCalledWith({
      producto_id: 'prod-1',
      presentacion_id: 'pres-1',
      cantidad: 3,
      precio_venta: 15000,
      comision: 2000,
      usuario_id: 'user-1'
    });
    expect(result).toEqual({ trasladadas: 3, stock_bar: 8 });
  });

  it('rechaza traspasar una presentación desactivada al bar', async () => {
    vi.mocked(obtenerProductoPorId).mockResolvedValue({ id: 'prod-1' } as any);
    vi.mocked(listarPresentaciones).mockResolvedValue([{ ...presConStock[0], activa: false }]);

    await expect(ProductService.traspasarAlBar('prod-1', 'pres-1', 1, 15000, 0)).rejects.toThrow(
      'presentación desactivada'
    );
    expect(traspasarAlBar).not.toHaveBeenCalled();
  });

  it('rechaza cantidades y montos inválidos', async () => {
    vi.mocked(obtenerProductoPorId).mockResolvedValue({ id: 'prod-1' } as any);
    vi.mocked(listarPresentaciones).mockResolvedValue(presConStock);
    await expect(ProductService.traspasarAlBar('prod-1', 'pres-1', 0, 15000, 0)).rejects.toThrow(
      'entre 1 y 1000'
    );
    await expect(ProductService.traspasarAlBar('prod-1', 'pres-1', 2, -5, 0)).rejects.toThrow(
      'Precio de venta'
    );
    expect(traspasarAlBar).not.toHaveBeenCalled();
  });

  it('rechaza una presentación de otro producto', async () => {
    vi.mocked(obtenerProductoPorId).mockResolvedValue({ id: 'prod-1' } as any);
    vi.mocked(listarPresentaciones).mockResolvedValue([]);

    await expect(
      ProductService.traspasarAlBar('prod-1', 'pres-ajena', 2, 15000, 0)
    ).rejects.toThrow('no pertenece a este producto');
    expect(traspasarAlBar).not.toHaveBeenCalled();
  });
});

describe('ProductService.resolverTransferencia', () => {
  it('aprueba delegando en el repositorio', async () => {
    const result = await ProductService.resolverTransferencia('t-1', 'aprobar', 'barman-1');

    expect(aceptarTransferencia).toHaveBeenCalledWith('t-1', 'barman-1');
    expect(result).toEqual({ estado: 'aceptada' });
  });

  it('rechaza delegando en el repositorio', async () => {
    const result = await ProductService.resolverTransferencia('t-1', 'rechazar', 'barman-1');

    expect(rechazarTransferencia).toHaveBeenCalledWith('t-1', 'barman-1');
    expect(result).toEqual({ estado: 'rechazada' });
  });

  it('rechaza acciones inválidas y falta de usuario', async () => {
    await expect(ProductService.resolverTransferencia('t-1', 'anular', 'barman-1')).rejects.toThrow(
      'Acción inválida'
    );
    await expect(ProductService.resolverTransferencia('', 'aprobar', 'barman-1')).rejects.toThrow(
      'ID de transferencia'
    );
    await expect(ProductService.resolverTransferencia('t-1', 'aprobar', null)).rejects.toThrow(
      'usuario'
    );
    expect(aceptarTransferencia).not.toHaveBeenCalled();
    expect(rechazarTransferencia).not.toHaveBeenCalled();
  });
});

describe('ProductService.updateProduct', () => {
  const existingProduct = {
    id: 'prod-1',
    code: 'PROD-001',
    name: 'Whisky',
    category_id: 'cat-1',
    foto: 'old.jpg'
  };

  it('lanza ConflictError si otro producto tiene el mismo código/nombre', async () => {
    vi.mocked(obtenerProductoPorId).mockResolvedValue(existingProduct as any);
    vi.mocked(obtenerProductoPorCodigoONombre).mockResolvedValue({ id: 'otro-prod' } as any);

    await expect(
      ProductService.updateProduct('prod-1', { code: 'PROD-001', name: 'Whisky' })
    ).rejects.toThrow(ConflictError);
  });

  it('no lanza si el producto encontrado es el mismo que se actualiza', async () => {
    vi.mocked(obtenerProductoPorId).mockResolvedValue(existingProduct as any);
    vi.mocked(obtenerProductoPorCodigoONombre).mockResolvedValue(existingProduct as any);
    vi.mocked(actualizarProducto).mockResolvedValue(existingProduct as any);

    await expect(
      ProductService.updateProduct('prod-1', { code: 'PROD-001' })
    ).resolves.not.toThrow();
  });

  it('usa la foto existente si no se pasa fotoName', async () => {
    vi.mocked(obtenerProductoPorId).mockResolvedValue(existingProduct as any);
    vi.mocked(obtenerProductoPorCodigoONombre).mockResolvedValue(null);
    vi.mocked(actualizarProducto).mockResolvedValue(existingProduct as any);

    await ProductService.updateProduct('prod-1', { name: 'Nuevo nombre' });

    expect(actualizarProducto).toHaveBeenCalledWith('prod-1', expect.anything(), 'old.jpg', []);
  });

  it('usa la nueva foto si se pasa fotoName', async () => {
    vi.mocked(obtenerProductoPorId).mockResolvedValue(existingProduct as any);
    vi.mocked(obtenerProductoPorCodigoONombre).mockResolvedValue(null);
    vi.mocked(actualizarProducto).mockResolvedValue(existingProduct as any);

    await ProductService.updateProduct('prod-1', { name: 'Nuevo nombre' }, 'nueva.jpg');

    expect(actualizarProducto).toHaveBeenCalledWith('prod-1', expect.anything(), 'nueva.jpg', []);
  });
});

describe('ProductService presentations and stock', () => {
  it('creates a presentation from an object or JSON and rejects missing products or invalid payloads', async () => {
    vi.mocked(obtenerProductoPorId)
      .mockResolvedValueOnce({ id: 'prod-1' } as any)
      .mockResolvedValueOnce(null);
    vi.mocked(buscarPresentacionPorCodigo).mockResolvedValue(null);
    const presentation = {
      nombre: ' 750 ml ',
      codigo_barras: ' 7801234567890 ',
      precio_compra: '1200',
      fecha_elaboracion: '2026-02-01',
      duracion_meses: '6',
      foto: 'presentacion.jpg'
    };

    await ProductService.addPresentation('prod-1', JSON.stringify(presentation));

    expect(crearPresentacion).toHaveBeenCalledWith(
      expect.objectContaining({
        producto_id: 'prod-1',
        nombre: '750 ml',
        codigo_barras: '7801234567890',
        precio_compra: 1200,
        foto: 'presentacion.jpg',
        fecha_elaboracion: '2026-02-01',
        duracion_meses: 6,
        fecha_vencimiento: null
      })
    );

    await expect(ProductService.addPresentation('missing', { nombre: '750 ml' })).rejects.toThrow(
      'no encontrado'
    );
    await expect(ProductService.addPresentation('prod-1', { nombre: ' ' })).rejects.toThrow(
      'Presentación inválida'
    );
  });

  it('rejects empty or invalid presentation updates and invalid lot chronology', async () => {
    await expect(ProductService.updatePresentation('pres-1', {})).rejects.toThrow(
      'Nada que actualizar'
    );
    await expect(
      ProductService.updatePresentation('pres-1', { fecha_elaboracion: '01-02-2026' })
    ).rejects.toThrow('Presentación inválida');

    await expect(
      ProductService.updatePresentation('pres-1', {
        fecha_elaboracion: '2026-03-01',
        fecha_vencimiento: '2026-02-01'
      })
    ).rejects.toThrow('no puede ser anterior');
    expect(actualizarPresentacion).not.toHaveBeenCalled();
  });

  it('validates stock limits and updates optional lot and bottle fields', async () => {
    productHarness.esPresentacionSimple.mockResolvedValue(true);
    vi.mocked(obtenerPresentacion).mockResolvedValue({
      stock_minimo: 2,
      stock_maximo: 20,
      fecha_elaboracion: '2026-01-01',
      duracion_meses: 12,
      fecha_vencimiento: null
    } as any);

    await ProductService.updatePresentation('pres-1', {
      stock_minimo: 4,
      stock_maximo: 24,
      opciones_venta: [{ tipo: 'botella', precio: 25000, comision: 1000 }],
      ml_botella: '',
      fecha_elaboracion: '',
      duracion_meses: '',
      fecha_vencimiento: ''
    });

    expect(actualizarPresentacion).toHaveBeenCalledWith('pres-1', {
      stock_minimo: 4,
      stock_maximo: 24,
      opciones_venta: [{ tipo: 'botella', precio: 25000, comision: 1000 }],
      ml_botella: null,
      fecha_elaboracion: null,
      duracion_meses: null,
      fecha_vencimiento: null
    });

    await expect(
      ProductService.updatePresentation('pres-1', { stock_minimo: 30, stock_maximo: 10 })
    ).rejects.toThrow();
  });

  it('rejects an invalid presentation image and updates a valid image', async () => {
    await expect(ProductService.updatePresentationFoto('pres-1', '')).rejects.toThrow(
      'Foto es requerida'
    );
    await ProductService.updatePresentationFoto('pres-1', 'foto.jpg');
    expect(actualizarFotoPresentacion).toHaveBeenCalledWith('pres-1', 'foto.jpg');
  });

  it('deletes selected units only for an existing product and normalizes ids', async () => {
    vi.mocked(obtenerProductoPorId).mockResolvedValue({ id: 'prod-1' } as any);

    await expect(ProductService.deleteUnits('prod-1', ['u-1', '', 3])).resolves.toBe(1);
    expect(eliminarUnidades).toHaveBeenCalledWith('prod-1', ['u-1', '3']);
    await expect(ProductService.deleteUnits('prod-1', null)).rejects.toThrow('entre 1 y 1000');

    vi.mocked(obtenerProductoPorId).mockResolvedValue(null);
    await expect(ProductService.deleteUnits('missing', ['u-1'])).rejects.toThrow('no encontrado');
  });
});

describe('ProductService saved bar options', () => {
  const presentationWithStock = {
    id: 'pres-1',
    producto_id: 'prod-1',
    activa: true,
    nombre: '750 ml',
    codigo_barras: null,
    precio_compra: 8000,
    precio_venta: 0,
    comision: 0,
    foto: null,
    stock: 5
  };

  it('reuses valid saved options or the configured bottle price when manual values are absent', async () => {
    vi.mocked(obtenerProductoPorId).mockResolvedValue({ id: 'prod-1' } as any);
    vi.mocked(listarPresentaciones).mockResolvedValue([
      {
        ...presentationWithStock,
        opciones_venta: [{ tipo: 'botella', precio: '20000', comision: '1500' }]
      }
    ] as any);

    await ProductService.traspasarAlBar('prod-1', 'pres-1', 1, undefined, undefined);
    expect(traspasarAlBar).toHaveBeenCalledWith(
      expect.objectContaining({
        precio_venta: 20000,
        comision: 1500,
        opciones_venta: [{ tipo: 'botella', precio: 20000, comision: 1500 }],
        usuario_id: null
      })
    );

    vi.mocked(listarPresentaciones).mockResolvedValue([
      { ...presentationWithStock, precio_venta: 8000, opciones_venta: [] }
    ]);
    await ProductService.traspasarAlBar('prod-1', 'pres-1', 1, undefined, undefined);
    expect(traspasarAlBar).toHaveBeenLastCalledWith(
      expect.objectContaining({
        precio_venta: 8000,
        comision: 0,
        opciones_venta: [{ tipo: 'botella', precio: 8000, comision: 0 }]
      })
    );
  });

  it('rejects missing saved prices, invalid saved options, and non-numeric commissions', async () => {
    vi.mocked(obtenerProductoPorId).mockResolvedValue({ id: 'prod-1' } as any);
    vi.mocked(listarPresentaciones).mockResolvedValue([
      { ...presentationWithStock, precio_venta: 0, opciones_venta: [] }
    ]);
    await expect(
      ProductService.traspasarAlBar('prod-1', 'pres-1', 1, undefined, undefined)
    ).rejects.toThrow('precio configurado');

    vi.mocked(listarPresentaciones).mockResolvedValue([
      {
        ...presentationWithStock,
        precio_venta: 0,
        opciones_venta: [{ tipo: 'botella', precio: -1, comision: 0 }]
      }
    ] as any);
    await expect(
      ProductService.traspasarAlBar('prod-1', 'pres-1', 1, undefined, undefined)
    ).rejects.toThrow('precio configurado');

    vi.mocked(listarPresentaciones).mockResolvedValue([presentationWithStock]);
    await expect(
      ProductService.traspasarAlBar('prod-1', 'pres-1', 1, 1000, 'not-a-number')
    ).rejects.toThrow('Comisión');
  });
});

describe('ProductService remaining public methods', () => {
  it('reorders products, lists units, categories and stock, and clamps movement limits', async () => {
    await ProductService.reorder([{ id: 'p1', orden: 3 }]);
    expect(reordenarProductos).toHaveBeenCalledWith([{ id: 'p1', display_order: 3 }]);

    await ProductService.listUnits('p1', 'pres-1');
    expect(listarUnidades).toHaveBeenCalledWith('p1', 1000, undefined, 'pres-1');
    await ProductService.listBarStock('p1', true);
    await ProductService.listForSale({ solo_cover: true });
    await ProductService.listPresentationsMap(['p1', 'p2']);

    await ProductService.listMovimientosRecientes(5.8);
    await ProductService.listMovimientosRecientes(800);
    await ProductService.listMovimientosRecientes(Number.NaN);
    expect(listarMovimientosRecientes).toHaveBeenNthCalledWith(1, 5);
    expect(listarMovimientosRecientes).toHaveBeenNthCalledWith(2, 500);
    expect(listarMovimientosRecientes).toHaveBeenNthCalledWith(3, 100);
  });

  it('normalizes champagne tiers and validates required ids and ranges', async () => {
    await expect(ProductService.getChampagneTiers('')).rejects.toThrow('ID de producto');
    await expect(ProductService.saveChampagneTiers('', [])).rejects.toThrow('ID de producto');
    await expect(ProductService.saveChampagneTiers('p1', [])).rejects.toThrow('Tramos inválidos');
    await expect(
      ProductService.saveChampagneTiers('p1', [{ anfitrionas: 21, precio: -1, comision: -1 }])
    ).rejects.toThrow('Tramos inválidos');

    await expect(
      ProductService.saveChampagneTiers('p1', '[{"anfitrionas":"2","precio":"","comision":null}]')
    ).resolves.toEqual([{ anfitrionas: 2, precio: 0, comision: 0 }]);
    expect(guardarNivelesChampagne).toHaveBeenCalledWith('p1', [
      { anfitrionas: 2, precio: 0, comision: 0 }
    ]);
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  connection: vi.fn(),
  obtenerValorConfiguracion: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  })
}));

vi.mock('@/modules/configuracion', () => ({
  obtenerValorConfiguracion: mocks.obtenerValorConfiguracion
}));
vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));
vi.mock('next/server', () => ({ connection: mocks.connection }));

import PrivateRoomsLayout from '@/app/private-rooms/layout';

describe('layout de Servicios Privados', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.connection.mockResolvedValue(undefined);
  });

  it.each(['false', 'FALSE', '0'])('bloquea la ruta con configuración %s', async valor => {
    mocks.obtenerValorConfiguracion.mockResolvedValue(valor);

    await expect(PrivateRoomsLayout({ children: 'contenido' })).rejects.toThrow('NEXT_NOT_FOUND');

    expect(mocks.connection).toHaveBeenCalledOnce();
    expect(mocks.obtenerValorConfiguracion).toHaveBeenCalledWith('mostrar_menu_servicios');
    expect(mocks.notFound).toHaveBeenCalledOnce();
  });

  it.each(['true', '1', null])('permite la ruta con configuración %s', async valor => {
    mocks.obtenerValorConfiguracion.mockResolvedValue(valor);
    const children = 'contenido';

    await expect(PrivateRoomsLayout({ children })).resolves.toBe(children);

    expect(mocks.notFound).not.toHaveBeenCalled();
  });
});

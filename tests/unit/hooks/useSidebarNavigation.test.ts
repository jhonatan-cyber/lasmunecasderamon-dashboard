import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { getEmployeeModules } from '@/lib/constants/employee-modules';
import { useSidebarNavigation } from '@/hooks/shell/useSidebarNavigation';

const state = vi.hoisted(() => ({ role: 'Barman', allowed: true, showServices: true }));
vi.mock('next/navigation', () => ({ usePathname: () => '/bar' }));
vi.mock('@/hooks/auth/useCurrentUser', () => ({
  useCurrentUser: () => ({ user: { role: state.role }, loading: false })
}));
vi.mock('@/hooks/auth/useUserPermissions', () => ({
  useUserPermissions: () => ({
    userPermissions: [{}],
    isLoading: false,
    hasPermission: () => state.allowed
  })
}));
vi.mock('@/hooks/shared/useConfigValue', () => ({ useConfig: () => state.showServices }));

beforeEach(() => {
  state.role = 'Barman';
  state.allowed = true;
  state.showServices = true;
});
describe('menú del Barman', () => {
  it('muestra operación de barra y los módulos personales del barman', () => {
    const { result } = renderHook(() => useSidebarNavigation());
    const items = result.current.sections.flatMap(section => section.items);
    expect(items.map(item => item.href).sort()).toEqual([
      '/bar',
      '/bartender-advances',
      '/bartender-attendance',
      '/bartender-calendar',
      '/bartender-overtime',
      '/bartender-tips',
      '/cleaning',
      '/dashboard',
      '/orders',
      '/private-rooms'
    ]);
    expect(items.find(item => item.href === '/private-rooms')?.name).toBe('Servicios / Privados');
  });
  it('oculta módulos revocados y conserva limpieza autorizada por el rol', () => {
    state.allowed = false;
    const { result } = renderHook(() => useSidebarNavigation());
    expect(
      result.current.sections.flatMap(section => section.items).map(item => item.href)
    ).toEqual([...getEmployeeModules('barman').map(item => item.href), '/cleaning']);
  });
  it('oculta el acceso Servicios / Privados cuando la configuración está desactivada', () => {
    state.showServices = false;
    const { result } = renderHook(() => useSidebarNavigation());
    expect(
      result.current.sections.flatMap(section => section.items).map(item => item.href)
    ).not.toContain('/private-rooms');
  });
  it('oculta Vender Privado sin ocultar Crear Privado para administración', () => {
    state.role = 'Administrador';
    state.showServices = false;
    const { result } = renderHook(() => useSidebarNavigation());
    const hrefs = result.current.sections.flatMap(section => section.items).map(item => item.href);

    expect(hrefs).not.toContain('/private-rooms');
    expect(hrefs).toContain('/rooms');
  });
  it('conserva los módulos del administrador', () => {
    state.role = 'Administrador';
    const { result } = renderHook(() => useSidebarNavigation());
    expect(
      result.current.sections
        .flatMap(section => section.items)
        .some(item => item.href === '/transfers')
    ).toBe(true);
  });
});

it('oculta Mis servicios de la navegación personal de la anfitriona', () => {
  state.role = 'anfitriona';
  state.showServices = false;
  const { result } = renderHook(() => useSidebarNavigation());
  expect(
    result.current.sections.flatMap(section => section.items).map(item => item.href)
  ).not.toContain('/hostess-services');
});

it.each(['cajero', 'barman', 'garzon', 'anfitriona'])(
  'conserva la actividad propia de %s sin permisos administrativos',
  role => {
    state.role = role;
    state.allowed = false;
    const { result } = renderHook(() => useSidebarNavigation());
    const own = result.current.sections.find(section => section.key === 'personal');
    expect(own?.items.map(item => item.href)).toEqual(
      getEmployeeModules(role).map(item => item.href)
    );
    expect(own?.items).toHaveLength(5);
  }
);

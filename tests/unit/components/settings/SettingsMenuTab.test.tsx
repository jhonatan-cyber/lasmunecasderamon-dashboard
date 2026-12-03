import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SettingsMenuTab } from '@/components/settings/SettingsMenuTab';

// El setup global reemplaza React Query con mocks inertes; este test necesita mutaciones reales.
vi.mock('@tanstack/react-query', async () => vi.importActual('@tanstack/react-query'));

const mocks = vi.hoisted(() => ({ refrescar: vi.fn(), fetch: vi.fn() }));
vi.mock('@/hooks/shared/useConfigValue', () => ({
  useConfig: () => true,
  refrescarConfiguraciones: mocks.refrescar
}));

beforeEach(() => {
  mocks.refrescar.mockReset();
  mocks.fetch.mockReset().mockResolvedValue(new Response(JSON.stringify({ success: true })));
  vi.stubGlobal('fetch', mocks.fetch);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('guarda y refresca la visibilidad compartida del menú de Servicios', async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
  });

  render(
    <QueryClientProvider client={queryClient}>
      <SettingsMenuTab />
    </QueryClientProvider>
  );

  const control = screen.getByRole('switch', { name: 'Mostrar Servicios' });
  fireEvent.click(control);

  await waitFor(() => {
    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/configurations',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ clave: 'mostrar_menu_servicios', valor: 'false' })
      })
    );
    expect(mocks.refrescar).toHaveBeenCalledOnce();
  });
});

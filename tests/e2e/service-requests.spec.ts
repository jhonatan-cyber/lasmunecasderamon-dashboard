import { expect, loginAsAdmin, requireAdmin, test } from './fixtures/admin';

// La PWA puede responder desde su service worker y omitir los mocks de page.route.
test.use({ serviceWorkers: 'block' });

const BASE = process.env.E2E_BASE_URL || 'http://localhost:3000';
const BAUCHER_FOTO = 'data:image/jpeg;base64,SG9sYQ==';

const serviceRequest = {
  id_solicitud: 'solicitud-e2e',
  codigo: 'SOL-E2E',
  cliente_id: null,
  clientes: [],
  habitacion_id: 'room-e2e',
  habitacion_nombre: 'VIP E2E',
  habitacion_numero: 1,
  producto_incluido_presentacion_id: null,
  precio_servicio: 20000,
  precio_habitacion: 30000,
  comision_anfitriona: 0,
  usuarios: ['host-e2e'],
  anfitrionas_ids: ['host-e2e'],
  solicitado_por: 'waiter-e2e',
  solicitado_por_nombre: 'Gaston Garzón',
  solicitado_por_nick: 'Gaston',
  metodo_pago: 'transferencia',
  baucher_foto: BAUCHER_FOTO,
  tiempo: 60,
  total: 50000,
  iva: 0,
  num_clientes: 1,
  estado: 'pendiente' as const,
  fecha_solicitud: '2026-11-28T12:00:00.000Z'
};

test('caja recibe el baucher y aprueba una solicitud de servicio', async ({ page, admin }) => {
  test.setTimeout(60_000);
  await loginAsAdmin(page, requireAdmin(admin));

  let solicitudesPendientes = [serviceRequest];
  let baucherRecibidoPorCaja: string | undefined;
  let payloadAprobacion: Record<string, unknown> | undefined;

  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api', '');
    const method = route.request().method();

    if (path === '/auth/me' || path === '/auth/refresh') return route.continue();
    if (path === '/service-requests' && method === 'GET') {
      baucherRecibidoPorCaja = solicitudesPendientes[0]?.baucher_foto;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: solicitudesPendientes })
      });
    }
    if (path === `/service-requests/${serviceRequest.id_solicitud}/approve` && method === 'PATCH') {
      payloadAprobacion = route.request().postDataJSON() as Record<string, unknown>;
      solicitudesPendientes = [];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            servicio_id: 'servicio-e2e',
            codigo: 'SERV-E2E',
            habitacion_nombre: 'VIP E2E',
            cliente_nombre: null,
            anfitrionas: ['Ana E2E'],
            tiempo: 60
          }
        })
      });
    }

    let data: unknown = [];
    if (path === '/cashregister/status' || path === '/cash-register/status') {
      data = { success: true, data: { hasOpenCaja: true } };
    } else if (path === '/notifications/pending-count') {
      data = { pedidosCount: 0, solicitudesCount: solicitudesPendientes.length };
    } else if (path === '/rooms') {
      data = {
        success: true,
        data: [
          { id_habitacion: 'room-e2e', nombre: 'VIP E2E', precio: 30000, tiempo: 60, estado: 1 }
        ]
      };
    } else if (path === '/users' || path.startsWith('/users?')) {
      data = {
        success: true,
        data: [{ id_usuario: 'host-e2e', nick: 'Ana E2E', nombre: 'Ana E2E' }]
      };
    } else if (path === '/transfers/pending' || path === '/purchases/replenishment') {
      data = { success: true, data: [] };
    } else if (path === '/orders') {
      data = { success: true, data: [] };
    }

    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(data)
    });
  });

  await page.goto(`${BASE}/orders`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Servicios/ }).click();
  await expect(page.getByText('VIP E2E', { exact: true })).toBeVisible();
  expect(baucherRecibidoPorCaja).toBe(BAUCHER_FOTO);

  await page.getByText('VIP E2E', { exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Solicitud de Servicio');
  await expect(page.getByRole('dialog')).toContainText('transferencia');
  await page.getByRole('button', { name: 'Aprobar' }).click();

  await expect(page.getByRole('dialog')).toBeHidden();
  await page.getByRole('button', { name: /Notificaciones/ }).click();
  await expect(page.getByText('No hay solicitudes pendientes')).toBeVisible();
  expect(payloadAprobacion).toEqual(expect.objectContaining({ habitacion_id: 'room-e2e' }));
});

test('el servidor rechaza una transferencia sin baucher antes de persistirla', async ({
  page,
  admin
}) => {
  test.setTimeout(60_000);
  await loginAsAdmin(page, requireAdmin(admin));

  const response = await page.request.post(`${BASE}/api/service-requests`, {
    data: {
      ...serviceRequest,
      id_solicitud: undefined,
      baucher_foto: undefined
    },
    failOnStatusCode: false
  });

  expect(response.status()).toBe(400);
  const body = await response.json();
  expect(body).toMatchObject({ success: false });
  expect(body.message).toMatch(/foto del baucher/);
});

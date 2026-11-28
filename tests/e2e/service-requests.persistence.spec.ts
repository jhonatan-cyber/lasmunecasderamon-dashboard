import { randomUUID } from 'node:crypto';
import { access } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { Client } from 'pg';
import { eliminarFotoBaucher } from '../../lib/utils/image-utils';
import { connectionConfig } from '../../lib/database/postgres.cjs';
import { expect, loginAsAdmin, requireAdmin, test } from './fixtures/admin';

const BASE = process.env.E2E_BASE_URL || 'http://localhost:3000';
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

test('solicitud de servicio con transferencia persiste, se consulta y se rechaza', async ({
  page,
  admin
}) => {
  test.setTimeout(60_000);
  const account = requireAdmin(admin);
  const config = connectionConfig();
  const host = config.host || '127.0.0.1';
  const database = config.database || 'lasmunecasderamon';

  if (!LOOPBACK_HOSTS.has(host) || /(^|[_-])(prod|production)([_-]|$)/i.test(database)) {
    test.skip(
      true,
      `La prueba de persistencia solo se ejecuta en PostgreSQL local; destino: ${database}@${host}`
    );
  }

  const client = new Client(config);
  const codigo = randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase();
  let solicitudId: string | undefined;

  try {
    await client.connect();
    await loginAsAdmin(page, account);

    const actorResult = await client.query<{ id_usuario: string }>(
      'SELECT id_usuario FROM usuarios WHERE nick = $1 LIMIT 1',
      [account.user]
    );
    const hostessResult = await client.query<{ id_usuario: string }>(
      `SELECT u.id_usuario
       FROM usuarios u
       JOIN roles r ON r.id_rol = u.rol_id
       WHERE u.estado = 1 AND LOWER(BTRIM(r.nombre)) LIKE '%anfitrion%'
       ORDER BY u.id_usuario
       LIMIT 1`
    );
    const roomResult = await client.query<{
      id_habitacion: string;
      nombre: string;
      precio: number;
      tiempo: number;
      comision_anfitriona: number;
    }>(
      `SELECT id_habitacion, nombre, precio, tiempo, comision_anfitriona
         FROM habitaciones
         WHERE estado = 1
           AND (COALESCE(precio, 0) > 0 OR COALESCE(tiempo, 0) > 0 OR COALESCE(comision_anfitriona, 0) > 0)
         ORDER BY id_habitacion
         LIMIT 1`
    );

    const actorId = actorResult.rows[0]?.id_usuario;
    const hostessId = hostessResult.rows[0]?.id_usuario;
    const room = roomResult.rows[0];
    if (!actorId || !hostessId || !room) {
      test.skip(
        true,
        'La base local necesita un administrador, una anfitriona y una habitación de servicio activa'
      );
    }

    const servicePrice = 20_000;
    const roomPrice = Number(room.precio || 0);
    const image = await sharp({
      create: { width: 1, height: 1, channels: 3, background: { r: 34, g: 85, b: 144 } }
    })
      .png()
      .toBuffer();
    const payload = {
      codigo,
      cliente_id: null,
      clientes: [],
      habitacion_id: room.id_habitacion,
      precio_servicio: servicePrice,
      precio_habitacion: roomPrice,
      comision_anfitriona: Number(room.comision_anfitriona || 0),
      usuarios: [hostessId],
      anfitrionas_ids: [hostessId],
      metodo_pago: 'transferencia',
      baucher_foto: `data:image/png;base64,${image.toString('base64')}`,
      tiempo: Number(room.tiempo || 60),
      total: servicePrice + roomPrice,
      iva: 0,
      num_clientes: 1
    };

    const createResponse = await page.request.post(
      new URL('/api/service-requests', BASE).toString(),
      {
        data: payload
      }
    );
    const created = await createResponse.json();
    expect(createResponse.status(), JSON.stringify(created)).toBe(201);
    expect(created.success).toBe(true);
    solicitudId = String(created.data.id);

    const persistedResult = await client.query<{
      estado: string;
      metodo_pago: string;
      baucher_foto: string;
      habitacion_id: string;
      solicitado_por: string;
      anfitrionas_ids: string[] | string;
      precio_servicio: number | string;
      precio_habitacion: number | string;
      total: number | string;
      tiempo: number;
      num_clientes: number;
    }>(
      `SELECT estado, metodo_pago, baucher_foto, habitacion_id, solicitado_por, anfitrionas_ids,
              precio_servicio, precio_habitacion, total, tiempo, num_clientes
       FROM solicitudes_servicios
       WHERE id_solicitud = $1 AND codigo = $2`,
      [solicitudId, codigo]
    );
    const persisted = persistedResult.rows[0];
    expect(persisted).toBeDefined();
    expect(persisted).toMatchObject({
      estado: 'pendiente',
      metodo_pago: 'transferencia',
      habitacion_id: room.id_habitacion,
      solicitado_por: actorId
    });
    expect(persisted.baucher_foto).not.toMatch(/^data:image\//);
    const storedHostesses =
      typeof persisted.anfitrionas_ids === 'string'
        ? JSON.parse(persisted.anfitrionas_ids)
        : persisted.anfitrionas_ids;
    expect(storedHostesses).toEqual([hostessId]);
    expect(Number(persisted.precio_servicio)).toBe(servicePrice);
    expect(Number(persisted.precio_habitacion)).toBe(roomPrice);
    expect(Number(persisted.total)).toBe(servicePrice + roomPrice);
    expect(persisted.tiempo).toBe(payload.tiempo);
    expect(persisted.num_clientes).toBe(payload.num_clientes);
    await access(path.join(process.cwd(), 'public', 'img', 'orders', persisted.baucher_foto));

    const listResponse = await page.request.get(
      new URL('/api/service-requests?estado=pendiente', BASE).toString()
    );
    expect(listResponse.status()).toBe(200);
    const pending = await listResponse.json();
    expect(pending.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id_solicitud: solicitudId,
          metodo_pago: 'transferencia',
          baucher_foto: persisted.baucher_foto
        })
      ])
    );

    await page.goto(new URL('/orders', BASE).toString(), { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Servicios/ }).click();
    await expect(page.getByText(room.nombre, { exact: true })).toBeVisible();
    await expect(page.getByText(`#${solicitudId}`, { exact: true })).toBeVisible();

    const rejectResponse = await page.request.patch(
      new URL(`/api/service-requests/${solicitudId}/reject`, BASE).toString(),
      { data: { motivo_rechazo: 'Rechazo de prueba E2E de persistencia' } }
    );
    expect(rejectResponse.status()).toBe(200);

    const rejectedResult = await client.query<{ estado: string; motivo_rechazo: string }>(
      'SELECT estado, motivo_rechazo FROM solicitudes_servicios WHERE id_solicitud = $1',
      [solicitudId]
    );
    expect(rejectedResult.rows[0]).toEqual({
      estado: 'rechazada',
      motivo_rechazo: 'Rechazo de prueba E2E de persistencia'
    });
  } finally {
    if (client) {
      const createdRows = await client
        .query<{ id_solicitud: string; baucher_foto: string | null }>(
          'SELECT id_solicitud, baucher_foto FROM solicitudes_servicios WHERE codigo = $1',
          [codigo]
        )
        .catch(() => ({ rows: [] }));
      for (const row of createdRows.rows) {
        await client.query('DELETE FROM audit_logs WHERE resource_id = $1', [row.id_solicitud]);
        await client.query('DELETE FROM solicitudes_servicios WHERE id_solicitud = $1', [
          row.id_solicitud
        ]);
        if (row.baucher_foto) await eliminarFotoBaucher(row.baucher_foto, 'order', { codigo });
      }
      await client.end().catch(() => {});
    }
  }
});

test('aprobar una solicitud persiste el servicio y su asignación en PostgreSQL', async ({
  page,
  admin
}) => {
  test.setTimeout(60_000);
  const account = requireAdmin(admin);
  const config = connectionConfig();
  const host = config.host || '127.0.0.1';
  const database = config.database || 'lasmunecasderamon';

  if (!LOOPBACK_HOSTS.has(host) || /(^|[_-])(prod|production)([_-]|$)/i.test(database)) {
    test.skip(
      true,
      `La prueba de persistencia solo se ejecuta en PostgreSQL local; destino: ${database}@${host}`
    );
  }

  const client = new Client(config);
  const codigo = randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase();
  let solicitudId: string | undefined;
  let servicioId: string | undefined;
  let habitacion:
    | {
        id_habitacion: string;
        precio: number;
        tiempo: number;
        estado: number;
      }
    | undefined;
  let anfitriona: { id_usuario: string; estado_servicio: number | null } | undefined;

  try {
    await client.connect();
    await loginAsAdmin(page, account);

    const actorResult = await client.query<{ id_usuario: string }>(
      'SELECT id_usuario FROM usuarios WHERE nick = $1 LIMIT 1',
      [account.user]
    );
    const hostessResult = await client.query<{
      id_usuario: string;
      estado_servicio: number | null;
    }>(
      `SELECT u.id_usuario, u.estado_servicio
       FROM usuarios u
       JOIN roles r ON r.id_rol = u.rol_id
       WHERE u.estado = 1
         AND COALESCE(u.estado_servicio, 0) = 0
         AND LOWER(BTRIM(r.nombre)) LIKE '%anfitrion%'
       ORDER BY u.id_usuario
       LIMIT 1`
    );
    const roomResult = await client.query<{
      id_habitacion: string;
      precio: number;
      tiempo: number;
      estado: number;
    }>(
      `SELECT id_habitacion, precio, tiempo, estado
       FROM habitaciones
       WHERE estado = 1
         AND COALESCE(comision_anfitriona, 0) = 0
         AND (COALESCE(precio, 0) > 0 OR COALESCE(tiempo, 0) > 0)
       ORDER BY id_habitacion
       LIMIT 1`
    );
    const cajaResult = await client.query<{ id_caja: string }>(
      'SELECT id_caja FROM cajas WHERE estado = 1 ORDER BY fecha_apertura DESC LIMIT 1'
    );

    const actorId = actorResult.rows[0]?.id_usuario;
    anfitriona = hostessResult.rows[0];
    habitacion = roomResult.rows[0];
    const cajaId = cajaResult.rows[0]?.id_caja;
    if (!actorId || !anfitriona || !habitacion || !cajaId) {
      test.skip(
        true,
        'La base local necesita administrador, anfitriona disponible, habitación sin comisión y caja abierta'
      );
    }

    const servicePrice = 20_000;
    const roomPrice = Number(habitacion.precio || 0);
    const image = await sharp({
      create: { width: 1, height: 1, channels: 3, background: { r: 34, g: 85, b: 144 } }
    })
      .png()
      .toBuffer();
    const payload = {
      codigo,
      cliente_id: null,
      clientes: [],
      habitacion_id: habitacion.id_habitacion,
      precio_servicio: servicePrice,
      precio_habitacion: roomPrice,
      comision_anfitriona: 0,
      usuarios: [anfitriona.id_usuario],
      anfitrionas_ids: [anfitriona.id_usuario],
      metodo_pago: 'transferencia',
      baucher_foto: `data:image/png;base64,${image.toString('base64')}`,
      tiempo: Number(habitacion.tiempo || 60),
      total: servicePrice + roomPrice,
      iva: 0,
      num_clientes: 1
    };

    const createResponse = await page.request.post(
      new URL('/api/service-requests', BASE).toString(),
      { data: payload }
    );
    const created = await createResponse.json();
    solicitudId = created.data?.id ? String(created.data.id) : undefined;
    expect(createResponse.status(), JSON.stringify(created)).toBe(201);
    expect(created.success).toBe(true);

    const approveResponse = await page.request.patch(
      new URL(`/api/service-requests/${solicitudId}/approve`, BASE).toString(),
      { data: { habitacion_id: habitacion.id_habitacion } }
    );
    const approved = await approveResponse.json();
    servicioId = approved.data?.servicio_id ? String(approved.data.servicio_id) : undefined;
    expect(approveResponse.status(), JSON.stringify(approved)).toBe(200);
    expect(approved.success).toBe(true);
    expect(servicioId).toBeTruthy();

    const requestResult = await client.query<{
      estado: string;
      procesado_por: string;
      fecha_procesamiento: Date | null;
      habitacion_id: string;
      baucher_foto: string;
    }>(
      `SELECT estado, procesado_por, fecha_procesamiento, habitacion_id, baucher_foto
       FROM solicitudes_servicios
       WHERE id_solicitud = $1`,
      [solicitudId]
    );
    expect(requestResult.rows[0]).toMatchObject({
      estado: 'aprobada',
      procesado_por: actorId,
      habitacion_id: habitacion.id_habitacion
    });
    expect(requestResult.rows[0].fecha_procesamiento).toBeTruthy();
    expect(requestResult.rows[0].baucher_foto).not.toMatch(/^data:image\//);

    const serviceResult = await client.query<{
      id_servicio: string;
      habitacion_id: string;
      precio_servicio: number | string;
      precio_habitacion: number | string;
      total: number | string;
      metodo_pago: string;
      caja_id: string;
      created_by: string;
    }>(
      `SELECT id_servicio, habitacion_id, precio_servicio, precio_habitacion, total,
              metodo_pago, caja_id, created_by
       FROM servicios
       WHERE id_servicio = $1`,
      [servicioId]
    );
    expect(serviceResult.rows[0]).toMatchObject({
      id_servicio: servicioId,
      habitacion_id: habitacion.id_habitacion,
      metodo_pago: 'transferencia',
      caja_id: cajaId,
      created_by: actorId
    });
    expect(Number(serviceResult.rows[0].precio_servicio)).toBe(servicePrice);
    expect(Number(serviceResult.rows[0].precio_habitacion)).toBe(roomPrice);
    expect(Number(serviceResult.rows[0].total)).toBe(payload.total);

    const assignmentResult = await client.query<{ usuario_id: string }>(
      `SELECT usuario_id FROM detalle_servicios
       WHERE servicio_id = $1 AND liberado_en IS NULL`,
      [servicioId]
    );
    expect(assignmentResult.rows).toEqual([{ usuario_id: anfitriona.id_usuario }]);

    const commissionResult = await client.query<{ total: number | string }>(
      'SELECT COALESCE(SUM(monto), 0) AS total FROM comisiones WHERE servicio_id = $1',
      [servicioId]
    );
    expect(Number(commissionResult.rows[0].total)).toBe(servicePrice);
  } finally {
    try {
      const serviceRows = servicioId
        ? await client
            .query<{
              id_servicio: string;
              caja_id: string;
              total: number | string;
              iva: number | string;
              metodo_pago: string;
            }>(
              'SELECT id_servicio, caja_id, total, iva, metodo_pago FROM servicios WHERE id_servicio = $1',
              [servicioId]
            )
            .catch(() => ({ rows: [] }))
        : { rows: [] };

      for (const service of serviceRows.rows) {
        const commissionResult = await client.query<{ total: number | string }>(
          'SELECT COALESCE(SUM(monto), 0) AS total FROM comisiones WHERE servicio_id = $1',
          [service.id_servicio]
        );
        const serviceTotal = Number(service.total || 0);
        const iva = Number(service.iva || 0);
        const commission = Number(commissionResult.rows[0]?.total || 0);
        await client.query(
          'DELETE FROM detalle_comisiones WHERE comision_id IN (SELECT id_comision FROM comisiones WHERE servicio_id = $1)',
          [service.id_servicio]
        );
        await client.query('DELETE FROM detalle_servicios WHERE servicio_id = $1', [
          service.id_servicio
        ]);
        await client.query('DELETE FROM comisiones WHERE servicio_id = $1', [service.id_servicio]);
        await client.query(
          `UPDATE cajas
           SET servicio = servicio - $1,
               transferencia = transferencia - $2,
               iva = iva - $3,
               comision = comision - $4
           WHERE id_caja = $5`,
          [
            serviceTotal - iva,
            service.metodo_pago === 'transferencia' ? serviceTotal - iva : 0,
            iva,
            commission,
            service.caja_id
          ]
        );
        await client.query('DELETE FROM audit_logs WHERE resource_id = $1', [service.id_servicio]);
        await client.query('DELETE FROM servicios WHERE id_servicio = $1', [service.id_servicio]);
        if (habitacion)
          await client.query('UPDATE habitaciones SET estado = $1 WHERE id_habitacion = $2', [
            habitacion.estado,
            habitacion.id_habitacion
          ]);
        if (anfitriona)
          await client.query('UPDATE usuarios SET estado_servicio = $1 WHERE id_usuario = $2', [
            anfitriona.estado_servicio,
            anfitriona.id_usuario
          ]);
      }

      const createdRows = await client
        .query<{ id_solicitud: string; baucher_foto: string | null; codigo: string }>(
          'SELECT id_solicitud, baucher_foto, codigo FROM solicitudes_servicios WHERE codigo = $1',
          [codigo]
        )
        .catch(() => ({ rows: [] }));
      for (const row of createdRows.rows) {
        await client.query('DELETE FROM audit_logs WHERE resource_id = $1', [row.id_solicitud]);
        await client.query('DELETE FROM solicitudes_servicios WHERE id_solicitud = $1', [
          row.id_solicitud
        ]);
        if (row.baucher_foto) await eliminarFotoBaucher(row.baucher_foto, 'order', { codigo });
      }
    } finally {
      await client.end().catch(() => {});
    }
  }
});

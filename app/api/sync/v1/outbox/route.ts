import { SyncOutboxQuerySchema } from '@/modules/sincronizacion/contracts';
import {
  autenticarSolicitudDePeer,
  listarEventosPendientes,
  registrarIntentoEntrega
} from '@/modules/sincronizacion';
import logger from '@/lib/utils/logger';
import { readSyncRequestBody } from '../request-utils';

export const runtime = 'nodejs';

export async function POST(request: Request): Promise<Response> {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    return Response.json({ success: false, error: 'unsupported_media_type' }, { status: 415 });
  }

  try {
    const body = await readSyncRequestBody(request);
    if (body === null) {
      return Response.json({ success: false, error: 'payload_too_large' }, { status: 413 });
    }
    if (!(await autenticarSolicitudDePeer(request, body))) {
      return Response.json(
        { success: false, error: 'unauthorized_peer' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(body);
    } catch {
      return Response.json({ success: false, error: 'invalid_json' }, { status: 400 });
    }
    const parsedQuery = SyncOutboxQuerySchema.safeParse(parsedBody);
    if (!parsedQuery.success) {
      return Response.json({ success: false, error: 'invalid_outbox_query' }, { status: 400 });
    }

    const events = await listarEventosPendientes(parsedQuery.data.limit);
    await registrarIntentoEntrega(events.map(event => event.eventId));
    return Response.json(
      { success: true, data: { events } },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    logger.error('[Sync] No se pudo consultar el outbox del peer:', error);
    return Response.json({ success: false, error: 'sync_outbox_failed' }, { status: 500 });
  }
}

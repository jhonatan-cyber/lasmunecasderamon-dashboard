import { SyncEventBatchSchema } from '@/modules/sincronizacion/contracts';
import { autenticarSolicitudDePeer, recibirEventosSincronizacion } from '@/modules/sincronizacion';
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
    const parsedBatch = SyncEventBatchSchema.safeParse(parsedBody);
    if (!parsedBatch.success) {
      return Response.json({ success: false, error: 'invalid_event_batch' }, { status: 400 });
    }

    const result = await recibirEventosSincronizacion(parsedBatch.data.events);
    return Response.json(
      { success: true, data: result },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    logger.error('[Sync] No se pudo recibir el lote de eventos:', error);
    return Response.json({ success: false, error: 'sync_receive_failed' }, { status: 500 });
  }
}

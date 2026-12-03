import { SyncAcknowledgementSchema } from '@/modules/sincronizacion/contracts';
import { autenticarSolicitudDePeer, confirmarEntregaEventos } from '@/modules/sincronizacion';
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
    const parsedAcknowledgement = SyncAcknowledgementSchema.safeParse(parsedBody);
    if (!parsedAcknowledgement.success) {
      return Response.json({ success: false, error: 'invalid_acknowledgement' }, { status: 400 });
    }

    await confirmarEntregaEventos(
      parsedAcknowledgement.data.receivedEventIds,
      parsedAcknowledgement.data.conflictedEventIds
    );
    return Response.json({ success: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    logger.error('[Sync] No se pudo guardar el ACK del peer:', error);
    return Response.json({ success: false, error: 'sync_ack_failed' }, { status: 500 });
  }
}

import { timingSafeEqual } from 'node:crypto';
import { ejecutarRelaySincronizacion } from '@/workflows/sincronizacion-relay';
import logger from '@/lib/utils/logger';

export const runtime = 'nodejs';

function hasValidTriggerToken(request: Request): boolean {
  const expected = process.env.SYNC_RELAY_TRIGGER_TOKEN;
  const authorization = request.headers.get('authorization') ?? '';
  if (!expected || expected.length < 64 || !authorization.startsWith('Bearer ')) return false;
  const supplied = Buffer.from(authorization.slice('Bearer '.length));
  const expectedBytes = Buffer.from(expected);
  return supplied.length === expectedBytes.length && timingSafeEqual(supplied, expectedBytes);
}

export async function POST(request: Request): Promise<Response> {
  if (!hasValidTriggerToken(request)) {
    return Response.json(
      { success: false, error: 'unauthorized_relay_trigger' },
      { status: 401, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  try {
    const result = await ejecutarRelaySincronizacion();
    return Response.json(
      { success: true, data: result },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    logger.error('[Sync] Falló el envío del outbox:', error);
    return Response.json(
      { success: false, error: 'sync_delivery_failed' },
      { status: 502, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}

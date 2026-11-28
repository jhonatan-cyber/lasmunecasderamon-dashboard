import 'server-only';

import { readFileSync } from 'node:fs';
import { request as httpsRequest } from 'node:https';
import {
  confirmarEntregaEventos,
  crearFirmaSync,
  listarEventosPendientes,
  obtenerIdentidadLocal,
  recibirEventosSincronizacion,
  registrarIntentoEntrega
} from '@/modules/sincronizacion';
import {
  SyncOutboxBatchSchema,
  SyncReceiveResultSchema,
  type SyncEvent,
  type SyncNodeIdentity
} from '@/modules/sincronizacion/contracts';

const MAX_BATCH_BYTES = 900 * 1024;
const MAX_RESPONSE_BYTES = 1024 * 1024;

function requiredSetting(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} must be configured for sync relay.`);
  return value;
}

function createBatch(events: SyncEvent[]): { events: SyncEvent[]; body: string } {
  const selected: SyncEvent[] = [];
  for (const event of events) {
    const candidate = [...selected, event];
    const body = JSON.stringify({ events: candidate });
    if (Buffer.byteLength(body, 'utf8') > MAX_BATCH_BYTES) break;
    selected.push(event);
  }
  if (selected.length === 0)
    throw new Error('The first pending event exceeds the relay batch limit.');
  return { events: selected, body: JSON.stringify({ events: selected }) };
}

function sendSyncRequest(url: URL, body: string, identity: SyncNodeIdentity): Promise<unknown> {
  const secret = requiredSetting('SYNC_SHARED_SECRET');
  if (secret.length < 64)
    throw new Error('SYNC_SHARED_SECRET must contain at least 64 characters.');
  const timestamp = String(Date.now());
  const signature = crearFirmaSync({
    secret,
    timestamp,
    method: 'POST',
    pathname: url.pathname,
    nodeSlot: identity.nodeSlot,
    body
  });
  const ca = readFileSync(requiredSetting('SYNC_MTLS_CA_FILE'));
  const cert = readFileSync(requiredSetting('SYNC_MTLS_CERT_FILE'));
  const key = readFileSync(requiredSetting('SYNC_MTLS_KEY_FILE'));

  return new Promise((resolve, reject) => {
    const outbound = httpsRequest(
      url,
      {
        method: 'POST',
        ca,
        cert,
        key,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body, 'utf8'),
          'X-Sync-Origin-Node': identity.nodeId,
          'X-Sync-Node-Slot': String(identity.nodeSlot),
          'X-Sync-Timestamp': timestamp,
          'X-Sync-Signature': signature,
          Connection: 'close'
        }
      },
      response => {
        const chunks: Buffer[] = [];
        let responseBytes = 0;
        response.on('data', (chunk: Buffer | string) => {
          const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          responseBytes += bytes.byteLength;
          if (responseBytes > MAX_RESPONSE_BYTES) {
            response.destroy(new Error('Sync peer response exceeds the limit.'));
            return;
          }
          chunks.push(bytes);
        });
        response.on('end', () => {
          if (response.statusCode !== 200) {
            reject(new Error(`Sync peer returned HTTP ${response.statusCode ?? 'unknown'}.`));
            return;
          }
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown);
          } catch {
            reject(new Error('Sync peer returned invalid JSON.'));
          }
        });
        response.on('error', reject);
      }
    );
    outbound.setTimeout(15_000, () => outbound.destroy(new Error('Sync peer request timed out.')));
    outbound.on('error', reject);
    outbound.end(body);
  });
}

function validateAcknowledgement(
  response: unknown,
  sentEvents: SyncEvent[]
): { receivedEventIds: string[]; conflictedEventIds: string[] } {
  if (
    typeof response !== 'object' ||
    response === null ||
    !('success' in response) ||
    response.success !== true
  ) {
    throw new Error('Sync peer did not confirm durable receipt.');
  }
  const parsed = SyncReceiveResultSchema.safeParse('data' in response ? response.data : undefined);
  if (!parsed.success) throw new Error('Sync peer returned an invalid receipt.');

  const received = parsed.data.receivedEventIds;
  const conflicted = parsed.data.conflictedEventIds;
  const acknowledgedIds = [...received, ...conflicted];
  const sentIds = new Set(sentEvents.map(event => event.eventId));
  if (
    acknowledgedIds.length !== sentIds.size ||
    new Set(acknowledgedIds).size !== acknowledgedIds.length ||
    acknowledgedIds.some(eventId => !sentIds.has(eventId))
  ) {
    throw new Error('Sync peer receipt does not match the delivered batch.');
  }
  return { receivedEventIds: received, conflictedEventIds: conflicted };
}

function responseData(response: unknown): unknown {
  if (
    typeof response !== 'object' ||
    response === null ||
    !('success' in response) ||
    response.success !== true
  ) {
    throw new Error('Sync peer did not confirm the request.');
  }
  return 'data' in response ? response.data : undefined;
}

export async function ejecutarRelaySincronizacion(): Promise<{
  state: 'idle' | 'delivered';
  sent: number;
  received: number;
  conflicted: number;
}> {
  const peerUrl = new URL(requiredSetting('SYNC_PEER_URL'));
  if (
    peerUrl.protocol !== 'https:' ||
    peerUrl.pathname !== '/api/sync/v1/events' ||
    peerUrl.search ||
    peerUrl.username ||
    peerUrl.password
  ) {
    throw new Error(
      'SYNC_PEER_URL must be an HTTPS sync events endpoint without query or credentials.'
    );
  }

  const pending = await listarEventosPendientes(100);
  const identity = await obtenerIdentidadLocal();
  let sent = 0;
  let received = 0;
  let conflicted = 0;
  if (pending.length > 0) {
    const batch = createBatch(pending);
    const eventIds = batch.events.map(event => event.eventId);
    await registrarIntentoEntrega(eventIds);
    const response = await sendSyncRequest(peerUrl, batch.body, identity);
    const acknowledgement = validateAcknowledgement(response, batch.events);
    await confirmarEntregaEventos(
      acknowledgement.receivedEventIds,
      acknowledgement.conflictedEventIds
    );
    sent = batch.events.length;
    received += acknowledgement.receivedEventIds.length;
    conflicted += acknowledgement.conflictedEventIds.length;
  }

  const outboxUrl = new URL(peerUrl);
  outboxUrl.pathname = '/api/sync/v1/outbox';
  const outboxBody = JSON.stringify({ limit: 20 });
  const outboxResponse = await sendSyncRequest(outboxUrl, outboxBody, identity);
  const remoteOutbox = SyncOutboxBatchSchema.safeParse(responseData(outboxResponse));
  if (!remoteOutbox.success) throw new Error('Sync peer returned an invalid outbox batch.');

  let receivedFromPeer = 0;
  let conflictsFromPeer = 0;
  if (remoteOutbox.data.events.length > 0) {
    const localReceipt = await recibirEventosSincronizacion(remoteOutbox.data.events);
    const checkedReceipt = validateAcknowledgement(
      { success: true, data: localReceipt },
      remoteOutbox.data.events
    );
    const ackUrl = new URL(peerUrl);
    ackUrl.pathname = '/api/sync/v1/ack';
    const ackResponse = await sendSyncRequest(ackUrl, JSON.stringify(checkedReceipt), identity);
    responseData(ackResponse);
    receivedFromPeer = checkedReceipt.receivedEventIds.length;
    conflictsFromPeer = checkedReceipt.conflictedEventIds.length;
  }

  received += receivedFromPeer;
  conflicted += conflictsFromPeer;
  return {
    state: sent > 0 || received > 0 || conflicted > 0 ? 'delivered' : 'idle',
    sent,
    received,
    conflicted
  };
}

import { randomUUID } from 'node:crypto';
import { query, withTransaction } from '@/lib/database/db';
import type {
  SyncEvent,
  SyncEventDraft,
  SyncNodeIdentity,
  SyncOutboxResult,
  SyncReceiveResult,
  SyncTransaction
} from '../contracts';

interface NodeRow {
  node_id: string;
  node_name: string;
  is_local: boolean;
  node_slot: number;
}

interface InboxRow {
  event_id: string;
  origin_node_id: string;
  source_sequence: string;
  entity_type: string;
  entity_id: string;
  operation: SyncEvent['operation'];
  schema_version: number;
  occurred_at: Date;
  device_date: string;
  idempotency_key: string;
  base_version: string | null;
  event_payload: Record<string, unknown>;
  status: 'received' | 'applied' | 'conflict';
  same_event: boolean;
}

interface OutboxRow {
  event_id: string;
  local_sequence: string;
  origin_node_id: string;
  entity_type: string;
  entity_id: string;
  operation: SyncEvent['operation'];
  schema_version: number;
  occurred_at: Date;
  device_date: string;
  idempotency_key: string;
  base_version: string | null;
  event_payload: Record<string, unknown>;
  status: 'pending' | 'acknowledged' | 'conflict';
  same_event: boolean;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function configuredUuid(name: 'SYNC_NODE_ID' | 'SYNC_PEER_NODE_ID'): string {
  const value = process.env[name]?.trim().toLowerCase();
  if (!value || !UUID_PATTERN.test(value)) {
    throw new Error(`${name} must be configured with a UUID.`);
  }
  return value;
}

function configuredSlot(name: 'SYNC_NODE_SLOT' | 'SYNC_PEER_NODE_SLOT'): number {
  const value = process.env[name];
  if (value !== '0' && value !== '1') throw new Error(`${name} must be configured as 0 or 1.`);
  return Number(value);
}

async function ensureLocalNode(trx: SyncTransaction): Promise<SyncNodeIdentity> {
  const nodeId = configuredUuid('SYNC_NODE_ID');
  const nodeSlot = configuredSlot('SYNC_NODE_SLOT');
  if (nodeSlot === configuredSlot('SYNC_PEER_NODE_SLOT')) {
    throw new Error('Local and peer nodes must use different sequence slots.');
  }
  const nodeName = (process.env.SYNC_NODE_NAME || 'node').trim().slice(0, 80);
  const inserted = await trx<NodeRow[]>(
    `INSERT INTO sync_nodes (node_id, node_name, is_local, node_slot)
     VALUES (?, ?, true, ?)
     ON CONFLICT (node_id) DO NOTHING
     RETURNING node_id, node_name, is_local, node_slot`,
    [nodeId, nodeName, nodeSlot]
  );
  const rows =
    inserted.length > 0
      ? inserted
      : await trx<NodeRow[]>(
          `SELECT node_id, node_name, is_local, node_slot
           FROM sync_nodes
           WHERE node_id = ?
           FOR UPDATE`,
          [nodeId]
        );
  const identity = rows[0];
  if (!identity || !identity.is_local || identity.node_slot !== nodeSlot) {
    throw new Error('Configured SYNC_NODE_ID is already registered as a peer node.');
  }
  const allocation = await trx<Array<{ node_id: string; node_slot: number }>>(
    `SELECT node_id, node_slot
     FROM sync_node_sequence_allocations
     WHERE singleton_key = 1
     FOR UPDATE`
  );
  if (
    allocation[0]?.node_id !== nodeId ||
    allocation[0]?.node_slot !== configuredSlot('SYNC_NODE_SLOT')
  ) {
    throw new Error('Configure non-overlapping ID sequences before enabling node synchronization.');
  }
  return { nodeId: identity.node_id, nodeName: identity.node_name, nodeSlot: identity.node_slot };
}

async function ensurePeerNode(trx: SyncTransaction, peerNodeId: string): Promise<void> {
  const peerName = (process.env.SYNC_PEER_NODE_NAME || 'peer').trim().slice(0, 80);
  const peerSlot = configuredSlot('SYNC_PEER_NODE_SLOT');
  await trx<NodeRow[]>(
    `INSERT INTO sync_nodes (node_id, node_name, is_local, node_slot)
     VALUES (?, ?, false, ?)
     ON CONFLICT (node_id) DO NOTHING
     RETURNING node_id`,
    [peerNodeId, peerName, peerSlot]
  );
  const rows = await trx<NodeRow[]>(
    `SELECT node_id, is_local, node_slot FROM sync_nodes WHERE node_id = ? FOR UPDATE`,
    [peerNodeId]
  );
  if (!rows[0] || rows[0].is_local || rows[0].node_slot !== peerSlot) {
    throw new Error('Configured SYNC_PEER_NODE_ID is not a distinct peer.');
  }
}

export async function obtenerIdentidadLocal(): Promise<SyncNodeIdentity> {
  return withTransaction(trx => ensureLocalNode(trx));
}

function inboxEnvelope(row: InboxRow): Record<string, unknown> {
  return {
    eventId: row.event_id,
    sequence: row.source_sequence,
    originNodeId: row.origin_node_id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    operation: row.operation,
    schemaVersion: row.schema_version,
    occurredAt: row.occurred_at.toISOString(),
    deviceDate: row.device_date,
    idempotencyKey: row.idempotency_key,
    baseVersion: row.base_version,
    payload: row.event_payload
  };
}

async function persistTransportConflict(
  trx: SyncTransaction,
  existing: InboxRow,
  incoming: SyncEvent
): Promise<void> {
  await trx(
    `INSERT INTO sync_conflicts (
       conflict_id, conflict_type, entity_type, entity_id,
       event_a_id, event_b_id, payload_a, payload_b
     ) VALUES (?, 'transport_identity_collision', ?, ?, ?, ?, ?::jsonb, ?::jsonb)
     ON CONFLICT (conflict_type, event_a_id, event_b_id) DO NOTHING`,
    [
      randomUUID(),
      incoming.entityType,
      incoming.entityId,
      existing.event_id,
      incoming.eventId,
      JSON.stringify(inboxEnvelope(existing)),
      JSON.stringify(incoming)
    ]
  );
  await trx(`UPDATE sync_inbox SET status = 'conflict' WHERE event_id = ?`, [existing.event_id]);
}

async function receiveOne(
  trx: SyncTransaction,
  event: SyncEvent
): Promise<'received' | 'conflict'> {
  const inserted = await trx<Array<{ event_id: string }>>(
    `INSERT INTO sync_inbox (
       event_id, origin_node_id, source_sequence, entity_type, entity_id,
       operation, schema_version, occurred_at, device_date, idempotency_key,
       base_version, event_payload
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb)
     ON CONFLICT DO NOTHING
     RETURNING event_id`,
    [
      event.eventId,
      event.originNodeId,
      event.sequence,
      event.entityType,
      event.entityId,
      event.operation,
      event.schemaVersion,
      event.occurredAt,
      event.deviceDate,
      event.idempotencyKey,
      event.baseVersion,
      JSON.stringify(event.payload)
    ]
  );
  if (inserted.length > 0) return 'received';

  const existingRows = await trx<InboxRow[]>(
    `SELECT event_id, origin_node_id, source_sequence::text AS source_sequence,
       entity_type, entity_id, operation, schema_version, occurred_at, device_date,
       idempotency_key, base_version, event_payload, status,
       (event_id = ? AND origin_node_id = ? AND source_sequence = ?
         AND entity_type = ? AND entity_id = ? AND operation = ?
         AND schema_version = ? AND occurred_at = ? AND device_date = ?
         AND idempotency_key = ? AND base_version IS NOT DISTINCT FROM ?
         AND event_payload = ?::jsonb) AS same_event
     FROM sync_inbox
     WHERE event_id = ? OR (origin_node_id = ? AND
       (source_sequence = ? OR idempotency_key = ?))
     ORDER BY CASE WHEN event_id = ? THEN 0 ELSE 1 END
     LIMIT 1
     FOR UPDATE`,
    [
      event.eventId,
      event.originNodeId,
      event.sequence,
      event.entityType,
      event.entityId,
      event.operation,
      event.schemaVersion,
      event.occurredAt,
      event.deviceDate,
      event.idempotencyKey,
      event.baseVersion,
      JSON.stringify(event.payload),
      event.eventId,
      event.originNodeId,
      event.sequence,
      event.idempotencyKey,
      event.eventId
    ]
  );
  const existing = existingRows[0];
  if (!existing)
    throw new Error('Inbox conflict could not be loaded after a unique-key collision.');
  if (existing.same_event) return existing.status === 'conflict' ? 'conflict' : 'received';
  await persistTransportConflict(trx, existing, event);
  return 'conflict';
}

export async function recibirEventosSincronizacion(
  events: SyncEvent[]
): Promise<SyncReceiveResult> {
  const localNodeId = configuredUuid('SYNC_NODE_ID');
  const peerNodeId = configuredUuid('SYNC_PEER_NODE_ID');
  if (peerNodeId === localNodeId || events.some(event => event.originNodeId !== peerNodeId)) {
    throw new Error('Sync event origin does not match the configured peer.');
  }

  return withTransaction(async trx => {
    await ensureLocalNode(trx);
    await ensurePeerNode(trx, peerNodeId);
    await trx(`UPDATE sync_nodes SET last_seen_at = now() WHERE node_id = ?`, [peerNodeId]);
    const result: SyncReceiveResult = { receivedEventIds: [], conflictedEventIds: [] };
    for (const event of events) {
      const state = await receiveOne(trx, event);
      if (state === 'received') result.receivedEventIds.push(event.eventId);
      else result.conflictedEventIds.push(event.eventId);
    }
    return result;
  });
}

export async function encolarEventoSincronizacionEnTransaccion(
  trx: SyncTransaction,
  event: SyncEventDraft
): Promise<SyncOutboxResult> {
  const identity = await ensureLocalNode(trx);
  const eventId = randomUUID();
  const inserted = await trx<Array<{ event_id: string }>>(
    `INSERT INTO sync_outbox (
       event_id, origin_node_id, entity_type, entity_id, operation,
       schema_version, occurred_at, device_date, idempotency_key,
       base_version, event_payload
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb)
     ON CONFLICT (origin_node_id, idempotency_key) DO NOTHING
     RETURNING event_id`,
    [
      eventId,
      identity.nodeId,
      event.entityType,
      event.entityId,
      event.operation,
      event.schemaVersion,
      event.occurredAt,
      event.deviceDate,
      event.idempotencyKey,
      event.baseVersion,
      JSON.stringify(event.payload)
    ]
  );
  if (inserted.length > 0) return { eventId, status: 'pending' };

  const existingRows = await trx<OutboxRow[]>(
    `SELECT event_id, local_sequence::text AS local_sequence, origin_node_id,
       entity_type, entity_id, operation, schema_version, occurred_at,
       device_date, idempotency_key, base_version, event_payload, status,
       (entity_type = ? AND entity_id = ? AND operation = ? AND schema_version = ?
         AND occurred_at = ? AND device_date = ? AND idempotency_key = ?
         AND base_version IS NOT DISTINCT FROM ? AND event_payload = ?::jsonb) AS same_event
     FROM sync_outbox
     WHERE origin_node_id = ? AND idempotency_key = ?
     FOR UPDATE`,
    [
      event.entityType,
      event.entityId,
      event.operation,
      event.schemaVersion,
      event.occurredAt,
      event.deviceDate,
      event.idempotencyKey,
      event.baseVersion,
      JSON.stringify(event.payload),
      identity.nodeId,
      event.idempotencyKey
    ]
  );
  const existing = existingRows[0];
  if (!existing) throw new Error('Outbox idempotency conflict could not be loaded.');
  if (existing.same_event) return { eventId: existing.event_id, status: existing.status };

  await trx(
    `INSERT INTO sync_conflicts (
       conflict_id, conflict_type, entity_type, entity_id,
       event_a_id, event_b_id, payload_a, payload_b
     ) VALUES (?, 'outbox_idempotency_collision', ?, ?, ?, ?, ?::jsonb, ?::jsonb)
     ON CONFLICT (conflict_type, event_a_id, event_b_id) DO NOTHING`,
    [
      randomUUID(),
      event.entityType,
      event.entityId,
      existing.event_id,
      eventId,
      JSON.stringify({
        eventId: existing.event_id,
        sequence: existing.local_sequence,
        originNodeId: existing.origin_node_id,
        entityType: existing.entity_type,
        entityId: existing.entity_id,
        operation: existing.operation,
        schemaVersion: existing.schema_version,
        occurredAt: existing.occurred_at.toISOString(),
        deviceDate: existing.device_date,
        idempotencyKey: existing.idempotency_key,
        baseVersion: existing.base_version,
        payload: existing.event_payload
      }),
      JSON.stringify({ eventId, originNodeId: identity.nodeId, ...event })
    ]
  );
  await trx(`UPDATE sync_outbox SET status = 'conflict' WHERE event_id = ?`, [existing.event_id]);
  return { eventId, status: 'conflict' };
}

export async function encolarEventoSincronizacion(
  event: SyncEventDraft
): Promise<SyncOutboxResult> {
  return withTransaction(trx => encolarEventoSincronizacionEnTransaccion(trx, event));
}

export async function listarEventosPendientes(limite = 100): Promise<SyncEvent[]> {
  const identity = await obtenerIdentidadLocal();
  const safeLimit = Math.max(1, Math.min(100, Math.trunc(limite)));
  const rows = await query<OutboxRow[]>(
    `SELECT event_id, local_sequence::text AS local_sequence, origin_node_id,
       entity_type, entity_id, operation, schema_version, occurred_at,
       device_date, idempotency_key, base_version, event_payload, status
     FROM sync_outbox
     WHERE origin_node_id = ? AND status = 'pending'
     ORDER BY local_sequence
     LIMIT ?`,
    [identity.nodeId, safeLimit]
  );
  return rows.map(row => ({
    eventId: row.event_id,
    sequence: row.local_sequence,
    originNodeId: row.origin_node_id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    operation: row.operation,
    schemaVersion: row.schema_version,
    occurredAt: row.occurred_at.toISOString(),
    deviceDate: row.device_date,
    idempotencyKey: row.idempotency_key,
    baseVersion: row.base_version,
    payload: row.event_payload
  }));
}

export async function registrarIntentoEntrega(eventIds: string[]): Promise<void> {
  if (eventIds.length === 0) return;
  await query(
    `UPDATE sync_outbox
     SET attempts = attempts + 1, last_attempt_at = now()
     WHERE event_id IN (?) AND status = 'pending'`,
    [eventIds]
  );
}

export async function confirmarEntregaEventos(
  receivedEventIds: string[],
  conflictedEventIds: string[]
): Promise<void> {
  const allIds = [...new Set([...receivedEventIds, ...conflictedEventIds])];
  if (allIds.length === 0) return;
  await withTransaction(async trx => {
    await ensurePeerNode(trx, configuredUuid('SYNC_PEER_NODE_ID'));
    const acknowledged =
      receivedEventIds.length > 0
        ? await trx<Array<{ local_sequence: string }>>(
            `UPDATE sync_outbox
             SET status = 'acknowledged', acknowledged_at = now()
             WHERE event_id IN (?) AND status = 'pending'
             RETURNING local_sequence::text AS local_sequence`,
            [receivedEventIds]
          )
        : [];
    if (conflictedEventIds.length > 0) {
      await trx(
        `UPDATE sync_outbox SET status = 'conflict'
         WHERE event_id IN (?) AND status = 'pending'`,
        [conflictedEventIds]
      );
    }
    const cursorRows = await trx<Array<{ acknowledged_sequence: string }>>(
      `INSERT INTO sync_peer_cursors (peer_node_id, acknowledged_sequence)
       VALUES (?, ?)
       ON CONFLICT (peer_node_id) DO UPDATE
         SET acknowledged_sequence = GREATEST(
           sync_peer_cursors.acknowledged_sequence,
           EXCLUDED.acknowledged_sequence
         ), updated_at = now()
       RETURNING acknowledged_sequence::text AS acknowledged_sequence`,
      [
        configuredUuid('SYNC_PEER_NODE_ID'),
        acknowledged
          .reduce(
            (maximum, row) =>
              BigInt(row.local_sequence) > maximum ? BigInt(row.local_sequence) : maximum,
            0n
          )
          .toString()
      ]
    );
    if (cursorRows.length === 0) throw new Error('Sync cursor could not be advanced.');
    const conflictRows =
      conflictedEventIds.length > 0
        ? await trx<Array<{ local_sequence: string }>>(
            `SELECT local_sequence::text AS local_sequence
             FROM sync_outbox
             WHERE event_id IN (?) AND origin_node_id = ? AND status = 'conflict'`,
            [conflictedEventIds, configuredUuid('SYNC_NODE_ID')]
          )
        : [];
    if (conflictRows.length > 0) {
      const maximum = conflictRows.reduce(
        (value, row) => (BigInt(row.local_sequence) > value ? BigInt(row.local_sequence) : value),
        BigInt(cursorRows[0].acknowledged_sequence)
      );
      await trx(
        `UPDATE sync_peer_cursors SET acknowledged_sequence = GREATEST(acknowledged_sequence, ?), updated_at = now()
         WHERE peer_node_id = ?`,
        [maximum.toString(), configuredUuid('SYNC_PEER_NODE_ID')]
      );
    }
  });
}

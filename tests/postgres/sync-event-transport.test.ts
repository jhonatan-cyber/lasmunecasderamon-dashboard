import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import db, { query } from '@/lib/database/db';
import {
  confirmarEntregaEventos,
  encolarEventoSincronizacion,
  listarEventosPendientes,
  recibirEventosSincronizacion,
  registrarIntentoEntrega
} from '@/modules/sincronizacion';
import type { SyncEvent, SyncEventDraft } from '@/modules/sincronizacion/contracts';
import { SYNC_PROTOCOL_VERSION } from '@/modules/sincronizacion/contracts';

const localNodeId = randomUUID();
const peerNodeId = randomUUID();
const receivedEventId = randomUUID();
const incomingSequenceCollisionId = randomUUID();
const eventIdempotencyKey = `sync-test-${randomUUID()}`;
const localNodeName = 'sync-test-local';
const peerNodeName = 'sync-test-peer';
const savedEnvironment = new Map<string, string | undefined>();
let environmentRestored = false;
let outgoingEventId = '';

function setSyncEnvironment(name: string, value: string): void {
  if (!savedEnvironment.has(name)) savedEnvironment.set(name, process.env[name]);
  process.env[name] = value;
}

function restoreEnvironment(): void {
  if (environmentRestored) return;
  for (const [name, value] of savedEnvironment) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  environmentRestored = true;
}

async function cleanTransportTestRows(): Promise<void> {
  const nodes = await query<{ node_id: string }[]>(
    'SELECT node_id FROM sync_nodes WHERE node_name IN (?, ?)',
    [localNodeName, peerNodeName]
  );
  const nodeIds = nodes.map(node => node.node_id);
  if (nodeIds.length === 0) return;

  const events = await query<{ event_id: string }[]>(
    `SELECT event_id FROM sync_outbox WHERE origin_node_id IN (?)
     UNION
     SELECT event_id FROM sync_inbox WHERE origin_node_id IN (?)`,
    [nodeIds, nodeIds]
  );
  const eventIds = events.map(event => event.event_id);
  if (eventIds.length > 0) {
    await query('DELETE FROM sync_conflicts WHERE event_a_id IN (?) OR event_b_id IN (?)', [
      eventIds,
      eventIds
    ]);
  }
  await query('DELETE FROM sync_peer_cursors WHERE peer_node_id IN (?)', [nodeIds]);
  await query('DELETE FROM sync_inbox WHERE origin_node_id IN (?)', [nodeIds]);
  await query('DELETE FROM sync_outbox WHERE origin_node_id IN (?)', [nodeIds]);
  await query('DELETE FROM sync_node_sequence_state WHERE node_id IN (?)', [nodeIds]);
  await query('DELETE FROM sync_node_sequence_allocations WHERE node_id IN (?)', [nodeIds]);
  await query('DELETE FROM sync_nodes WHERE node_id IN (?)', [nodeIds]);
}

const incomingEvent: SyncEvent = {
  eventId: receivedEventId,
  sequence: '1',
  originNodeId: peerNodeId,
  entityType: 'orders.order',
  entityId: 'sync-transport-test-order',
  operation: 'create',
  schemaVersion: SYNC_PROTOCOL_VERSION,
  occurredAt: '2026-11-28T10:00:00.000Z',
  deviceDate: '2026-11-28',
  idempotencyKey: `sync-test-inbox-${randomUUID()}`,
  baseVersion: null,
  payload: { marker: 'first' }
};

const outgoingEvent: SyncEventDraft = {
  entityType: 'orders.order',
  entityId: 'sync-transport-test-local-order',
  operation: 'create',
  schemaVersion: SYNC_PROTOCOL_VERSION,
  occurredAt: '2026-11-28T10:01:00.000Z',
  deviceDate: '2026-11-28',
  idempotencyKey: eventIdempotencyKey,
  baseVersion: null,
  payload: { marker: 'local' }
};

beforeAll(async () => {
  setSyncEnvironment('SYNC_NODE_ID', localNodeId);
  setSyncEnvironment('SYNC_NODE_SLOT', '0');
  setSyncEnvironment('SYNC_PEER_NODE_ID', peerNodeId);
  setSyncEnvironment('SYNC_PEER_NODE_SLOT', '1');
  setSyncEnvironment('SYNC_NODE_NAME', localNodeName);
  setSyncEnvironment('SYNC_PEER_NODE_NAME', peerNodeName);

  await cleanTransportTestRows();

  const [existing] = await query<{ count: string }[]>(
    'SELECT count(*)::text AS count FROM sync_node_sequence_allocations'
  );
  if (Number(existing.count) > 0) {
    throw new Error('The PostgreSQL transport test requires an unallocated test database.');
  }

  await query(
    `INSERT INTO sync_nodes (node_id, node_name, is_local, node_slot)
     VALUES (?, 'sync-test-local', true, 0), (?, 'sync-test-peer', false, 1)`,
    [localNodeId, peerNodeId]
  );
  await query(
    `INSERT INTO sync_node_sequence_allocations (singleton_key, node_id, node_slot)
     VALUES (1, ?, 0)`,
    [localNodeId]
  );
});

afterAll(async () => {
  try {
    await cleanTransportTestRows();
  } finally {
    restoreEnvironment();
    await db.pool.end();
    globalThis.__lasMunecasPgPool = undefined;
  }
});

describe('durable synchronization transport', () => {
  it('deduplicates retried inbox events and preserves identity collisions', async () => {
    const first = await recibirEventosSincronizacion([incomingEvent]);
    const retry = await recibirEventosSincronizacion([incomingEvent]);
    expect(first.receivedEventIds).toEqual([receivedEventId]);
    expect(retry.receivedEventIds).toEqual([receivedEventId]);

    const changedEvent = { ...incomingEvent, payload: { marker: 'changed' } };
    const conflict = await recibirEventosSincronizacion([changedEvent]);
    const conflictRetry = await recibirEventosSincronizacion([changedEvent]);
    expect(conflict.conflictedEventIds).toEqual([receivedEventId]);
    expect(conflictRetry.conflictedEventIds).toEqual([receivedEventId]);

    const [inboxCount] = await query<{ count: string }[]>(
      'SELECT count(*)::text AS count FROM sync_inbox WHERE event_id = ?',
      [receivedEventId]
    );
    const [conflictCount] = await query<{ count: string }[]>(
      `SELECT count(*)::text AS count FROM sync_conflicts
       WHERE conflict_type = 'transport_identity_collision' AND event_a_id = ? AND event_b_id = ?`,
      [receivedEventId, receivedEventId]
    );
    const [conflictRow] = await query<
      { payload_a: Record<string, unknown>; payload_b: Record<string, unknown> }[]
    >(
      `SELECT payload_a, payload_b FROM sync_conflicts
       WHERE conflict_type = 'transport_identity_collision' AND event_a_id = ? AND event_b_id = ?`,
      [receivedEventId, receivedEventId]
    );
    expect(Number(inboxCount.count)).toBe(1);
    expect(Number(conflictCount.count)).toBe(1);
    expect(conflictRow.payload_a).toMatchObject({ payload: { marker: 'first' } });
    expect(conflictRow.payload_b).toMatchObject({ payload: { marker: 'changed' } });
  });

  it('keeps the first event and records a reused source sequence as a conflict', async () => {
    const conflict = await recibirEventosSincronizacion([
      {
        ...incomingEvent,
        eventId: incomingSequenceCollisionId,
        idempotencyKey: `sync-seq-${randomUUID()}`
      }
    ]);
    expect(conflict.conflictedEventIds).toEqual([incomingSequenceCollisionId]);

    const [row] = await query<{ status: string }[]>(
      'SELECT status FROM sync_inbox WHERE event_id = ?',
      [receivedEventId]
    );
    expect(row.status).toBe('conflict');
  });

  it('makes outbox insertion idempotent and advances the peer cursor after ACK', async () => {
    const first = await encolarEventoSincronizacion(outgoingEvent);
    outgoingEventId = first.eventId;
    const retry = await encolarEventoSincronizacion(outgoingEvent);
    expect(retry).toEqual(first);
    expect(first.status).toBe('pending');

    const pending = await listarEventosPendientes();
    const event = pending.find(item => item.eventId === first.eventId);
    expect(event?.originNodeId).toBe(localNodeId);
    await registrarIntentoEntrega([first.eventId]);
    await confirmarEntregaEventos([first.eventId], []);

    const [outbox] = await query<{ status: string; attempts: number }[]>(
      'SELECT status, attempts FROM sync_outbox WHERE event_id = ?',
      [first.eventId]
    );
    const [cursor] = await query<{ acknowledged_sequence: string }[]>(
      'SELECT acknowledged_sequence::text AS acknowledged_sequence FROM sync_peer_cursors WHERE peer_node_id = ?',
      [peerNodeId]
    );
    expect(outbox.status).toBe('acknowledged');
    expect(outbox.attempts).toBe(1);
    expect(BigInt(cursor.acknowledged_sequence)).toBeGreaterThan(0n);
  });

  it('preserves both payloads when a local idempotency key is reused incompatibly', async () => {
    const conflict = await encolarEventoSincronizacion({
      ...outgoingEvent,
      payload: { marker: 'different' }
    });
    expect(conflict.status).toBe('conflict');

    const [row] = await query<{ status: string }[]>(
      'SELECT status FROM sync_outbox WHERE event_id = ?',
      [outgoingEventId]
    );
    const [conflictRow] = await query<
      { payload_a: Record<string, unknown>; payload_b: Record<string, unknown> }[]
    >(
      `SELECT payload_a, payload_b FROM sync_conflicts
       WHERE conflict_type = 'outbox_idempotency_collision' AND event_a_id = ? AND event_b_id = ?`,
      [outgoingEventId, conflict.eventId]
    );
    expect(row.status).toBe('conflict');
    expect(conflictRow.payload_a).toMatchObject({ payload: { marker: 'local' } });
    expect(conflictRow.payload_b).toMatchObject({ payload: { marker: 'different' } });
  });
});

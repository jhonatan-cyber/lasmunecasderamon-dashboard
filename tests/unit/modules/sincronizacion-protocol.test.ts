import { describe, expect, it } from 'vitest';
import { SyncEventBatchSchema } from '@/modules/sincronizacion/contracts';
import { crearFirmaSync, verificarFirmaSync } from '@/modules/sincronizacion/seguridad/firma';

const event = {
  eventId: '4a9d8a43-92a4-4f2c-8d35-c8f91a7114c1',
  sequence: '1',
  originNodeId: '5c151a30-7645-4db4-bcfb-63a67d9c3787',
  entityType: 'orders.order',
  entityId: 'pedido-1',
  operation: 'create',
  schemaVersion: 1,
  occurredAt: '2026-11-28T10:00:00.000Z',
  deviceDate: '2026-11-28',
  idempotencyKey: 'request-1',
  baseVersion: null,
  payload: { total: 2500 }
} as const;

describe('sync event transport contracts', () => {
  it('accepts a complete event batch', () => {
    expect(SyncEventBatchSchema.safeParse({ events: [event] }).success).toBe(true);
  });

  it('rejects invalid UUIDs, event fields, and oversized batches', () => {
    expect(
      SyncEventBatchSchema.safeParse({ events: [{ ...event, originNodeId: 'not-a-uuid' }] }).success
    ).toBe(false);
    expect(
      SyncEventBatchSchema.safeParse({ events: [{ ...event, unexpected: true }] }).success
    ).toBe(false);
    expect(
      SyncEventBatchSchema.safeParse({ events: Array.from({ length: 101 }, () => event) }).success
    ).toBe(false);
  });
});

describe('sync request signatures', () => {
  const input = {
    secret: 'a'.repeat(64),
    timestamp: String(Date.now()),
    method: 'post',
    pathname: '/api/sync/v1/events',
    nodeSlot: 1,
    body: JSON.stringify({ events: [event] })
  };

  it('accepts a valid signature within the replay window', () => {
    const signature = crearFirmaSync(input);
    expect(verificarFirmaSync({ ...input, signature })).toBe(true);
  });

  it('rejects changed bodies, signatures, and stale timestamps', () => {
    const signature = crearFirmaSync(input);
    expect(verificarFirmaSync({ ...input, body: `${input.body} `, signature })).toBe(false);
    expect(verificarFirmaSync({ ...input, nodeSlot: 0, signature })).toBe(false);
    expect(verificarFirmaSync({ ...input, signature: '0'.repeat(64) })).toBe(false);
    expect(
      verificarFirmaSync({ ...input, timestamp: '1700000000000', signature }, Date.now())
    ).toBe(false);
  });
});

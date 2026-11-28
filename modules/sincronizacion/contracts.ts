import { z } from 'zod';
import type { TransactionQuery } from '@/lib/database/db';

export const SYNC_PROTOCOL_VERSION = 1;

const uuidSchema = z.string().uuid();
const payloadSchema = z.record(z.string(), z.unknown()).superRefine((payload, context) => {
  try {
    const bytes = new TextEncoder().encode(JSON.stringify(payload)).byteLength;
    if (bytes > 32 * 1024) context.addIssue({ code: 'custom', message: 'Payload exceeds 32 KiB.' });
  } catch {
    context.addIssue({ code: 'custom', message: 'Payload must be JSON serializable.' });
  }
});

export const SyncEventSchema = z
  .object({
    eventId: uuidSchema,
    sequence: z.string().regex(/^[1-9]\d*$/),
    originNodeId: uuidSchema,
    entityType: z
      .string()
      .min(1)
      .max(80)
      .regex(/^[a-z][a-z0-9_.-]*$/),
    entityId: z.string().min(1).max(160),
    operation: z.enum(['create', 'update', 'delete']),
    schemaVersion: z.number().int().positive(),
    occurredAt: z.string().datetime({ offset: true }),
    deviceDate: z.iso.date(),
    idempotencyKey: z.string().min(1).max(160),
    baseVersion: z.string().max(512).nullable(),
    payload: payloadSchema
  })
  .strict();

export const SyncEventBatchSchema = z
  .object({ events: z.array(SyncEventSchema).min(1).max(100) })
  .strict()
  .superRefine(({ events }, context) => {
    if (new Set(events.map(event => event.eventId)).size !== events.length) {
      context.addIssue({
        code: 'custom',
        path: ['events'],
        message: 'Duplicate event IDs in batch.'
      });
    }
  });

export const SyncOutboxQuerySchema = z.object({ limit: z.number().int().min(1).max(20) }).strict();

export const SyncOutboxBatchSchema = z
  .object({ events: z.array(SyncEventSchema).max(20) })
  .strict()
  .superRefine(({ events }, context) => {
    if (new Set(events.map(event => event.eventId)).size !== events.length) {
      context.addIssue({
        code: 'custom',
        path: ['events'],
        message: 'Duplicate event IDs in batch.'
      });
    }
  });

export const SyncReceiveResultSchema = z
  .object({
    receivedEventIds: z.array(uuidSchema).max(100),
    conflictedEventIds: z.array(uuidSchema).max(100)
  })
  .strict()
  .superRefine(({ receivedEventIds, conflictedEventIds }, context) => {
    const allIds = [...receivedEventIds, ...conflictedEventIds];
    if (new Set(allIds).size !== allIds.length) {
      context.addIssue({
        code: 'custom',
        message: 'Receipt event IDs must be unique and disjoint.'
      });
    }
  });

export const SyncAcknowledgementSchema = SyncReceiveResultSchema;

export type SyncEvent = z.infer<typeof SyncEventSchema>;
export type SyncEventBatch = z.infer<typeof SyncEventBatchSchema>;
export type SyncOutboxBatch = z.infer<typeof SyncOutboxBatchSchema>;
export type SyncAcknowledgement = z.infer<typeof SyncAcknowledgementSchema>;
export type SyncReceiveResult = z.infer<typeof SyncReceiveResultSchema>;
export type SyncEventDraft = Omit<SyncEvent, 'eventId' | 'sequence' | 'originNodeId'>;
export type SyncTransaction = TransactionQuery;

export interface SyncNodeIdentity {
  nodeId: string;
  nodeName: string;
  nodeSlot: number;
}

export interface SyncOutboxResult {
  eventId: string;
  status: 'pending' | 'acknowledged' | 'conflict';
}

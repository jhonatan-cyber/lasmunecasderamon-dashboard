import { createHmac, timingSafeEqual } from 'node:crypto';
import { obtenerIdentidadLocal } from '../persistencia/repositorio';

const MAX_SKEW_MS = 5 * 60 * 1000;

export interface SyncSignatureInput {
  secret: string;
  timestamp: string;
  method: string;
  pathname: string;
  nodeSlot: number;
  body: string;
}

function signaturePayload(input: Omit<SyncSignatureInput, 'secret'>): string {
  return `${input.timestamp}\n${input.method.toUpperCase()}\n${input.pathname}\n${input.nodeSlot}\n${input.body}`;
}

export function crearFirmaSync(input: SyncSignatureInput): string {
  return createHmac('sha256', input.secret).update(signaturePayload(input)).digest('hex');
}

export function verificarFirmaSync(
  input: SyncSignatureInput & { signature: string },
  now = Date.now()
): boolean {
  if (!/^\d{13}$/.test(input.timestamp) || !/^[a-f0-9]{64}$/i.test(input.signature)) return false;
  const timestamp = Number(input.timestamp);
  if (!Number.isSafeInteger(timestamp) || Math.abs(now - timestamp) > MAX_SKEW_MS) return false;
  const expected = Buffer.from(crearFirmaSync(input), 'hex');
  const received = Buffer.from(input.signature, 'hex');
  return expected.length === received.length && timingSafeEqual(expected, received);
}

export async function autenticarSolicitudDePeer(request: Request, body: string): Promise<boolean> {
  const localNodeId = process.env.SYNC_NODE_ID?.trim().toLowerCase();
  const peerNodeId = process.env.SYNC_PEER_NODE_ID?.trim().toLowerCase();
  const peerNodeSlot = process.env.SYNC_PEER_NODE_SLOT;
  const secret = process.env.SYNC_SHARED_SECRET;
  const originNodeId = request.headers.get('x-sync-origin-node')?.trim().toLowerCase();
  const originNodeSlot = request.headers.get('x-sync-node-slot');
  const timestamp = request.headers.get('x-sync-timestamp') ?? '';
  const signature = request.headers.get('x-sync-signature') ?? '';
  if (
    !localNodeId ||
    !peerNodeId ||
    peerNodeId === localNodeId ||
    !secret ||
    secret.length < 64 ||
    originNodeId !== peerNodeId ||
    (peerNodeSlot !== '0' && peerNodeSlot !== '1') ||
    originNodeSlot !== peerNodeSlot
  ) {
    return false;
  }

  const url = new URL(request.url);
  const signatureIsValid = verificarFirmaSync({
    secret,
    timestamp,
    method: request.method,
    pathname: url.pathname,
    nodeSlot: Number(originNodeSlot),
    body,
    signature
  });
  if (!signatureIsValid) return false;
  const identity = await obtenerIdentidadLocal();
  return identity.nodeId === localNodeId;
}

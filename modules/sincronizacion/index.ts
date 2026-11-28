import 'server-only';

export {
  confirmarEntregaEventos,
  encolarEventoSincronizacion,
  encolarEventoSincronizacionEnTransaccion,
  listarEventosPendientes,
  obtenerIdentidadLocal,
  recibirEventosSincronizacion,
  registrarIntentoEntrega
} from './servicios/servicio';
export { autenticarSolicitudDePeer, crearFirmaSync } from './servicios/servicio';
export type {
  SyncEvent,
  SyncEventBatch,
  SyncEventDraft,
  SyncNodeIdentity,
  SyncOutboxResult,
  SyncReceiveResult,
  SyncTransaction
} from './contracts';
export { SYNC_PROTOCOL_VERSION } from './contracts';
// Consumers import through this public surface, never from persistence internals.

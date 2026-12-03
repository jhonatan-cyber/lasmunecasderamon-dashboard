import * as repositorio from '../persistencia/repositorio';
import * as firma from '../seguridad/firma';

export const confirmarEntregaEventos = (
  ...args: Parameters<typeof repositorio.confirmarEntregaEventos>
) => repositorio.confirmarEntregaEventos(...args);

export const encolarEventoSincronizacion = (
  ...args: Parameters<typeof repositorio.encolarEventoSincronizacion>
) => repositorio.encolarEventoSincronizacion(...args);

export const encolarEventoSincronizacionEnTransaccion = (
  ...args: Parameters<typeof repositorio.encolarEventoSincronizacionEnTransaccion>
) => repositorio.encolarEventoSincronizacionEnTransaccion(...args);

export const listarEventosPendientes = (
  ...args: Parameters<typeof repositorio.listarEventosPendientes>
) => repositorio.listarEventosPendientes(...args);

export const obtenerIdentidadLocal = (
  ...args: Parameters<typeof repositorio.obtenerIdentidadLocal>
) => repositorio.obtenerIdentidadLocal(...args);

export const recibirEventosSincronizacion = (
  ...args: Parameters<typeof repositorio.recibirEventosSincronizacion>
) => repositorio.recibirEventosSincronizacion(...args);

export const registrarIntentoEntrega = (
  ...args: Parameters<typeof repositorio.registrarIntentoEntrega>
) => repositorio.registrarIntentoEntrega(...args);

export const autenticarSolicitudDePeer = (
  ...args: Parameters<typeof firma.autenticarSolicitudDePeer>
) => firma.autenticarSolicitudDePeer(...args);

export const crearFirmaSync = (...args: Parameters<typeof firma.crearFirmaSync>) =>
  firma.crearFirmaSync(...args);

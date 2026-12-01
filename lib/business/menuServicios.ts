import 'server-only';
import { obtenerValorConfiguracion } from '@/modules/configuracion';
import { CLAVE_MOSTRAR_MENU_SERVICIOS } from '@/modules/configuracion/contracts';

export async function menuServiciosVisible(): Promise<boolean> {
  const valor = await obtenerValorConfiguracion(CLAVE_MOSTRAR_MENU_SERVICIOS);
  return valor === null || !['false', '0'].includes(valor.toLowerCase());
}

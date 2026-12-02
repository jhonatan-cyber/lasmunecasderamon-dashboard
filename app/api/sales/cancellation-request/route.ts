import { NextResponse } from 'next/server';
import { withPublicRoute } from '@/lib/api/withRoute';
import { ApiResponse } from '@/lib/api/api-response';
import { getAuth } from '@/lib/auth/auth-app';
import { listarSolicitudesPendientes, obtenerSolicitudPorToken } from '@/modules/ventas';

/**
 * Lectura de solicitudes de anulación de ventas.
 *
 * Con `token` atiende a la página pública de confirmación: el enlace de WhatsApp trae
 * el token de un solo uso y no hay sesión. Con `list=true` alimenta la bandeja interna de
 * devoluciones (`DevolucionesVentasPageClient`), así que exige sesión.
 *
 * La distinción es de seguridad, no de estilo: la consulta del listado devuelve el token
 * de cada solicitud pendiente, y con un token cualquiera se puede confirmar la anulación
 * en `/api/sales/process-cancellation`. Servir ese listado sin sesión entregaba las
 * credenciales de todas las anulaciones pendientes a quien pidiera la ruta.
 */
export const GET = withPublicRoute(async (request: Request) => {
  const { searchParams } = new URL(request.url);
  const token = searchParams.get('token');
  const listAll = searchParams.get('list') === 'true';

  if (!token) {
    if (!listAll) {
      return NextResponse.json({ success: false, message: 'Token invalido' }, { status: 400 });
    }

    const user = await getAuth();
    if (!user) return ApiResponse.unauthorized();

    return NextResponse.json({ success: true, solicitudes: await listarSolicitudesPendientes() });
  }

  const [solicitud] = await obtenerSolicitudPorToken(token);

  if (!solicitud) {
    return NextResponse.json(
      { success: false, message: 'Solicitud no encontrada o ya procesada' },
      { status: 404 }
    );
  }

  return NextResponse.json({ success: true, solicitud });
});

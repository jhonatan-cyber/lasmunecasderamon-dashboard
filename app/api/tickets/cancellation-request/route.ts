import { NextResponse } from 'next/server';
import { withRoute } from '@/lib/api/withRoute';
import { obtenerSolicitudAnulacionEntradaPorToken } from '@/modules/entradas';

/**
 * Retorna los datos de una solicitud de anulación de entrada por token.
 *
 * La usa la página de confirmación para mostrar los detalles antes de que el
 * administrador apruebe o rechace.
 *
 * A diferencia de sus hermanas de venta, servicio y cuenta —que se resuelven con el
 * token de un solo uso y sin sesión— esta exige sesión: la anulación de entradas se
 * autoriza desde el dashboard y su `process-cancellation` exige `entradas.deliver`.
 * Declararlo acá deja la ruta alineada con esa decisión en vez de depender de que el
 * middleware la bloquee por omisión.
 */
export const GET = withRoute({ auth: true, access: 'authenticated' }, async (request: Request) => {
  const { searchParams } = new URL(request.url);
  const token = searchParams.get('token');

  if (!token) {
    return NextResponse.json(
      { success: false, message: 'Token de solicitud no válido' },
      { status: 400 }
    );
  }

  const solicitud = await obtenerSolicitudAnulacionEntradaPorToken(token);
  if (!solicitud) {
    return NextResponse.json(
      { success: false, message: 'Solicitud no encontrada o ya procesada' },
      { status: 404 }
    );
  }

  return NextResponse.json({ success: true, solicitud });
});

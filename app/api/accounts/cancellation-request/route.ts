import { NextResponse } from 'next/server';
import { withPublicRoute } from '@/lib/api/withRoute';
import { obtenerSolicitudAnulacionCuenta } from '@/modules/operacion';

/**
 * Detalle de una solicitud de anulación de cuenta por token de un solo uso.
 * Pública por diseño (la abre el administrador desde el enlace); el wrapper aporta
 * límite de tasa, request id y manejo uniforme de errores.
 */
export const GET = withPublicRoute(async (request: Request) => {
  const { searchParams } = new URL(request.url);
  const token = searchParams.get('token');

  if (!token) {
    return NextResponse.json({ success: false, message: 'Token invalido' }, { status: 400 });
  }

  const rows = await obtenerSolicitudAnulacionCuenta(token);

  if (!rows.length) {
    return NextResponse.json(
      { success: false, message: 'Solicitud no encontrada o ya procesada' },
      { status: 404 }
    );
  }

  return NextResponse.json({ success: true, solicitud: rows[0] });
});

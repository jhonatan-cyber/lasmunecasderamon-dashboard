import { NextResponse } from 'next/server';
import { withPublicRoute } from '@/lib/api/withRoute';
import { ApiResponse } from '@/lib/api/api-response';
import { GratificacionService } from '@/modules/personal';

/**
 * Detalle de una solicitud de gratificación por token, para la página pública de
 * confirmación. Pública por diseño; el wrapper aporta límite de tasa y request id.
 */
export const GET = withPublicRoute(async (request: Request) => {
  try {
    const { searchParams } = new URL(request.url);
    const token = searchParams.get('token');

    if (!token) {
      return ApiResponse.validationError('Token de solicitud no válido');
    }

    const solicitud = await GratificacionService.getSolicitudDetalle(token);
    return NextResponse.json({ success: true, solicitud });
  } catch (error) {
    return ApiResponse.error(error);
  }
});

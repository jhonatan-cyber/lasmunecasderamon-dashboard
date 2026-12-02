import { NextResponse } from 'next/server';
import { withPublicRoute } from '@/lib/api/withRoute';
import { GratificacionService } from '@/modules/personal';
import { ApiResponse } from '@/lib/api/api-response';

/**
 * Aprueba o rechaza una gratificación desde el enlace de un solo uso.
 * Pública por diseño (token en la URL, sin sesión).
 */
export const PUT = withPublicRoute(async (request: Request) => {
  try {
    const { token, accion } = await request.json();

    if (!token || !accion) {
      return ApiResponse.validationError('Token y acción son requeridos');
    }

    if (accion !== 'aprobar' && accion !== 'rechazar') {
      return ApiResponse.validationError('Acción inválida');
    }

    await GratificacionService.processSolicitud(token, accion === 'aprobar' ? 'approve' : 'reject');

    return NextResponse.json({
      success: true,
      message:
        accion === 'aprobar'
          ? 'Gratificación aprobada exitosamente'
          : 'Gratificación rechazada exitosamente'
    });
  } catch (error) {
    return ApiResponse.error(error);
  }
});

import { NextResponse } from 'next/server';
import { withPublicRoute } from '@/lib/api/withRoute';
import { obtenerSolicitudAnulacionCuenta } from '@/modules/operacion';
import { processPendingSolicitud } from '@/workflows/anulaciones-whatsapp';

/**
 * Confirma o rechaza la anulación de una cuenta desde el enlace de WhatsApp.
 * Pública por diseño (token de un solo uso, sin sesión).
 */
export const POST = withPublicRoute(async (request: Request) => {
  const body = await request.json();
  const token = body?.token;
  const action = body?.action as 'confirmar' | 'rechazar';

  if (!token || !['confirmar', 'rechazar'].includes(action)) {
    return NextResponse.json({ success: false, message: 'Solicitud invalida' }, { status: 400 });
  }

  const [solicitud] = await obtenerSolicitudAnulacionCuenta(token);

  if (!solicitud) {
    return NextResponse.json(
      { success: false, message: 'Solicitud no encontrada o ya procesada' },
      { status: 404 }
    );
  }

  await processPendingSolicitud(
    {
      tipo: 'cuenta',
      solicitud_id: solicitud.id,
      id_cuenta: solicitud.cuenta_id,
      codigo: solicitud.codigo,
      cliente_nombre: solicitud.cliente_nombre,
      total: Number(solicitud.total || 0),
      monto: Number(solicitud.monto || 0)
    },
    action
  );

  return NextResponse.json({ success: true });
});

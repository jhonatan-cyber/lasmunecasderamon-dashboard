import { NextResponse } from 'next/server';
import { withRoute } from '@/lib/api/withRoute';
import { ServiceRequestService } from '@/modules/operacion';
import { sendNotificationToAll } from '@/lib/api/sseService';
import { ValidationError } from '@/lib/errors/errors';
import { ServiceRequestCreateSchema } from '@/lib/business/schemas/service-request';
import { AuthenticatedUser } from '@/lib/middleware/auth';

export const GET = withRoute({ auth: true, access: 'authenticated' }, async (request: Request) => {
  const { searchParams } = new URL(request.url);
  const estado = searchParams.get('estado') || undefined;
  const data = await ServiceRequestService.getAll(estado);
  return NextResponse.json({ success: true, data });
});

export const POST = withRoute(
  { auth: true, audit: true, module: 'orders', action: 'write' },
  async (request: Request, { user }) => {
    const body = await request.json();
    const parsedBody = ServiceRequestCreateSchema.safeParse(body);
    if (!parsedBody.success)
      throw new ValidationError(
        parsedBody.error.issues.map(issue => issue.message).join(', '),
        parsedBody.error.issues
      );
    const validatedBody = parsedBody.data;
    const result = await ServiceRequestService.create(
      {
        ...validatedBody,
        cliente_id:
          validatedBody.cliente_id == null
            ? validatedBody.cliente_id
            : String(validatedBody.cliente_id),
        habitacion_id: String(validatedBody.habitacion_id)
      },
      user.id.toString()
    );

    // El aviso viaja con la identidad de quien solicita: el modal que se abre
    // solo con este evento no consulta la base, así que si el nombre no viene
    // acá se muestra "N/A". También lleva `id_solicitud`, que es la clave con la
    // que el modal aprueba o rechaza.
    const solicitadoPorNombre = `${user.name ?? ''} ${user.lastName ?? ''}`.trim();
    sendNotificationToAll('new_service_request', {
      ...validatedBody,
      servicioId: String(result.id),
      id: result.id,
      id_solicitud: result.id,
      solicitado_por: String(user.id),
      solicitado_por_nombre: solicitadoPorNombre || null,
      solicitado_por_nick: user.nick ?? null,
      habitacion_nombre: result.habitacion_nombre,
      cliente_nombre: result.cliente_nombre
    });
    return NextResponse.json({ success: true, data: result }, { status: 201 });
  }
);

export const DELETE = withRoute(
  { auth: true, audit: true, module: 'orders', action: 'delete' },
  async (request: Request) => {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    if (!id) throw new ValidationError('ID requerido');

    await ServiceRequestService.delete(id);
    sendNotificationToAll('service_request_deleted', { id });
    return NextResponse.json({ success: true, message: 'Solicitud eliminada' });
  }
);

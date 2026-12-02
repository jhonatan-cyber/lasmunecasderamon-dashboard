import { NextResponse } from 'next/server';
import { withRoute } from '@/lib/api/withRoute';
import { getAuth } from '@/lib/auth/auth-app';
import { listarResumenAsistencias, registrarAsistenciaManual } from '@/modules/asistencia';

export const GET = withRoute(
  { auth: true, module: 'attendance', action: 'read' },
  async (request: Request) => {
    const { searchParams } = new URL(request.url);
    const resumen = searchParams.get('resumen') === 'true';
    const month = searchParams.get('month');
    const year = searchParams.get('year');

    const data = await listarResumenAsistencias();
    return NextResponse.json({ success: true, data: data || [] });
  }
);

export const POST = withRoute(
  { auth: true, audit: true, module: 'attendance', action: 'write' },
  async (request: Request, { user }) => {
    const body = await request.json();
    const { usuario_id, fecha, hora, estado } = body;

    if (!usuario_id) {
      return NextResponse.json(
        { success: false, message: 'usuario_id es requerido' },
        { status: 400 }
      );
    }

    try {
      const result = await registrarAsistenciaManual(usuario_id, fecha, hora, estado, user);
      return NextResponse.json(result);
    } catch (error: unknown) {
      return NextResponse.json(
        {
          success: false,
          message:
            error instanceof Error && error.message
              ? error.message
              : 'Error al registrar asistencia'
        },
        { status: 500 }
      );
    }
  }
);

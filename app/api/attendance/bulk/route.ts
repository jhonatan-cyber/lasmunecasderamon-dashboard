import { NextResponse } from 'next/server';
import { withRoute } from '@/lib/api/withRoute';
import { registrarAsistenciaMasivaDeHoy } from '@/modules/asistencia';

export const POST = withRoute(
  { auth: true, audit: true, module: 'attendance', action: 'write' },
  async (request: Request) => {
    const forwarded = request.headers.get('x-forwarded-for');
    const ip = forwarded ? forwarded.split(',')[0] : 'unknown';
    try {
      const result = await registrarAsistenciaMasivaDeHoy(ip);
      return NextResponse.json(result);
    } catch (error: unknown) {
      return NextResponse.json(
        {
          success: false,
          message:
            error instanceof Error && error.message ? error.message : 'Error en el registro masivo'
        },
        { status: 500 }
      );
    }
  }
);

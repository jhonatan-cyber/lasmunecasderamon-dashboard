import { NextResponse } from 'next/server';
import { withRoute } from '@/lib/api/withRoute';
import { setRecolector } from '@/modules/asistencia';

export const PUT = withRoute<{ id: string }>(
  { auth: true, access: 'administrator', audit: true },
  async (request: Request, { params }) => {
    const { id } = await params;
    const body = await request.json();
    const encender = Boolean(body?.encender);

    const resultado = await setRecolector(id, encender);

    if (!resultado.success) {
      return NextResponse.json(
        { success: false, message: resultado.message },
        { status: resultado.status }
      );
    }

    return NextResponse.json({ success: true, message: resultado.message });
  }
);

import { NextResponse } from 'next/server';
import { withRoute } from '@/lib/api/withRoute';
import { listarAsistenciasDeUsuario } from '@/modules/asistencia';

export const GET = withRoute<{ id: string }>(
  { auth: true, module: 'attendance', action: 'read' },
  async (request: Request, { params }) => {
    const id = (await params).id;
    if (!id) return NextResponse.json({ success: false, message: 'Falta el id' }, { status: 400 });

    const data = await listarAsistenciasDeUsuario(id, 'detalle');
    return NextResponse.json({ success: true, data });
  }
);

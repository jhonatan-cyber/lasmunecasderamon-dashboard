import { NextResponse } from 'next/server';
import { withRoute } from '@/lib/api/withRoute';
import { TipService } from '@/modules/personal';

export const GET = withRoute<{ id: string }>(
  { auth: true, module: 'tips', action: 'read' },
  async (request: Request, { params }) => {
    const id = (await params).id;

    if (!id || id === 'undefined') {
      return NextResponse.json({ success: false, message: 'ID inválido' }, { status: 400 });
    }

    const data = await TipService.getByIdWithParticipants(id);
    if (!data)
      return NextResponse.json(
        { success: false, message: 'Propina no encontrada' },
        { status: 404 }
      );

    return NextResponse.json({ success: true, data });
  }
);

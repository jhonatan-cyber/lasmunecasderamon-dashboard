import { NextResponse } from 'next/server';
import { withRoute } from '@/lib/api/withRoute';
import { CommissionService } from '@/modules/personal';

export const GET = withRoute<{ id: string }>(
  { auth: true, module: 'commissions', action: 'read' },
  async (request: Request, { params }) => {
    const id = (await params).id;
    if (!id || id === 'undefined')
      return NextResponse.json(
        { success: false, message: 'ID de usuario es requerido' },
        { status: 400 }
      );

    const data = await CommissionService.getDetails(id);
    return NextResponse.json({ success: true, data });
  }
);

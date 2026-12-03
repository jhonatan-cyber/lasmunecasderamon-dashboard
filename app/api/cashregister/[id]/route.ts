import { NextResponse } from 'next/server';
import { withRoute } from '@/lib/api/withRoute';
import { CashRegisterService } from '@/modules/caja';

export const GET = withRoute<{ id: string }>(
  { auth: true, module: 'finances', action: 'read' },
  async (request: Request, { params }) => {
    const id = (await params).id;
    const data = await CashRegisterService.getById(id);
    if (!data)
      return NextResponse.json({ success: false, message: 'Caja no encontrada' }, { status: 404 });
    return NextResponse.json({ success: true, data });
  }
);

export const DELETE = withRoute<{ id: string }>(
  { auth: true, audit: true, module: 'finances', action: 'delete' },
  async (_request: Request, { params }) => {
    const id = (await params).id;
    await CashRegisterService.delete(id);
    return NextResponse.json({ success: true, message: 'Caja eliminada' });
  }
);

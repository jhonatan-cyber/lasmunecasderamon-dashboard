import { NextResponse } from 'next/server';
import { withRoute } from '@/lib/api/withRoute';
import { ProductService } from '@/modules/inventario';

export const GET = withRoute<{ id: string }>(
  { auth: true, module: 'products', action: 'read' },
  async (_request: Request, { params }) => {
    const { id } = await params;
    const data = await ProductService.getChampagneTiers(id);
    return NextResponse.json({ success: true, data });
  }
);

export const PUT = withRoute<{ id: string }>(
  { auth: true, audit: true, module: 'products', action: 'write' },
  async (request: Request, { params }) => {
    const { id } = await params;
    const payload = await request.json();
    const data = await ProductService.saveChampagneTiers(id, payload.tiers ?? payload);
    return NextResponse.json({
      success: true,
      message: 'Tabla de precios actualizada correctamente',
      data
    });
  }
);

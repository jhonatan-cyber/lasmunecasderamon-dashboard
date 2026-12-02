import { NextResponse } from 'next/server';
import { withRoute } from '@/lib/api/withRoute';
import { ProductService } from '@/modules/inventario';

export const GET = withRoute({ auth: true, module: 'products', action: 'read' }, async () => {
  const data = await ProductService.getShotsSummary();
  return NextResponse.json({ success: true, data });
});

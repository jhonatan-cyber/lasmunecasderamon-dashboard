import { NextResponse } from 'next/server';
import { withPublicRoute } from '@/lib/api/withRoute';
import { RoleService } from '@/modules/identidad';

export const GET = withPublicRoute<{ id: string }>(async (request: Request, { params }) => {
  const id = (await params).id;
  const data = await RoleService.getUsersByRole(id);
  return NextResponse.json({ success: true, data });
});

import { NextResponse } from 'next/server';
import { withRoute } from '@/lib/api/withRoute';
import { UserService } from '@/modules/identidad';

export const PATCH = withRoute<{ id: string }>(
  { auth: true, audit: true, module: 'users', action: 'write' },
  async (request: Request, { params }) => {
    const id = (await params).id;
    const { status } = await request.json();
    await UserService.updateServiceStatus(id, status);
    return NextResponse.json({ success: true, message: 'Status updated' });
  }
);

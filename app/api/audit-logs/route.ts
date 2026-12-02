import { NextResponse } from 'next/server';
import { withRoute } from '@/lib/api/withRoute';
import { AuditService } from '@/modules/auditoria';

export const GET = withRoute(
  { auth: true, module: 'settings', action: 'read' },
  async (request: Request) => {
    const { searchParams } = new URL(request.url);
    const limitParam = Number(searchParams.get('limit') || '50');
    const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 200) : 50;
    const data = await AuditService.getLatest(limit);
    return NextResponse.json({ success: true, data });
  }
);

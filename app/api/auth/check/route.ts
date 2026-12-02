import { NextResponse } from 'next/server';
import { withRoute } from '@/lib/api/withRoute';

export const GET = withRoute(
  { auth: true, access: 'authenticated', audit: true },
  async (_request: Request, { user }) => {
    return NextResponse.json({ success: true, user });
  }
);

import { NextResponse } from 'next/server';
import { withRoute } from '@/lib/api/withRoute';
import { UserService } from '@/modules/identidad';

export const GET = withRoute({ auth: true, access: 'authenticated' }, async () => {
  const { data } = await UserService.getAll({
    anfitrionas: '1',
    status: 'active',
    loggedIn: true,
    enLocal: true
  });
  return NextResponse.json({ success: true, data });
});

import { NextResponse } from 'next/server';
import { withRoute } from '@/lib/api/withRoute';
import { CalendarService } from '@/modules/agenda';

export const GET = withRoute({ auth: true, access: 'authenticated' }, async (request: Request) => {
  const { searchParams } = new URL(request.url);
  const startDate = searchParams.get('startDate');
  const endDate = searchParams.get('endDate');

  if (!startDate || !endDate)
    return NextResponse.json(
      { success: false, error: 'startDate y endDate son requeridos' },
      { status: 400 }
    );

  const data = await CalendarService.getActions(startDate, endDate);
  return NextResponse.json({ success: true, data });
});

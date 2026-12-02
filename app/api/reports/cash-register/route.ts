import { NextResponse } from 'next/server';
import { withPublicRoute } from '@/lib/api/withRoute';
import { ReportService } from '@/modules/reportes';
import { periodoDeVentas } from '@/lib/api/periodos-informe';

export const GET = withPublicRoute(async (request: Request) => {
  const { searchParams } = new URL(request.url);
  const period = periodoDeVentas(searchParams.get('period'));
  const startDate = searchParams.get('startDate');
  const endDate = searchParams.get('endDate');

  const data = await ReportService.getCashRegisterReport(period, startDate, endDate);
  return NextResponse.json({ success: true, data });
});

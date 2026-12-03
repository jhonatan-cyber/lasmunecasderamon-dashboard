import { NextResponse } from 'next/server';
import { withRoute } from '@/lib/api/withRoute';
import { consultarEstadisticasAsistencia } from '@/modules/asistencia';

export const GET = withRoute({ auth: true, module: 'attendance', action: 'read' }, async () => {
  const data = await consultarEstadisticasAsistencia();
  return NextResponse.json({ success: true, data: [data] });
});

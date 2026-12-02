import { NextResponse } from 'next/server';
import { withRoute } from '@/lib/api/withRoute';
import { listarAsistenciasDeHoy } from '@/modules/asistencia';

export const GET = withRoute({ auth: true, module: 'attendance', action: 'read' }, async () => {
  const data = await listarAsistenciasDeHoy();
  return NextResponse.json({ success: true, data });
});

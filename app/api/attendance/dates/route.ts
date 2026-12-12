import { NextResponse } from 'next/server';
import { withRoute } from '@/lib/api/withRoute';
import { ValidationError } from '@/lib/errors/errors';
import { listarFechasConAsistencia } from '@/modules/asistencia';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Fechas (YYYY-MM-DD) con actividad de asistencia dentro del rango.
 * Lo consume el calendario del local para marcar los días con marcas.
 */
export const GET = withRoute(
  { auth: true, module: 'attendance', action: 'read' },
  async (request: Request) => {
    const { searchParams } = new URL(request.url);
    const startDate = searchParams.get('startDate');
    const endDate = searchParams.get('endDate');

    if (!startDate || !endDate || !FECHA.test(startDate) || !FECHA.test(endDate)) {
      throw new ValidationError('Rango de fechas inválido', { startDate, endDate });
    }
    if (startDate > endDate) {
      throw new ValidationError('La fecha inicial debe ser anterior o igual a la final', {
        startDate,
        endDate
      });
    }

    const data = await listarFechasConAsistencia(startDate, endDate);
    return NextResponse.json({ success: true, data });
  }
);

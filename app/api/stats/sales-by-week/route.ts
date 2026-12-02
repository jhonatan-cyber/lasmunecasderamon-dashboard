import { NextResponse } from 'next/server';
import { withRoute } from '@/lib/api/withRoute';
import { StatsService } from '@/modules/reportes';
import { DashboardCache, DASHBOARD_CACHE_KEYS, DASHBOARD_TTL } from '@/lib/cache/dashboardCache';
import { addServerTimingMetric } from '@/lib/api/server-timing';

const DAYS_EN_TO_ES: Record<string, string> = {
  Sunday: 'Domingo',
  Monday: 'Lunes',
  Tuesday: 'Martes',
  Wednesday: 'Miércoles',
  Thursday: 'Jueves',
  Friday: 'Viernes',
  Saturday: 'Sábado'
};

export const GET = withRoute(
  { auth: true, module: 'sales', action: 'read' },
  async (request: Request) => {
    const { searchParams } = new URL(request.url);
    const offset = parseInt(searchParams.get('offset') || '0');

    const {
      data: resultData,
      fromCache,
      cacheMs
    } = await DashboardCache.getOrFetch(
      DASHBOARD_CACHE_KEYS.SALES_BY_WEEK(offset),
      async () => {
        const rows: {
          semana: string;
          dia_semana: string;
          fecha_inicio: string;
          orden: number;
          total: number | string;
          cantidad: number | string;
        }[] = await StatsService.getSalesByWeek(offset);

        if (rows.length === 0) {
          return {
            startDate: '',
            endDate: '',
            data: [],
            summary: { totalVentas: 0, promedioDiario: 0 }
          };
        }

        const data = rows.map(r => ({
          dia_semana: r.dia_semana,
          dia_espanol: DAYS_EN_TO_ES[r.dia_semana] || r.dia_semana,
          orden: Number(r.orden),
          total: Number(r.total),
          cantidad: Number(r.cantidad)
        }));

        const fechas = rows
          .map(r => r.fecha_inicio)
          .filter(Boolean)
          .sort();
        const startDate = fechas[0];
        const endDate = fechas[fechas.length - 1];
        const totalVentas = data.reduce((s, r) => s + r.total, 0);
        const promedioDiario = data.length > 0 ? Math.round(totalVentas / data.length) : 0;

        return { startDate, endDate, data, summary: { totalVentas, promedioDiario } };
      },
      DASHBOARD_TTL.SALES_BY_WEEK
    );

    const response = NextResponse.json(
      { success: true, data: resultData },
      {
        headers: { 'Cache-Control': 'private, no-store', 'X-Cache': fromCache ? 'HIT' : 'MISS' }
      }
    );
    addServerTimingMetric(response, request, 'cache', cacheMs);
    return response;
  }
);

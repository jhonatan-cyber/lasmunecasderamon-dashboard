import { NextResponse } from 'next/server';
import { withRoute } from '@/lib/api/withRoute';
import { getAnticipoBalances } from '@/modules/personal';
import { TipService } from '@/modules/personal';
import { ServiceService } from '@/modules/operacion';
import { listarAsistenciasDeUsuario } from '@/modules/asistencia';
import { obtenerResumenUsuario } from '@/modules/identidad';

function getCurrentMonthRange() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const startDate = new Date(year, month, 1).toISOString().substring(0, 10);
  const endDate = new Date(year, month + 1, 0).toISOString().substring(0, 10);
  return { startDate, endDate };
}

export const GET = withRoute(
  { auth: true, access: 'authenticated', audit: true },
  async (_request: Request, { user }) => {
    const userId = user.id.toString();

    const { startDate, endDate } = getCurrentMonthRange();
    // `detalle` devuelve una fila por marca, que es lo que cuenta este resumen.
    const attendanceData = await listarAsistenciasDeUsuario(userId, 'detalle', startDate, endDate);
    // Solo las marcas impagas: estado 1 (por cobrar) y sin fecha de pago, que
    // descarta cualquier marca legada que ya se haya liquidado.
    const totalAsistencias = attendanceData.filter(
      a => Number(a.estado) === 1 && !a.fecha_pago
    ).length;

    const tipsData = await TipService.getByUser(userId);
    const totalPropinas = tipsData.reduce((sum, tip) => sum + (Number(tip.monto) || 0), 0);

    const serviciosData = await ServiceService.getByUser(userId);
    const serviciosCompletados = serviciosData.filter(s => s.estado === 1).length;
    const serviciosEnCurso = serviciosData.filter(s => s.estado === 2).length;

    const anticipoBalances = await getAnticipoBalances(userId);

    const userInfo = (await obtenerResumenUsuario(userId)) ?? {
      nombre: '',
      apellido: '',
      nick: null
    };

    return NextResponse.json({
      success: true,
      data: {
        user: {
          id: userId,
          nombre: userInfo.nombre,
          apellido: userInfo.apellido,
          nick: userInfo.nick
        },
        stats: {
          totalAsistencias,
          totalPropinas,
          serviciosCompletados,
          serviciosEnCurso,
          montoAnticipoMaximo: anticipoBalances.montoMaximo,
          montoAsistencia: anticipoBalances.montoAsistencia,
          montoComisiones: anticipoBalances.montoComision,
          montoComisionVenta: anticipoBalances.montoComisionVenta,
          montoComisionServicio: anticipoBalances.montoComisionServicio,
          montoPropinas: anticipoBalances.montoPropina,
          montoHorasExtras: anticipoBalances.montoHorasExtras,
          montoGratificaciones: anticipoBalances.montoGratificaciones,
          montoAnticipos: anticipoBalances.montoAnticipos
        }
      }
    });
  }
);

import { NextResponse } from 'next/server';
import { withRoute } from '@/lib/api/withRoute';
import { ServiceRequestService } from '@/modules/operacion';
import { contarPedidosPendientes } from '@/modules/operacion';
import { logger } from '@/lib/utils/logger';

export const GET = withRoute({ auth: true, access: 'authenticated' }, async () => {
  const serviciosCount = await ServiceRequestService.getPendingCount();

  const pedidosCount = await contarPedidosPendientes();

  const totalCount = serviciosCount + pedidosCount;

  logger.debug('[pending-count] Totals calculated', { serviciosCount, pedidosCount, totalCount });

  return NextResponse.json({
    success: true,
    data: {
      count: totalCount,
      serviciosCount,
      pedidosCount
    }
  });
});

import { NextResponse } from 'next/server';
import { ClientService } from '@/workflows/clientes';
import { withRoute } from '@/lib/api/withRoute';

export const GET = withRoute(
  { auth: true, module: 'clients', action: 'read' },
  async (request: Request) => {
    const { searchParams } = new URL(request.url);
    const clientId = searchParams.get('cliente_id');

    if (!clientId) {
      return NextResponse.json(
        { success: false, message: 'El ID del cliente es requerido' },
        { status: 400 }
      );
    }

    const data = await ClientService.getHistory(clientId);
    return NextResponse.json({ success: true, data });
  }
);

import { NextResponse } from 'next/server';
import { withRoute } from '@/lib/api/withRoute';
import { listarSolicitudes } from '@/modules/clientes';

export const GET = withRoute(
  { auth: true, audit: false, module: 'clients', action: 'read' },
  async () => {
    try {
      return NextResponse.json({ success: true, data: await listarSolicitudes() });
    } catch (error: unknown) {
      const mensaje = error instanceof Error ? error.message : '';
      const codigo = (error as { code?: string } | null)?.code ?? '';
      // Si tabla no existe aun, devolver vacio
      if (mensaje.includes('does not exist') || codigo === '42P01') {
        return NextResponse.json({ success: true, data: [] });
      }
      throw error;
    }
  }
);

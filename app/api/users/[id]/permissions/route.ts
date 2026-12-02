import { NextResponse } from 'next/server';
import { withRoute } from '@/lib/api/withRoute';
import { listarPermisosDeUsuario } from '@/modules/identidad';

export const GET = withRoute<{ id: string }>(
  { auth: true, access: 'authenticated' },
  async (request: Request, { params }) => {
    const { id } = await params;

    return NextResponse.json({ success: true, data: await listarPermisosDeUsuario(id) });
  }
);

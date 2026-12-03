import { withRoute } from '@/lib/api/withRoute';
import { openVideoStream } from '@/modules/asistencia';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = withRoute<{ id: string }>(
  { auth: true, access: 'administrator' },
  async (request: Request, { params }) => {
    const { id } = await params;
    return openVideoStream(id, request.signal);
  }
);

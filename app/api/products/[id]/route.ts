import { NextResponse } from 'next/server';
import { withRoute } from '@/lib/api/withRoute';
import { ProductService } from '@/modules/inventario';
import { processAndSaveImage } from '@/lib/utils/image-utils';

export const PUT = withRoute<{ id: string }>(
  { auth: true, audit: true, module: 'products', action: 'write' },
  async (request: Request, { params }) => {
    const id = (await params).id;
    const contentType = request.headers.get('content-type') || '';
    let payload: Record<string, unknown> = {};
    let fotoName: string | undefined;

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      formData.forEach((value, key) => {
        if (key !== 'foto' && key !== 'fotoUrl') payload[key] = value;
      });

      const fotoFile = formData.get('foto') as File | null;
      const fotoUrl = formData.get('fotoUrl') as string | null;
      fotoName = typeof payload.foto === 'string' ? payload.foto : undefined;

      if (fotoFile && fotoFile.name && fotoFile.size > 0) {
        const bytes = await fotoFile.arrayBuffer();
        const buffer = Buffer.from(bytes);
        fotoName = await processAndSaveImage(buffer, `product_${id}`);
      } else if (fotoUrl && fotoUrl.startsWith('http')) {
        fotoName = await processAndSaveImage(fotoUrl, `product_${id}`);
      }
    } else {
      payload = await request.json();
      fotoName = typeof payload.foto === 'string' ? payload.foto : undefined;
      if (fotoName && fotoName.startsWith('http')) {
        fotoName = await processAndSaveImage(fotoName, `product_${id}`);
      }
    }

    type ActualizacionDeProducto = Parameters<typeof ProductService.updateProduct>[1];
    const data = await ProductService.updateProduct(
      id,
      payload as unknown as ActualizacionDeProducto,
      fotoName
    );
    return NextResponse.json({ success: true, message: 'Producto actualizado', data });
  }
);

export const DELETE = withRoute<{ id: string }>(
  {
    auth: true,
    audit: true,
    module: 'products',
    action: 'delete',
    retryFailedRegistration: true
  },
  async (request: Request, { params }) => {
    const id = (await params).id;
    await ProductService.delete(id);
    return NextResponse.json({ success: true, message: 'Producto eliminado' });
  }
);

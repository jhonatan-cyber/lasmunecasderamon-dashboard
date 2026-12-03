import { z } from 'zod';
import { esBaucherDataUrlValido } from '@/lib/business/baucher';

const idSchema = z.union([z.string(), z.number()]);

export const ServiceRequestCreateSchema = z
  .object({
    codigo: z.string().min(1, 'Código es requerido'),
    cliente_id: idSchema.nullable().optional(),
    clientes: z.array(idSchema).optional().default([]),
    habitacion_id: idSchema,
    producto_incluido_presentacion_id: z.string().nullable().optional(),
    precio_servicio: z.number().min(0),
    precio_habitacion: z.number().min(0),
    comision_anfitriona: z.number().min(0).optional(),
    usuarios: z.array(idSchema).min(1, 'Al menos una anfitriona es requerida'),
    anfitrionas_ids: z.array(idSchema).optional(),
    metodo_pago: z.enum(['efectivo', 'tarjeta', 'transferencia', 'prepago', 'mixto']),
    baucher_foto: z.string().optional(),
    tiempo: z.number().min(0),
    total: z.number().min(0),
    iva: z.number().min(0),
    num_clientes: z.number().min(0).optional()
  })
  .passthrough()
  .superRefine((data, context) => {
    if (data.metodo_pago === 'transferencia' && !data.baucher_foto) {
      context.addIssue({
        code: 'custom',
        path: ['baucher_foto'],
        message: 'El pago con transferencia necesita la foto del baucher'
      });
    }
    if (data.baucher_foto && !esBaucherDataUrlValido(data.baucher_foto)) {
      context.addIssue({
        code: 'custom',
        path: ['baucher_foto'],
        message: 'La foto del baucher no es una imagen válida'
      });
    }
  });

export type ServiceRequestCreateType = z.infer<typeof ServiceRequestCreateSchema>;

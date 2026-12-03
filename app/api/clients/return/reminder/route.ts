import { NextResponse } from 'next/server';
import { withRoute } from '@/lib/api/withRoute';
import { ApiResponse } from '@/lib/api/api-response';
import { ClientService as ClientRepository } from '@/workflows/clientes';
import { enviarRecordatorioDevolucionSaldo } from '@/modules/comunicaciones';
import { registrarRecordatorio } from '@/modules/clientes';

export const POST = withRoute(
  { auth: true, audit: true, module: 'clients', action: 'write' },
  async (request, { user }) => {
    const body = await request.json();
    const { cliente_id, monto, motivo } = body;

    const montoNum = Number(monto);
    if (!cliente_id || !montoNum || montoNum <= 0) {
      return ApiResponse.error(new Error('Datos invalidos: cliente y monto requerido'));
    }

    try {
      const cliente = await ClientRepository.getById(String(cliente_id));
      if (!cliente) {
        return ApiResponse.error(new Error('Cliente no encontrado'));
      }

      const saldoActual = Number(cliente.saldo || 0);
      if (montoNum > saldoActual) {
        return ApiResponse.error(
          new Error(`Saldo insuficiente. Disponible: $${saldoActual.toLocaleString('es-CL')}`)
        );
      }
      const solicitadoPor = user.username || user.nick || user.name || String(user.id);
      const clienteNombre = `${cliente.name} ${cliente.lastName}`.trim();

      // Guardar solicitud para que admin la vea en dashboard
      const { solicitud_id: solicitudId } = await registrarRecordatorio({
        clienteId: String(cliente_id),
        monto: montoNum,
        motivo: motivo || 'Solicitud de devolucion',
        solicitadoPor: String(user.id)
      });

      await enviarRecordatorioDevolucionSaldo({
        clienteNombre,
        clienteRun: cliente.run || null,
        telefono: cliente.phone || null,
        monto: montoNum,
        motivo: motivo || 'Solicitud de devolucion de saldo',
        solicitadoPor,
        saldoActual
      });

      return NextResponse.json({
        success: true,
        message: 'Recordatorio enviado al administrador por WhatsApp',
        solicitud_id: solicitudId
      });
    } catch (error: unknown) {
      return ApiResponse.error(error);
    }
  }
);

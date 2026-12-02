import { NextResponse } from 'next/server';
import { withRoute } from '@/lib/api/withRoute';
import { clearAdminWhatsAppCache } from '@/lib/business/whatsappConfig';
import { clearTwilioConfigCache, TWILIO_CLAVES } from '@/lib/business/twilioConfig';
import { sendNotificationToAll } from '@/lib/api/sseService';
import logger from '@/lib/utils/logger';
import {
  guardarClave,
  guardarClaves,
  listarConfiguracionesAgrupadas
} from '@/modules/configuracion';
import { CLAVES_CON_CACHE, aliasDeClave } from '@/modules/configuracion/contracts';

/** Lo que el GET devuelve en vez del Auth Token real: es un secreto. */
const AUTH_TOKEN_MASK = '••••••••••••';

type ConfigValue = string | number | boolean;
type ConfigInput = { clave: string; valor: ConfigValue };

const esObjeto = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const esValorConfig = (value: unknown): value is ConfigValue =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';

const esClaveTwilio = (clave: string) => (TWILIO_CLAVES as readonly string[]).includes(clave);

const valorMostrarServicios = (clave: string, valor: unknown): boolean | undefined => {
  if (clave !== 'mostrar_menu_servicios') return undefined;
  const normalizado = String(valor).trim().toLowerCase();
  return normalizado === 'true' || normalizado === '1';
};

const notificarConfiguracionesActualizadas = (claves: string[], mostrarServicios?: boolean) => {
  try {
    sendNotificationToAll('configurations_updated', {
      claves,
      ...(mostrarServicios !== undefined && { mostrar_menu_servicios: mostrarServicios })
    });
  } catch (error) {
    logger.captureException(error, { context: 'configurations:sse' });
  }
};

export const GET = withRoute({ auth: true, access: 'authenticated', audit: true }, async () => {
  return NextResponse.json({ success: true, data: await listarConfiguracionesAgrupadas() });
});

export const PUT = withRoute(
  { auth: true, audit: true, module: 'settings', action: 'write' },
  async (req: Request) => {
    const body: unknown = await req.json();
    if (!esObjeto(body)) {
      return NextResponse.json(
        { success: false, error: 'El cuerpo debe ser un objeto' },
        { status: 400 }
      );
    }

    // Batch mode: { configs: [{ clave, valor }] }
    if ('configs' in body) {
      if (!Array.isArray(body.configs)) {
        return NextResponse.json(
          { success: false, error: 'configs debe ser una lista' },
          { status: 400 }
        );
      }

      const configs: ConfigInput[] = [];
      const errors: string[] = [];
      const rawConfigs: unknown[] = body.configs;
      if (rawConfigs.length === 0) {
        return NextResponse.json(
          { success: false, error: 'Debe enviar al menos una configuración' },
          { status: 400 }
        );
      }
      rawConfigs.forEach((item, index) => {
        if (
          !esObjeto(item) ||
          typeof item.clave !== 'string' ||
          !item.clave.trim() ||
          !esValorConfig(item.valor)
        ) {
          errors.push(`Configuración ${index + 1} inválida`);
          return;
        }
        configs.push({ clave: item.clave.trim(), valor: item.valor });
      });
      if (errors.length > 0) {
        return NextResponse.json(
          { success: false, message: 'El lote contiene configuraciones inválidas', errors },
          { status: 400 }
        );
      }

      // Incluir los alias antiguos en la notificación; el módulo guarda la clave canónica.
      const expanded = [...configs].map(({ clave, valor }) => ({ clave, valor: String(valor) }));
      for (const { clave, valor } of configs) {
        const alias = aliasDeClave(clave);
        if (alias) expanded.push({ clave: alias, valor: String(valor) });
      }
      // El Auth Token llega enmascarado (o vacío) cuando no se tocó: no pisar el guardado.
      const persistibles = expanded.filter(
        ({ clave, valor }) =>
          clave !== 'twilio_auth_token' || (valor.trim() !== '' && valor !== AUTH_TOKEN_MASK)
      );
      const resultado = await guardarClaves(persistibles);
      if (resultado.errores.length > 0) {
        return NextResponse.json(
          {
            success: false,
            message: 'No se guardó ninguna configuración porque el lote contiene errores',
            errors: resultado.errores
          },
          { status: 400 }
        );
      }

      if (resultado.clavesActualizadas.length > 0) {
        const clavesActualizadas = [...new Set(persistibles.map(({ clave }) => clave))];
        let mostrarServiciosActualizado: boolean | undefined;
        for (const { clave, valor } of persistibles) {
          const mostrarServicios = valorMostrarServicios(clave, valor);
          if (mostrarServicios !== undefined) mostrarServiciosActualizado = mostrarServicios;
        }
        notificarConfiguracionesActualizadas(clavesActualizadas, mostrarServiciosActualizado);
      }
      if (persistibles.some(({ clave }) => CLAVES_CON_CACHE.has(clave))) clearAdminWhatsAppCache();
      if (persistibles.some(({ clave }) => esClaveTwilio(clave))) clearTwilioConfigCache();

      const cantidad = resultado.clavesActualizadas.length;
      return NextResponse.json({
        success: true,
        message:
          cantidad > 0 ? `${cantidad} configuraciones actualizadas` : 'Configuración sin cambios'
      });
    }

    // Single mode (backwards compatible)
    const { clave, valor } = body;
    if (typeof clave !== 'string' || !clave.trim()) {
      return NextResponse.json({ success: false, error: 'Clave es requerida' }, { status: 400 });
    }
    if (!esValorConfig(valor)) {
      return NextResponse.json(
        { success: false, error: 'Valor de configuración inválido' },
        { status: 400 }
      );
    }
    const claveNormalizada = clave.trim();
    const valorNormalizado = String(valor);

    // Auth Token sin cambios (enmascarado o vacío): no hay nada que guardar.
    if (
      claveNormalizada === 'twilio_auth_token' &&
      (!valorNormalizado.trim() || valorNormalizado === AUTH_TOKEN_MASK)
    ) {
      return NextResponse.json({ success: true, message: 'Configuración sin cambios' });
    }

    const error = await guardarClave(claveNormalizada, valorNormalizado);
    if (error) {
      return NextResponse.json({ success: false, error }, { status: 400 });
    }

    // Notificar el alias deprecado a los clientes que todavía lo consumen.
    const alias = aliasDeClave(claveNormalizada);

    const mostrarServicios = valorMostrarServicios(claveNormalizada, valorNormalizado);
    notificarConfiguracionesActualizadas(
      alias ? [claveNormalizada, alias] : [claveNormalizada],
      mostrarServicios
    );

    if (CLAVES_CON_CACHE.has(claveNormalizada)) clearAdminWhatsAppCache();
    if (esClaveTwilio(claveNormalizada)) clearTwilioConfigCache();

    return NextResponse.json({ success: true, message: 'Configuración actualizada' });
  }
);

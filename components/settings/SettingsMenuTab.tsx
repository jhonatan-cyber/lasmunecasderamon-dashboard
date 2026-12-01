'use client';

import { useMutation } from '@tanstack/react-query';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { CLAVE_MOSTRAR_MENU_SERVICIOS } from '@/modules/configuracion/contracts';
import { refrescarConfiguraciones, useConfig } from '@/hooks/shared/useConfigValue';
import logger from '@/lib/utils/logger';
import { toast } from 'sonner';

export function SettingsMenuTab() {
  const mostrarServicios = useConfig<boolean>(CLAVE_MOSTRAR_MENU_SERVICIOS, true);
  const { mutate, isPending } = useMutation({
    mutationFn: async (mostrar: boolean) => {
      const response = await fetch('/api/configurations', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clave: CLAVE_MOSTRAR_MENU_SERVICIOS, valor: String(mostrar) })
      });

      if (!response.ok) throw new Error('No se pudo guardar la preferencia del menú.');

      await refrescarConfiguraciones();
      return mostrar;
    },
    onSuccess: mostrar =>
      toast.success(mostrar ? 'Servicios visibles en el menú' : 'Servicios ocultos del menú'),
    onError: error => {
      logger.captureException(error, { context: 'SettingsMenuTab:save' });
      toast.error('No se pudo guardar la configuración del menú');
    }
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Visibilidad de Servicios</CardTitle>
        <CardDescription>
          Controla si los accesos de Servicios aparecen en el dashboard y en la app. Las rutas y
          operaciones seguirán disponibles.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className='flex items-center justify-between gap-6'>
          <div className='flex flex-col gap-1'>
            <Label htmlFor='menu-services-visible'>Mostrar Servicios</Label>
            <p id='menu-services-description' className='text-sm text-muted-foreground'>
              Oculta los accesos personales y de barra cuando está desactivado.
            </p>
          </div>
          <Switch
            id='menu-services-visible'
            aria-describedby='menu-services-description'
            checked={mostrarServicios}
            disabled={isPending}
            onCheckedChange={mostrar => mutate(mostrar)}
          />
        </div>
      </CardContent>
    </Card>
  );
}

'use client';

import { useEffect } from 'react';
import { MetricCard } from '@/components/shared/MetricCard';
import { Users, UserCheck, Martini } from 'lucide-react';
import { useDashboardComposite } from '@/hooks/statistics/useDashboardComposite';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { DashboardError } from '@/components/dashboard/DashboardFeedback';
import logger from '@/lib/utils/logger';

export default function LoggedUsersCards() {
  // El composite ya trae el personal en local: pedirlo aparte hacia repetir la
  // consulta y abrir una segunda ruta.
  const {
    data: composite,
    isLoading: loading,
    error: queryError,
    refetch
  } = useDashboardComposite();
  const stats = composite?.loggedUsers;

  // El detalle tecnico va al logger: en pantalla se muestra un aviso homogeneo.
  useEffect(() => {
    if (queryError) {
      logger.error('[LoggedUsersCards] Error al cargar las estadisticas de personal', {
        error: queryError
      });
    }
  }, [queryError]);

  if (loading) {
    return (
      <div className='grid gap-4 md:grid-cols-2 xl:grid-cols-4'>
        {[1, 2, 3, 4].map(i => (
          <MetricCard key={i} icon={<Users />} label='Cargando' value='' isLoading />
        ))}
      </div>
    );
  }

  if (queryError) {
    return (
      <DashboardError onRetry={() => void refetch()}>
        No se pudieron cargar las estadisticas de personal en local.
      </DashboardError>
    );
  }

  if (!stats) return null;

  const cards = [
    {
      title: 'Anfitrionas',
      logueadas: stats.anfitrionas.logueadas,
      total: stats.anfitrionas.total,
      porcentaje: stats.anfitrionas.porcentaje,
      usuarios: stats.anfitrionas.usuarios,
      icon: Users,
      tone: 'rose' as const
    },
    {
      title: 'Garzones',
      logueadas: stats.garzones.logueadas,
      total: stats.garzones.total,
      porcentaje: stats.garzones.porcentaje,
      usuarios: stats.garzones.usuarios,
      icon: UserCheck,
      tone: 'blue' as const
    },
    {
      title: 'Cajeros',
      logueadas: stats.cajeros.logueadas,
      total: stats.cajeros.total,
      porcentaje: stats.cajeros.porcentaje,
      usuarios: stats.cajeros.usuarios,
      icon: UserCheck,
      tone: 'emerald' as const
    },
    {
      title: 'Barman',
      ...stats.barman,
      icon: Martini,
      tone: 'amber' as const
    }
  ];

  return (
    <TooltipProvider>
      <div className='grid gap-4 md:grid-cols-2 xl:grid-cols-4'>
        {cards.map((card, index) => {
          const IconComponent = card.icon;
          return (
            <MetricCard
              key={index}
              icon={<IconComponent />}
              badge={`${card.porcentaje}%`}
              label={card.title}
              value={card.logueadas}
              tone={card.tone}
              footer={
                <div className='space-y-2 pt-1'>
                  <p className='text-xs font-medium opacity-70'>
                    {card.logueadas} de {card.total} activos en local
                  </p>
                  {!!card.usuarios?.length && (
                    <div className='space-y-1'>
                      <p className='text-[10px] font-black uppercase tracking-wider opacity-60'>
                        Usuarios ({card.usuarios.length})
                      </p>
                      <div className='flex max-h-24 flex-wrap gap-1.5 overflow-y-auto pr-1'>
                        {card.usuarios.map((user, userIndex) => (
                          <Tooltip key={`${index}-${user.id_usuario}-${userIndex}`}>
                            <TooltipTrigger asChild>
                              <span className='inline-flex max-w-full items-center rounded-lg border border-current/15 bg-current/5 px-2 py-1 text-xs font-medium'>
                                <span className='truncate'>{user.nick}</span>
                              </span>
                            </TooltipTrigger>
                            <TooltipContent>{user.nick}</TooltipContent>
                          </Tooltip>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              }
            />
          );
        })}
      </div>
    </TooltipProvider>
  );
}

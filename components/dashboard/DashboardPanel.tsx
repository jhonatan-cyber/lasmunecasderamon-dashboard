import type { ReactNode } from 'react';
import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils/utils';
import { PanelHeading } from '@/components/dashboard/DashboardHeading';

/**
 * Superficie comun de las tarjetas del panel. Antes cada modulo repetia la
 * misma combinacion de borde, fondo y radio; ahora la define un solo sitio.
 */
export const PANEL_SURFACE =
  'rounded-2xl border border-slate-200/60 bg-white dark:border-slate-800/60 dark:bg-slate-950/20';

export interface DashboardPanelProps {
  /** Encabezado del panel; se omite cuando el titulo vive fuera de la tarjeta. */
  title?: string;
  description?: string;
  icon?: LucideIcon;
  /** Contenido a la derecha del encabezado (acciones, filtros, conmutadores). */
  actions?: ReactNode;
  /** Convierte la tarjeta en enlace. */
  href?: string;
  /** Clases del contenedor de la tarjeta (alturas, sombras, padding exterior). */
  className?: string;
  /** Clases del cuerpo de la tarjeta. */
  contentClassName?: string;
  children?: ReactNode;
}

export function DashboardPanel({
  title,
  description,
  icon,
  actions,
  href,
  className,
  contentClassName,
  children
}: DashboardPanelProps) {
  const cuerpo = (
    <>
      {(title || actions) && (
        <div className='flex items-start justify-between gap-3 px-4 pt-4'>
          {title ? <PanelHeading icon={icon} title={title} description={description} /> : <span />}
          {actions}
        </div>
      )}
      <div className={cn('p-4', contentClassName)}>{children}</div>
    </>
  );

  if (href) {
    return (
      <Link href={href} className={cn('block', PANEL_SURFACE, className)}>
        {cuerpo}
      </Link>
    );
  }

  return <div className={cn(PANEL_SURFACE, className)}>{cuerpo}</div>;
}

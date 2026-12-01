import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { menuServiciosVisible } from '@/lib/business/menuServicios';

export default async function PrivateRoomsLayout({ children }: { children: ReactNode }) {
  await connection();

  if (!(await menuServiciosVisible())) notFound();

  return children;
}

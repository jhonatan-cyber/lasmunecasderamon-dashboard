import DashboardView from '@/components/dashboard/DashboardView';

/**
 * El panel es un componente de cliente (usa sesion y redireccion), pero la
 * pagina no tiene por que serlo: la marca de cliente vive en el nodo mas
 * bajo, el componente que la necesita.
 */
export default function Dashboard() {
  return <DashboardView />;
}

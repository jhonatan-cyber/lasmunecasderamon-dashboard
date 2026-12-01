export function esOpcionMenuServicios(nombre: string, href: string): boolean {
  const ruta = href
    .toLowerCase()
    .replace(/[?#].*$/, '')
    .replace(/\/+$/, '');
  return (
    nombre.toLowerCase().includes('servicio') ||
    ruta === '/private-rooms' ||
    ruta.endsWith('-services') ||
    ruta.endsWith('/services')
  );
}

/**
 * Construccion del eje mensual del grafico de ventas.
 *
 * Vive aparte del componente para poder probarla sin DOM: la regla de que dos
 * meses con el mismo nombre (por ejemplo, diciembre de 2025 y diciembre de
 * 2026) no pueden ocupar la misma ranura es la que evita que el grafico pierda
 * el mes mas reciente cuando la ventana de doce meses cruza el cambio de ano.
 */

export const ETIQUETAS_MES = [
  'ENE',
  'FEB',
  'MAR',
  'ABR',
  'MAY',
  'JUN',
  'JUL',
  'AGO',
  'SEP',
  'OCT',
  'NOV',
  'DIC'
] as const;

export interface FilaMensual {
  /** Mes en texto YYYY-MM. */
  mes: string;
  total: number;
  cantidad_ventas: number;
}

export interface PuntoEjeMensual {
  label: string;
  ventas: number;
  cantidad_ventas: number;
  promedio: number;
  /** Mes del ano (1 a 12). */
  mes_num: number;
  /** Anio del mes, cuando la ventana cruza el cambio de ano. */
  anio?: string;
}

/** Anios que cubre la lista de meses, en orden ascendente. */
export function aniosCubiertos(filas: FilaMensual[]): string[] {
  return [...new Set(filas.map(fila => fila.mes.slice(0, 4)))].sort();
}

/** Etiqueta del encabezado: un ano, o el rango cuando la ventana cruza el cambio. */
export function etiquetaDePeriodo(filas: FilaMensual[], anioPorDefecto: number): string {
  const anios = aniosCubiertos(filas);
  if (anios.length === 0) return `AÑO ${anioPorDefecto}`;
  if (anios.length === 1) return `AÑO ${anios[0]}`;
  return `AÑO ${anios[0]} - ${anios[anios.length - 1]}`;
}

/**
 * Eje de doce meses.
 *
 * Cuando todos los meses son del mismo ano, el eje es el calendario completo
 * (ENE a DIC) y los meses sin ventas quedan en cero. Cuando la ventana cruza
 * el cambio de ano, el eje tiene una ranura por mes, en orden cronologico:
 * dos meses con el mismo nombre no se pisan y ninguno se pierde.
 */
export function construirEjeMensual(filas: FilaMensual[], promedio: number): PuntoEjeMensual[] {
  const ordenadas = [...filas].sort((a, b) => a.mes.localeCompare(b.mes));
  const anios = aniosCubiertos(ordenadas);

  if (anios.length <= 1) {
    const eje: PuntoEjeMensual[] = ETIQUETAS_MES.map((label, index) => ({
      label,
      ventas: 0,
      cantidad_ventas: 0,
      promedio,
      mes_num: index + 1
    }));

    ordenadas.forEach(fila => {
      const indice = Number(fila.mes.slice(5, 7)) - 1;
      const ranura = eje[indice];
      if (ranura) {
        ranura.ventas = fila.total;
        ranura.cantidad_ventas = fila.cantidad_ventas;
      }
    });

    return eje;
  }

  return ordenadas.map(fila => ({
    label: ETIQUETAS_MES[Number(fila.mes.slice(5, 7)) - 1],
    ventas: fila.total,
    cantidad_ventas: fila.cantidad_ventas,
    promedio,
    mes_num: Number(fila.mes.slice(5, 7)),
    anio: fila.mes.slice(0, 4)
  }));
}

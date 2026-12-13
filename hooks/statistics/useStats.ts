'use client';

import { useGenericFetch } from '../shared/useGenericFetch';

interface UseStatsOptions {
  endpoint: string;
  params?: Record<string, string | number | boolean>;
  autoFetch?: boolean;
}

interface UseStatsReturn<T> {
  data: T | null;
  isLoading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
}

/**
 * Forma cruda de la respuesta de la API antes de convertirla.
 *
 * Los endpoints no son uniformes: unos devuelven `{ success, data }` y otros
 * el objeto plano. El type guard separa las dos formas sin recurrir a `any`.
 */
interface RespuestaApiCruda {
  success?: boolean;
  data?: unknown;
}

function esRespuestaApiCruda(valor: unknown): valor is RespuestaApiCruda {
  return typeof valor === 'object' && valor !== null && 'data' in valor;
}

/**
 * El payload de la respuesta: el campo `data` cuando la API lo envuelve y el
 * objeto plano cuando no.
 */
function payloadDe(valor: unknown): unknown {
  if (esRespuestaApiCruda(valor) && valor.data !== undefined && valor.data !== null) {
    return valor.data;
  }
  return valor;
}

export function useStats<T = unknown>({
  endpoint,
  params = {},
  autoFetch = true
}: UseStatsOptions): UseStatsReturn<T> {
  // `params` es un objeto nuevo en cada render (el default `{}`), asi que
  // memoizar por identidad no serviria; la cadena resultante se compara por
  // valor en la queryKey de TanStack Query, que es lo que importa.
  let fullEndpoint = endpoint;
  if (Object.keys(params).length > 0) {
    const url = new URL(endpoint, window.location.origin);
    Object.entries(params).forEach(([key, value]) => {
      url.searchParams.append(key, String(value));
    });
    fullEndpoint = url.pathname + url.search;
  }

  const {
    data: rawData,
    isLoading,
    error,
    refetch
  } = useGenericFetch<T>(fullEndpoint, {
    initialFetch: autoFetch,
    transform: (result: unknown) => {
      const payload = payloadDe(result);
      return (Array.isArray(payload) ? payload : [payload]) as T[];
    }
  });

  // La API puede devolver el payload envuelto en una lista de un elemento o
  // suelto: en ambos casos el dato es el primer elemento de la lista.
  const data = rawData.length > 0 ? ((rawData[0] as T) ?? null) : null;

  return {
    data,
    isLoading,
    error,
    refetch: async () => {
      await refetch();
    }
  };
}

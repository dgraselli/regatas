'use client';

import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { getCarpStation } from '@/lib/services/carp';

/**
 * Observación "de ahora" de una estación de la CARP (marea + viento MEDIDOS). Son datos
 * regionales (no dependen del lugar del usuario): si el proxy no responde, la query da
 * null y no se muestra nada. La estación publica cada pocos minutos; el intervalo
 * mantiene fresca una pestaña abierta. `keepPreviousData` evita que la tarjeta
 * parpadee/desaparezca mientras carga al cambiar de estación con el selector.
 */
export function useCarpStation(key: string) {
  return useQuery({
    queryKey: ['carp', key],
    queryFn: () => getCarpStation(key),
    staleTime: 5 * 60 * 1000,
    refetchInterval: 10 * 60 * 1000,
    placeholderData: keepPreviousData,
  });
}

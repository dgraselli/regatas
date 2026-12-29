import type { ScoringThresholds } from '@/lib/types/config';
import type { VisibilityLevel } from '@/lib/domain/metar';

/**
 * Veredicto "¿está para navegar AHORA?" a partir de lo OBSERVADO (medido), no del
 * pronóstico: viento de la CARP + visibilidad del METAR. Es un indicativo de seguridad,
 * no una evaluación completa (no mira olas ni marea de amarra): responde de un vistazo
 * si el momento es bueno, pide precaución o conviene esperar.
 *
 * - `bueno`: viento y visibilidad dentro de rango.
 * - `precaucion`: viento intenso o visibilidad reducida (neblina).
 * - `malo`: viento fuerte o niebla.
 * - `sin-dato`: no hay observación fresca para opinar.
 *
 * Usa los MISMOS umbrales que el semáforo del pronóstico (`ScoringThresholds`), así que
 * respeta la tolerancia del usuario. El nivel final es el peor de los factores.
 */
export type ObservedLevel = 'bueno' | 'precaucion' | 'malo' | 'sin-dato';

export interface ObservedInput {
  /** Viento sostenido observado (kt), o null si no hay dato fresco. */
  windKt: number | null;
  /** Ráfaga observada (kt), o null. */
  gustKt: number | null;
  /** Nivel de visibilidad del METAR (`sin-dato` si no hay observación fresca). */
  visibilityLevel: VisibilityLevel;
}

export interface ObservedVerdict {
  level: ObservedLevel;
  /** Motivos cortos que explican el nivel (vacío cuando todo está en rango). */
  reasons: string[];
}

const RANK: Record<ObservedLevel, number> = {
  'sin-dato': -1,
  bueno: 0,
  precaucion: 1,
  malo: 2,
};

export function observedVerdict(input: ObservedInput, thr: ScoringThresholds): ObservedVerdict {
  const reasons: string[] = [];
  let level: ObservedLevel = 'sin-dato';
  const worsen = (l: ObservedLevel) => {
    if (RANK[l] > RANK[level]) level = l;
  };

  // Viento observado (CARP). Toma el peor entre sostenido y ráfaga.
  if (input.windKt != null || input.gustKt != null) {
    const w = input.windKt ?? 0;
    const g = input.gustKt ?? 0;
    if (w >= thr.dangerWind || g >= thr.gustRed) {
      worsen('malo');
      reasons.push('Viento fuerte');
    } else if (w >= thr.strongWind || g >= thr.gustYellow) {
      worsen('precaucion');
      reasons.push('Viento intenso');
    } else {
      worsen('bueno');
    }
  }

  // Visibilidad observada (METAR).
  if (input.visibilityLevel === 'niebla') {
    worsen('malo');
    reasons.push('Niebla');
  } else if (input.visibilityLevel === 'neblina') {
    worsen('precaucion');
    reasons.push('Visibilidad reducida');
  } else if (input.visibilityLevel === 'despejado') {
    worsen('bueno');
  }

  return { level, reasons };
}

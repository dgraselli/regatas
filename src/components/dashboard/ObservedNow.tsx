'use client';

import type { CarpStatus } from '@/lib/services/carp';
import type { MetarStatus } from '@/lib/services/metar';
import { metarVisibilityLevel } from '@/lib/domain/metar';
import { observedVerdict, type ObservedLevel } from '@/lib/domain/observed';
import { scoringFor } from '@/lib/config/boat';
import type { Caution } from '@/lib/profile/types';
import { CarpObservation } from './CarpObservation';
import { MetarObservation } from './MetarObservation';

/** La CARP publica cada pocos minutos; más de 3 h es caché viejo, no "ahora". */
const CARP_WIND_MAX_AGE_MS = 3 * 60 * 60 * 1000;
/** El METAR se pide con ventana de 2 h; más viejo no es observación de ahora. */
const METAR_MAX_AGE_MS = 2 * 60 * 60 * 1000;

function fresh(iso: string | null | undefined, maxMs: number): boolean {
  if (!iso) return false;
  const age = Date.now() - new Date(iso).getTime();
  return age >= 0 && age <= maxMs;
}

const VERDICT: Record<
  ObservedLevel,
  { title: string; icon: string; card: string; good: string }
> = {
  bueno: {
    title: 'Buen momento para navegar',
    icon: '✅',
    card: 'border-emerald-200 bg-emerald-50',
    good: 'Viento y visibilidad en buen rango',
  },
  precaucion: {
    title: 'Se puede salir, con precaución',
    icon: '⚠️',
    card: 'border-amber-200 bg-amber-50',
    good: '',
  },
  malo: {
    title: 'Mejor esperar',
    icon: '⛔',
    card: 'border-red-200 bg-red-50',
    good: '',
  },
  'sin-dato': {
    title: 'Sin datos observados ahora',
    icon: '🌫️',
    card: 'border-slate-200 bg-slate-50',
    good: 'No hay observación reciente del río',
  },
};

/**
 * Bloque "Observado ahora": arriba de todo, responde "¿está para navegar AHORA?" con un
 * indicativo (verde/amarillo/rojo) calculado solo con lo MEDIDO —viento de la CARP y
 * visibilidad del METAR—, y debajo los dos widgets lado a lado. Es el presente; el
 * pronóstico de los próximos días va aparte, más abajo.
 */
export function ObservedNow({
  carp,
  metar,
  caution,
  station,
  onStationChange,
}: {
  carp: CarpStatus | undefined;
  metar: MetarStatus | undefined;
  caution: Caution;
  station: string;
  onStationChange: (key: string) => void;
}) {
  const thr = scoringFor(caution);
  const windFresh = carp != null && fresh(carp.wind.timeIso, CARP_WIND_MAX_AGE_MS);
  const metarFresh = metar != null && fresh(metar.observation.time, METAR_MAX_AGE_MS);
  const visLevel = metarFresh && metar ? metarVisibilityLevel(metar.observation, thr) : 'sin-dato';

  const verdict = observedVerdict(
    {
      windKt: windFresh && carp ? carp.wind.speedKt : null,
      gustKt: windFresh && carp ? carp.wind.gustKt : null,
      visibilityLevel: visLevel,
    },
    thr,
  );

  // Cada widget se muestra solo si tiene algo que decir: CARP siempre que haya estación
  // (aun sin dato fresco muestra el selector), visibilidad solo con lectura fresca y útil.
  const showCarp = carp != null;
  const showMetar = metar != null && metarFresh && visLevel !== 'sin-dato';
  if (!showCarp && !showMetar) return null;

  const v = VERDICT[verdict.level];
  const subtitle = verdict.reasons.length > 0 ? verdict.reasons.join(' · ') : v.good;
  const cols = (showCarp ? 1 : 0) + (showMetar ? 1 : 0);

  return (
    <section className="space-y-3">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
        Observado ahora
        <span className="ml-1 font-normal normal-case tracking-normal text-slate-400">
          · lo que se mide en este momento
        </span>
      </h2>

      <div className={`flex items-center gap-3 rounded-xl border p-4 ${v.card}`}>
        <span className="text-3xl" aria-hidden>
          {v.icon}
        </span>
        <div className="min-w-0">
          <p className="font-semibold text-slate-800">{v.title}</p>
          <p className="text-xs text-slate-500">
            {subtitle ? `${subtitle} · ` : ''}según lo observado, no el pronóstico
          </p>
        </div>
      </div>

      <div className={`grid gap-3 ${cols > 1 ? 'sm:grid-cols-2' : ''}`}>
        {showCarp && carp && (
          <CarpObservation status={carp} station={station} onStationChange={onStationChange} />
        )}
        {showMetar && metar && <MetarObservation status={metar} caution={caution} />}
      </div>
    </section>
  );
}

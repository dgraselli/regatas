'use client';

import type { CarpStatus } from '@/lib/services/carp';
import { CARP_STATIONS } from '@/lib/services/carp';
import { Card } from '@/components/ui/Card';
import { WindArrow } from '@/components/common/WindArrow';
import { ageLabel, compass } from '@/lib/format';

/**
 * Edad máxima para mostrar una lectura como "de ahora": la estación publica cada
 * pocos minutos, así que un dato con horas de antigüedad solo puede venir de un caché
 * restaurado sin red o de la estación caída. Un "ahora" viejo engaña más que informar.
 */
const MAX_AGE_MS = 3 * 60 * 60 * 1000;

function fresh(iso: string | null): boolean {
  if (!iso) return false;
  const age = Date.now() - new Date(iso).getTime();
  return age >= 0 && age <= MAX_AGE_MS;
}

const fmt = (n: number | null, digits: number, unit: string) =>
  n == null ? '—' : `${n.toFixed(digits)} ${unit}`;

/**
 * Tarjeta con el viento y la marea OBSERVADOS (medidos, no pronóstico) de una estación
 * de la CARP, con un selector para cambiar entre las 4 (Norden en medio del río;
 * Colonia/Carmelo/Conchillas, puertos de la costa NE). Dato regional de referencia. NO
 * entra al semáforo (es observación puntual, no pronóstico a 7 días) y la marea va en
 * datum LIMB (distinto del nivel de amarra SHN/INA): informa el hoy.
 */
export function CarpObservation({
  status,
  station,
  onStationChange,
}: {
  status: CarpStatus | undefined;
  station: string;
  onStationChange: (key: string) => void;
}) {
  const wind = status?.wind;
  const tide = status?.tide;
  const windFresh = fresh(wind?.timeIso ?? null);
  const tideFresh = fresh(tide?.timeIso ?? null);
  const where = CARP_STATIONS.find((s) => s.key === station)?.where ?? '';

  return (
    <Card className="p-4 h-full">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-medium text-slate-500">🌊 Viento y marea · CARP</div>
        <select
          aria-label="Estación de la CARP"
          value={station}
          onChange={(e) => onStationChange(e.target.value)}
          className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs text-slate-700"
        >
          {CARP_STATIONS.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </select>
      </div>

      {windFresh && wind ? (
        <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="text-2xl font-semibold text-slate-800">{fmt(wind.speedKt, 1, 'kt')}</span>
          {wind.gustKt != null && (
            <span className="text-sm text-slate-500">ráfaga {wind.gustKt.toFixed(1)} kt</span>
          )}
          {wind.dirDeg != null && (
            <>
              <WindArrow deg={wind.dirDeg} showLabel={false} />
              <span className="rounded bg-sky-50 px-1.5 py-0.5 text-xs font-medium text-sky-700">
                {Math.round(wind.dirDeg)}° {compass(wind.dirDeg)}
              </span>
            </>
          )}
          <span className="text-xs text-slate-400">{ageLabel(wind.timeIso ?? undefined)}</span>
        </div>
      ) : null}

      {tideFresh && tide ? (
        <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="text-sm text-slate-600">Marea</span>
          <span className="text-lg font-semibold text-slate-800">{fmt(tide.heightM, 2, 'm')}</span>
          <span className="text-xs text-slate-400">datum LIMB</span>
          <span className="text-xs text-slate-400">{ageLabel(tide.timeIso ?? undefined)}</span>
        </div>
      ) : null}

      {!windFresh && !tideFresh && (
        <div className="mt-1 text-sm text-slate-400">Sin dato reciente de esta estación.</div>
      )}

      <p className="mt-2 text-xs text-slate-400">
        Medido en {status?.station ?? '—'}
        {where ? ` (${where})` : ''}. Referencia regional, no es tu amarra. Fuente: CARP —
        observación, no pronóstico.
      </p>
    </Card>
  );
}

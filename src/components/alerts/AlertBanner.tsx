'use client';

import type { SurgeAlert } from '@/lib/types/water';
import type { FogAlert } from '@/lib/types/forecast';
import { formatDate, formatHour, formatVisibility } from '@/lib/format';

const STYLES: Record<number, string> = {
  1: 'bg-amber-50 border-amber-200 text-amber-800',
  2: 'bg-orange-50 border-orange-300 text-orange-900',
  3: 'bg-red-50 border-red-300 text-red-900',
};

/**
 * Intensidad = cuánto se aparta el río de lo normal (NO es probabilidad). Reemplaza al
 * viejo "confianza 85%", que era un número fijo y daba una falsa idea de probabilidad
 * calibrada. Para los avisos de amarra no se muestra badge (su mensaje ya dice el nivel
 * estimado contra el rango seguro).
 */
const INTENSITY: Record<number, { label: string; cls: string }> = {
  1: { label: 'leve', cls: 'bg-amber-100 text-amber-800' },
  2: { label: 'marcada', cls: 'bg-orange-100 text-orange-900' },
  3: { label: 'severa', cls: 'bg-red-100 text-red-900' },
};

function icon(type: SurgeAlert['type']) {
  return type === 'sudestada' ? '🌊⬆️' : '🏜️⬇️';
}

function title(alert: SurgeAlert) {
  if (alert.source === 'amarra') return alert.type === 'sudestada' ? 'Agua alta en tu amarra' : 'Poca agua en tu amarra';
  return alert.type;
}

export function AlertBanner({ alert }: { alert: SurgeAlert }) {
  const intensity = INTENSITY[alert.severity];
  return (
    <div className={`rounded-lg border px-4 py-3 ${STYLES[alert.severity]}`}>
      <div className="flex items-center justify-between gap-2">
        <span className={`font-semibold ${alert.source === 'amarra' ? '' : 'capitalize'}`}>
          {icon(alert.type)} {title(alert)}
        </span>
        {alert.source !== 'amarra' && intensity && (
          <span
            className={`rounded px-1.5 py-0.5 text-xs font-medium ${intensity.cls}`}
            title="Intensidad: cuánto se aparta el río de lo normal (no es la probabilidad)"
          >
            {intensity.label}
          </span>
        )}
      </div>
      <p className="text-sm mt-1">{alert.message}</p>
      <p className="text-xs mt-2 opacity-80">
        {formatDate(alert.startsAt)} {formatHour(alert.startsAt)} →{' '}
        {formatDate(alert.endsAt)} {formatHour(alert.endsAt)} ·{' '}
        {alert.source === 'amarra'
          ? 'nivel estimado en tu amarra contra tu rango seguro'
          : alert.source === 'nivel'
            ? 'según el nivel del río pronosticado (no mira tu amarra)'
            : `estimación floja: solo por viento, sin nivel del río · viento medio ${alert.avgWindKt} kt`}
      </p>
    </div>
  );
}

export function NoAlerts({ mooring = false }: { mooring?: boolean }) {
  return (
    <div className="rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 px-4 py-3 text-sm">
      {mooring
        ? '✓ El nivel estimado se mantiene dentro de tu rango seguro los próximos 7 días.'
        : '✓ Sin sudestadas ni bajantes pronunciadas previstas en el horizonte del pronóstico.'}
    </div>
  );
}

const FOG_STYLES: Record<number, string> = {
  1: 'bg-slate-50 border-slate-300 text-slate-700',
  2: 'bg-slate-200 border-slate-500 text-slate-900',
};

/**
 * Lista consolidada de alertas de niebla: una sola tarjeta con una fila por
 * ventana, en vez de un banner grande por día. Compacta y comparable de un
 * vistazo. El borde toma el color de la severidad más alta.
 */
export function FogAlertList({ alerts }: { alerts: FogAlert[] }) {
  if (alerts.length === 0) return null;

  const maxSeverity = Math.max(...alerts.map((a) => a.severity)) as 1 | 2;
  const hasNiebla = alerts.some((a) => a.severity === 2);
  const hasNeblina = alerts.some((a) => a.severity === 1);
  const title =
    hasNiebla && hasNeblina
      ? 'Niebla / visibilidad reducida'
      : hasNiebla
        ? 'Niebla'
        : 'Visibilidad reducida';

  return (
    <div className={`rounded-lg border ${FOG_STYLES[maxSeverity]}`}>
      <div className="flex items-center justify-between gap-2 px-4 pt-3 pb-2">
        <span className="font-semibold">
          🌫️ {title}
          {alerts.length > 1 && (
            <span className="ml-1 font-normal opacity-70">
              · {alerts.length} ventanas
            </span>
          )}
        </span>
      </div>
      <ul className="divide-y divide-current/10">
        {alerts.map((a, i) => {
          const sameDay = a.startsAt.slice(0, 10) === a.endsAt.slice(0, 10);
          return (
            <li
              key={i}
              className="flex items-baseline justify-between gap-3 px-4 py-2 text-sm"
            >
              <span className="min-w-0">
                <span className="font-medium">{formatDate(a.startsAt)}</span>{' '}
                <span className="opacity-80">
                  {formatHour(a.startsAt)}–
                  {sameDay ? '' : `${formatDate(a.endsAt)} `}
                  {formatHour(a.endsAt)}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2 text-xs">
                <span className="rounded bg-current/10 px-1.5 py-0.5 font-medium">
                  {a.severity === 2 ? 'niebla' : 'neblina'}
                </span>
                <span className="opacity-80">vis. {formatVisibility(a.minVisibilityM)}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function NoFogAlerts() {
  return (
    <div className="rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 px-4 py-3 text-sm">
      ✓ Sin niebla marcada prevista en el horizonte del pronóstico.
    </div>
  );
}

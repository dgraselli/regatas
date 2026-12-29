'use client';

import { useState, useMemo, useEffect, useRef } from 'react';
import { useForecast } from '@/lib/hooks/useForecast';
import { useNowInTz } from '@/lib/hooks/useNow';
import { useWaterLevel } from '@/lib/hooks/useWaterLevel';
import { useWaterAlerts } from '@/lib/hooks/useWaterAlerts';
import { useMetarObservation } from '@/lib/hooks/useMetarObservation';
import { useCarpStation } from '@/lib/hooks/useCarpStation';
import { nearestCarpStation } from '@/lib/services/carp';
import { Onboarding } from '@/components/common/Onboarding';
import { useProfile } from '@/lib/profile/ProfileContext';
import { ForecastStrip } from '@/components/dashboard/ForecastStrip';
import { HourlyWindChart } from '@/components/dashboard/HourlyWindChart';
import { HourlyWaveChart } from '@/components/dashboard/HourlyWaveChart';
import { TrafficLight } from '@/components/dashboard/TrafficLight';
import { TideSummary } from '@/components/dashboard/TideSummary';
import { ObservedNow } from '@/components/dashboard/ObservedNow';
import { MetodologiaPanel } from '@/components/dashboard/MetodologiaPanel';
import { LocationPicker } from '@/components/common/LocationPicker';
import { LocateButton } from '@/components/common/LocateButton';
import { BoatPicker } from '@/components/common/BoatPicker';
import { CautionPicker } from '@/components/common/CautionPicker';
import { OfflineBadge } from '@/components/common/OfflineBadge';
import { StaleForecastNotice } from '@/components/common/StaleForecastNotice';
import { Card, CardHeader } from '@/components/ui/Card';
import { Loading, ErrorState } from '@/components/ui/States';
import { formatDate, todayInTz } from '@/lib/format';
import { TIMEZONE } from '@/lib/profile/defaults';
import { scoringFor } from '@/lib/config/boat';
import { reasonIcon } from '@/lib/reasonIcon';
import { track } from '@/lib/analytics';

export default function DashboardPage() {
  const { profile, hydrated, activeLocation, activeBoat, setActiveLocation, setActiveBoat, setCaution } =
    useProfile();
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const water = useWaterLevel(activeLocation);
  const metar = useMetarObservation(activeLocation);
  const [carpStation, setCarpStation] = useState('norden');
  const carp = useCarpStation(carpStation);
  // El CARP sigue al lugar elegido: muestra la estación de la CARP más cercana.
  // El selector del widget lo cambia a mano; la elección manual queda hasta el
  // próximo cambio de lugar.
  const locId = activeLocation?.id;
  const locLat = activeLocation?.lat;
  const locLon = activeLocation?.lon;
  useEffect(() => {
    if (locLat != null && locLon != null) {
      setCarpStation(nearestCarpStation(locLat, locLon));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locId, locLat, locLon]);
  const { data, isLoading, isError, isFetching, error, refetch } = useForecast(
    activeLocation,
    profile.caution,
    profile.lowWindKt,
    activeBoat?.propulsion ?? 'vela',
  );

  // Hora actual en la zona horaria del lugar (mismo formato que los puntos
  // horarios), para marcar el "ahora" en los gráficos del día de hoy.
  const nowLocal = useNowInTz(activeLocation?.timezone ?? TIMEZONE);
  // Descartar días ya pasados: el caché persistido puede servir un pronóstico
  // viejo (de un día anterior) mientras revalida. Solo desde el día en curso.
  const today = todayInTz(activeLocation?.timezone ?? TIMEZONE);
  // Alertas de agua: contra el rango seguro de la amarra si se puede estimar el
  // nivel ahí; si no, las regionales. Los días se repuntúan con ellas.
  const water_ = useWaterAlerts({
    location: activeLocation,
    forecast: data,
    water: water.data,
    now: nowLocal,
    caution: profile.caution,
    lowWindKt: profile.lowWindKt,
    propulsion: activeBoat?.propulsion ?? 'vela',
  });
  const days = water_.days.filter((d) => d.date >= today);
  // Si la selección guardada apunta a un día ya pasado, caer al primer día vigente.
  const selectedIsValid = selectedDate != null && days.some((d) => d.date === selectedDate);
  const activeDate = (selectedIsValid ? selectedDate : days[0]?.date) ?? '';
  // Umbrales de niebla según la tolerancia, para marcar niebla/neblina en cada tarjeta.
  const fogThresholds = scoringFor(profile.caution);
  const selectedDay = days.find((d) => d.date === activeDate);

  // Un caché (service worker / persistido) puede servir un pronóstico tan viejo
  // que TODOS sus días ya pasaron: en vez de dejar el panel en blanco, se pide
  // uno nuevo (una sola vez, para no entrar en loop si offline devuelve lo mismo).
  const allDaysStale = !!data && days.length === 0;
  const retriedStale = useRef(false);
  useEffect(() => {
    if (allDaysStale && !retriedStale.current) {
      retriedStale.current = true;
      refetch();
    }
  }, [allDaysStale, refetch]);

  const hoursOfDay = useMemo(
    () => (data?.bundle.hourly ?? []).filter((p) => p.time.slice(0, 10) === activeDate),
    [data, activeDate],
  );

  if (!hydrated) return <Loading />;

  if (!activeLocation) {
    return (
      <Onboarding
        title="Configurá tu lugar"
        body="Agregá tu amarra o el lugar desde donde navegás para ver el pronóstico y el semáforo de navegabilidad."
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">¿Salimos a navegar?</h1>
          <p className="text-slate-500 text-sm">
            Pronóstico de los próximos días con semáforo de navegabilidad
            {activeBoat ? ` para el ${activeBoat.name}` : ''}.
          </p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <LocationPicker
            locations={profile.locations}
            value={activeLocation.id}
            onChange={setActiveLocation}
          />
          <LocateButton />
          {profile.boats.length > 1 && (
            <BoatPicker
              boats={profile.boats}
              value={activeBoat?.id ?? null}
              onChange={setActiveBoat}
            />
          )}
          <CautionPicker
            value={profile.caution}
            onChange={(c) => {
              setCaution(c);
              track('change_caution', { caution: c });
            }}
          />
          <OfflineBadge fetchedAt={data?.bundle.fetchedAt} />
        </div>
      </div>

      {isLoading && <Loading label="Obteniendo pronóstico…" />}
      {/* Error duro solo si no hay ningún dato cacheado para mostrar. Si hay
          datos viejos, el aviso prominente va dentro del bloque de abajo. */}
      {isError && !data && <ErrorState message={(error as Error)?.message} />}

      {data && (
        <>
          {/* OBSERVADO AHORA: primero de todo. Veredicto "¿está para navegar ahora?"
              según lo medido + los dos widgets (CARP y visibilidad) lado a lado. Es el
              presente; no entra al semáforo del pronóstico. */}
          <ObservedNow
            carp={carp.data ?? undefined}
            metar={metar.data ?? undefined}
            caution={profile.caution}
            station={carpStation}
            onStationChange={setCarpStation}
          />

          {/* PRONÓSTICO: los próximos días, el semáforo y el detalle. */}
          <section className="space-y-6">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              Pronóstico
              <span className="ml-1 font-normal normal-case tracking-normal text-slate-400">
                · próximos días
              </span>
            </h2>

            <StaleForecastNotice
              fetchedAt={data.bundle.fetchedAt}
              isError={isError}
              isFetching={isFetching}
            />

            <TideSummary
              status={water.data}
              hourly={data.bundle.hourly}
              surge={water_.surge}
              safeMinM={activeLocation.safeLevelMinM}
              safeMaxM={activeLocation.safeLevelMaxM}
              timezone={activeLocation.timezone}
            />

            {/* Todos los días del pronóstico guardado ya pasaron: avisar en vez de
                mostrar un panel vacío sin explicación. */}
            {allDaysStale &&
              (isFetching ? (
                <Loading label="Recuperando información del clima…" />
              ) : (
                <div
                  role="alert"
                  className="rounded-lg border border-amber-300 bg-amber-100 px-4 py-3 text-sm text-amber-900"
                >
                  <p className="font-semibold flex items-center gap-2">
                    <span aria-hidden>⚠️</span>
                    El pronóstico guardado quedó desactualizado
                  </p>
                  <p className="mt-1">
                    No se pudo obtener uno nuevo. Revisá tu conexión y recargá la página.
                  </p>
                </div>
              ))}

            <ForecastStrip
              days={days}
              selectedDate={activeDate}
              onSelect={setSelectedDate}
              fogYellowM={fogThresholds.fogYellowM}
              fogRedM={fogThresholds.fogRedM}
            />

            {selectedDay && (
              <Card>
                <CardHeader
                  title={formatDate(selectedDay.date)}
                  subtitle={`Viento ~${selectedDay.metrics.windMedianKt} kt · ráfagas hasta ${selectedDay.metrics.gustPeakKt} kt`}
                  right={<TrafficLight level={selectedDay.level} />}
                />
                <div className="px-4 pb-4 pt-3">
                  <ul className="mb-4 space-y-1">
                    {selectedDay.reasons.map((r, i) => (
                      <li key={i} className="text-sm text-slate-600 flex gap-2">
                        <span aria-hidden className="w-4 shrink-0 text-center">
                          {reasonIcon(r)}
                        </span>
                        {r}
                      </li>
                    ))}
                  </ul>
                  <HourlyWindChart
                    points={hoursOfDay}
                    caution={profile.caution}
                    lowWindKt={profile.lowWindKt}
                    location={{ lat: activeLocation.lat, lon: activeLocation.lon }}
                    now={nowLocal}
                  />
                  {hoursOfDay.some((p) => p.waveHeightM != null) && (
                    <div className="mt-4 border-t border-slate-100 pt-3">
                      <p className="mb-1 text-xs font-medium text-slate-500">🌊 Oleaje</p>
                      <HourlyWaveChart
                        points={hoursOfDay}
                        caution={profile.caution}
                        location={{ lat: activeLocation.lat, lon: activeLocation.lon }}
                        now={nowLocal}
                      />
                    </div>
                  )}
                </div>
              </Card>
            )}
          </section>
        </>
      )}

      <MetodologiaPanel caution={profile.caution} propulsion={activeBoat?.propulsion ?? 'vela'} />
    </div>
  );
}

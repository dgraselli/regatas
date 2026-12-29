'use client';

import { useForecast } from '@/lib/hooks/useForecast';
import { useWaterLevel } from '@/lib/hooks/useWaterLevel';
import { useWaterAlerts } from '@/lib/hooks/useWaterAlerts';
import { useProfile } from '@/lib/profile/ProfileContext';
import { AlertBanner, NoAlerts } from '@/components/alerts/AlertBanner';
import { WaterLevelGauge } from '@/components/alerts/WaterLevelGauge';
import { TideWindowChart } from '@/components/alerts/TideWindowChart';
import { MetodologiaInfo } from '@/components/alerts/MetodologiaInfo';
import { LocationPicker } from '@/components/common/LocationPicker';
import { StaleForecastNotice } from '@/components/common/StaleForecastNotice';
import { Onboarding } from '@/components/common/Onboarding';
import { Card, CardHeader } from '@/components/ui/Card';
import { Loading, ErrorState } from '@/components/ui/States';
import { useNowInTz } from '@/lib/hooks/useNow';
import { buildTideWindow } from '@/lib/domain/tideWindow';
import { TIMEZONE } from '@/lib/profile/defaults';
import { formatHour } from '@/lib/format';

export default function MareasPage() {
  const { profile, hydrated, activeLocation, setActiveLocation } = useProfile();
  const forecast = useForecast(activeLocation, profile.caution, profile.lowWindKt);
  const water = useWaterLevel(activeLocation);
  const now = useNowInTz(activeLocation?.timezone ?? TIMEZONE);
  const alerts = useWaterAlerts({
    location: activeLocation,
    forecast: forecast.data,
    water: water.data,
    now,
    caution: profile.caution,
    lowWindKt: profile.lowWindKt,
  });
  const win = buildTideWindow(
    water.data?.observations ?? [],
    forecast.data?.bundle.hourly ?? [],
    now,
    { safeMinM: activeLocation?.safeLevelMinM, safeMaxM: activeLocation?.safeLevelMaxM },
  );

  if (!hydrated) return <Loading />;
  if (!activeLocation) {
    return (
      <Onboarding
        title="Configurá tu lugar"
        body="Agregá tu amarra para ver el nivel del agua y las alertas de sudestada y bajante en tu zona."
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">Mareas</h1>
          <p className="text-slate-500 text-sm">
            Nivel del agua observado y marea meteorológica (sudestadas y bajantes) en tu zona.
            Las alertas de niebla están en el panel.
          </p>
        </div>
        <LocationPicker
          locations={profile.locations}
          value={activeLocation.id}
          onChange={setActiveLocation}
        />
      </div>

      <Card>
        <CardHeader
          title="Nivel de agua"
          subtitle="Medido por el SHN (estación más cercana) y estimado hasta 12 h"
        />
        <div className="px-4 pb-4 pt-3">
          {water.isLoading && <Loading />}
          {water.isError && <ErrorState />}
          {water.data && water.data.observations.length === 0 && (
            <p className="text-sm text-slate-500">
              Sin datos recientes de la estación más cercana.
            </p>
          )}

          {water.data && water.data.observations.length > 0 && (
            <>
              <WaterLevelGauge status={water.data} estimate={win.now} />

              {win.unsafe.length > 0 ? (
                <ul className="mt-3 space-y-1 text-sm">
                  {win.unsafe.map((sp, i) => (
                    <li key={i} className={sp.kind === 'bajo' ? 'text-mar-700' : 'text-orange-800'}>
                      ⚠️ <strong>{sp.kind === 'bajo' ? 'Poca agua' : 'Agua alta'}</strong> desde las{' '}
                      {formatHour(sp.startsAt)}{' '}
                      {sp.endsAt ? `hasta las ${formatHour(sp.endsAt)}` : 'y sigue así'}
                    </li>
                  ))}
                </ul>
              ) : activeLocation.safeLevelMinM != null || activeLocation.safeLevelMaxM != null ? (
                <p className="mt-3 text-sm text-emerald-700">
                  ✓ El nivel se mantiene dentro de tu rango seguro las próximas 12 h.
                </p>
              ) : (
                <p className="mt-3 text-sm text-slate-500">
                  Definí los niveles seguros de tu amarra en Perfil para que te avise hasta qué hora
                  podés salir.
                </p>
              )}

              <div className="mt-3">
                <TideWindowChart
                  win={win}
                  now={now}
                  safeMinM={activeLocation.safeLevelMinM}
                  safeMaxM={activeLocation.safeLevelMaxM}
                />
              </div>
            </>
          )}
        </div>
      </Card>

      {forecast.isLoading && <Loading />}
      {forecast.isError && !forecast.data && (
        <ErrorState message={(forecast.error as Error)?.message} />
      )}
      {forecast.data && (
        <StaleForecastNotice
          fetchedAt={forecast.data.bundle.fetchedAt}
          isError={forecast.isError}
          isFetching={forecast.isFetching}
        />
      )}

      {forecast.data && (
        <section className="space-y-2">
          <h2 className="font-semibold text-slate-700">
            {alerts.fromMooring ? 'Nivel en tu amarra, próximos 7 días' : 'Marea meteorológica'}
          </h2>
          <p className="text-xs text-slate-500">
            {alerts.fromMooring
              ? 'Nivel estimado con el pronóstico del río (Open-Meteo) corregido y anclado a lo medido en la estación, contra tu rango seguro. Error típico ~0.2 m: tomalo como aviso, no como certeza.'
              : 'Cuánto se aparta el río de lo normal en los próximos 7 días, con umbrales iguales para todos (no mira tu amarra). Cargá los niveles seguros de tu amarra en Perfil para que el aviso sea contra tu rango.'}
          </p>
          {!alerts.fromMooring && (
            <p className="text-xs text-slate-400">
              La intensidad (<span className="font-medium">marcada</span> →{' '}
              <span className="font-medium">severa</span>) indica <strong>cuánto</strong> sube o
              baja el río, no la probabilidad. Los apartamientos chicos no se avisan.
            </p>
          )}
          {alerts.surge.length > 0 ? (
            alerts.surge.map((a, i) => <AlertBanner key={i} alert={a} />)
          ) : (
            <NoAlerts mooring={alerts.fromMooring} />
          )}
          {alerts.surge.length > 0 && (
            <p className="text-xs text-slate-400">
              Es un pronóstico de modelo (Open-Meteo), orientativo. Ante una alerta fuerte,
              confirmá con el{' '}
              <a
                href="https://www.smn.gob.ar/alertas"
                target="_blank"
                rel="noreferrer"
                className="text-mar-600 underline hover:text-mar-700"
              >
                aviso del SMN ↗
              </a>{' '}
              o el{' '}
              <a
                href="https://www.hidro.gob.ar/oceanografia/AACRIOPLA.asp"
                target="_blank"
                rel="noreferrer"
                className="text-mar-600 underline hover:text-mar-700"
              >
                aviso de crecida del Río de la Plata (SHN) ↗
              </a>
              .
            </p>
          )}
        </section>
      )}

      <MetodologiaInfo stationName={water.data?.stationName} />
    </div>
  );
}

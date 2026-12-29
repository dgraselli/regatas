import { getJson, USE_MOCKS } from '@/lib/services/http';
import { mockCarpStation } from '@/mocks/handlers';
import { haversineNm } from '@/lib/domain/geo';

/**
 * Estaciones de la CARP disponibles en el Worker (`/carp/<key>`). El id interno (p1)
 * lo resuelve el Worker; acá van la clave de ruta, el rótulo, dónde está y sus
 * coordenadas (para elegir la más cercana al lugar del usuario).
 * Norden primero: es la de mitad de río, la más representativa de "cómo está afuera".
 *
 * OJO Norden: la CARP lo rotula "mitad de río" pero su telemetría la alimenta el sensor
 * de Colonia (ver worker/metar.js), así que su posición exacta es incierta. Lo ubicamos
 * mid-río del Plata superior —lo que representa— para que los lugares de la costa
 * argentina (Buenos Aires, La Plata) lo tomen como "lo de afuera".
 */
export const CARP_STATIONS = [
  { key: 'norden', label: 'Piloto Norden', where: 'medio del Río de la Plata', lat: -34.8, lon: -58.0 },
  { key: 'colonia', label: 'Colonia', where: 'Puerto de Colonia', lat: -34.47, lon: -57.84 },
  { key: 'carmelo', label: 'Carmelo', where: 'Puerto de Carmelo', lat: -33.997, lon: -58.293 },
  { key: 'conchillas', label: 'Conchillas', where: 'Puerto de Conchillas', lat: -34.18, lon: -58.05 },
] as const;

export type CarpStationKey = (typeof CARP_STATIONS)[number]['key'];

/**
 * Estación de la CARP más cercana a un punto (lat/lon). Se usa para que el CARP del
 * panel siga al lugar elegido; el usuario igual puede cambiarla a mano.
 */
export function nearestCarpStation(lat: number, lon: number): CarpStationKey {
  let best: (typeof CARP_STATIONS)[number] = CARP_STATIONS[0];
  let bestNm = Infinity;
  for (const s of CARP_STATIONS) {
    const nm = haversineNm(lat, lon, s.lat, s.lon);
    if (nm < bestNm) {
      bestNm = nm;
      best = s;
    }
  }
  return best.key;
}

/**
 * Telemetría OBSERVADA (no pronóstico) del Piloto Norden, vía el Cloudflare Worker
 * (`/carp/norden`). El dato original lo publica la CARP en su widget "MariWeb"
 * (meteo.comisionriodelaplata.org), que no trae CORS y además exige cookie de sesión;
 * el Worker resuelve ambas cosas y devuelve este JSON limpio. Si el proxy no responde
 * (Worker caído, localhost, sin datos), devolvemos `null` y la UI no muestra la tarjeta:
 * es un dato complementario "de ahora".
 *
 * OJO: la marea viene en datum **LIMB** (de la CARP), distinto de la escala SHN/INA del
 * resto de la app → es una referencia regional, no se mezcla con las alertas de amarra.
 */
const CARP_API = process.env.NEXT_PUBLIC_CARP_API ?? 'https://api.regatas.com.ar/carp';

/** Forma cruda tal como la devuelve el Worker. */
interface CarpWorkerResponse {
  station: string;
  sourceName?: string | null;
  tz?: string;
  tide?: {
    latest?: { time?: string; heightM?: number; source?: string } | null;
    series?: [number, number][];
  } | null;
  wind?: {
    latest?: {
      time?: string;
      speedKt?: number;
      gustKt?: number;
      dirDeg?: number;
      source?: string;
    } | null;
  } | null;
}

export interface CarpTideReading {
  timeIso: string | null;
  heightM: number | null;
  source: string | null;
}

export interface CarpWindReading {
  timeIso: string | null;
  speedKt: number | null;
  gustKt: number | null;
  dirDeg: number | null;
  source: string | null;
}

export interface CarpStatus {
  station: string;
  /** Nombre interno del sensor que alimenta la estación (p.ej. "Colonia"). */
  sourceName: string | null;
  tide: CarpTideReading;
  wind: CarpWindReading;
  /** Serie de marea de ~24 h: [epochMs, metros]. Disponible para graficar. */
  tideSeries: [number, number][];
}

/**
 * Las horas del Worker vienen como "2026-12-09 11:24:00" en UTC-3 ("naive", sin
 * offset). Las pasamos a ISO con `-03:00` para que el resto de la app (ageLabel, etc.)
 * las interprete bien.
 */
function toIso(local?: string | null): string | null {
  if (!local) return null;
  const s = local.trim().replace(' ', 'T');
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s) ? `${s}-03:00` : null;
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function normalize(raw: CarpWorkerResponse): CarpStatus | null {
  if (!raw || (!raw.tide && !raw.wind)) return null;
  const t = raw.tide?.latest ?? null;
  const w = raw.wind?.latest ?? null;
  return {
    station: raw.station ?? 'Norden',
    sourceName: raw.sourceName ?? null,
    tide: {
      timeIso: toIso(t?.time),
      heightM: num(t?.heightM),
      source: t?.source ?? null,
    },
    wind: {
      timeIso: toIso(w?.time),
      speedKt: num(w?.speedKt),
      gustKt: num(w?.gustKt),
      dirDeg: num(w?.dirDeg),
      source: w?.source ?? null,
    },
    tideSeries: Array.isArray(raw.tide?.series) ? raw.tide!.series! : [],
  };
}

/**
 * Última observación de una estación de la CARP. Pasa por el proxy propio
 * (`/carp/<key>`, Cloudflare Worker). Devuelve `null` ante cualquier problema.
 */
export async function getCarpStation(key: string): Promise<CarpStatus | null> {
  try {
    const raw = USE_MOCKS
      ? mockCarpStation(key)
      : await getJson<CarpWorkerResponse>(`${CARP_API}/${encodeURIComponent(key)}`);
    return normalize(raw);
  } catch {
    return null;
  }
}

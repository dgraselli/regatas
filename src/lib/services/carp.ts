import { getJson, USE_MOCKS } from '@/lib/services/http';
import { mockCarpStation } from '@/mocks/handlers';

/**
 * Estaciones de la CARP disponibles en el Worker (`/carp/<key>`). El id interno (p1)
 * lo resuelve el Worker; acá solo va la clave de ruta, el rótulo y dónde está.
 * Norden primero: es la de mitad de río, la más representativa de "cómo está afuera".
 */
export const CARP_STATIONS = [
  { key: 'norden', label: 'Piloto Norden', where: 'medio del Río de la Plata' },
  { key: 'colonia', label: 'Colonia', where: 'Puerto de Colonia' },
  { key: 'carmelo', label: 'Carmelo', where: 'Puerto de Carmelo' },
  { key: 'conchillas', label: 'Conchillas', where: 'Puerto de Conchillas' },
] as const;

export type CarpStationKey = (typeof CARP_STATIONS)[number]['key'];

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

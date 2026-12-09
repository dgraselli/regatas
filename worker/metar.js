/**
 * Cloudflare Worker: proxy de SOLO LECTURA para METAR (aviationweather.gov / NOAA)
 * y para las alturas horarias del SHN (hidro.gov.ar), en `/shn/alturas`.
 *
 * La app es estática (GitHub Pages, detrás de Cloudflare) y hace fetch 100% del
 * cliente; la API de METAR no trae header CORS, así que el navegador no puede
 * llamarla directo. Este Worker corre a demanda en el borde, hace la llamada
 * server-to-server (sin CORS), cachea (~60 s) y responde con CORS. Es stateless:
 * no guarda nada ni maneja datos de usuario.
 *
 * Se engancha por Workers Route a `regatas.com.ar/api/metar*` (ver wrangler.toml),
 * así el navegador lo llama SAME-ORIGIN. Deploy: `npx wrangler deploy` (ver README).
 */
const UPSTREAM = 'https://aviationweather.gov/api/data/metar';
// Todas las estaciones, ~12 días, hora por hora. URL fija: el Worker no acepta
// parámetros para esta ruta, así que no sirve para pedir otra cosa al SHN.
// OJO (dic/2026): el SHN rediseñó su sitio y retiró este CSV — hoy 301 → HTML, así
// que `/shn/alturas` devuelve basura y la app cae sola al INA. Se deja porque no
// rompe nada; para revivirlo hay que migrar al endpoint nuevo api.shn.gob.ar, que
// está detrás de un anti-bot (rechaza headers sueltos). Ver scripts/nivel-eval.mjs,
// que ya cae al INA.
const SHN_CSV = 'https://www.hidro.gov.ar/oceanografia/AlturasHorarias.asp?export=csv';
// El mareógrafo mide a los :45 y el SHN publica minutos después: 5 min de caché
// en el borde alcanzan para no martillar al SHN sin atrasar el dato.
const SHN_TTL = 300;

// --- CARP / MariWeb (Pilote Norden): viento y marea OBSERVADOS (no pronóstico) ---
// La Comisión Administradora del Río de la Plata publica telemetría en vivo de sus
// mareógrafos/estaciones en https://www.comisionriodelaplata.org/servicios_main.php?sid=VM,
// embebida como un iframe de meteo.comisionriodelaplata.org (plataforma "MariWeb").
// Al hacer click en una estación, un POST a ecsCommand.php trae las últimas 24 h de
// marea (serie cada ~5 min) y viento (último dato + rosa). NO tiene CORS, igual que
// SHN/METAR → se proxea acá. OJO: requiere una COOKIE DE SESIÓN (HttpOnly): sin ella
// el endpoint devuelve un cascarón sin datos. Por eso el handler hace handshake:
// 1) POST "de cebado" al propio endpoint para que el server emita la cookie,
// 2) POST con esa cookie para traer los datos.
// La respuesta viene envuelta como `<token>|JSON**<json>` (hay que pelar el prefijo).
// Las horas vienen en UTC-3 ("naive", ya es hora local del Río de la Plata).
const MARIWEB_CMD = 'https://meteo.comisionriodelaplata.org/ecsCommand.php?c=telemetry/updateTelemetry';
// id de estación en MariWeb (campo p1). Mapeo VERIFICADO interceptando el click de
// cada marcador en el mapa oficial (título del popup "… (Station N)"):
//   Colonia=1 · Norden=2 · Carmelo=3 · Conchillas=4. Las 4 están vivas.
// OJO con el `name` INTERNO del payload: para Norden dice "Colonia" y para Colonia
// "Colonia2" (el Piloto Norden lo alimenta el sensor de Colonia; CARP lo rotula
// Norden en su UI). Por eso el nombre a mostrar sale de CARP_LABELS, no del payload.
const CARP_STATIONS = { colonia: 1, norden: 2, carmelo: 3, conchillas: 4 };
// Nombre para mostrar (el `name` interno del payload no es confiable, ver arriba).
const CARP_LABELS = { colonia: 'Colonia', norden: 'Norden', carmelo: 'Carmelo', conchillas: 'Conchillas' };
const CARP_TTL = 300; // el mareógrafo publica cada pocos minutos; 5 min alcanza.
// User-Agent genérico: NO filtrar datos del usuario a terceros (ver política del repo).
const CARP_UA = { 'user-agent': 'Mozilla/5.0 (compatible; regatas.com.ar telemetry proxy)' };

const ALLOW_ORIGIN = 'https://regatas.com.ar';

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors() });
    if (request.method !== 'GET') return json({ error: 'method' }, 405);

    const url = new URL(request.url);
    if (url.pathname.startsWith('/shn/alturas')) return shnAlturas();
    if (url.pathname.startsWith('/carp/')) {
      const key = url.pathname.slice('/carp/'.length).toLowerCase();
      const stationId = CARP_STATIONS[key];
      if (!stationId) return json({ error: 'station', valid: Object.keys(CARP_STATIONS) }, 400);
      return carpTelemetry(key, stationId);
    }

    // Sanitizar los ids: solo códigos ICAO (letras/números, 3–4), separados por coma.
    // Evita que el Worker sea un proxy abierto: solo sirve para pedir METAR.
    const ids = (url.searchParams.get('ids') ?? '')
      .toUpperCase()
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^[A-Z0-9]{3,4}$/.test(s))
      .slice(0, 8);
    if (!ids.length) return json({ error: 'ids' }, 400);
    const hours = Math.min(24, Math.max(1, Number(url.searchParams.get('hours')) || 2));

    const upstream = `${UPSTREAM}?ids=${ids.join(',')}&format=json&hours=${hours}`;
    let res;
    try {
      res = await fetch(upstream, { cf: { cacheTtl: 60, cacheEverything: true } });
    } catch {
      return json({ error: 'fetch' }, 502);
    }
    if (!res.ok) return json({ error: 'upstream', status: res.status }, 502);

    return new Response(res.body, {
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'public, max-age=60',
        ...cors(),
      },
    });
  },
};

async function shnAlturas() {
  let res;
  try {
    res = await fetch(SHN_CSV, { cf: { cacheTtl: SHN_TTL, cacheEverything: true } });
  } catch {
    return json({ error: 'fetch' }, 502);
  }
  if (!res.ok) return json({ error: 'upstream', status: res.status }, 502);

  // El SHN responde en windows-1252 ("Martín García"): se pasa a UTF-8 acá para
  // que el navegador no tenga que adivinar la codificación.
  const text = new TextDecoder('windows-1252').decode(await res.arrayBuffer());
  return new Response(text, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'cache-control': `public, max-age=${SHN_TTL}`,
      ...cors(),
    },
  });
}

// --- CARP / MariWeb: marea + viento observados de la estación (Norden) ----------
// Devuelve JSON limpio y propio (no el envoltorio de MariWeb):
//   { station, fetchedAt, tz:'UTC-3',
//     tide: { latest:{ time, heightM, source }, series:[[epochMs, heightM], ...] },
//     wind: { latest:{ time, speedKt, gustKt, dirDeg, source } } }
async function carpTelemetry(key, stationId) {
  let raw;
  let cookie = '';
  try {
    // Handshake de sesión SIN tocar el anti-hotlinking: se llama dos veces al propio
    // endpoint público ecsCommand (uso normal de la API, no se falsifica Referer):
    //   1) POST "de cebado" (p=1): devuelve el cascarón y, se espera, emite la cookie.
    //   2) POST con esa cookie: devuelve los datos.
    // NOTA: este paso es el ÚNICO no verificado localmente (el server tiene la cadena
    // TLS rota + DH débil y curl/node no llegan; sí lo hacen el navegador y Cloudflare).
    // Si al desplegar el "cebado" NO emitiera cookie, hay que conseguir la sesión de
    // otra forma (ver nota en README) — y eso es DECISIÓN del dueño del sitio, porque
    // la raíz del widget está protegida por Referer de la CARP.
    const prime = await fetch(MARIWEB_CMD, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', ...CARP_UA },
      body: 'p=1',
    });
    cookie = pickSessionCookie(prime.headers);
    const res = await fetch(MARIWEB_CMD, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        ...(cookie ? { cookie } : {}),
        ...CARP_UA,
      },
      body: `p=1&p1=${stationId}&p2=1&p3=1`,
    });
    if (!res.ok) return json({ error: 'upstream', status: res.status }, 502);
    raw = await res.text();
  } catch {
    return json({ error: 'fetch' }, 502);
  }

  // La respuesta viene como `<token>|JSON**<json>`: pelamos el prefijo.
  const bar = raw.indexOf('|');
  let payload = bar >= 0 ? raw.slice(bar + 1) : raw;
  if (payload.startsWith('JSON**')) payload = payload.slice(6);
  let data;
  try {
    data = JSON.parse(payload);
  } catch {
    // Típico cuando falta la cookie (cascarón) o cambió el formato. `gotCookie`
    // distingue los casos: false => el cebado no dio sesión (ver NOTA del handshake).
    return json({ error: 'parse', gotCookie: !!cookie, len: raw.length }, 502);
  }
  if (!data || !data.tide) return json({ error: 'no-data' }, 502);

  const out = {
    station: CARP_LABELS[key] || key,
    sourceName: data.name || null, // etiqueta interna del sensor (p.ej. "Colonia")
    fetchedAt: new Date().toISOString(),
    tz: 'UTC-3',
    tide: {
      latest: parseLatest(data.tide && data.tide.latest, ['time', 'heightM', 'units', 'battery', 'source']),
      series: ((data.tide.chart && data.tide.chart.series && data.tide.chart.series[0] &&
        data.tide.chart.series[0].data) || []).map(([t, v]) => [t, Number(v)]),
    },
    wind: {
      latest: parseLatest(data.wind && data.wind.latest, ['time', 'speedKt', 'gustKt', 'units', 'dirDeg', 'source']),
    },
  };

  return new Response(JSON.stringify(out), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': `public, max-age=${CARP_TTL}`,
      ...cors(),
    },
  });
}

// Extrae el name=value de la PRIMERA cookie que emite el server (Set-Cookie puede
// venir repetido; en Workers getSetCookie() lo da como lista). Devolvemos solo los
// pares "nombre=valor" (sin atributos), que es lo que hay que reenviar.
function pickSessionCookie(headers) {
  const list = typeof headers.getSetCookie === 'function'
    ? headers.getSetCookie()
    : (headers.get('set-cookie') ? [headers.get('set-cookie')] : []);
  return list.map((c) => c.split(';')[0].trim()).filter(Boolean).join('; ');
}

// Las tablas "Latest information" de MariWeb vienen como HTML URL-encoded. Sacamos
// las celdas de la ÚLTIMA fila (los valores) y las mapeamos a las claves dadas.
function parseLatest(encoded, keys) {
  if (!encoded) return null;
  let html;
  try { html = decodeURIComponent(encoded); } catch { html = encoded; }
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => m[1]);
  if (!rows.length) return null;
  const cells = [...rows[rows.length - 1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)]
    .map((m) => m[1].replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim());
  if (!cells.length) return null;
  const obj = {};
  keys.forEach((k, i) => { if (cells[i] !== undefined) obj[k] = cells[i]; });
  // numéricos a Number donde corresponde
  for (const k of ['heightM', 'speedKt', 'gustKt', 'dirDeg', 'battery']) {
    if (obj[k] !== undefined && obj[k] !== '') obj[k] = Number(obj[k]);
  }
  return obj;
}

function cors() {
  return {
    'access-control-allow-origin': ALLOW_ORIGIN,
    'access-control-allow-methods': 'GET, OPTIONS',
  };
}

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json', ...cors() },
  });
}

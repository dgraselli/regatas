# Worker METAR + SHN (proxy de visibilidad y marea observadas)

Proxy serverless de solo lectura para METAR (aviationweather.gov). Resuelve que la
app estática (GitHub Pages, detrás de Cloudflare) no puede llamar a la API por falta
de CORS. Ver el porqué en `metar.js` y en `docs/PLAN.md`.

## Qué hace

- Vive en su propio subdominio **`api.regatas.com.ar`** (Worker Custom Domain).
- Escucha en `api.regatas.com.ar/metar?ids=SABE&hours=2`.
- Sanitiza los `ids` (solo ICAO), llama a aviationweather server-to-server, cachea
  ~60 s y responde con CORS (`Access-Control-Allow-Origin: https://regatas.com.ar`).
  Sin estado ni datos de usuario.

> El sitio (GitHub Pages) tiene el apex en **DNS-only** (no proxeado por Cloudflare),
> así que una Route sobre `regatas.com.ar/...` no interceptaría. Por eso el Worker
> usa un subdominio propio y la app lo llama cross-origin (habilitado por el CORS).

### Ruta `/shn/alturas` (marea)

- `api.regatas.com.ar/shn/alturas` → CSV de alturas horarias del SHN
  (`hidro.gov.ar/oceanografia/AlturasHorarias.asp?export=csv`), pasado a UTF-8,
  cacheado 5 min y con CORS. URL fija, sin parámetros.
- Es la fuente principal del nivel observado: el SHN publica minutos después de
  medir y el INA (respaldo) con 1 a 2 h de atraso. Si esta ruta falla, la app cae
  al INA sola.

```bash
curl "https://api.regatas.com.ar/shn/alturas" | head -3
```

### Ruta `/carp/norden` (marea + viento OBSERVADOS de la CARP) — PROTOTIPO

- `api.regatas.com.ar/carp/norden` → JSON propio con la marea y el viento **medidos**
  (no pronóstico) del Piloto Norden, tal como los muestra el popup oficial de la CARP
  (`comisionriodelaplata.org/servicios_main.php?sid=VM`, widget "MariWeb" en
  `meteo.comisionriodelaplata.org`). Forma:

  ```json
  {
    "station": "Norden", "sourceName": "Colonia", "tz": "UTC-3",
    "tide": { "latest": { "time": "...", "heightM": 0.16, "source": "Colonia" },
              "series": [[epochMs, heightM], ...] },
    "wind": { "latest": { "time": "...", "speedKt": 0.9, "gustKt": 1.4, "dirDeg": 350.7 } }
  }
  ```

  ```bash
  curl "https://api.regatas.com.ar/carp/norden"
  ```

- **Cómo funciona:** `POST` a `ecsCommand.php?c=telemetry/updateTelemetry` con
  `p=1&p1=2&p2=1&p3=1` (p1=2 es el id de Norden en MariWeb). La respuesta viene
  envuelta como `<token>|JSON**<json>`; el Worker pela el prefijo y arma el JSON de
  arriba. Requiere **cookie de sesión** (sin ella, el server devuelve un cascarón sin
  datos), que el Worker intenta obtener con un POST "de cebado" previo.

- **⚠️ Prototipo no verificado end-to-end.** El parser está probado contra datos
  reales, pero el *handshake* de sesión no pudo testearse localmente (el server tiene
  la cadena TLS rota + Diffie-Hellman débil; curl/node no llegan, el navegador y
  Cloudflare sí). Al desplegar, probá la ruta:
  - Si devuelve los datos → OK.
  - Si devuelve `{"error":"parse","gotCookie":false,...}` → el cebado no estableció
    sesión. El fallback sería pedir la raíz del widget con el `Referer` de la CARP,
    **pero eso sortea su anti-hotlinking** (sirven el widget solo a su propio dominio;
    por eso embeber el iframe desde otro sitio da 404). Esa decisión es del dueño del
    proyecto: lo más prolijo es **pedirle acceso/una API a la CARP**.

- **Ojo al integrar:** la marea está en **datum LIMB (CARP)**, distinto de la escala
  SHN/INA que usa el resto de la app → mostrarla como panel propio, no mezclar con las
  alertas de sudestada/amarra. Norden lo alimenta el sensor de **Colonia** (así lo
  rotula la propia CARP). Las horas son **UTC-3** "naive". El "viento 24 h" original es
  una rosa; el dato instantáneo (vel/ráfaga/dirección) es el aprovechable.

## Requisitos

- La zona `regatas.com.ar` en Cloudflare (ya está: el DNS se gestiona ahí).
- Node + `wrangler` (`npx wrangler`).

## Deploy

```bash
cd worker
npx wrangler login          # una vez, abre el navegador
npx wrangler deploy         # publica el Worker y crea api.regatas.com.ar (DNS + cert)
```

Probar:

```bash
curl "https://api.regatas.com.ar/metar?ids=SABE&hours=2"
```

Si la app no encuentra el endpoint (Worker no desplegado, o en localhost), la tarjeta
de "visibilidad observada" simplemente **no aparece** — el resto del panel funciona igual.

## Notas

- En desarrollo (`npm run dev`) la app usa mocks o degrada a "sin tarjeta"; el Worker
  solo hace falta en producción.
- Cobertura METAR floja en Colonia/Carmelo (aeropuertos con reporte irregular).

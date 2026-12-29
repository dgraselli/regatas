/** Versión de la app (de package.json, inyectada en build via next.config). */
export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? '0.0.0';

/** Fecha de build (ISO), inyectada en build via next.config. = fecha de publicación. */
export const BUILD_DATE = process.env.NEXT_PUBLIC_BUILD_DATE ?? '';

/** Fecha de publicación formateada (DD/MM/AAAA, hora de Buenos Aires), o '' si no hay. */
export const PUBLISHED_AT = BUILD_DATE
  ? new Date(BUILD_DATE).toLocaleDateString('es-AR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      timeZone: 'America/Argentina/Buenos_Aires',
    })
  : '';

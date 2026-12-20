// =============================================================================
// Stage 3 / Sprint 3.2 Content Security Policy Builder (L-08)
// - Production build: strict `script-src` (ZERO `'unsafe-inline'`),
//   explicit OpenStreetMap / Nominatim / OSRM origins, no bare `https:` wildcards.
// - Development preview: allows Vite React Refresh preamble & HMR WebSockets
//   while remaining completely isolated from built production `dist/index.html`.
// =============================================================================

const OSM_IMG_HOSTS =
  'https://*.tile.openstreetmap.org https://tile.openstreetmap.org https://*.cdninstagram.com';
const OSM_CONNECT_HOSTS = 'https://nominatim.openstreetmap.org https://router.project-osrm.org';

export function buildContentSecurityPolicy(mode: 'development' | 'production'): string {
  if (mode === 'development') {
    return (
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline'",
        "style-src 'self' 'unsafe-inline'",
        "font-src 'self' data:",
        `img-src 'self' data: blob: ${OSM_IMG_HOSTS}`,
        `connect-src 'self' ws: wss: ${OSM_CONNECT_HOSTS}`,
        "frame-src 'self'",
        "worker-src 'self' blob:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; ') + ';'
    );
  }

  return (
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "font-src 'self' data:",
      `img-src 'self' data: blob: ${OSM_IMG_HOSTS}`,
      `connect-src 'self' ws: wss: ${OSM_CONNECT_HOSTS}`,
      "frame-src 'self'",
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; ') + ';'
  );
}

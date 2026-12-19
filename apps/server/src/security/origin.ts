/**
 * Origin allow-listing. Protects the cookie-authenticated WebSocket against
 * Cross-Site WebSocket Hijacking and state-changing API calls against CSRF.
 */
export function createOriginGuard(allowedOrigins: readonly string[]) {
  const allowed = new Set(allowedOrigins.map(normalize));
  return (origin: string | undefined): boolean => origin !== undefined && allowed.has(normalize(origin));
}

function normalize(origin: string): string {
  return origin.trim().replace(/\/+$/, '').toLowerCase();
}

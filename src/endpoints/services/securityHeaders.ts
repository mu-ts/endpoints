/**
 * Authvia REST security headers for Lambda proxy responses (STEW-3835).
 *
 * Opt-in only, via Headers.useAuthviaRestDefaults() or by spreading into HttpHandler.headers().
 * No Server / X-Powered-By (information disclosure) and no deprecated X-XSS-Protection.
 * CORS and Content-Type are owned by the CORS config and the serializers, not this set.
 */
export const AUTHVIA_REST_SECURITY_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  'Content-Security-Policy':
    'default-src \'self\'; form-action \'self\'; object-src \'none\'; frame-ancestors \'none\'; upgrade-insecure-requests; block-all-mixed-content',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'geolocation=(), camera=(), microphone=()',
});

export function authviaRestSecurityHeaders(overrides?: Record<string, string>): Record<string, string> {
  return { ...AUTHVIA_REST_SECURITY_HEADERS, ...overrides };
}

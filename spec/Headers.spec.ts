import { beforeEach, describe, expect, it } from 'vitest';

import { HttpResponse } from '../src/endpoints/model/HttpResponse';
import { Headers } from '../src/endpoints/services/Headers';
import { AUTHVIA_REST_SECURITY_HEADERS, authviaRestSecurityHeaders } from '../src/endpoints/services/securityHeaders';
import { HttpHandler } from '../src/HttpHandler';
import { get } from '../src/index';
import { context, resetAll, v1Get } from './support';

function defineEndpoint(): unknown {
  class Things {
    @get('/my/path/{thing-id}')
    public getThing(): Promise<HttpResponse> {
      return Promise.resolve({ statusCode: 200, body: {}, headers: { 'Cache-Control': 'max-age=60' } });
    }
  }
  return Things;
}

describe('security headers', () => {
  beforeEach(() => {
    resetAll();
    defineEndpoint();
  });

  it('keeps the coherent Authvia set and drops the broken service-copy entries', () => {
    expect(AUTHVIA_REST_SECURITY_HEADERS).toMatchObject({
      'Cache-Control': 'no-store, no-cache, must-revalidate, private',
      'X-Frame-Options': 'DENY',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    });
    expect(AUTHVIA_REST_SECURITY_HEADERS['Content-Security-Policy']).toContain('frame-ancestors \'none\'');
    expect(AUTHVIA_REST_SECURITY_HEADERS['Strict-Transport-Security']).toContain('max-age=31536000');
    expect(AUTHVIA_REST_SECURITY_HEADERS['Permissions-Policy']).toBeDefined();
    for (const banned of ['Set-Cookie', 'Content-Type', 'Access-Control-Allow-Methods', 'Server', 'X-Powered-By', 'X-XSS-Protection']) {
      expect(Object.keys(AUTHVIA_REST_SECURITY_HEADERS)).not.toContain(banned);
    }
  });

  it('applies overrides without mutating the constant', () => {
    expect(authviaRestSecurityHeaders({ 'X-Frame-Options': 'SAMEORIGIN' })['X-Frame-Options']).toBe('SAMEORIGIN');
    expect(AUTHVIA_REST_SECURITY_HEADERS['X-Frame-Options']).toBe('DENY');
  });

  it('is not applied unless the consumer opts in', async () => {
    const response = await HttpHandler.instance().router().handle(v1Get(), context);

    expect(response.headers?.['Content-Security-Policy']).toBeUndefined();
    expect(response.headers?.['Strict-Transport-Security']).toBeUndefined();
  });

  it('applies on opt-in and lets the endpoint response override a default', async () => {
    Headers.useAuthviaRestDefaults();

    const response = await HttpHandler.instance().router().handle(v1Get(), context);

    expect(response.headers?.['Content-Security-Policy']).toBe(AUTHVIA_REST_SECURITY_HEADERS['Content-Security-Policy']);
    expect(response.headers?.['Cache-Control']).toBe('max-age=60');
    expect(response.headers?.['Content-Type']).toBe('application/json');
  });

  it('finds header values case-insensitively', () => {
    expect(Headers.find({ 'content-type': 'text/plain' }, 'Content-Type')).toBe('text/plain');
    expect(Headers.find(undefined, 'Content-Type')).toBeUndefined();
  });
});

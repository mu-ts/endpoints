import { describe, expect, it } from 'vitest';

import { EventNormalizeError, EventNormalizer } from '../src/endpoints/services/EventNormalizer';
import { fixture } from './support';

describe('EventNormalizer', () => {
  it('normalizes a REST v1 event', () => {
    const request = EventNormalizer.normalize(fixture('v1.post'));

    expect(request).toMatchObject({
      action: 'GET',
      resource: '/my/path/{thing-id}',
      path: '/my/path/some',
      body: 'Hello from Lambda!',
      pathParameters: { 'thing-id': 'some' },
      queryString: { parameter1: 'value1', parameter2: 'value' },
      authorizer: { claims: null, scopes: null },
    });
  });

  it('uses rawPath as the resource for a v2 $default route', () => {
    const request = EventNormalizer.normalize(fixture('v2.post'));

    expect(request).toMatchObject({ action: 'POST', resource: '/my/path', path: '/my/path', cookies: ['cookie1', 'cookie2'] });
  });

  it('uses the routeKey resource for a v2 explicit route', () => {
    const request = EventNormalizer.normalize({ ...fixture('v2.post'), routeKey: 'POST /my/{id}', rawPath: '/my/42' });

    expect(request).toMatchObject({ resource: '/my/{id}', path: '/my/42' });
  });

  it('decodes base64 bodies', () => {
    const request = EventNormalizer.normalize({ ...fixture('v1.post'), body: Buffer.from('héllo').toString('base64'), isBase64Encoded: true });

    expect(request.body).toBe('héllo');
  });

  it('tolerates a v1 event without requestContext', () => {
    const request = EventNormalizer.normalize({ ...fixture('v1.post'), requestContext: undefined });

    expect(request.requestContext).toEqual({});
    expect(request.authorizer).toBeUndefined();
  });

  it('throws EventNormalizeError for a v2 event without requestContext', () => {
    expect(() => EventNormalizer.normalize({ ...fixture('v2.post'), requestContext: undefined })).toThrow(EventNormalizeError);
  });
});

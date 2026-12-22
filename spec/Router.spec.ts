import { beforeEach, describe, expect, it, vi } from 'vitest';

import { cors } from '../src/cors/decorator/cors';
import { get } from '../src/endpoints/decorators/get';
import { post } from '../src/endpoints/decorators/post';
import { HttpRequest } from '../src/endpoints/model/HttpRequest';
import { HttpResponse } from '../src/endpoints/model/HttpResponse';
import { Headers } from '../src/endpoints/services/Headers';
import { Router } from '../src/endpoints/services/Router';
import { HttpHandler } from '../src/HttpHandler';
import { Constructable } from '../src/objects/model/Constructable';
import { ObjectFactory } from '../src/objects/model/ObjectFactory';
import { context, fixture, parseBody, resetAll, v1Get } from './support';

const schema = {
  type: 'object',
  required: ['name'],
  properties: {
    name: { type: 'string' },
    card: {
      type: 'object',
      properties: { billing: { type: 'object', properties: { zip: { type: 'string', pattern: '^[0-9]{5}$' } } } },
    },
  },
};

function defineEndpoints(): unknown {
  class Things {
    @get('/my/path/{thing-id}')
    public getThing(request: HttpRequest<unknown>): Promise<HttpResponse> {
      return Promise.resolve({ statusCode: 200, body: { id: request.pathParameters?.['thing-id'] } });
    }

    @post('/my/path', schema)
    public createThing(request: HttpRequest<unknown>): Promise<HttpResponse> {
      return Promise.resolve({ statusCode: 201, body: { received: request.body } });
    }

    @post('/forms')
    public form(request: HttpRequest<unknown>): Promise<HttpResponse> {
      return Promise.resolve({ statusCode: 200, body: request.body as Record<string, string> });
    }

    @get('/boom')
    public boom(): Promise<HttpResponse> {
      return Promise.reject(new Error('kaboom'));
    }
  }
  return Things;
}

function router(): Router {
  return HttpHandler.instance().router();
}

function v2Post(body: unknown, headers: Record<string, string> = { 'content-type': 'application/json' }) {
  return { ...fixture('v2.post'), headers, body: JSON.stringify(body) };
}

function registerPngRoute(path: string, png: Buffer): void {
  class Png {
    @get(path)
    public png(): Promise<HttpResponse> {
      return Promise.resolve({
        statusCode: 200,
        headers: { 'Content-Type': 'image/png' },
        body: png,
      });
    }
  }
  expect(Png.name).toBe('Png');
}

describe('Router', () => {
  beforeEach(() => {
    resetAll();
    defineEndpoints();
  });

  it('registers routes in the registry returned by routes()', () => {
    expect(Object.keys(Router.routes()).sort((a: string, b: string) => a.localeCompare(b))).toEqual(['/boom:GET', '/forms:POST', '/my/path:POST', '/my/path/{thing-id}:GET']);
    Router.resetForTests();
    expect(Router.routes()).toEqual({});
  });

  it('routes a REST v1 event to the decorated method', async () => {
    const response = await router().handle(v1Get(), context);

    expect(response.statusCode).toBe(200);
    expect(parseBody(response.body)).toEqual({ id: 'some' });
    expect(response.headers?.['Content-Type']).toBe('application/json');
    expect(response.isBase64Encoded).toBe(false);
  });

  it('routes an HTTP API v2 $default event by rawPath', async () => {
    const response = await router().handle(v2Post({ name: 'widget' }), context);

    expect(response.statusCode).toBe(201);
    expect(parseBody(response.body)).toEqual({ received: { name: 'widget' } });
  });

  it('decodes base64 bodies before deserializing', async () => {
    const event = { ...v2Post({}), body: Buffer.from(JSON.stringify({ name: 'b64' })).toString('base64'), isBase64Encoded: true };

    const response = await router().handle(event, context);

    expect(response.statusCode).toBe(201);
    expect(parseBody(response.body)).toEqual({ received: { name: 'b64' } });
  });

  it('finds the request content-type case-insensitively', async () => {
    const event = {
      ...fixture('v2.post'),
      rawPath: '/forms',
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'accept': 'application/x-www-form-urlencoded' },
      body: 'name=a%20b',
    };

    const response = await router().handle(event, context);

    expect(response.body).toBe('name=a%20b');
    expect(response.headers?.['Content-Type']).toBe('application/x-www-form-urlencoded');
  });

  it('returns 400 for a malformed form percent escape without logging the body', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const response = await router().handle({
        ...fixture('v2.post'),
        rawPath: '/forms',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: 'name=%',
      }, context);

      expect(response.statusCode).toBe(400);
      expect(parseBody(response.body)).toEqual({ message: 'Malformed request body.' });
      const logged = warn.mock.calls.map((args: unknown[]) => JSON.stringify(args)).join('\n');
      expect(logged).toContain('malformed-body');
      expect(logged).not.toContain('name=%');
    } finally {
      warn.mockRestore();
    }
  });

  it('returns 400 when a form body fails the route deserialize schema', async () => {
    class FormDeserialize {
      @post('/form-jtd', undefined, { properties: { name: { type: 'string' } } })
      public create(request: HttpRequest<unknown>): Promise<HttpResponse> {
        return Promise.resolve({ statusCode: 201, body: { received: request.body } });
      }
    }
    expect(FormDeserialize.name).toBe('FormDeserialize');

    const rejected = await router().handle({
      ...fixture('v2.post'),
      rawPath: '/form-jtd',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'name=widget&secret=do-not-trust',
    }, context);

    expect(rejected.statusCode).toBe(400);
    expect(parseBody(rejected.body)).toEqual({ message: 'Malformed request body.' });

    const accepted = await router().handle({
      ...fixture('v2.post'),
      rawPath: '/form-jtd',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'name=widget',
    }, context);

    expect(accepted.statusCode).toBe(201);
    expect(parseBody(accepted.body)).toEqual({ received: { name: 'widget' } });
  });

  it('deserializes form number and boolean fields that match the JTD schema', async () => {
    class TypedForm {
      @post('/form-typed', undefined, {
        properties: {
          name: { type: 'string' },
          qty: { type: 'uint32' },
          active: { type: 'boolean' },
        },
      })
      public create(request: HttpRequest<unknown>): Promise<HttpResponse> {
        return Promise.resolve({ statusCode: 201, body: { received: request.body } });
      }
    }
    expect(TypedForm.name).toBe('TypedForm');

    const response = await router().handle({
      ...fixture('v2.post'),
      rawPath: '/form-typed',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'name=widget&qty=2&active=true',
    }, context);

    expect(response.statusCode).toBe(201);
    expect(parseBody(response.body)).toEqual({
      received: { name: 'widget', qty: 2, active: true },
    });
  });

  it('returns 400 for malformed JSON bodies and 500 for invalid deserialize schemas', async () => {
    class BadSchema {
      @post('/bad-schema', undefined, { type: 'not-a-jtd-schema' })
      public create(_request: HttpRequest<unknown>): Promise<HttpResponse> {
        return Promise.resolve({ statusCode: 201, body: { ok: true } });
      }
    }
    expect(BadSchema.name).toBe('BadSchema');

    const badJson = await router().handle({ ...v2Post({}), body: '{not-json' }, context);
    expect(badJson.statusCode).toBe(400);
    expect(parseBody(badJson.body)).toEqual({ message: 'Malformed request body.' });

    const schemaFault = await router().handle({
      ...fixture('v2.post'),
      rawPath: '/bad-schema',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'ok' }),
    }, context);
    expect(schemaFault.statusCode).toBe(500);
    expect(parseBody(schemaFault.body)).toEqual({
      message: 'Validation schema for this route is invalid. Check your schema using a JSON schema validator.',
    });
  });

  it('returns 400 when a JTD deserialize schema rejects the body without logging payload text', async () => {
    const secret = '4111111111111111';
    class DeserializeRoute {
      @post('/jtd-body', undefined, { properties: { name: { type: 'string' } } })
      public create(_request: HttpRequest<unknown>): Promise<HttpResponse> {
        return Promise.resolve({ statusCode: 201, body: { ok: true } });
      }
    }
    expect(DeserializeRoute.name).toBe('DeserializeRoute');

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const response = await router().handle({
        ...fixture('v2.post'),
        rawPath: '/jtd-body',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 1, pan: secret }),
      }, context);

      expect(response.statusCode).toBe(400);
      expect(parseBody(response.body)).toEqual({ message: 'Malformed request body.' });

      const logged = warn.mock.calls.map((args: unknown[]) => JSON.stringify(args)).join('\n');
      expect(logged).toContain('malformed-body');
      expect(logged).not.toContain(secret);
    } finally {
      warn.mockRestore();
    }
  });

  it('does not log request body text when JSON deserialize fails', async () => {
    const panLike = '4111111111111111';
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    try {
      const response = await router().handle({
        ...v2Post({}),
        body: `[${panLike},]`,
      }, context);

      expect(response.statusCode).toBe(400);
      expect(parseBody(response.body)).toEqual({ message: 'Malformed request body.' });

      const logged = warn.mock.calls.map((args: unknown[]) => JSON.stringify(args)).join('\n');
      expect(logged).toContain('malformed-body');
      expect(logged).not.toContain(panLike);
      expect(logged).not.toContain('Unexpected token');
    } finally {
      warn.mockRestore();
    }
  });

  it('does not re-parse decoded JSON string bodies during validation or log them', async () => {
    const secret = 'password-secret-token';
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const response = await router().handle(v2Post(secret), context);

      expect(response.statusCode).toBe(400);
      expect(JSON.stringify(response.body)).not.toContain(secret);

      const logged = error.mock.calls.map((args: unknown[]) => JSON.stringify(args)).join('\n');
      expect(logged).not.toContain(secret);
      expect(logged).not.toContain('Unexpected token');
    } finally {
      error.mockRestore();
    }
  });

  it('aligns Content-Type with the Accept-chosen serializer even when the handler set another type', async () => {
    class Typed {
      @get('/typed')
      public typed(): Promise<HttpResponse> {
        return Promise.resolve({
          statusCode: 200,
          headers: { 'Content-Type': 'application/json' },
          body: { name: 'widget' },
        });
      }
    }
    expect(Typed.name).toBe('Typed');

    const response = await router().handle({
      ...v1Get(),
      resource: '/typed',
      path: '/typed',
      headers: { accept: 'application/x-www-form-urlencoded' },
    }, context);

    expect(response.statusCode).toBe(200);
    expect(response.body).toBe('name=widget');
    expect(response.headers?.['Content-Type']).toBe('application/x-www-form-urlencoded');
    expect(Object.keys(response.headers ?? {}).filter((key: string) => key.toLowerCase() === 'content-type')).toEqual(['Content-Type']);
  });

  it('does not leak serialize-schema-omitted fields when Accept selects form-urlencoded', async () => {
    const serializeSchema = {
      properties: {
        name: { type: 'string' },
      },
    };

    class Filtered {
      @get('/filtered', serializeSchema)
      public filtered(): Promise<HttpResponse> {
        return Promise.resolve({
          statusCode: 200,
          body: { name: 'widget', secret: 'do-not-emit' },
        });
      }
    }
    expect(Filtered.name).toBe('Filtered');

    const response = await router().handle({
      ...v1Get(),
      resource: '/filtered',
      path: '/filtered',
      headers: { accept: 'application/x-www-form-urlencoded' },
    }, context);

    expect(response.statusCode).toBe(200);
    expect(response.headers?.['Content-Type']).toBe('application/x-www-form-urlencoded');
    expect(response.body).toBe('name=widget');
  });

  it('dispatches by constructor identity when two endpoint classes share a name', async () => {
    const register = (path: string, who: string): void => {
      class Twin {
        @get(path)
        public handle(): Promise<HttpResponse> {
          return Promise.resolve({ statusCode: 200, body: { who } });
        }
      }
      expect(Twin.name).toBe('Twin');
    };

    register('/twin-a', 'a');
    register('/twin-b', 'b');

    const first = await router().handle({
      ...v1Get(),
      resource: '/twin-a',
      path: '/twin-a',
    }, context);
    const second = await router().handle({
      ...v1Get(),
      resource: '/twin-b',
      path: '/twin-b',
    }, context);

    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(parseBody(first.body)).toEqual({ who: 'a' });
    expect(parseBody(second.body)).toEqual({ who: 'b' });
  });

  it('applies @cors when listed above @get and still separates same-named classes', async () => {
    const register = (path: string, who: string): void => {
      class Twin {
        @cors({ allowOrigin: `https://${who}.example` })
        @get(path)
        public handle(): Promise<HttpResponse> {
          return Promise.resolve({ statusCode: 200, body: { who } });
        }
      }
      expect(Twin.name).toBe('Twin');
    };

    register('/cors-a', 'a');
    register('/cors-b', 'b');

    const first = await router().handle({
      ...v1Get(),
      resource: '/cors-a',
      path: '/cors-a',
    }, context);
    const second = await router().handle({
      ...v1Get(),
      resource: '/cors-b',
      path: '/cors-b',
    }, context);

    expect(parseBody(first.body)).toEqual({ who: 'a' });
    expect(parseBody(second.body)).toEqual({ who: 'b' });
    expect(first.headers?.['Access-Control-Allow-Origin']).toBe('https://a.example');
    expect(second.headers?.['Access-Control-Allow-Origin']).toBe('https://b.example');
  });

  it('uses a method override from a custom ObjectFactory instance', async () => {
    class Base {
      @get('/factory-override')
      public handle(): Promise<HttpResponse> {
        return Promise.resolve({ statusCode: 200, body: { who: 'base' } });
      }
    }
    expect(Base.name).toBe('Base');

    class Override extends Base {
      public override handle(): Promise<HttpResponse> {
        return Promise.resolve({ statusCode: 200, body: { who: 'override' } });
      }
    }

    const factory: ObjectFactory = {
      resolve<T>(constructable: Constructable<T>): T {
        if (constructable === Base) return new Override() as unknown as T;
        return new constructable();
      },
    };

    const response = await HttpHandler.instance().objectFactory(factory).router().handle({
      ...v1Get(),
      resource: '/factory-override',
      path: '/factory-override',
    }, context);

    expect(response.statusCode).toBe(200);
    expect(parseBody(response.body)).toEqual({ who: 'override' });
  });

  it('applies serialize schema to string bodies when Accept selects form-urlencoded', async () => {
    const serializeSchema = {
      properties: {
        name: { type: 'string' },
      },
    };

    class FilteredString {
      @get('/filtered-string', serializeSchema)
      public filtered(): Promise<HttpResponse> {
        return Promise.resolve({
          statusCode: 200,
          body: JSON.stringify({ name: 'widget', secret: 'do-not-emit' }),
        });
      }
    }
    expect(FilteredString.name).toBe('FilteredString');

    const response = await router().handle({
      ...v1Get(),
      resource: '/filtered-string',
      path: '/filtered-string',
      headers: { accept: 'application/x-www-form-urlencoded' },
    }, context);

    expect(response.statusCode).toBe(200);
    expect(response.headers?.['Content-Type']).toBe('application/x-www-form-urlencoded');
    expect(response.body).toBe('name=widget');
  });

  it('replaces a lowercase content-type header instead of duplicating Content-Type', async () => {
    class Lower {
      @get('/lower-ct')
      public lower(): Promise<HttpResponse> {
        return Promise.resolve({
          statusCode: 200,
          headers: { 'content-type': 'application/json' },
          body: { name: 'widget' },
        });
      }
    }
    expect(Lower.name).toBe('Lower');

    const response = await router().handle({
      ...v1Get(),
      resource: '/lower-ct',
      path: '/lower-ct',
    }, context);

    expect(response.statusCode).toBe(200);
    expect(parseBody(response.body)).toEqual({ name: 'widget' });
    expect(response.headers?.['Content-Type']).toBe('application/json');
    expect(response.headers?.['content-type']).toBeUndefined();
    expect(Object.keys(response.headers ?? {}).filter((key: string) => key.toLowerCase() === 'content-type')).toEqual(['Content-Type']);
  });

  it('preserves an explicit content type for string pass-through when JSON is only the fallback', async () => {
    class Csv {
      @get('/csv')
      public csv(): Promise<HttpResponse> {
        return Promise.resolve({
          statusCode: 200,
          headers: { 'Content-Type': 'text/csv' },
          body: 'name,qty\nwidget,1',
        });
      }
    }
    expect(Csv.name).toBe('Csv');

    const response = await router().handle({
      ...v1Get(),
      resource: '/csv',
      path: '/csv',
    }, context);

    expect(response.statusCode).toBe(200);
    expect(response.body).toBe('name,qty\nwidget,1');
    expect(response.headers?.['Content-Type']).toBe('text/csv');
    expect(Object.keys(response.headers ?? {}).filter((key: string) => key.toLowerCase() === 'content-type')).toEqual(['Content-Type']);
  });

  it('base64-encodes a binary Buffer when the handler keeps a non-JSON Content-Type', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xff, 0x00, 0x80]);
    registerPngRoute('/png', png);

    const response = await router().handle({
      ...v1Get(),
      resource: '/png',
      path: '/png',
    }, context);

    expect(response.statusCode).toBe(200);
    expect(response.headers?.['Content-Type']).toBe('image/png');
    expect(response.isBase64Encoded).toBe(true);
    expect(Buffer.from(response.body as string, 'base64').equals(png)).toBe(true);
  });

  it('keeps a UTF-8 Buffer body as text instead of base64', async () => {
    class CsvBuffer {
      @get('/csv-buffer')
      public csv(): Promise<HttpResponse> {
        return Promise.resolve({
          statusCode: 200,
          headers: { 'Content-Type': 'text/csv' },
          body: Buffer.from('name,qty\nwidget,1', 'utf-8'),
        });
      }
    }
    expect(CsvBuffer.name).toBe('CsvBuffer');

    const response = await router().handle({
      ...v1Get(),
      resource: '/csv-buffer',
      path: '/csv-buffer',
    }, context);

    expect(response.statusCode).toBe(200);
    expect(response.body).toBe('name,qty\nwidget,1');
    expect(response.isBase64Encoded).toBe(false);
    expect(response.headers?.['Content-Type']).toBe('text/csv');
  });

  it('keeps a JSON Buffer body as UTF-8 text', async () => {
    class JsonBuffer {
      @get('/json-buffer')
      public json(): Promise<HttpResponse> {
        return Promise.resolve({
          statusCode: 200,
          headers: { 'Content-Type': 'application/json' },
          body: Buffer.from('{"name":"widget"}', 'utf-8'),
        });
      }
    }
    expect(JsonBuffer.name).toBe('JsonBuffer');

    const response = await router().handle({
      ...v1Get(),
      resource: '/json-buffer',
      path: '/json-buffer',
    }, context);

    expect(response.statusCode).toBe(200);
    expect(response.body).toBe('{"name":"widget"}');
    expect(response.isBase64Encoded).toBe(false);
    expect(response.headers?.['Content-Type']).toBe('application/json');
  });

  it('keeps image/png and base64 when Accept prefers JSON', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xff, 0x00, 0x80]);
    registerPngRoute('/png-accept', png);

    const response = await router().handle({
      ...v1Get(),
      resource: '/png-accept',
      path: '/png-accept',
      headers: { accept: 'application/json' },
    }, context);

    expect(response.statusCode).toBe(200);
    expect(response.headers?.['Content-Type']).toBe('image/png');
    expect(response.isBase64Encoded).toBe(true);
    expect(Buffer.from(response.body as string, 'base64').equals(png)).toBe(true);
  });

  it('base64-encodes an unlabeled binary Buffer instead of decoding it as UTF-8', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xff, 0x00, 0x80]);
    class RawPng {
      @get('/raw-png')
      public png(): Promise<HttpResponse> {
        return Promise.resolve({
          statusCode: 200,
          body: png,
        });
      }
    }
    expect(RawPng.name).toBe('RawPng');

    const response = await router().handle({
      ...v1Get(),
      resource: '/raw-png',
      path: '/raw-png',
    }, context);

    expect(response.statusCode).toBe(200);
    expect(response.isBase64Encoded).toBe(true);
    expect(Buffer.from(response.body as string, 'base64').equals(png)).toBe(true);
    expect(response.headers?.['Content-Type']).toBe('application/octet-stream');
  });

  it('canonicalizes lowercase content-type on Buffer pass-through over a default Content-Type', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xff, 0x00, 0x80]);
    Headers.default({ 'Content-Type': 'application/json' });
    class LowerPng {
      @get('/lower-png')
      public png(): Promise<HttpResponse> {
        return Promise.resolve({
          statusCode: 200,
          headers: { 'content-type': 'image/png' },
          body: png,
        });
      }
    }
    expect(LowerPng.name).toBe('LowerPng');

    const response = await router().handle({
      ...v1Get(),
      resource: '/lower-png',
      path: '/lower-png',
    }, context);

    expect(response.statusCode).toBe(200);
    expect(response.headers?.['Content-Type']).toBe('image/png');
    expect(response.headers?.['content-type']).toBeUndefined();
    expect(Object.keys(response.headers ?? {}).filter((key: string) => key.toLowerCase() === 'content-type')).toEqual(['Content-Type']);
    expect(response.isBase64Encoded).toBe(true);
    expect(Buffer.from(response.body as string, 'base64').equals(png)).toBe(true);
  });

  it.each([
    ['object', { name: 'widget', secret: 'do-not-emit' }],
    ['string', JSON.stringify({ name: 'widget', secret: 'do-not-emit' })],
    ['buffer', Buffer.from(JSON.stringify({ name: 'widget', secret: 'do-not-emit' }), 'utf-8')],
  ])('applies the JSON serialize schema to a %s response body', async (label: string, body: string | object | Buffer) => {
    const path = `/schema-${label}`;
    class Filtered {
      public filtered(): Promise<HttpResponse> {
        return Promise.resolve({
          statusCode: 200,
          body,
          headers: Buffer.isBuffer(body) ? { 'Content-Type': 'application/json' } : undefined,
        });
      }
    }
    get(path, { properties: { name: { type: 'string' } } })(Filtered.prototype, 'filtered', Object.getOwnPropertyDescriptor(Filtered.prototype, 'filtered') as PropertyDescriptor);

    const response = await router().handle({ ...v1Get(), resource: path, path }, context);

    expect(response.statusCode).toBe(200);
    expect(response.body).toBe('{"name":"widget"}');
    expect(response.headers?.['Content-Type']).toBe('application/json');
  });

  it('omits fields outside an array serialize schema when the response body is a JSON string', async () => {
    class FilteredArray {
      public filtered(): Promise<HttpResponse> {
        return Promise.resolve({
          statusCode: 200,
          body: JSON.stringify([{ name: 'widget', secret: 'do-not-emit' }]),
        });
      }
    }
    get('/schema-array', { elements: { properties: { name: { type: 'string' } } } })(FilteredArray.prototype, 'filtered', Object.getOwnPropertyDescriptor(FilteredArray.prototype, 'filtered') as PropertyDescriptor);

    const response = await router().handle({ ...v1Get(), resource: '/schema-array', path: '/schema-array' }, context);

    expect(response.statusCode).toBe(200);
    expect(response.body).toBe('[{"name":"widget"}]');
  });

  it('lets a response header override a default with different casing', async () => {
    Headers.default({ 'x-frame-options': 'DENY', 'content-type': 'application/problem+json' });
    class Override {
      public handle(): Promise<HttpResponse> {
        return Promise.resolve({ statusCode: 200, body: { ok: true }, headers: { 'X-Frame-Options': 'SAMEORIGIN' } });
      }
    }
    get('/case-override')(Override.prototype, 'handle', Object.getOwnPropertyDescriptor(Override.prototype, 'handle') as PropertyDescriptor);

    const response = await router().handle({ ...v1Get(), resource: '/case-override', path: '/case-override' }, context);
    const names = Object.keys(response.headers ?? {}).map((key: string) => key.toLowerCase());

    expect(response.headers?.['X-Frame-Options']).toBe('SAMEORIGIN');
    expect(response.headers?.['Content-Type']).toBe('application/json');
    expect(names.filter((name: string) => name === 'x-frame-options')).toHaveLength(1);
    expect(names.filter((name: string) => name === 'content-type')).toHaveLength(1);
  });

  it('returns one Content-Type when an empty response overrides a lowercase default', async () => {
    Headers.default({ 'content-type': 'application/json' });
    class Empty {
      public handle(): Promise<HttpResponse> {
        return Promise.resolve({ statusCode: 204, headers: { 'Content-Type': 'text/plain' } });
      }
    }
    get('/empty-case')(Empty.prototype, 'handle', Object.getOwnPropertyDescriptor(Empty.prototype, 'handle') as PropertyDescriptor);

    const response = await router().handle({ ...v1Get(), resource: '/empty-case', path: '/empty-case' }, context);

    expect(response.statusCode).toBe(204);
    expect(response.body).toBeUndefined();
    expect(Object.keys(response.headers ?? {}).filter((key: string) => key.toLowerCase() === 'content-type')).toEqual(['Content-Type']);
    expect(response.headers?.['Content-Type']).toBe('text/plain');
  });

  it('returns one Content-Type when an already base64 response overrides a default', async () => {
    Headers.default({ 'Content-Type': 'application/json' });
    class Encoded {
      public handle(): Promise<HttpResponse> {
        return Promise.resolve({
          statusCode: 200,
          isBase64Encoded: true,
          body: Buffer.from([1, 2, 3]).toString('base64'),
          headers: { 'content-type': 'image/png' },
        });
      }
    }
    get('/base64-case')(Encoded.prototype, 'handle', Object.getOwnPropertyDescriptor(Encoded.prototype, 'handle') as PropertyDescriptor);

    const response = await router().handle({ ...v1Get(), resource: '/base64-case', path: '/base64-case' }, context);

    expect(response.isBase64Encoded).toBe(true);
    expect(response.body).toBe(Buffer.from([1, 2, 3]).toString('base64'));
    expect(Object.keys(response.headers ?? {}).filter((key: string) => key.toLowerCase() === 'content-type')).toEqual(['content-type']);
    expect(response.headers?.['content-type']).toBe('image/png');
  });

  it.each([
    [0, '0'],
    [false, 'false'],
  ])('serializes the JSON primitive response body %s as a string', async (body: number | boolean, expected: string) => {
    class Primitive {
      public handle(): Promise<HttpResponse> {
        return Promise.resolve({ statusCode: 200, body: body as unknown as HttpResponse['body'] });
      }
    }
    get('/primitive')(Primitive.prototype, 'handle', Object.getOwnPropertyDescriptor(Primitive.prototype, 'handle') as PropertyDescriptor);

    const response = await router().handle({ ...v1Get(), resource: '/primitive', path: '/primitive' }, context);

    expect(response.statusCode).toBe(200);
    expect(response.body).toBe(expected);
    expect(typeof response.body).toBe('string');
    expect(response.headers?.['Content-Type']).toBe('application/json');
  });

  it.each([
    [0, '0'],
    [false, 'false'],
    [5, '5'],
    [true, 'true'],
  ])('serializes the primitive response body %s as a string when Accept selects form-urlencoded', async (body: number | boolean, expected: string) => {
    class Primitive {
      public handle(): Promise<HttpResponse> {
        return Promise.resolve({ statusCode: 200, body: body as unknown as HttpResponse['body'] });
      }
    }
    get('/primitive-form')(Primitive.prototype, 'handle', Object.getOwnPropertyDescriptor(Primitive.prototype, 'handle') as PropertyDescriptor);

    const response = await router().handle({
      ...v1Get(),
      resource: '/primitive-form',
      path: '/primitive-form',
      headers: { accept: 'application/x-www-form-urlencoded' },
    }, context);

    expect(response.statusCode).toBe(200);
    expect(response.body).toBe(expected);
  });

  it('keeps an empty string response body when a form serialize schema is set', async () => {
    class EmptyString {
      public handle(): Promise<HttpResponse> {
        return Promise.resolve({ statusCode: 200, body: '' });
      }
    }
    get('/empty-form-schema', { properties: { name: { type: 'string' } } })(EmptyString.prototype, 'handle', Object.getOwnPropertyDescriptor(EmptyString.prototype, 'handle') as PropertyDescriptor);

    const response = await router().handle({
      ...v1Get(),
      resource: '/empty-form-schema',
      path: '/empty-form-schema',
      headers: { accept: 'application/x-www-form-urlencoded' },
    }, context);

    expect(response.statusCode).toBe(200);
    expect(response.body).toBe('');
  });

  it('keeps an empty string response body and leaves a missing body absent', async () => {
    class EmptyString {
      public handle(): Promise<HttpResponse> {
        return Promise.resolve({ statusCode: 200, body: '' });
      }
    }
    class Missing {
      public handle(): Promise<HttpResponse> {
        return Promise.resolve({ statusCode: 204 });
      }
    }
    get('/empty-string')(EmptyString.prototype, 'handle', Object.getOwnPropertyDescriptor(EmptyString.prototype, 'handle') as PropertyDescriptor);
    get('/missing-body')(Missing.prototype, 'handle', Object.getOwnPropertyDescriptor(Missing.prototype, 'handle') as PropertyDescriptor);

    const empty = await router().handle({ ...v1Get(), resource: '/empty-string', path: '/empty-string' }, context);
    const missing = await router().handle({ ...v1Get(), resource: '/missing-body', path: '/missing-body' }, context);

    expect(empty.body).toBe('');
    expect(missing.statusCode).toBe(204);
    expect(missing.body).toBeUndefined();
  });

  it('returns 501 with default headers when no route matches', async () => {
    Headers.default({ 'X-Frame-Options': 'DENY' });

    const response = await router().handle({ ...v1Get(), resource: '/nope' }, context);

    expect(response.statusCode).toBe(501);
    expect(parseBody(response.body)).toMatchObject({ awsRequestId: 'request-1' });
    expect(response.headers?.['X-Frame-Options']).toBe('DENY');
  });

  it('returns 500 with default headers when the endpoint throws', async () => {
    Headers.default({ 'X-Frame-Options': 'DENY' });

    const response = await router().handle({ ...v1Get(), resource: '/boom', path: '/boom' }, context);

    expect(response.statusCode).toBe(500);
    expect(parseBody(response.body)).toEqual({ message: 'Unhandled error encountered.' });
    expect(response.headers?.['X-Frame-Options']).toBe('DENY');
  });

  describe('validation 400', () => {
    it('reports attribute, message, and keyword without echoing submitted values', async () => {
      const response = await router().handle(v2Post({ card: { billing: { zip: 'SECRET-ZIP' } } }), context);

      expect(response.statusCode).toBe(400);
      expect(response.body).not.toContain('SECRET-ZIP');
      const { errors } = parseBody(response.body) as { errors: Record<string, unknown>[] };
      expect(errors).toEqual(expect.arrayContaining([
        expect.objectContaining({ attribute: 'name', keyword: 'required' }),
        expect.objectContaining({ attribute: 'card.billing.zip', keyword: 'pattern' }),
      ]));
      for (const error of errors) expect(Object.keys(error).sort((a: string, b: string) => a.localeCompare(b))).toEqual(['attribute', 'keyword', 'message']);
    });

    it('uses only the configured default headers, never a forced CORS *', async () => {
      Headers.useAuthviaRestDefaults();

      const response = await router().handle(v2Post({}), context);

      expect(response.statusCode).toBe(400);
      expect(response.headers?.['Access-Control-Allow-Origin']).toBeUndefined();
      expect(response.headers?.['Access-Control-Allow-Headers']).toBeUndefined();
      expect(response.headers?.['X-Frame-Options']).toBe('DENY');
      expect(response.headers?.['Strict-Transport-Security']).toContain('max-age=');
    });
  });

  describe('malformed events', () => {
    it.each([
      ['null', null],
      ['a string', 'not-an-event'],
      ['v2 without requestContext', { version: '2.0', rawPath: '/my/path' }],
      ['v1 without httpMethod', { resource: '/my/path', path: '/my/path' }],
    ])('returns 400 for %s instead of throwing', async (_label: string, event: unknown) => {
      Headers.default({ 'X-Frame-Options': 'DENY' });

      const response = await router().handle(event, context);

      expect(response.statusCode).toBe(400);
      expect(parseBody(response.body)).toEqual({ message: 'Malformed request event.' });
      expect(response.headers?.['X-Frame-Options']).toBe('DENY');
    });

    it('returns 502 when reading the event fails unexpectedly', async () => {
      const event = Object.defineProperty({}, 'version', {
        get: () => {
          throw new Error('bad getter');
        },
      });

      const response = await router().handle(event, context);

      expect(response.statusCode).toBe(502);
    });
  });
});

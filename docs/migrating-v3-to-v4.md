# Migrating from v3 to v4

Version 4 of `@mu-ts/endpoints` raises the Node.js floor, moves logging to the `@mu-ts/logger` peer, and stops adding response headers that you did not ask for. This page explains each change and the code that it affects. Version 4 is published under the npm `beta` tag.

## Node.js 24 or Node.js 26 and later

The `engines` field in `package.json` is `"node": "^24.0.0 || >=26"`. Version 3 declared no engine range. CI tests on Node.js 24 and 26. The range excludes Node.js 25 and every version before 24. npm prints a warning when you install outside the range, and it fails the install when `engine-strict` is set.

## `@mu-ts/logger` is a peer dependency

Version 3 listed `@mu-ts/logger` `^3.2.3` in `dependencies` but never imported it. Its logs went to `console` through a private logger class. Version 4 logs through `@mu-ts/logger` under the name `mu-ts.endpoints.Router`, and it declares `@mu-ts/logger` `>=4.0.0-beta.14` as a peer dependency.

Add `@mu-ts/logger` at `4.0.0-beta.14` or later to your own dependencies. If your project pins `@mu-ts/logger` 3.x, npm reports a peer dependency conflict. `LOG_LEVEL` controls the router logs. For example, `LOG_LEVEL='info;mu-ts.endpoints.Router debug'` raises only the router to debug.

## The library never adds CORS `*`

In version 3, validation 400 responses from `AjvRequestValidator` and from the `ValidationService` fallback had `Access-Control-Allow-Origin: *` and `Access-Control-Allow-Headers: *`. Version 4 removes both headers. No library code sets a CORS header unless you configure it.

Library-generated responses do not pass through `@cors`. These responses carry only the defaults from `HttpHandler.headers()`:

- 400 for a failed validation, a body that cannot be parsed, or a malformed event
- 500 for a handler that throws or a route schema that is invalid
- 501 for a path or action that has no route
- 502 for an event that the library cannot read

The library cannot know which origins you trust. A forced `*` let every origin read your error bodies. It also broke credentialed requests. If a browser client read v3 validation errors only because of the forced `*`, the client now gets a CORS failure. Put your origin in the defaults so that library errors stay readable:

```ts
const origin = 'https://app.example.com';

const router = HttpHandler.instance()
  .cors({ allowOrigin: origin, allowHeaders: ['Authorization', 'Content-Type'] })
  .headers({ 'Access-Control-Allow-Origin': origin })
  .router();
```

The `cors()` values apply only to methods decorated with `@cors`. The `headers()` values apply to every response, library errors included.

Do not use `*` with credentials. A browser rejects the response to a credentialed request when `Access-Control-Allow-Origin` is `*`. If you set `allowCredentials: true`, set `allowOrigin` to one exact origin. Also add `'Access-Control-Allow-Credentials': 'true'` to the defaults.

The v3 `HttpCORS` comment said that `allowOrigin` defaults to `*`. The code never did that. In v3 and v4, `@cors` without `allowOrigin` adds no `Access-Control-Allow-Origin` header.

## Authvia security headers are opt-in

Version 4 adds the Authvia REST security header set, `AUTHVIA_REST_SECURITY_HEADERS`. The set has `Cache-Control`, `Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, and `Permissions-Policy`. No response gets the set unless you opt in. The `no-store` cache policy and the strict CSP fit Authvia services, not every API, so they are not defaults.

To opt in, call `Headers.useAuthviaRestDefaults()`, or pass `authviaRestSecurityHeaders()` to `HttpHandler.headers()`. Version 4 exports `Headers`. Version 3 did not.

Each call replaces the defaults from an earlier call. The calls do not merge. To keep a CORS origin with the Authvia set, pass the origin as an override:

```ts
Headers.useAuthviaRestDefaults({ 'Access-Control-Allow-Origin': 'https://app.example.com' });
```

## Base64 request bodies are decoded once

Version 3 passed `event.body` through unchanged when `isBase64Encoded` was `true`. Version 4 decodes the body to a UTF-8 string during normalize. The request serializer then runs on that string. For `application/json`, your endpoint method usually receives a parsed object in `request.body`, not the UTF-8 string.

Your Lambda handler can decode the body before it calls `router.handle()`. For example, a webhook signature check needs the raw bytes. If you decode first, set `isBase64Encoded` to `false` after you decode. Otherwise the library decodes your text a second time and the body is corrupt.

```ts
if (event.isBase64Encoded && typeof event.body === 'string') {
  event.body = Buffer.from(event.body, 'base64').toString('utf8');
  event.isBase64Encoded = false;
}
```

If your endpoint method decoded `request.body` itself, remove that code. The library decodes to UTF-8, so bytes that are not valid UTF-8 do not survive. To keep binary bytes, read them from the event before you call `router.handle()`.

## `requestContext` has a narrower type

Version 3 typed `HttpRequest.requestContext` with a `[key: string]: any` index signature, so any property access compiled. Version 4 types it as `Partial<RequestContext> & Record<string, unknown>`. Every `RequestContext` field is optional, and every other property is `unknown`. Version 4 also exports `RequestContext`.

REST API (v1) and HTTP API (v2) events have different context shapes. A v1 event without `requestContext` normalizes to `{}`. The v3 `any` type hid these gaps until runtime. With the v4 type, `request.requestContext.domainName.toLowerCase()` fails a strict type check because `domainName` can be `undefined`. The HTTP API `http` object is `unknown`, so you must narrow it before you read it.

```ts
const domainName = request.requestContext.domainName;
if (typeof domainName !== 'string' || !domainName) {
  // fall back or return 400
}
```

## `@redacted` is gone

Version 3 applied an `@redacted` response filter that omitted top-level fields unless `authorizer.scope` or the `https://authvia.com/role` claim listed an exception. Version 4 removed that decorator and the filter. The router does not read authorizer scope or role when it serializes a response.

Handlers must omit sensitive fields themselves before they return, or leave that work to host or Authvia middleware outside `@mu-ts/endpoints`. The optional JTD `serialize` schema on a route is a shared allowlist for every caller. It is not role-aware or scope-aware. Authvia role and scope redaction stays outside this package.

## Other response changes

These changes affect clients that read error responses:

- Validation 400 error items have `attribute`, `message`, and `keyword`. Version 3 items had `attribute` and `message`, plus a `data` object that echoed the submitted value for most keywords. Version 4 never echoes submitted values.
- A nested `attribute` joins every path segment with `.`, for example `card.billing.zip`. For a `required` or `additionalProperties` error, the last segment is the property name.
- A request body that the serializer cannot parse returns 400 with `{ message: 'Malformed request body.' }`, not 500. That includes invalid JSON when there is no `deserialize` schema, and a failed Ajv JTD `deserialize` parse (invalid JSON or data that does not match the JTD schema). Field-level `errors[]` still come only from JSON Schema `validation`.
- Earlier betas that used a `deserialize` JTD schema could leave `request.body` as `undefined` when the JTD parser failed, then run `validation` or the handler. Current v4 returns the malformed-body 400 instead and does not call the handler.
- A malformed event returns 400, and an event that the library cannot read returns 502. Version 3 threw, so the Lambda invocation failed.

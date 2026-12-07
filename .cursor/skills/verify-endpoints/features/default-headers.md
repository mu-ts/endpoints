# Default headers

Default headers apply to every response the Router returns, including library-generated 501/500/400 paths, via `HttpHandler.headers` / `Headers.default`.

## Sub-features

- `headers-default` copies configured defaults onto a successful handler response.
- `headers-on-501` keeps defaults on unmatched routes.

## How to get to it (user POV)

- Call `HttpHandler.instance().headers({ ... }).router()` during cold start before exporting `handle`.

## Driving it with control-endpoints

Preconditions:

- `control-endpoints doctor` is OK.

- **Defaults present.** Run `control-endpoints drive default-headers`. Step `default-headers` has status `200` and header `X-Verify` equal to `endpoints`. Step `default-headers-501` has status `501` and the same header.
- **Proof.** Read `artifacts/default-headers/<run-id>/default-headers.json`.

## Gotchas

- Response headers override defaults; serializer may set `Content-Type`.
- Do not set `Server` or `X-Powered-By` in production defaults (information disclosure).

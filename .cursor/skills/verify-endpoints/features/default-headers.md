# Default headers

Default headers apply to every response that adds headers after `EndpointRouter.setDefaultHeaders`, including custom headers merged onto that baseline.

## Sub-features

- `headers-default` copies configured defaults onto the response when the first header is added.
- `headers-custom` keeps handler-added headers alongside defaults.

## How to get to it (user POV)

- Call `EndpointRouter.setDefaultHeaders({ ... })` during Lambda cold start, then return responses that call `addHeader` / `addHeaders` (as `@endpoint` and `@cors` do).

## Driving it with control-endpoints

Preconditions:

- `control-endpoints doctor` is OK.

- **Defaults present.** Run `control-endpoints drive default-headers`. Step `default-headers` has status `200`, body `pong: true`, headers `Server=endpoints-verify`, `X-Powered-By=mu-ts-endpoints`, and `X-Custom=1`.
- **Proof.** Read `artifacts/default-headers/<run-id>/default-headers.json`.

## Gotchas

- Defaults attach only when `addHeader`/`addHeaders` runs on the result. A bare result object with no header mutation may omit them.
- This drive registers the handler without the `@endpoint` wrapper, so it does not assert `X-REQUEST-ID` (that header is added by the decorator wrapper). Treat `X-REQUEST-ID` as uncovered here.

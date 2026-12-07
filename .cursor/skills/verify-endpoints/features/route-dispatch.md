# Route dispatch

Route dispatch picks among registered handlers for the same API Gateway `resource` and HTTP method using optional conditions and numeric priority, then returns 501 when nothing implements the call.

## Sub-features

- `dispatch-condition` runs the higher-priority POST handler only when the body action is `promote`.
- `dispatch-default` runs the default POST handler when the promote condition fails.
- `dispatch-endpoint-undefined` shows that under `@endpoint`, a handler that resolves to `undefined` becomes 501 and does not fall through to a lower-priority handler.
- `dispatch-501` returns status 501 for an unmatched method on a known resource template.

## How to get to it (user POV)

- Declare handlers with `@endpoints(prefix)` and `@endpoint(action, path, condition?, priority?)`, export `EndpointRouter.handle` as the Lambda entry, and invoke the function with an API Gateway proxy event.
- Verification wraps handlers the same way `@endpoint` does (`addHeader` on success; catch → 501), then uses `EndpointRoutes.register` + `init` and `EndpointRouter.handle`.

## Driving it with control-endpoints

Preconditions:

- `control-endpoints doctor` is OK.
- No other code in the drive process has already imported and registered routes.

- **Promote path.** Send POST with body `{"action":"promote"}`. Run `control-endpoints drive route-dispatch`. Evidence step `promote-condition` has status `200`, body `handler` equal to `promote`, and header `X-REQUEST-ID`.
- **Default path.** Same drive also sends POST with body `{"action":"rename"}`. Step `default-post` has status `200` and body `handler` equal to `update`.
- **Undefined under @endpoint.** Same drive sends PUT where the highest-priority handler resolves to `undefined`. Step `endpoint-undefined-501` has status `501`, call list only `fallthroughUndef`, and must not include `afterFallthrough`.
- **Unimplemented.** Same drive sends DELETE. Step `unimplemented-501` has status `501` and a message containing `not implemented`.
- **Proof.** Open `artifacts/route-dispatch/<run-id>/route-dispatch.json` and confirm `"ok": true` with those four steps.

## Gotchas

- Matching uses API Gateway `event.resource` (template), not the concrete `event.path`. A concrete path without the matching resource string yields 501.
- `EndpointRoutes` is process-global. A second drive in the same Node process stacks duplicate routes and invalidates priority proofs.
- `@endpoint` argument order is `(action, path, ...)`. Passing path first registers the wrong action string.
- A raw handler registered without the `@endpoint` wrapper can return `undefined` and let `handle()` try the next priority. The `@endpoint` wrapper calls `response.addHeader(...)` on the settled value, so `undefined` throws and becomes 501 — lower-priority handlers never run. Prove that user path with `endpoint-undefined-501`, not with a raw fallthrough.
- Router-level fallthrough without the decorator is covered by `verify-endpoints-route-selection` (conformance + TLA+), not by this feature's green path.

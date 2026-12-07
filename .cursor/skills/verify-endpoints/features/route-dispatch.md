# Route dispatch

Route dispatch picks among registered handlers for the same API Gateway `resource` and HTTP method using optional conditions and numeric priority, then returns 501 when nothing implements the call.

## Sub-features

- `dispatch-condition` runs the higher-priority POST handler only when the body action is `promote`.
- `dispatch-default` runs the default POST handler when the promote condition fails.
- `dispatch-fallthrough` tries a higher-priority PUT handler that returns no response, then the next priority.
- `dispatch-501` returns status 501 for an unmatched method on a known resource template.

## How to get to it (user POV)

- Declare handlers with `@endpoints(prefix)` and `@endpoint(action, path, condition?, priority?)`, export `EndpointRouter.handle` as the Lambda entry, and invoke the function with an API Gateway proxy event.
- Equivalent registry path used by verification: `EndpointRoutes.register` + `EndpointRoutes.init` then `EndpointRouter.handle`.

## Driving it with control-endpoints

Preconditions:

- `control-endpoints doctor` is OK.
- No other code in the drive process has already imported and registered routes.

- **Promote path.** Send POST with body `{"action":"promote"}`. Run `control-endpoints drive route-dispatch`. Evidence step `promote-condition` has status `200` and body `handler` equal to `promote`.
- **Default path.** Same drive also sends POST with body `{"action":"rename"}`. Step `default-post` has status `200` and body `handler` equal to `update`.
- **Fallthrough.** Same drive sends PUT. Step `priority-fallthrough` has status `200`, body `handler` equal to `afterFallthrough`, and call order `fallthrough,afterFallthrough`.
- **Unimplemented.** Same drive sends DELETE. Step `unimplemented-501` has status `501` and a message containing `not implemented`.
- **Proof.** Open `artifacts/route-dispatch/<run-id>/route-dispatch.json` and confirm all four steps `ok` via top-level `"ok": true` and matching bodies.

## Gotchas

- Matching uses API Gateway `event.resource` (template), not the concrete `event.path`. A concrete path without the matching resource string yields 501.
- `EndpointRoutes` is process-global. A second drive in the same Node process stacks duplicate routes and invalidates priority proofs.
- A handler that resolves to `undefined` is not a failure; lower-priority handlers still run.
- `@endpoint` argument order is `(action, path, ...)`. Passing path first registers the wrong action string.

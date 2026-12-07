# Route dispatch

Route dispatch picks the handler registered for `resource:action`, falls back to `resource:ANY` when the exact action is missing, and returns 501 when nothing matches.

## Sub-features

- `dispatch-exact` runs the `@post` handler for an exact path and method.
- `dispatch-any` runs `@any` when no exact action is registered for that path.
- `dispatch-exact-over-any` prefers the exact action over `@any` on the same path.
- `dispatch-501` returns status 501 for an unmatched resource.

## How to get to it (user POV)

- Decorate methods with `@get` / `@post` / `@put` / `@any` (etc.), export the class, then `HttpHandler.instance().router().handle` as the Lambda entry with an API Gateway event.

## Driving it with control-endpoints

Preconditions:

- `control-endpoints doctor` is OK.

- **Exact POST.** Run `control-endpoints drive route-dispatch`. Step `exact-post` has status `201` and body `handler` equal to `create`.
- **ANY fallback.** Step `any-fallback` has status `200` and body `handler` equal to `catchAll` for PUT on a path that only registered POST + ANY.
- **Exact wins.** Step `exact-over-any` has status `201` and body `handler` equal to `create` (not `catchAll`) for POST on a path that has both.
- **Unimplemented.** Step `unimplemented-501` has status `501`.
- **Proof.** Open `artifacts/route-dispatch/<run-id>/route-dispatch.json` with `"ok": true`.

## Gotchas

- Matching uses normalized `event.resource` (v1) or routeKey resource / rawPath (v2), plus HTTP method as `action`.
- Duplicate `path:action` registrations overwrite; last register wins.
- `@any` is only used when the exact `path:action` key is absent.

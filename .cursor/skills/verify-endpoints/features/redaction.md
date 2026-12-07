# Response redaction

Response redaction removes fields marked with `@redacted` from JSON responses unless the request authorizer grants an exception scope or role, and can adjust values per role.

## Sub-features

- `redact-default` strips redacted fields when authorizer is absent.
- `redact-exception` keeps a field when `authorizer.scope` includes the exception token.
- `redact-adjust` rewrites a kept field when `authorizer['https://authvia.com/role']` matches an adjustment.

## How to get to it (user POV)

- Annotate model fields with `@redacted` or `@redacted(exceptionScopes, roleAdjustments)`.
- Return `HTTPAPIGatewayProxyResult.setBody(model, ModelClass)` from a handler so `EndpointRouter.handle` serializes through `JSONRedactingSerializer`.

## Driving it with control-endpoints

Preconditions:

- `control-endpoints doctor` is OK.

- **Strip secrets.** Run `control-endpoints drive redaction`. Step `redact-default` returns status `200` with `name` present and both `role` and `secret` absent.
- **Exception and adjust.** Same drive repeats GET with authorizer `scope: "admin:write other"` and role `admin`. Step `redact-exception-and-adjust` returns `secret` equal to `visible:top-secret` and still omits `role`.
- **Proof.** Read `artifacts/redaction/<run-id>/redaction.json` and confirm both steps plus `"ok": true`.

## Gotchas

- Serialization redaction runs only when the response body is not already a string and a type argument was supplied to `setBody`.
- Exception matching splits scopes on spaces and compares tokens exactly (`admin:write` does not match `admin`).
- Role adjustments apply only when the field is included (not redacted away without an exception).

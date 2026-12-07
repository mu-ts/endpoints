# Endpoints verification map

This directory is the maintained source for verifying user-facing behavior of `@mu-ts/endpoints`. Read this index before driving, then use the matching feature file as the recipe.

## Baseline preconditions

- Repo root is the `@mu-ts/endpoints` checkout.
- `control-endpoints launch` has built `lib/`.
- `control-endpoints doctor` reports `doctor: OK`.
- Each `drive` runs in a fresh Node process. Never reuse a process that already registered routes.
- Set `ENDPOINTS_VERIFY_RUN_ID` when you need a sticky evidence folder name.

## Driving conventions

- Start every recipe from a clean process (the control CLI does this).
- Prefer resource path + HTTP method + JSON body as the handles; there is no UI.
- Treat every shell command as literal.
- Run library actions through `control-endpoints drive <feature-id>`.
- Retain proof artifacts under `.cursor/skills/verify-endpoints/artifacts/`; cleanup must not remove them.

## Proof and skip reporting

- Capture the request shape (method, resource, body) and the response status/body/headers.
- Mutation proof for redaction includes a second request with different authorizer scopes/role.
- Record the feature id and run id with every artifact (`meta.txt`).
- Report an unreachable path with the attempted drive id and the unmet precondition.
- Do not report a skipped entry point as verified through a different path.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior. It then uses exactly four H2 sections in this order.

1. `Sub-features`
2. `How to get to it (user POV)`
3. `Driving it with control-endpoints`
4. `Gotchas`

## Features

- [Route dispatch](./route-dispatch.md) covers priority, conditions, `@endpoint` undefined→501, and unmatched 501.
- [Response redaction](./redaction.md) covers `@redacted` stripping and scope/role exceptions.
- [JSON body](./json-body.md) covers `application/json` deserialize into `event.body` with `rawBody` preserved.
- [Default headers](./default-headers.md) covers `EndpointRouter.setDefaultHeaders` on responses.

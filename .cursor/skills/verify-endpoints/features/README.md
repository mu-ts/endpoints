# Endpoints v4 verification map

This directory is the maintained source for verifying user-facing behavior of `@mu-ts/endpoints` 4.x. Read this index before driving, then use the matching feature file as the recipe.

## Baseline preconditions

- Repo root is the `@mu-ts/endpoints` checkout on the v4 line (`v4-beta` or equivalent).
- `control-endpoints launch` has built `lib/`.
- `control-endpoints doctor` reports `doctor: OK`.
- Each `drive` runs in a fresh Node process (or calls `Router.resetForTests()` / `HttpHandler.resetForTests()` / `Headers.resetForTests()` before registering).
- Set `ENDPOINTS_VERIFY_RUN_ID` when you need a sticky evidence folder name.

## Driving conventions

- Prefer resource path + HTTP method + JSON body as the handles.
- Treat every shell command as literal.
- Run library actions through `control-endpoints drive <feature-id>`.
- Retain proof artifacts under `.cursor/skills/verify-endpoints/artifacts/`.

## Proof and skip reporting

- Capture the request shape (method, resource, body) and the response status/body/headers.
- Validation proof must show error attributes without echoing secret submitted values.
- Record the feature id and run id with every artifact (`meta.txt`).

## Feature entry contract

Each feature file uses H1 + one paragraph, then exactly: `Sub-features`, `How to get to it (user POV)`, `Driving it with control-endpoints`, `Gotchas`.

## Features

- [Route dispatch](./route-dispatch.md) covers exact `path:action` match, `ANY` fallback, and 501.
- [JSON body](./json-body.md) covers `application/json` deserialize into `request.body`.
- [Validation 400](./validation-400.md) covers AJV validation failures without echoing secrets.
- [Default headers](./default-headers.md) covers `Headers.default` / `HttpHandler.headers` on responses.

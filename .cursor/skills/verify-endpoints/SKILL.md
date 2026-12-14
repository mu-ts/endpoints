---
name: verify-endpoints
description: "Drive @mu-ts/endpoints v4 as a library user: build the package, register @get/@post/@any routes, call HttpHandler.router().handle with API Gateway events, and capture response evidence. Use for /verify-endpoints or when proving routing, JSON bodies, validation 400s, or default headers."
disable-model-invocation: true
---

# Verify endpoints (v4)

`@mu-ts/endpoints` 4.x is a TypeScript library for API Gateway REST/HTTP routing via `HttpHandler` + `Router`. There is no long-running server. Verification builds `lib/`, registers handlers with `@get` / `@post` / `@any` (or the same decorator functions from JS), and drives `HttpHandler.instance().router().handle(event, context)`.

Prefer a **fresh Node process per drive**. `Router.resetForTests()` / `HttpHandler.resetForTests()` / `Headers.resetForTests()` exist for in-process isolation; the control CLI still spawns a new process so prior registration cannot leak across features.

## Launch

From the repo root:

```sh
.cursor/skills/verify-endpoints/scripts/control-endpoints launch
```

What this does:

1. `npm ci` when `node_modules` is missing (v4 lockfile; engines prefer Node `^24 || >=26`).
2. `npm run build` (`tsc -p tsconfig.build.json` → `lib/`).
3. `require('./lib')` smoke check for `HttpHandler`, `Router`, `get`, `post`.

Ready means `lib/HttpHandler.js` and `lib/endpoints/services/Router.js` exist and that require succeeds.

Optional sticky run id: `export ENDPOINTS_VERIFY_RUN_ID=local-1`.

## Doctor

```sh
.cursor/skills/verify-endpoints/scripts/control-endpoints doctor
```

Pass only when Node is on `PATH`, `node_modules` and `lib/` exports exist, and `require('./lib')` exposes `HttpHandler`, `Router`, `get`, and `post`. Doctor is read-only. Warn (do not fail) if `process.version` is outside the package `engines.node` range.

## Drive

```sh
.cursor/skills/verify-endpoints/scripts/control-endpoints drive <feature-id>
```

Feature ids live in `features/`. Each drive runs `node harness/drive-<feature-id>.js` in a clean process.

Harness pattern:

1. Reset registries (`Router` / `HttpHandler` / `Headers`).
2. Register routes with `get` / `post` / `any` decorator functions.
3. `HttpHandler.instance().headers(...).router().handle(event, context)`.
4. Assert status / parsed body / headers; write evidence JSON under artifacts.

## Evidence

Default root: `.cursor/skills/verify-endpoints/artifacts/<feature-id>/<run-id>/` (override with `ENDPOINTS_VERIFY_ARTIFACTS`).

Proof standards: exercise `router.handle` (user Lambda entry), capture request shape and resulting status/body/headers, and verify side effects (route registry keys when relevant; validation errors without echoing secrets).

## Cleanup

```sh
.cursor/skills/verify-endpoints/scripts/control-endpoints cleanup
```

Removes only scratch under `/tmp/endpoints-verify/$RUN_ID`. Never deletes `artifacts/`. Do not `pkill` Node by name.

## Helpers

| Helper | Invocation |
|--------|------------|
| Control CLI | `.cursor/skills/verify-endpoints/scripts/control-endpoints <launch\|doctor\|drive\|cleanup\|env>` |
| Feature harnesses | Via `drive`; files under `harness/drive-*.js` |
| Mock event helper | `harness/helpers/mock-event.js` |

`chmod +x` the control script if needed.

## Feature map

Read `features/README.md`, then the feature file for the journey you are proving. Maintenance: `/maintain-verification-skill`.

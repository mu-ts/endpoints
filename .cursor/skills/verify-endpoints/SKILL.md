---
name: verify-endpoints
description: "Drive @mu-ts/endpoints as a library user: build the package, register routes, call EndpointRouter.handle with API Gateway events, and capture response evidence. Use for /verify-endpoints or when proving routing, redaction, body parsing, or default headers still behave."
disable-model-invocation: true
---

# Verify endpoints

`@mu-ts/endpoints` is a TypeScript library for API Gateway REST routing. There is no long-running server. Verification builds `lib/`, registers handlers the way `@endpoint` / `@endpoints` do, and drives `EndpointRouter.handle` with API Gateway-shaped events in a **fresh Node process per drive** (route state is a process-global singleton with no public reset).

## Launch

From the repo root:

```sh
.cursor/skills/verify-endpoints/scripts/control-endpoints launch
```

What this does:

1. `npm ci --legacy-peer-deps` when `node_modules` is missing (peer conflict between `typescript@4` and `tslint-eslint-rules`).
2. `npm run build` (`tsc -p .` → `lib/`).
3. `require('./lib/index.js')` smoke check.

Ready means `lib/EndpointRouter.js` exists and that require succeeds. There is no listen port and no seed database.

Optional sticky run id:

```sh
export ENDPOINTS_VERIFY_RUN_ID=local-1
.cursor/skills/verify-endpoints/scripts/control-endpoints launch
```

Scratch lives under `/tmp/endpoints-verify/$ENDPOINTS_VERIFY_RUN_ID` (override with `ENDPOINTS_VERIFY_SCRATCH`).

## Doctor

```sh
.cursor/skills/verify-endpoints/scripts/control-endpoints doctor
```

Pass only when Node is on `PATH`, `node_modules` and `lib/EndpointRouter.js` exist, and `require('./lib/index.js')` exports `EndpointRouter`, `endpoint`, and `endpoints`. Doctor is read-only.

Refuse to drive a shared process that already imported the library for another purpose; route registration accumulates in `EndpointRoutes` for the life of the process.

## Drive

```sh
.cursor/skills/verify-endpoints/scripts/control-endpoints drive <feature-id>
```

Feature ids and recipes live in `features/`. Each drive spawns `node harness/drive-<feature-id>.js` with a clean module cache so prior routes cannot leak.

Harness pattern (already implemented for mapped features):

1. `EndpointRoutes.register(...)` then `EndpointRoutes.init(Class, pathPrefix)` — same registry path `@endpoint` / `@endpoints` use.
2. `EndpointRouter.handle(mockApiGatewayEvent, mockContext)`.
3. Assert status code, parsed JSON body, and headers.
4. Write evidence JSON under the artifacts directory.

Do not call internal setters that skip `handle` when the feature map says the user path is `EndpointRouter.handle`. Mocks are limited to the AWS Lambda event/context boundary the library already assumes.

## Evidence

Default root: `.cursor/skills/verify-endpoints/artifacts/<feature-id>/<run-id>/`.

Override with `ENDPOINTS_VERIFY_ARTIFACTS`.

Each successful drive leaves at least:

- `stdout.log` / `stderr.log` / `meta.txt` (exit code, feature, paths)
- `<feature>.json` with step name, statusCode, body, headers

Proof standards:

- Exercise `EndpointRouter.handle` (or the documented user entry for that feature), not a private reimplementation of filtering.
- Capture the action (method, resource, body) and the resulting status/body/headers.
- Side effects to verify: registered route list snapshot when relevant; redacted fields absent or present per authorizer; `rawBody` preserved beside parsed `body`.

## Cleanup

```sh
.cursor/skills/verify-endpoints/scripts/control-endpoints cleanup
```

Removes only `/tmp/endpoints-verify/$RUN_ID` (or your scratch override). **Never deletes** `artifacts/`. There is no server process to kill; do not `pkill` Node by name.

## Helpers

| Helper | Invocation |
|--------|------------|
| Control CLI | `.cursor/skills/verify-endpoints/scripts/control-endpoints <launch\|doctor\|drive\|cleanup\|env>` |
| Feature harnesses | Invoked only via `drive`; files under `harness/drive-*.js` |
| Mock event helper | `harness/helpers/mock-event.js` (used by harnesses) |

Make the control script executable if needed: `chmod +x .cursor/skills/verify-endpoints/scripts/control-endpoints`.

## Feature map

Read `features/README.md`, then the feature file for the journey you are proving. Map maintenance: `/maintain-verification-skill`.

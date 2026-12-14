---
name: verify-endpoints-route-selection
description: "Formally check Router path:action lookup (exact match, ANY fallback, 501) for @mu-ts/endpoints v4. Use when changing Router.handle/register, HttpHandler, @get/@post/@any, or EventNormalizer resource/action mapping."
disable-model-invocation: true
---

# Verify endpoints route selection (v4)

## Property

Lookup uses **`path:action` exact match**, else **`path:ANY`**, else **501**. Exact action registrations beat `@any` on the same path.

**Harm if broken:** the wrong handler runs (ANY shadows a specific method), a catch-all never fires, or unmatched paths do not return 501.

## When this applies

A change touches this verification when it edits any of:

- `src/endpoints/services/Router.ts` (`handle` lookup, `register`)
- `src/HttpHandler.ts`
- `src/endpoints/decorators/{get,post,put,patch,any,xdelete,option}.ts`
- `src/endpoints/services/EventNormalizer.ts` (resource/action mapping)

## Tool choice

| Layer | Tool | Why |
|-------|------|-----|
| Design rule over request shapes | TLA+ / TLC (`run-model.sh`) | Exhaustive exact vs ANY vs 501; correct cfg (`PreferExactFirst=TRUE`) must pass; broken cfg (`FALSE`) must print `Invariant RouteSelectionSafe is violated` |
| Real TypeScript router | `scripts/check-route-selection.js` | Loads `lib/` and drives `HttpHandler.router().handle` |

TLC alone does not execute TypeScript.

## Coverage record

| Item | Value |
|------|-------|
| Files | `src/endpoints/services/Router.ts`, `src/HttpHandler.ts`, decorator modules under `src/endpoints/decorators/` |
| Functions | `Router.handle`, `Router.register`, `Router.routes` |
| Model | `.cursor/skills/verify-endpoints-route-selection/model/EndpointRouteSelection.tla` |
| Last sync commit | `71508355f1d619e5532e2e59970e125bd0627628` |

## Bounds and assumptions

- Three registered routes: POST `/items`, ANY `/items`, GET `/readonly`.
- Request resources `{/items,/readonly,/missing}` and actions `{GET,POST,PUT,DELETE}`.
- Does **not** cover serializers, AJV validation details, CORS, or EventNormalizer v1 vs v2 edge cases (those have behavioral features / unit specs).

## How to run

```sh
npm run build
node .cursor/skills/verify-endpoints-route-selection/scripts/check-route-selection.js
TLA2TOOLS=/path/to/tla2tools.jar   .cursor/skills/verify-endpoints-route-selection/scripts/run-model.sh
```

`run-model.sh` runs `java` on `TLA2TOOLS` as-is, so point it at a jar you downloaded and trust. With `TLA2TOOLS` unset or empty, the only fallback is `$HOME/tla/tla2tools.jar`. The script refuses any jar that resolves under `/tmp`, because any local user can plant a file there. It merges TLC stdout+stderr into the log before grepping the invariant marker.

## Distinguish real bugs from modeling errors

- Conformance fails, model passes → product code diverges from the property.
- Model fails, conformance passes → modeling error.
- Both fail → treat as product bug until ruled out.

## Counterexample shape

`POST /items` with both `@post` and `@any` registered → must select the POST handler. Selecting ANY means lookup preferred ANY first.

## Maintenance

Update the model route table and conformance suite together after intentional routing changes, then advance **Last sync commit**. Use `/maintain-formal-verification-skill` when covered code changed without a recheck.

---
name: verify-endpoints-route-selection
description: "Formally check EndpointRouter route selection (priority, conditions, first truthy response, 501) for @mu-ts/endpoints. Use when changing EndpointRouter.handle, EndpointRoutes.register/init, @endpoint priority/conditions, or when a request might hit the wrong handler."
disable-model-invocation: true
---

# Verify endpoints route selection

## Property

Among registered routes that match the request `resource` and HTTP method and whose condition passes, handlers run in **descending priority**; the **first handler that returns a truthy response** wins; if none do, the router returns **501**.

**Harm if broken:** API Gateway traffic is executed by the wrong endpoint, or rejected as unimplemented while a valid lower-priority handler exists.

## When this applies

A change touches this verification when it edits any of:

- `src/EndpointRouter.ts` (`handle` filtering, sorting, invoke loop)
- `src/EndpointRoutes.ts` (`register`, `init`, route metadata)
- `src/decorators/endpoint.ts` / `endpoints.ts` (priority, condition, path prefix wiring)

## Tool choice

| Layer | Tool | Why |
|-------|------|-----|
| Design rule over every condition/return flag on the fixed 4-route table | TLA+ / TLC (`run-model.sh`) | Operational try-order scan (`ImplChosen`) vs declarative highest-priority returning rule (`PropertyChosen`). Correct cfg (`SortDescending=TRUE`) must pass; broken cfg (`FALSE`) must fail. Charts: `/statechart`. |
| Real TypeScript router | `scripts/check-route-selection.js` | Loads `lib/` and drives `EndpointRouter.handle`; this is what catches product-code sort/filter bugs |

TLC alone does not execute TypeScript. A green model without a green conformance script does not clear a `handle()` change.

## Coverage record

| Item | Value |
|------|-------|
| Files | `src/EndpointRouter.ts`, `src/EndpointRoutes.ts` |
| Functions | `EndpointRouter.handle`, `EndpointRoutes.register`, `EndpointRoutes.init` |
| Model | `.cursor/skills/verify-endpoints-route-selection/model/EndpointRouteSelection.tla` |
| Last sync commit | `5d96d514446b496da5227296c27bf56f6be81389` — move forward only after you confirm the model and check still describe the code at that commit |

## Bounds and assumptions

- One resource template: `/v1/users/{user-id}`.
- Four routes (promote/update/fallthrough/after) with fixed actions and priorities matching the behavioral `route-dispatch` harness.
- Every combination of per-route `condPass` and `returnsResp`, and request actions POST|PUT|DELETE.
- Does **not** cover serializers, `@redacted`, validation, CORS, authorizer parsing, or JS `Array#sort` stability for equal priorities (priorities in the model are unique).

## How to run

From the repo root, after `lib/` exists (`npm run build` or `control-endpoints launch`):

```sh
# 1) Code conformance (must stay green on master-shaped code)
node .cursor/skills/verify-endpoints-route-selection/scripts/check-route-selection.js

# 2) Model: correct cfg PASS + ascending-sort cfg FAIL
TLA2TOOLS=/path/to/tla2tools.jar \
  .cursor/skills/verify-endpoints-route-selection/scripts/run-model.sh /tmp/endpoints-route-selection-out
```

`run-model.sh` requires `TLA2TOOLS` (`tla2tools.jar`, Java 11+). It optionally charts the correct model with `/statechart` when an empty out dir is passed. Do not copy statechart CLI flags into other docs.

Proof artifacts land in `.cursor/skills/verify-endpoints-route-selection/proof/` (gitignored). Committed excerpts live in `proof-summary/`.

## Distinguish real bugs from modeling errors

- Conformance fails, model passes → product code diverges from the stated property (real bug or intentional change). Do not weaken the property; fix the code or update the verification only when the change is intentional, then move the sync commit.
- Model fails, conformance passes → modeling error (fix the TLA+ before blaming `handle`).
- Both fail → treat as a product bug until a counterexample in code terms is ruled out.

## Counterexample shape

Tell a failure as: request method + body → eligible handlers in priority order → which one returned → which one `handle` selected. Example: `POST {action:promote}` eligible `[promote@50, update@0]` both return → must select `promote`; selecting `update` means ascending sort or broken filters.

## Maintenance

After intentional routing changes, update the model route table and the conformance suite together, re-run both, then advance **Last sync commit**. Use `/maintain-formal-verification-skill` when the covered code changed and this skill was not rechecked.

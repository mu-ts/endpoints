# Efficient path to `@mu-ts/endpoints` v4

**Goal:** Modernize `@mu-ts/endpoints` to a v4 line that matches the logger bar (floors tooling, Node 22/24/26, honest logging) while `@mu-ts/logger` soaks on canary.

**What changes for the operator:** a sequenced stack of small PRs. Do not wait for logger `latest`. Pin logger beta only when endpoints actually emits through it.

**Trunk for v4 work:** cut `v4-beta` from published `3.2.0` tip (`6afa80a`). Do **not** cut from GitHub `master` (`2.7.6`). That tip is stale vs npm.

**STEW-3835 decision (2026-12-04):** Park GitHub [#35](https://github.com/mu-ts/endpoints/pull/35). Fold the headers commit into `v4-beta` instead of merging #35 to `master`.

## Why park #35

| Fact | Evidence |
|------|----------|
| #35 targets `master` | `baseRefName: master` (still `2.7.6`) |
| Diff is the whole 3.x line plus headers | 71 files, +2352 / −4623, 62 commits |
| Real STEW-3835 delta is tiny | Commit `20d0884` touches 4 files (+40 / −8) |
| Authvia already mitigated in services | `customer-service` and `micro-service-template` copy `AUTHVIA_REST_SECURITY_HEADERS` locally |
| Merging #35 as “headers” is misleading | Cursor summary already flags high risk / 2.x→3.x rewrite |

Parking #35 (close or convert to draft with a pointer) avoids landing a rewrite under a PenTest ticket title. Cherry-pick `20d0884` onto a clean `v4-beta` from `6afa80a`.

## Landing order and dependency graph

```text
npm 3.2.0 tip (6afa80a)
  └─ EP-B  v4-beta: tooling + engines + CI + smoke tests
        └─ EP-A′ STEW-3835 headers (cherry-pick 20d0884; opt-in API)
              └─ EP-C  subtract dead logger dep + kill console.time dumps
                    └─ EP-D  wire MUTS.logger (peer @mu-ts/logger beta.11+)
                          └─ EP-E  canary / HTTP service pin endpoints beta
held: endpoints 4.0.0 promote (after logger promote + soak)
parked: GitHub #35 → do not merge to master
```

**EP-B** before **EP-A′** so headers land with Vitest coverage and Node 26 CI.  
**EP-A′** and **EP-C** are both independent of logger soak quality.  
**EP-D** wants logger `4.0.0-beta.11+`.  
**EP-E** wants EP-D published under npm `beta`.

Review-gated: EP-A′ (security headers), EP-D (emit / Insights).

---

## Park checklist for #35

- [x] Comment on #35: headers move to `v4-beta`; do not merge this PR into `master`
- [x] Close #35 or mark draft (prefer **close** with link to this plan)
- [ ] Keep branch `stew-3835-secure-headers` until `20d0884` is cherry-picked, then delete

---

## EP-B — Tooling and engines on `v4-beta` (no product behavior change)

- [x] Depends on: cut from `6afa80a`
- [x] Files: `package.json`, lockfile, CI, ESLint/Vitest, drop tslint / mocha / nyc
- [x] One change: Authvia npm-module floors
  - `engines`: `^24.0.0 || >=26` (operator update 2026-12-04: Node 24 minimum, Node 22 dropped)
  - Vitest 5, ESLint 10, `@tsconfig/node24`, TS 5.9.x
  - CI matrix 24 / 26 (GitHub Actions `.github/workflows/nodejs.yml`)
  - `publishConfig.tag: beta`, access public (trusted publish still owned by the parent)
  - Fix broken `test` script (missing `spec/**/*.spec.ts`)
  - Add smoke specs for Router happy path + 404
- [x] Result you see: `dev-total-verify` green on Node 24.22 and 26.14 locally (CI matrix not yet run)
- [x] Verification
  - [x] Unit: smoke specs pass
  - [ ] Live: n/a
  - [x] Perf: n/a
- [x] Version: `4.0.0-beta.1`

---

## EP-A′ — STEW-3835 headers inside `v4-beta` (cherry-pick)

- [x] Depends on: EP-B
- [x] Files: re-implemented the `20d0884` set (`securityHeaders.ts`, `Headers.ts`, `index.ts`) with fixed constants instead of a straight cherry-pick
- [x] One change: export `AUTHVIA_REST_SECURITY_HEADERS` / `Headers.useAuthviaRestDefaults()` (or `authviaRestSecurityHeaders()`)
- [x] **Opt-in, not global default.** Public npm consumers must not get Authvia CSP/HSTS forced on every response. Match how services call `.headers({ ...AUTHVIA_REST_SECURITY_HEADERS })` today.
- [x] Result you see: consumers can drop their local `securityHeaders.ts` copy and import from `@mu-ts/endpoints`
- [x] Verification
  - [x] Unit: header constant specs (mirror customer-service / template assertions; no Server / X-Powered-By / X-XSS-Protection)
  - [ ] Live: one Authvia HTTP Lambda using the shared helper shows the header set
  - [x] Perf: n/a
- [x] Jira: keep STEW-3835 referenced in commit / PR Why

---

## EP-C — Subtract: dead `@mu-ts/logger` dep and noisy console paths

- [x] Depends on: EP-B (can parallelize with EP-A′ after EP-B if separate PRs; prefer A′ then C for smaller review stacks)
- [x] Files: `package.json`, `Router.ts`, `AjvRequestValidator.ts`, private `Logger` call sites
- [x] One change
  1. Remove unused `@mu-ts/logger` dependency
  2. Gate or delete `console.time` / `timeStamp` / `timeEnd` on the hot path
  3. Stop full-event `JSON.stringify(event)` TRACE dumps
  4. Remove raw `console.log` in `AjvRequestValidator`
- [x] Private `Logger` deleted in the same tree; EP-D replaced it
- [x] Verification
  - [x] Unit: Router / validation specs
  - [ ] Live: no full event TRACE blob in CloudWatch for a fixture invoke
  - [x] Perf: optional

---

## EP-D — Wire muts-v4 through endpoints

- [x] Depends on: EP-C; `@mu-ts/logger@4.0.0-beta.11+`
- [x] Peer on `@mu-ts/logger`; replace private Logger; sparse INFO; no `MUTS.runFromLambda` inside the library
- [x] Review-gated: yes (Authvia Dev fleet soak on beta.1; no library defect found)
- [x] Verification: unit + live `message.fmt` + Init Duration vs EP-C baseline (fail if p95 >10% without cause)
  - Authvia pilot (61 services, logger beta.12 + endpoints beta.1): 48/61 emit `muts-v4` lines under Dev traffic; Init Duration ratio p50 ~1.03, p95 ~1.18 (cold/small windows, not pin fail). See `playground/mu-ts-beta-pilot` `lib-behavior.mjs` / `results/`.

---

## EP-V — Ajv validation hardening (landed with EP-C/EP-D)

- [x] `ajv.compile` cached per schema object (WeakMap)
- [x] `format()` and the ValidationService fallback use `Headers.get()` only; no forced `Access-Control-Allow-Origin: *`
- [x] 400 bodies carry `attribute` / `message` / `keyword` only; submitted values are no longer echoed
- [x] Nested `instancePath` flattens every `/` to `.`

---

## EP-N — EventNormalizer hardening (landed with EP-C/EP-D)

- [x] Normalize runs inside the Router try/catch; malformed events return 400, unexpected read failures 502
- [x] Missing `requestContext` tolerated on v1, rejected as 400 on v2
- [x] `isBase64Encoded` bodies decoded
- [x] v2 `$default` routeKey resolves the resource from `rawPath`

---

## EP-E — Consumer pin

- [x] Depends on: EP-D published under npm `beta` (`4.0.0-beta.1`, then `4.0.0-beta.2`)
- [x] Exact pin endpoints beta + logger beta.12 on Authvia HTTP/service fleet (61 Draft MRs, Dev-only)
- [ ] Optional follow-up: delete duplicated `src/rest/securityHeaders.ts` in template / services once EP-A′ is consumed

## Beta.2 notes (2026-12-07) — from Authvia pilot RAMP

Published as `@mu-ts/endpoints@4.0.0-beta.2`. Logger stays `4.0.0-beta.12` unless a logger defect appears.

Consumer duties (docs + apply helpers; not silent library defaults):

- **CORS on library 400/500/501:** put `Access-Control-Allow-Origin` (and headers) on `HttpHandler.headers()` / router defaults so schema-400 and router errors stay browser-readable. Library still does not auto-apply `*`.
- **Base64 double-decode:** if the consumer decodes when `isBase64Encoded` is true, clear the flag before normalize runs again / before handing to the router.
- **`requestContext`:** typed as `Partial<RequestContext> & Record<string, unknown>`; use `typeof domainName === 'string'` guards. `RequestContext` is exported.

Held for a later shipping ask: Int/Prod, merge to `latest`, Authvia Draft merge wave.

---

## Held

- Promote endpoints `4.0.0` to `latest` before logger promote
- `MUTS.runFromLambda` inside endpoints
- Force-updating GitHub `master` to 3.2.0 tip (separate hygiene; do after v4-beta exists)
- Auto-applying Authvia security headers on every Router response for all npm users

---

## Unproven until executed

- Whether open-source consumers need a neutral header helper name (`restSecurityHeaders`) vs `AUTHVIA_*`
- Cold-start of peer logger vs private console Logger
- How fast services can delete their local header copies after EP-A′

---

## Efficient “while logger soaks” slice

1. Park / close #35 with a short comment pointing here.
2. Cut `v4-beta` from `6afa80a` and land **EP-B**.
3. Cherry-pick **EP-A′** (`20d0884`) with opt-in API + specs.
4. Land **EP-C**.
5. Hold **EP-D** until canary logger soak has a few clean Dev days.

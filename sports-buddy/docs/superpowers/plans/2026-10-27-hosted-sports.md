# Hosted Sports Buddy Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development or superpowers:executing-plans task by task. Follow TDD and review each boundary before release.

**Goal:** Publish the approved `/sports/` workspace with protected provider requests.

**Architecture:** Vite builds an Auth host entry; a build helper copies only the
public final-project assets under `/sports/` and injects the host entry. The host
shares the existing Supabase Google session and calls authenticated `/api/odds`.
Supabase stores a private cache and atomically reserves a conservative credit budget.

**Tech Stack:** Existing Vite, Supabase JS, Deno Edge Functions, Postgres, Node tests,
jsdom and PGlite. No new dependencies.

**Spec:** `../specs/2026-10-27-hosted-sports.md`

## Global constraints

Preserve existing Auth and basketball saves, keep new sport saves browser-only,
keep secrets backend-only, use additive database changes, preserve model outputs.
Limits: ten user requests/minute, twelve provider credits/day, 450/month; 15min cache.

### Task 1: Protected odds backend

Files: `ps3/supabase/functions/bracket-api/odds-service.js`, `odds-repository.js`,
`index.ts`, `user-handler.js`, a new additive SQL migration, and backend tests.

Interface: `createOddsService({apiKey,repository,fetcher,now}).query(userId,params)`
where params is URLSearchParams containing `sport`, optional `eventId` and `market`.
Return `{data,fetchedAt,cached}`; sanitized failures use `{status,message}`.

- [x] Write tests: anonymous `/api/odds` => 401, invalid sport/event/market => 400,
  cached response => original timestamp and no provider fetch, quota denial => 429,
  provider exception => sanitized 503 without key or URL. Run and observe RED.
- [x] Implement strict query allowlist and bounded provider requests. Never forward
  caller-supplied hosts, API keys, regions or arbitrary markets.
- [x] Add SQL tests under PGlite: authenticated/anon cannot read cache or execute
  reservation; simultaneous reservations consume one provider request; shared budget
  blocks after twelve daily credits; user-rate limit remains independent of cache hits.
- [x] Implement service-role-only tables/RPC and lease-based completion, run GREEN.
- [x] Review SQL grants, atomicity, failure cleanup, and runtime secret handling.

### Task 2: Hosted workspace and transport

Files: `ps3/src/sports-host.js`, `sports-host-client.js`, `ps3/scripts/package-sports.mjs`,
Vite/build configuration, main navigation, `final-project/src/market-ui.js`, and tests.

Interface: `window.SPORTS_BUDDY_HOST.requestOdds({sport,eventId,market})` returns the
backend envelope. `sports-host-client` consumes `getSession`, `baseUrl` and `fetcher`.

- [x] Test client with no session: reject before fetch. Test verified request goes
  only to configured backend with Bearer token, handles sanitized errors, and rejects
  a response if the account changes before completion. Observe RED.
- [x] Implement Auth host without persistent provider keys; provide sign-in and
  return-to-Bracket-Buddy controls in the hosted workspace.
- [x] Test shell hosted refresh uses requestOdds rather than api.the-odds-api.com,
  retains cached retrieval time, and never renders a key-input control. Observe RED.
- [x] Keep direct memory-only provider connection in the standalone local workspace;
  select protected transport whenever the hosted bridge is present. Run GREEN.
- [x] Test package helper against a temporary output: include sports assets and host
  entry, omit tests, model tooling, node_modules, private files and source maps.
- [x] Copy only public assets after Vite build; inject host entry before shell scripts.
  Preserve root basketball app and existing rewrite behavior. Verify both builds.

### Task 3: Deployment and release

Files: `.github/workflows/ps3-part-a.yml`, setup documentation and integration gate.

- [x] Add final-project checks/tests before deployment. Send ODDS_API_KEY to the
  fixed HTTPS Supabase Management API endpoint without files or shell interpolation.
  Restrict key exposure to that one step and log only sanitized HTTP failure status.
- [ ] Run complete suites, persistence tests, Deno check and both builds. Review all
  diffs; scan public assets for secret/private-key patterns and inspect package contents.
- [ ] Commit reviewed files, push to main as authorized, monitor deployment, verify
  backend SHA, `/sports/` assets, anonymous odds denial, Google access and basketball UI.
- [ ] Record actual outcomes, limitations and public links. Do not claim a paid live
  fetch worked without an authenticated provider response.

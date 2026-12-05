# Bracket Buddy Deployment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task in this session. superpowers:subagent-driven-development is an alternative only if the user chooses delegation. Steps use checkbox syntax for tracking.

**Goal:** Deploy Bracket Buddy with the existing simulation behavior, private persistent saved brackets, owner-managed featured brackets and Google sign-in.

**Architecture:** Vercel serves a Vite-built static frontend. Supabase Auth supplies Google sessions; a caller-authenticated Edge Function implements the API over Postgres tables protected by RLS. GitHub Actions tests and releases the frontend and backend from main.

**Tech Stack:** Node 22.12 or newer in the Node 22 line; npm; Vite; Vitest and jsdom for unit/regression tests; Supabase JavaScript client and CLI; Docker for local Supabase; Deno-compatible Edge Functions; GitHub Actions; Vercel CLI.

**Spec:** [Approved design](../specs/2026-10-08-bracket-buddy-deployment-design.md) and [behavior-preservation review](../specs/2026-10-08-bracket-buddy-deployment-review.md). Read both before execution.

## Global Constraints

- Preserve the basketball calculations and embedded model data.
- Existing PS2 work stays as submitted.
- The current HTML remains the application's entry point; account and persistence modules are separate files.
- The application backend does not need an admin/service-role key.
- Database ownership always comes from the verified session, never the browser's request payload.
- Production migrations never reset the database or drop user data.
- James enters secret values directly into provider or GitHub settings, not into chat or committed files.
- Preview deployments must not write production data.
- No first-user-becomes-owner rule.
- This plan is reviewable documentation, not authorization to enter credentials, accept terms or publish the showcase card.

## Scope, commands and file map

This is one deployment feature with dependent frontend, API and database tasks. Every task has a separately verifiable deliverable. Work from `/Users/jamesaretakis/Documents/si212/assignments/ps3` unless a command says repository root. Use surgical edits. Before editing an already-open user file, follow the course saved-file rule. Commit only completed task files; preserve unrelated edits.

Pin dependencies with npm --save-exact and commit package-lock.json; use npm ci thereafter. Resolve versions against official vendor documentation at execution time. Pin the backend Supabase client to the same resolved client version, and commit its Deno lockfile. Do not add React or rewrite all inline code just to support hosting.

| File | Responsibility |
|---|---|
| `package.json`, `package-lock.json`, `vite.config.js`, `vitest.config.js` | Start, build, unit tests, integration commands, locked tooling |
| `index.html` | Existing app plus account/save controls and a small simulator adapter |
| `src/config.js`, `src/auth.js`, `src/api.js` | Public configuration, Google sessions and authenticated API requests |
| `src/drafts.js`, `src/account-ui.js`, `src/main.js` | OAuth draft recovery, account/save interactions and initialization |
| `supabase/functions/_shared/snapshot.js`, `roster.js` | Pure snapshot parsing and the exact existing 64-team roster |
| `supabase/functions/bracket-api/handler.js` | Request routing, verification, validation and JSON errors |
| `supabase/functions/bracket-api/repository.js`, `index.ts` | Caller-scoped database operations and platform entry point |
| `supabase/functions/bracket-api/version.js`, `deno.json`, `deno.lock` | Packaged commit metadata and backend dependency lock |
| `supabase/config.toml`, `supabase/migrations/202610080001_brackets.sql` | Local API configuration, schema, grants, constraints and RLS |
| `scripts/write-version.mjs`, `scripts/local-test-env.mjs`, `scripts/assert-version.mjs` | SHA generation, local-only test setup and release verification |
| `test/helpers/legacy.js`, `test/fixtures/baseline.json` | Capture current simulation behavior before changes |
| `test/unit/*.test.js`, `test/integration/*.test.mjs` | Regression, security, persistence and UI-state tests |
| `vercel.json`, repository-root `.github/workflows/ps3-deploy.yml` | Frontend routing and gated deployment |
| `README.md`, `DEPLOY.md` | Local operation and verified production details |

Package command contract:

```json
{
  "type": "module",
  "scripts": {
    "start": "vite --host localhost --port 5173 --strictPort",
    "build": "vite build",
    "test": "vitest run",
    "test:integration": "node --test test/integration/*.test.mjs",
    "backend:start": "supabase functions serve bracket-api --no-verify-jwt",
    "version:write": "node scripts/write-version.mjs",
    "version:check": "node scripts/assert-version.mjs"
  }
}
```

Vitest includes only test/unit/**/*.test.js. Integration tests require a running disposable local Supabase stack and their own controlled backend process. Normal simulation and npm test work without production settings. Do not silently skip required integration checks when Docker is unavailable.

## Task 1: Capture current behavior and make a safe frontend build

**Files:** package/config files, `index.html`, `.gitignore`, `test/helpers/legacy.js`, `test/unit/behavior.test.js`, `test/unit/build-output.test.js`, `test/fixtures/baseline.json`.

**Interfaces:** `loadLegacy({html, seed})` creates a jsdom window from the provided HTML, installs a seeded random generator before inline scripts run, stubs only scroll/clipboard APIs, and waits for the simulator's timers. Returns `{run(model), predict(a,b,model), exportText(), close()}`. `run` resolves a JSON clone of SR; `predict` calls the existing deterministic simGame and returns its result. Tests access lexical state using that jsdom window's eval, not by exposing test routes in production.

- [ ] Capture the baseline from the untouched committed index.html at commit 9564f1e. For each model, use seed 212 and capture full SR, Duke/Michigan matchup output and pick-sheet text. Assert 63 games, four regions, two semifinals and correct champion progression. Persist only public simulator output to the fixture. This is characterization, so the initial baseline test should pass; subsequent feature tests follow red/green.
- [ ] Install locked Vite, Vitest and jsdom development dependencies and the Supabase browser client. Create npm scripts above and Vitest configuration. Extend .gitignore for dist/, .vercel/, local Supabase temporary files and generated test-environment files.
- [ ] Write a build-output test that runs the build and expects no `model/data`, docs, SQL, backend source or deployment secrets in dist/. Run it before wiring Vite; it must fail because the build is missing.
- [ ] Add `<script type="module" src="/src/main.js"></script>` with an initially empty main module. Keep classic scripts' order and global onclick functions intact. Set Vite publicDir to false so an accidental public/ folder cannot expose raw source. Build with Vite's ordinary index entry.
- [ ] Run npm test and npm run build. Verify built index still contains the existing engine, team/model data and no asset paths broken by the callback URL. Compare all three baseline results. Commit `build(ps3): add frontend build and simulation regression baseline`.

Test anchor:

```js
import {readFile} from 'node:fs/promises';
import {expect, test} from 'vitest';
import {loadLegacy} from '../helpers/legacy.js';
test('original simulation survives integration', async () => {
  const html = await readFile('index.html', 'utf8');
  const baseline = JSON.parse(await readFile('test/fixtures/baseline.json', 'utf8'));
  const app = await loadLegacy({html, seed:212});
  try { expect(await app.run('original')).toEqual(baseline.original.snapshot); }
  finally { app.close(); }
});
```

Repeat for historical_logistic and seed_only with a fresh seeded window, avoiding random consumption from another model's run.

## Task 2: Define and validate saved snapshots

**Files:** `_shared/snapshot.js`, `_shared/roster.js`, `test/unit/snapshot.test.js`.

**Interfaces:** `parseSavedBracket(input)` returns a sanitized `{title,season,model,schema_version,snapshot}` or throws `SnapshotError` with code INVALID_BRACKET. Export `MODEL_NAMES` and `SnapshotError`. Snapshot is exactly the existing SR structure; discard extraneous fields. Roster entries contain exact name, region and seed from T.

- [ ] Extract the existing roster values without changing T. Write the failing tests below against the baseline fixture; run npm test -- snapshot and confirm missing parser fails.
- [ ] Implement validation of trimmed title length 1–100, season 2026, schema_version 1 and the three model names. Reject nulls, arrays, non-finite numbers and inconsistent progression. Region round counts are r64=8, r32=4, s16=2, e8=1; validate first-round pairs against BS, all subsequent participants against prior winners, and semifinals against East/West and Midwest/South winners. Every game uses known distinct teams, corresponding seeds, winner/loser membership and winPct in [0,1]. champion and championSeed match championship. Region winner metadata matches e8.
- [ ] Return fresh objects containing only expected fields, without HTML rendering. Use the same parser in the API and browser before display. Validate JSON byte size against 256 KiB independently at the HTTP boundary. Run all unit tests; commit `feat(ps3): validate persisted bracket snapshots`.

```js
import {readFileSync} from 'node:fs';
import {expect, test} from 'vitest';
import {parseSavedBracket} from '../../supabase/functions/_shared/snapshot.js';
const base = JSON.parse(readFileSync('test/fixtures/baseline.json', 'utf8')).original.snapshot;
const record = () => ({title:'My bracket',season:2026,model:'original',schema_version:1,snapshot:structuredClone(base)});
test('accepts unchanged simulation', () => expect(parseSavedBracket(record()).snapshot).toEqual(base));
test('rejects unknown team before rendering', () => {
  const r=record(); r.snapshot.east.r64[0].team1='<img src=x onerror=alert(1)>';
  expect(() => parseSavedBracket(r)).toThrow();
});
test('rejects mismatched champion', () => {
  const r=record(); r.snapshot.champion='Siena'; r.snapshot.championSeed=16;
  expect(() => parseSavedBracket(r)).toThrow();
});
```

## Task 3: Build durable tables and enforce user isolation

**Files:** `supabase/config.toml`, migration, `scripts/local-test-env.mjs`, `test/integration/rls.test.mjs`.

**Interfaces:** Tables and fields match the spec. `public.is_app_owner()` returns boolean for auth.uid() only. Local helper produces runtime-only local endpoint/key configuration and creates disposable test users A, B and Owner through local Auth, never production. Its administrator client exists only in tests; app runtime never uses it.

- [ ] Install/start Docker from the official source with the user's account involvement where needed. Add Supabase CLI as a locked dev dependency. Initialize local configuration; pin project id bracket-buddy-ps3 and auth site URL http://localhost:5173. Set functions.bracket-api.verify_jwt=false for the documented public version route. Start with npx supabase start.
- [ ] Create integration tests that authenticate local users and attempt table reads/writes through Supabase's HTTP client. Before the migration, tests must fail because relations are missing. Local tests obtain generated credentials from CLI output internally without printing them; reject endpoints whose hostname is not localhost or 127.0.0.1.
- [ ] Apply an additive migration with three tables, foreign keys, UTC defaults and update timestamp triggers. Constrain title, season, model, schema, JSON object and size. Saved ownership is immutable. Set grants explicitly and enable RLS. Anonymous access to these tables is refused.
- [ ] Define the membership helper and policies. The policy shape for saved rows is:

```sql
create policy saved_select on public.saved_brackets for select to authenticated
using ((select auth.uid()) = user_id);
create policy saved_insert on public.saved_brackets for insert to authenticated
with check ((select auth.uid()) = user_id);
create policy saved_update on public.saved_brackets for update to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);
create policy saved_delete on public.saved_brackets for delete to authenticated
using ((select auth.uid()) = user_id);

create function public.is_app_owner() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists(select 1 from public.app_owners where user_id = auth.uid()) $$;
revoke all on function public.is_app_owner() from public;
grant execute on function public.is_app_owner() to authenticated;
```

- [ ] Grant authenticated SELECT on featured rows; owner-only insert/update/delete policies invoke is_app_owner(), require published_by=auth.uid() on writes, and protect immutable authorship. Do not grant ordinary clients access to app_owners. Add immutable user_id/published_by triggers so a later privileged path cannot transfer ownership accidentally.
- [ ] Run npx supabase db reset only against the disposable local project, then integration tests: A saves; B sees no rows and cannot update/delete A's UUID; A cannot insert user_id=B; nobody self-promotes; Owner cannot read A's private bracket; only Owner writes featured rows. Invalid titles/JSON and oversized snapshots are rejected by constraints. Commit `feat(ps3): add bracket storage with row-level security`.

## Task 4: Implement the authenticated HTTP API and restart test

**Files:** handler.js, repository.js, index.ts, version.js, deno.json/lock, `test/unit/api.test.js`, `test/integration/api.test.mjs`, version-writing script.

**Interfaces:** `createApiHandler({authenticate,repositoryFor,commit,origins,logger})` returns `(Request) => Promise<Response>`. `authenticate(token)` resolves `{id}` after real Supabase verification or null for invalid credentials. `repositoryFor(token)` returns caller-scoped operations: `isOwner()`, `listOwn()`, `getOwn(id)`, `createOwn(record,userId)`, `renameOwn(id,title)`, `deleteOwn(id)`, `listFeatured()`, `getFeatured(id)`, `featureOwn(savedId,title,userId)`, `renameFeatured(id,title)`, `deleteFeatured(id)`. These resolve data; missing owned records yield null; storage failures throw. Repository methods never accept an unverified user identity. Build handler interfaces before the adapter.

- [ ] Write missing-token, invalid-token, owner-action and public-version unit tests. Run npm test -- api before implementation and confirm failures.

```js
import {expect, test} from 'vitest';
import {createApiHandler} from '../../supabase/functions/bracket-api/handler.js';
test('anonymous version works; private route requires identity', async () => {
  const handle=createApiHandler({authenticate:async()=>null,
    repositoryFor:()=>{throw Error('must not query');},commit:'a'.repeat(40),
    origins:['http://localhost:5173'],logger:()=>{}});
  expect(await (await handle(new Request('http://localhost/api/version'))).json()).toEqual({commit:'a'.repeat(40)});
  expect((await handle(new Request('http://localhost/api/brackets'))).status).toBe(401);
});
```

- [ ] Implement exact path routing after removing only the configured /functions/v1/bracket-api prefix; no substring matching. Public bypass is GET /api/version and preflight only. Verify Bearer credentials before protected route handling. Unknown paths=404, unsupported methods=405, malformed JSON/UUID=400, oversize=413, non-owner featured mutations=403, missing owned id=404. Use parser from Task 2. Return Cache-Control: no-store for account data and version. Consume request bytes with a maximum rather than relying on Content-Length alone.
- [ ] Implement Supabase adapter with the pinned client and verified auth.getUser(token), forwarding Authorization to the data client. Map PostgREST errors to safe application errors. Feature creation reads only an owned saved bracket and inserts a sanitized copy. Use fresh clients per request, no global session identity. Configure explicit CORS for Content-Type, Authorization and apikey if the chosen client sends it; do not reject no-Origin HTTP requests solely for missing CORS headers. Logs contain request id, method, sanitized route and status only.
- [ ] Install the Deno CLI from its official distribution if missing, and pin its major/version for local checks and CI. Generate version.js from validated 40-character git SHA (GITHUB_SHA in CI, git rev-parse HEAD locally). Serve through Deno. Unit-test owner=403 without modifying data, server-derived user_id, RLS not bypassed, error responses, and CORS preflight. Check deno check on the entry point with its lockfile.
- [ ] Add HTTP integration CRUD and restart test. Spawn npx supabase functions serve as a child, wait for public version health, create through POST /api/brackets with A's token, terminate the child process, start a fresh backend child using the same database, GET the UUID, and compare the full saved snapshot. Always clean up children. No direct SQL writes for the persistence proof.
- [ ] Exercise routes with A/B/Owner and expired tokens. Confirm direct table attacks from Task 3 still fail. Run npm test and npm run test:integration. Commit `feat(ps3): implement protected saved-bracket API`.

## Task 5: Add Google accounts and preserve the working app

**Files:** config/auth/api/drafts/account-ui/main modules, surgical index.html adapter, `test/unit/auth.test.js`, `drafts.test.js`, `account-ui.test.js`, behavior test.

**Interfaces:** `readConfig(env)` returns valid public configuration or `{enabled:false}`; missing configuration keeps the simulator available. `createAuth(client)` returns `signIn()`, `finishCallback()`, `signOut()`, `getSession()`, `onChange(callback)`. `createApi({baseUrl,getSession,fetch})` exposes the HTTP contract. `saveDraft(storage,draft)` and `takeDraft(storage,userId)` validate versioned draft records and enforce originating user ownership. `mountAccountUi({root,auth,api,storage,bracketApp})` returns cleanup. Account request results carry a session generation counter and are discarded when stale.

Simulator adapter `window.bracketApp`: `getWorkingBracket()` returns a cloned record or null; `showWorkingBracket(record)` validates, sets selected model before SR, calls shared display routine without consuming randomness; `resetWorkingBracket()` calls resetSim; `setDisplayName(name)` uses textContent. Add a bracket:changed event after generation/reset/restore so Save availability updates. Track whether the displayed record came from a private account to clear it on logout.

- [ ] Write failing draft and account-transition tests, including anonymous callback recovery, different-user refusal and stale fetch results. Run npm test with these files and see missing-module failures.

```js
import {readFileSync} from 'node:fs';
import {expect,test} from 'vitest';
import {saveDraft,takeDraft} from '../../src/drafts.js';
test('private draft is never recovered by a different account', () => {
  const values=new Map();
  const storage={setItem:(k,v)=>values.set(k,v),getItem:k=>values.get(k)??null,removeItem:k=>values.delete(k)};
  const snapshot=JSON.parse(readFileSync('test/fixtures/baseline.json','utf8')).original.snapshot;
  saveDraft(storage,{version:1,userId:'11111111-1111-4111-8111-111111111111',title:'Private',season:2026,schema_version:1,model:'original',snapshot});
  expect(takeDraft(storage,'22222222-2222-4222-8222-222222222222')).toBeNull();
  expect(values.size).toBe(0);
});
```

For successful restoration tests use the valid Task 1 snapshot; the mismatched-account test must clear even a malformed private draft without revealing it.

- [ ] Initialize the Supabase browser client with PKCE and detectSessionInUrl disabled, allowing one explicit callback exchange:

```js
const client=createClient(config.url,config.publishableKey,{
  auth:{flowType:'pkce',detectSessionInUrl:false,persistSession:true,autoRefreshToken:true}
});
await client.auth.signInWithOAuth({provider:'google',options:{redirectTo:`${location.origin}/auth/callback`}});
```

- [ ] Before that explicit redirect store the validated draft in sessionStorage; if storage fails, stop and explain recovery choices. On /auth/callback exchange code once with exchangeCodeForSession, handle denial and callback errors, remove code/error parameters with history.replaceState and restore only a permitted draft. Do not auto-save. If a request returns 401 show sign-in recovery and preserve the working draft until explicit account change. Never authorize based on getSession without backend verification.
- [ ] Add Google sign-in/out, private saved list, name entry, Save, Reopen, Rename and Delete buttons. Deletion requires the user pressing the corresponding delete action. Featured list uses its own labels; owner controls derive from /api/me. Feature action copies only a selected owned save. Guard pending actions and preserve working data on failures. User-provided names/titles use textContent.
- [ ] Extract the existing runSim display/statistics block into a shared presentSnapshot routine without changing random calls or compute functions. Implement the adapter, including model note and historical-stat visibility. Reopening must restore bracket, summary, alerts and exports. On logout/different identity clear private display, drafts, saved list and owner controls; stale requests cannot repopulate them.
- [ ] Run the full baseline suite with fixed random input. Add tests for save failure, duplicate submissions, title escaping, malformed retrieved snapshots, reset preserving database saves and exact export after reopen. Browser-smoke all tabs and models in two independent sessions. Commit `feat(ps3): add Google account and saved-bracket controls`.

## Task 6: Gate production deployments on tests

**Files:** vercel.json, version assertion script, root .github/workflows/ps3-deploy.yml, README, `test/unit/deployment.test.js`.

**Interfaces:** `assert-version.mjs` fetches `${API_BASE_URL}/api/version` without authentication, verifies commit===GITHUB_SHA and exits nonzero on failure. Deploy workflow runs all main pushes so /api/version represents the latest repository commit, including unrelated assignment commits. Pull requests can filter relevant paths and never receive deployment credentials.

- [ ] Write configuration tests that require a callback rewrite, build output dist, correct root working directory, main-only deploy, successful-test dependency and cancel-in-progress=false. Run before files exist to observe failures.
- [ ] Add a callback-only Vercel rewrite to index.html; existing assets remain real file requests. Vercel Framework Preset=Vite, Root Directory=ps3, Build Command=npm run build, Output Directory=dist. Do not add a catch-all API rewrite that shadows Supabase endpoints.
- [ ] Create CI test job with checkout, Node 22 and pinned Deno setup, npm ci in ps3, local Supabase start on the runner's Docker, version generation, npm test, deno check, npm run test:integration and npm run build. Cleanup local services in an always step. CI tests do not use the production project. Pin action SHAs and CLI package versions when writing the executable workflow.
- [ ] Create production job needs:test, on push refs/heads/main only, in a protected GitHub production environment. Use concurrency group bracket-buddy-production with cancel-in-progress=false. Pull-request code never runs privileged deployment steps. Deploy commands, executed from ps3 after credentials are present:

```sh
npm ci
npx supabase link --project-ref "$SUPABASE_PROJECT_REF"
npx supabase db push
npm run version:write
npx supabase functions deploy bracket-api --project-ref "$SUPABASE_PROJECT_REF" --no-verify-jwt
npm run version:check
npx vercel pull --yes --environment=production --token "$VERCEL_TOKEN"
npx vercel build --prod --token "$VERCEL_TOKEN"
npx vercel deploy --prebuilt --prod --token "$VERCEL_TOKEN"
```

Set API_BASE_URL and GITHUB_SHA explicitly for assertion/generation. Public frontend settings come from Vercel's production environment; Supabase migration/CLI and Vercel tokens come from GitHub secrets. Set organization/project IDs as workflow variables. Release only after tests for the same SHA pass. Capture and verify the deployment URL without logging secrets. Do not bypass a failed migration or version assertion.
- [ ] Document disabling Vercel's competing production Git trigger and preserving additive backward compatibility. Run unit/build tests and review workflow conditions before commit. Commit `ci(ps3): deploy tested frontend and Supabase backend`.

## Task 7: Configure accounts, release and verify real users

**Files:** README, DEPLOY.md with real values only; executable source changes only if live checks uncover bugs. Credentials go in dashboards and protected GitHub secrets, never these files.

**Interfaces:** Production App origin, production API base, Supabase project ref and verified owner auth UUID are recorded as nonsecret identifiers. DEPLOY.md first lines are actual App URL, API URL and Protected: /api/brackets; do not commit invented example deployment URLs.

- [ ] Ask which Vercel/Supabase/Google Cloud projects James has already created. Reuse the intended projects; sign in through official CLI or UI with James handling credential input and required consents. Create a production Supabase project distinct from the disposable local stack. Confirm billable choices before incurring unrequested charges.
- [ ] James registers a Google Web OAuth application. Set hosted Supabase /auth/v1/callback as Google's redirect URI; allow localhost:5173/auth/callback and the verified Vercel origin/auth/callback in Supabase. Enable Google provider with client ID and secret entered directly by James. Configure intended audience/test users and only openid/email/profile scopes.
- [ ] Set the approved public frontend values on Vercel, ALLOWED_ORIGINS on Supabase, and deployment secrets in GitHub's production environment. Verify setting presence without printing values. James authorizes account integrations and any material new permissions. Check no secrets are tracked before the first push.
- [ ] Push the authorized tested work to main and inspect the real workflow; verify no independent Vercel trigger bypasses it. Read live version, unauthenticated /api/brackets=401, and HTTPS frontend. If infrastructure setup blocks release, finish all local work and report the exact missing setting/action; never claim a live success from a local test.
- [ ] James signs in with Google, then provisions that exact verified auth UUID in app_owners through the trusted Supabase dashboard. A second ordinary account must receive 403 on featured mutations while still saving its own brackets. Record the permissions table and setting names/destinations in DEPLOY.md.
- [ ] In two real sessions run all three models, matchup engine, grades, styles, upset alerts and export. Save a bracket, sign out/in, reopen and compare picks/model/stats/export. Save distinct brackets in the second account and confirm neither can access the other's UUID. Exercise pending-save errors and Google redirect draft recovery.
- [ ] Push a small visible frontend change, wait for the tests and deploy, then verify both live change and version SHA and reopen the earlier save. Retrieve host log lines for that request without revealing tokens or personal bracket data. Complete DEPLOY.md with observed results and commit `docs(ps3): record verified deployment and permissions`.
- [ ] After live checks pass, confirm James's public display name before creating the class showcase card. Follow the showcase repository instructions; use verified App URL and omit githubUrl for the private assignments repository. Open one PR, attach it to this Codex chat, and fix failures on that same PR. Never present the showcase as complete until checks pass.

## Required plan-review answers before building

| Question | Answer and responsible task |
|---|---|
| Will data survive a redeploy? | Yes: hosted Postgres, additive migrations, no production resets; Task 7 verifies an actual saved bracket after redeploy |
| Does production get its own database? | Yes: hosted production project; CI/local tests use disposable local Supabase; Task 3 and Task 7 |
| Where does each secret live? | Google secret in Supabase Auth; deploy tokens/DB password in GitHub production secrets; browser gets public config only; Task 7 |
| Does deploy wait for tests? | Yes: production job depends on the test job for the same commit; no competing Vercel trigger; Task 6 |
| Who registers Google? | James, in his Google Cloud account; Task 7 |
| What are redirect URLs? | Google returns to hosted Supabase /auth/v1/callback; Supabase allows localhost:5173/auth/callback and verified production frontend /auth/callback; Task 7 records real URLs |
| Where is Google's client secret? | Supabase's Google provider settings, entered directly by James; never Vite or Git |
| What Google access is requested? | openid, email and basic profile only; Task 7 checks the consent screen |

## Self-review and execution handoff

Coverage: engine preservation=Task 1/5; snapshot validation=Task 2; RLS/roles=Task 3/4; Google/drafts/account isolation=Task 5/7; restarts=Task 4; tests and deployment/version=Task 6; host setup/secrets/real persistence/DEPLOY/showcase=Task 7. No production credentials or live URLs are assumed available. This document has not run any implementation tests; it defines the work and checks.

Review the plan before implementation as PS3 requires. Execution choices are inline execution with checkpoints or subagent-driven execution with reviews. Inline execution is the default unless James selects delegation. Work task-by-task, observing failed feature tests before implementation and passing checks before each implementation commit.

Official references verified for planning: [Vite requirements](https://vite.dev/guide/), [Supabase local tooling](https://supabase.com/docs/guides/local-development), [Google auth configuration](https://supabase.com/docs/guides/auth/social-login/auth-google), [PKCE exchange](https://supabase.com/docs/reference/javascript/auth-exchangecodeforsession), [Vercel prebuilt deployments](https://vercel.com/kb/guide/how-can-i-use-github-actions-with-vercel).

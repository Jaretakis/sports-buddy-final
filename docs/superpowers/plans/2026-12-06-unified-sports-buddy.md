# Unified all-sports Sports Buddy implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement task-by-task. Steps use checkbox syntax for tracking.

**Goal:** One deployed Sports Buddy product with five sport tabs, integrated basketball saves, sport-specific quantitative assessments and grounded follow-up agent chat.

**Architecture:** Reuse the existing sport shell, protected odds transport, tested bracket editor and NFL shared quantitative engine. Introduce a pure sport-advisor adapter layer, an authenticated generalized analysis endpoint and a reusable advisor UI. Root packaging serves the shell; legacy links and login callbacks retain their intended destination.

**Tech Stack:** Existing Vite/classic browser JS, Supabase Edge Function, Node tests/JSDOM, Python historical research. No new framework.

**Spec:** docs/superpowers/specs/2026-12-06-unified-sports-buddy-design.md (approved all-sports revision 42ea543).

## Global constraints

- Work only in the existing linked final-project worktree on feature/nfl-recommender. Do not touch PS3.
- Keep five sport tabs and existing saved-pick storage. Never reset or migrate private records destructively.
- All keys remain backend-only. OpenAI key/model already configured; live agent passed after user added $10. Automatic recharge observed OFF. Budget paid tests sparingly.
- UI target: user-supplied Figma Home1:49, header1:1140, compact list1:666, right chat rail1:1247 in file HH5DRovPVaDuCfnQHhZV41. Use native CSS and Sports Buddy content; no casino deposits/shop.
- User reports only14% weeklycredits: keep focused tests, minimize delegation/review duplication and preserve a truthful checkpoint if needed.
- Every quantitative probability must come from a sport-appropriate model with explicit history/cutoff/version and settlement scope. No NFL constants copied into other sports. No fabricated missing data or news weights.
- Keep stake recommendations unavailable until held-out validation supports them. No guaranteed wins, unsupported prefilled slips or wagers.
- Commit each independently tested task with explicit paths; never stage the untracked node_modules symlink or environment files.

### Task 1: Unified root, account, sport navigation and basketball integration

**Files:** scripts/package-sports.mjs, vite.config.js, vercel.json, src/sports-host.js, src/google-login.js, sports-buddy/src/originals.js, sports-buddy/src/light-workspace.css; new focused navigation/auth helpers only if needed. Tests: test/sports-package.test.mjs, test/google-login-ui.test.mjs, test/unified-product.test.mjs and sports-buddy/test/originals.test.mjs.

**Interfaces:** Preserve packageSports({sourceRoot,outputRoot,hostScript}), SPORTS_BUDDY_HOST session/transport, existing basketball bracketApp and private API. Root and /sports/ expose one shell; route basketball internals to a same-origin internal page with no second product header. Account links restore validated same-origin sport/view destinations.

- [ ] Write and run failing tests: root output contains Sports Buddy sport tabs, /sports legacy links remain valid, login labels use Sports Buddy, return destinations reject external URLs, integrated basketball uses the real authenticated editor rather than static export. Example assertion: `assert.match(await readFile(output+'/index.html','utf8'), /Sports Buddy/); assert.match(shell, /data-sport="mlb"/);` Preserve generated/save/edit tests.
- [ ] Implement the minimum packaging/routing and shared account changes; hide duplicate embedded headers while retaining the full editor and save functions. Use absolute asset/base paths so root and old URLs both load. No external app windows.
- [ ] Run focused package/login/navigation/basketball tests, build once, self-review root/callback asset paths and private-save preservation, commit exact files and report RED/GREEN evidence.

### Task 2: Sport-specific quantitative adapter and honest historical evaluation

**Files:** new sports-buddy/src/sports-advisor-core.js, sports-buddy/data/advisor-models.json, sports-buddy/scripts/build-advisor-models.mjs; reuse existing scoring datasets, score-core.js and NFL modules. Test sports-buddy/test/sports-advisor-core.test.mjs and model-build tests. Data refresh helpers only under sports-buddy/scripts; public provenance recorded.

**Interfaces:** Global/CommonJS SportsAdvisorCore exposes `analyze({sport,row,quotes,models,now})`, `rank({sport,quotes,models,now,gameId})`, `buildModels(datasets,{generatedAt})` only if suitable for shared runtime; builder may instead export an ESM build function. Output shape matches NFL analysis where relevant: verdict/eligible/reasons/game/quote/pairedQuote/meta/metrics/simulation/evidence/limitations. Persist separate models per sport with source dates, team identities, sample counts and held-out metrics. Keep canonical NFL analysis unchanged and use it through its existing adapter.

- [ ] Write failing hand-calculated tests for de-vig, EV/tie handling, simulation, unsupported spread/prop markets, exact sport/event/kickoff/teams, stale/future data, missing teams, different scoring models, market-rule expiry and cross-sport leakage. Example: `assert.equal(analyze({...input,sport:'mlb',row:{...row,sport:'nhl'}}).verdict,'unavailable')`.
- [ ] Build honest non-NFL forecasts from existing verified historical datasets and available public basketball results. Use historical-only EWMA offense/defense plus sport-appropriate margin or Poisson outcome models; preserve distinct NHL regulation/overtime and MLB/CFB/basketball terminal outcomes. Never use market odds as a disguised independent model. Unknown overtime/pitching inputs are limitations. Resolve team names exactly through verified IDs/aliases; ambiguous names are unavailable.
- [ ] Fit and evaluate on chronologically separate training/validation/test periods. Report Brier/log loss/calibration counts and a historical baseline. Persist real results, not a fixed validation pass. Do not promote unvalidated staking confidence. If results-known timestamps are unavailable, use a documented conservative lag and retain that limitation. Test changing future outcomes cannot change earlier features.
- [ ] Fetch publicly accessible recent results where supported, preserving source URL/retrieval/cutoff and all existing immutable forecast histories; retain and flag last valid data on failure. Build model artifacts and test all five sport adapters, including NCAA existing tournament projection provenance and NFL pinned model comparison. Do not claim current coverage from October snapshots.
- [ ] Run focused quant/data tests and existing math regressions, self-review parameters/cutoffs/coverage, commit and report numerical evaluation results and limitations.

### Task 3: Authenticated all-sport agent, follow-up UI and readable bet handoff

**Files:** src/sports-host-client.js, src/sports-host.js, supabase/functions/bracket-api/user-handler.js, index.ts, new sports-analysis-service.js, scripts/package-nfl-analysis.mjs or a new generic packaging helper; sports-buddy/src/sports-advisor-ui.js, market-ui.js, app.js, recommender-ui.js, index.html and associated focused CSS. Tests test/sports-analysis-api.test.mjs, test/sports-host-client.test.mjs, sports-buddy/test/sports-advisor-ui.test.mjs and existing NFL host/agent tests.

**Interfaces:** Add authenticated `POST /api/sports/analysis` with `{sport,eventId,market,selection,line,bookKey,participant,expectedOdds,expectedUpdated,question}`; preserve `/api/nfl/analysis`. Server uses protected odds and packaged models. Host `requestSportsAnalysis(payload)` mirrors existing requestNFLAnalysis guards and returns `{analysis,agent}`. SPORTS_ADVISOR UI uses the same source-aware result shape for all sport tabs and exact-quote analysis.

- [ ] Write failing tests for missing auth, invalid sport, cross-sport quote binding, client probability rejection, server price guards, quota fallback and model evidence scoping. Reuse existing bounded agent with generalized sport language and strict verified-evidence IDs; never expose keys/private user data.
- [ ] Implement general service/router/packaging and shared client. Preserve existing NFL endpoint, full stateless tool-item replay, per-call durable budget, 30s deadline and token/request caps. Unsupported model inputs still return a useful sourced assessment with explicit unavailable verdict.
- [ ] Write UI RED tests for each sport's recommendations entry, rank sorting, no-edge/no-coverage states, game filter, live refresh, one-click analysis, question submit/suggested prompts, duplicate-send prevention, escaping, transcript clear on quote/sport/account changes and stale asynchronous response rejection.
- [ ] Implement advisor sidebar/panel across all tabs with game and market selection. Reuse existing game/sim/save workflows. Persist no conversation or key in browser storage. Show Model quality with actual evaluated metrics; remove misleading connect-key prompts in hosted mode. Agent questions are limited to 600 characters and independently grounded in current selection.
- [ ] Add Copy slip using plain text game/market/side/line/odds/book/timestamps; only use validated provider links and preserve destination-kind labels. Test clipboard fallback and unsupported link states. Never promise automated bookmaker import.
- [ ] Run focused API/client/UI tests, regress NFL/new quant and save paths, package/type-check backend, self-review concurrency/focus/security, commit exact files.

### Task 4: Final regression, review and verified release

**Files:** README.md, DEPLOY.md, docs/nfl-recommender-handoff.md and new docs/unified-sports-buddy-verification.md; targeted fixes with covering tests.

- [ ] Run root and sports suites, source/data checks, model evaluation, Python research regressions where changed, production build and packaged Deno check. Record exact outcomes and model coverage per sport. No redundant repeat without changes/failures.
- [ ] Review the completed changes independently. Fix important issues with covering tests and scoped re-review; retain a durable progress ledger. No unsupported claims of full course credit or profitable bets.
- [ ] Browser check root and /sports aliases; all five tabs; desktop/390px symmetry and keyboard focus; Google callback; basketball generate-save-reopen-edit; one explicit odds refresh and a budgeted agent exchange per sport where an upcoming market exists. Off-season/unsupported data must show the real reason.
- [ ] Commit all reviewed code/docs, scan public contents for secrets and push only feature/nfl-recommender to Jaretakis/sports-buddy-final. Deploy matching artifacts to the already-approved separate Sports Buddy Final services, verify backend version and main URL. Leave PS3 unchanged.
- [ ] Update handoff with actual public URL, commits, tests, model limitations and follow-up work. Inspect course final-project readiness separately using its workflow; leave ROUNDS student's writing/base decisions untouched.

# NFL Recommender Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Make NFL recommendations and automatic model analysis the principal Sports Buddy journey with a direct sidebar and optional protected conversational agent.

**Architecture:** A universal pure JavaScript quant module drives qualification and deterministic verdicts in browser and backend. Python prepares chronological research features and evaluates a candidate without replacing the pinned model. The authenticated backend resolves authoritative forecast/quote data and optionally explains it via a bounded Responses tool loop. The browser presents the same evidence without requiring manual probability inputs.

**Tech Stack:** Existing vanilla JavaScript, Node test runner/JSDOM, Vite, Supabase/Deno, Python pandas/numpy/scipy.

**Spec:** docs/superpowers/specs/2026-12-06-nfl-recommender-design.md

## Global Constraints

- NFL only. Do not change PS3, publish, push, deploy, place bets, or modify any account.
- Existing legacy NFLPicks v1, model recipes, historical forecast records and browser storage keys remain unchanged.
- Recommendation threshold is unconditional EV strictly greater than .02; quarter-Kelly is .25 Kelly capped at .05.
- Quotes require fresh provider times within 15 minutes, exact event/team/kickoff pairing and verified tie settlement; forecast/result cutoffs within eight days.
- No made-up probabilities, calibrated confidence, news adjustments, advanced statistics, CLV or citations.
- Seeded 20,000-trial simulation describes the model, not its accuracy.
- A missing OpenAI key is expected: user chose build first and connect later. Deterministic analysis works; live conversational status is unconfigured.
- Spec and this plan must precede implementation commits. Use feature branch in isolated checkout. Scope stageable files explicitly.
- Full feature behavior remains reviewable locally before release. No code in the deployed site changes during this plan.

## Task 1: Quantitative research and recommendation core

**Files:** Create sports-buddy/src/nfl-recommender.js, sports-buddy/test/nfl-recommender.test.mjs; create sports-buddy/apps/nfl/model/quant_research.py and test_quant_research.py; extend sports-buddy/requirements-model.txt; create sports-buddy/docs/nfl-quant-research.md.

**Interfaces:** Universal script sets globalThis.NFLRecommender and exports through CommonJS when available. Exposes metrics({win,loss,tie,odds,validated=false}), simulate({win,loss,tie,odds,seed=1,trials=20000}), analyzeSelection({row,quotes,games,meta,now,teamName,news=[]}), rankSelections({quotes,games,meta,now,teamName,news=[],gameId=null}). analyzeSelection returns {verdict,eligible,reasons,metrics,simulation,game,quote,meta,evidence,limitations}; rankSelections returns {picks,excluded,rulesVersion}. Picks are analysis objects. Use verdict strings potential-value, no-edge, unavailable. `eligible` requires every qualification gate and strict EV threshold; never infer validation from calibrated:true alone. metrics contains probability (conditional on decisive result), unconditionalProbability, tie, decimalOdds, breakEven, expectedReturn (unconditional), conditionalExpectedReturn, edge (vs break-even), theoreticalStake, recommendedStake (null without validated evidence). Analysis may additionally include noVig and marketEdge if a coherent price pair exists. `row` identity selects the exact side; no opposite substitution. Team resolver maps canonical NFL codes to full names.

- [ ] Write tests with literal hand-checked expectations before implementation:
```js
assert.ok(Math.abs(core.metrics({win:.60,loss:.38,tie:.02,odds:100}).expectedReturn-.22)<1e-10);
assert.ok(Math.abs(core.metrics({win:.55,loss:.45,tie:0,odds:100}).theoreticalStake-.025)<1e-10);
assert.equal(core.metrics({win:.60,loss:.40,tie:0,odds:100}).recommendedStake,null);
assert.equal(core.analyzeSelection(fixtureWithStartedGame).verdict,'unavailable');
```
Other cases: EV exactly .02 and below; worse favorite price; no-vig complete pair; 20,000-trial seeded convergence; future/NaN dates, unknown settlement, three outcomes, unknown teams, ambiguous event identity, conflicting latest prices, scores/in-play, unsupported markets, stale metadata, exact kickoff mismatch, known expired news. Pin a fixed clock and genuine complete fixture schemas; do not change production data to pass tests.
- [ ] Run `node --test sports-buddy/test/nfl-recommender.test.mjs`; observe failures caused by absent behavior. Record red evidence in task report.
- [ ] Implement validation and math without loosening legacy NFLPicks. Reuse existing logic only where clean import/composition supports the changed EV profile. Apply settlement only when supplied with provenance, not bookmaker-name inference. Rank best eligible quotes per game/side with stable tie breaks and max five. Show exclusions rather than inventing picks. Simulations use a deterministic PRNG, report mean return and standard error.
- [ ] Write Python leakage tests before features. Supply a DataFrame of finished and future games with kickoff and known-result timestamp. Changing a target/future result must not alter that target's lagged EWMA/Elo/Pythagorean features. EWMA alpha=.30, Elo K=20 and initial 1500; home-field coefficient learned on training data. Batch simultaneous kickoff games before updating ratings; exclude results not known at forecast time. Fit Pythagorean exponent on training rows only with bounded optimization, persist the chosen exponent. Logistic candidate uses past-only standardization, chronological training/calibration/test splits and reports Brier/log loss/calibration counts. No promotion of candidate to active model. Empty/insufficient cohorts return an explicit status.
- [ ] Add a runnable research CLI accepting repository game logs; import column mappings explicitly and document result-time limitations. Pin compatible pandas/scipy with existing numpy. Run Python tests in a temporary external virtualenv. Document a reproducible research command and assumptions. Do not overwrite active winner artifacts.
- [ ] Run focused tests, related legacy NFL picks tests and self-review. Commit only Task 1 files. Write report with red/green commands/output, APIs, limitations and commit hash.

## Task 2: Authoritative automatic analysis and bounded agent backend

**Files:** Create supabase/functions/bracket-api/nfl-analysis-service.js, nfl-agent.js, nfl-analysis-repository.js; modify user-handler.js and index.ts; new quota migration under supabase/migrations/; new test/nfl-analysis-api.test.mjs and test/nfl-agent.test.mjs; package step for shared quant source/data if required.

**Interfaces:** `createNFLAnalysisService({loadForecasts,loadQuotes,loadNews,explain,reserveBudget,clock})` exposes analyze(userId,{eventId,selection,market,line,question}). Server loads own artifacts/odds; client quantitative fields rejected. Forecast provider reads packaged versioned public JSON artifact; odds loader uses existing oddsService.query(userId,new URLSearchParams({sport:'nfl'})) and existing cache/quota. Compose the universal quant engine through explicit import wrapper if needed, sharing source rather than duplicating equations. GET recommendations may remain browser computed but server recomputes selected analysis. Authenticated POST /api/nfl/analysis resolves selection from these inputs and returns {analysis,agent:{status,text,evidenceIds}}. Deterministic unavailable outputs remain available without paid agent calls.

- [ ] Write failing handler/service tests first: anonymous 401, bad body 400, exact-selection binding, forged browser probability rejected, unsupported market yields unavailable without external inference, identity mismatch, missing service 503, existing bracket/odds routes unaffected.
```js
const request=new Request('https://test/api/nfl/analysis',{method:'POST',headers:{authorization:'Bearer valid','content-type':'application/json'},body:JSON.stringify({eventId:'event-1',selection:'Detroit Lions',market:'h2h',line:null,question:''})});
assert.equal((await handler(request)).status,200);
```
- [ ] Implement server-authoritative forecast/odds resolution with bounded payload sizes, consistent errors and current-clock revalidation. No private bracket/account content sent to external model.
- [ ] Write failing tool-loop tests for forced get_selection_analysis, subsequent get_game_evidence, unknown/malformed/cross-game tools, invalid outputs/citations, injected instructions in sources, timeout, missing key, provider failures and max rounds. A fake provider replaces only the network; test the real loop and real validation.
- [ ] Implement OpenAI Responses fetch with strict schemas, store:false, 1200 output token cap, max three rounds and total 30s timeout. Send only public selected game context and bounded question. Agent cannot supply trusted numeric fields/verdict. Limit output to structured explanatory factor/evidence references, validate against provided facts/citations, and display quantitative figures independently from prose. Fall back explicitly to deterministic explanation on any rejection.
- [ ] Add atomic database quota reservation: per-user maximum 10 agent calls/hour, shared 100/day, not inferred from ephemeral process state; a denied reservation blocks paid calls. Migration is local only and has RLS, no public direct table writes, service-role-only RPC. Fake/in-memory reservation only in tests. Missing production quota repository prevents paid inference.
- [ ] Wire service in index.ts only for new final deployment. OPENAI_API_KEY optional, OPENAI_MODEL configured separately; no hardcoded key. Do not deploy or set secrets. Run backend-focused and existing auth/bracket tests. Commit Task 2 files and report red/green evidence.

## Task 3: Sidebar, ranked board and zero-input analysis panel

**Files:** Create sports-buddy/src/recommender-ui.js and recommender.css; modify sports-buddy/index.html, src/originals.js, src/app.js and src/market-ui.js surgically; modify root src/sports-host-client.js and src/sports-host.js; update tests/helpers.mjs to load production scripts in production order; new sports-buddy/test/recommender-ui.test.mjs; root host transport tests.

**Interfaces:** window.NFLRecommendations exposes open({gameId?}), analyze(row,trigger), close(), navigate(view), state for internal integration only. Load quant script before its first consumers. Use existing getBetting('nfl') rows for current quotes, fetch winner-data/history and news with bounded shared promise; do not request paid odds on navigation. `host.requestNFLAnalysis(payload)` sends only identity/question, Google bearer token remains transport-only. Market Board Analyze calls NFLRecommendations.analyze for NFL; other sports retain existing behavior. Expose load/refresh action using existing refreshBetting('api-games'), retaining previous data on failures.

- [ ] Add failing DOM interaction tests proving NFL default Recommendations view; accessible game selector; direct Market Board route; exact clicked quote appears in analysis panel with no win-probability form; unsupported spread does not substitute a moneyline; loading/error/zero eligible states remain visible; old sport navigation/storage/brackets unaffected.
- [ ] Implement left navigation and right analysis panel consistent with approved light Figma concept, retaining existing per-sport colors. For NFL the top secondary tabs/Tools dropdown are replaced by direct sidebar links; advanced tools still reachable. Do not alter internal bracket geometry. At <=760px use a menu drawer and full-width analysis panel. Set aria-current, Escape, close/back and focus return. Do not put fake odds or placeholder recommendations into production.
- [ ] Implement route parser for #nfl?view=recommendations, #nfl?view=markets and other supported views, compatible with old #nfl. Browser history navigation must restore views without paid calls; switching sports closes NFL panel. Existing hash link handlers must recognize query syntax safely.
- [ ] Render top-five ranked recommendation cards, optional game filter, explicit unavailable/excluded reasons, timestamps and model limitations. Uncalibrated recommended stake is unavailable; theoretical sizing may be shown distinctly. Every Analyze computes deterministic current result immediately, then requests optional server agent explanation when hosted/authenticated. On missing key/network/agent error keep result and show status; no manual confidence/bankroll inputs.
- [ ] Test bounded POST host transport, missing login, origin config and proper error handling. Build with Vite and verify newly packaged scripts/data actually load.
- [ ] Run existing browser suites and fix regressions behaviorally, not by deleting assertions. Commit Task 3 implementation and tests with red/green report.

## Task 4: Fresh data, regression verification and local review

**Files:** Existing NFL data/report artifacts generated by sports-buddy/scripts/refresh-nfl.py; README.md, DEPLOY.md; docs/nfl-recommender-verification.md.

- [ ] Integration regression for genuine reviewed news: write failing tests with a context-only schemaVersion1 digest containing a null publication date and a truthful past retrievedAt, a future retrieval, an expired insight, a non-context-only/score-adjusting record, and a different-week/season matchup. Preserve the null publication and retrieval field; use retrieval as the known-by time, never manufacture publication. Add `NFLRecommender.reviewedNews(digest,now)` to validate the whole reviewed digest and return an empty array on invalid/future review. Attach the verified digest season/week to returned records and require that scope to match the analyzed game, so a current injury report is not implied to apply to a later week. Use this helper in the browser artifact loader and production backend artifact entry; keep direct quantitative inputs unchanged. Add an actual current Houston–Pittsburgh digest regression so mixed article/statistical sources remain available. Core relevantNews must retain retrievedAt and enforce source known-by/expiry boundaries. Run the new focused tests RED, implement minimal changes, run GREEN and package-source parity tests. Source files: sports-buddy/src/nfl-recommender.js, sports-buddy/src/recommender-ui.js, supabase/functions/bracket-api/index.ts; tests in existing quant/UI/backend packages. Model probabilities must remain byte-for-byte numerically unchanged by news.
- [ ] Run baseline and newly added suites once per meaningful implementation. Refresh public nflverse schedule/results with existing script using provenance metadata. Preserve old winner-history and forecast-history entries byte-for-byte by identity. If upstream unavailable, retain old artifacts and show their age; never mark stale data current.
- [ ] Execute full `npm test`, `npm --prefix sports-buddy test`, `npm --prefix sports-buddy run check`, production `npm run build`, and Python quant and relevant existing model tests in temporary environment. Record exact test totals and any genuine limitations.
- [ ] Start local Vite on an available port (5185 preferred) with final-project public config only if already available safely. Inspect NFL default, no-edge/unsupported analysis, game selector, all market navigation, mobile 390px, desktop layout, root basketball and agent missing-key behavior. No fabricated demo recommendation on live data. Use fixture-backed DOM tests for positive-edge cases when current settlement/validation cannot support real recommendations.
- [ ] Obtain independent whole-branch review, fix important findings with covering tests, verify changed areas again. Update docs describing exact functioning paths and key/migration setup still required before release. Commit verified work and leave feature branch local; user reviews before any push/deploy.

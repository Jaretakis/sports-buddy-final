# NFL Guided Picks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Replace the NFL tab overload with four destinations and automatically qualified, explained moneyline opportunities.

**Architecture:** Keep the reviewed winner model, existing odds service and browser storage. A pure qualification module produces immutable ranked opportunities and reason codes; the existing desk renders them. The host and embedded workspace use the same four labels and expose existing tools secondarily.

**Tech Stack:** Plain browser JavaScript, Node test runner, jsdom, existing NFL Python model checks.

**Spec:** `docs/superpowers/specs/2026-11-17-nfl-guided-picks-design.md`

## Global Constraints

- NFL only; preserve all other sports, authentication, saved formats, model versions, and old tools.
- No confidence input required; distinguish conditional win probability, value, and evidence quality.
- Eight-day maximum result/forecast age, 15-minute provider odds age, minimum conditional expected return 0.03, maximum five picks.
- Exact event matching and verified two-way tie-push settlement are mandatory. Missing evidence fails closed.
- No AI provider is configured by this task; show explanation-unavailable honestly. Do not buy API access, deploy, merge, or push.
- Never change unrelated PS5 files. Work from published main in the isolated workspace.

### Task 1: Pure qualification, analysis contracts and frozen recommendation snapshots

**Files:** Create `src/nfl-picks.js` and `test/nfl-picks.test.mjs`.

**Interfaces:** Browser global `NFLPicks`; export via global in the same IIFE style as `NFLDesk`. `rank({games,meta,quotes,now,teamName}) -> {picks,excluded,rulesVersion}`. Each game has winner-data identity/probabilities; meta uses the existing winner-data schema. `teamName(code)` supplies canonical NFL names. Pick fields include `gameId,side,selection,probability,breakEven,edge,expectedReturn,quote,meta,rulesVersion,expiresAt`. `snapshot(pick,now)` deep-copies the qualifying result after rechecking freshness. `validateExplanation(value,{gameId,now,allowedSources})` returns a valid, bounded sourced explanation or null.

- [x] Write tests first using this hand calculation: homeWin .594, awayWin .396, tie .01, home +110, away -120 gives conditional home probability .6, break-even 1/2.1, expectedReturn .26. Set meta cutoff/generated date within eight days and kickoff in future; pair quotes from one book with provider timestamps and explicit `tieSettlement:'push'`.
  ```js
  const result=api.rank({games:[game],meta,quotes,now,teamName});
  assert.equal(result.picks[0].probability,.6);
  assert.ok(Math.abs(result.picks[0].expectedReturn-.26)<1e-10);
  ```
- [x] Run `node --test test/nfl-picks.test.mjs`; verify missing API assertions fail.
- [x] Implement pure validation and math: `p=sideWin/(homeWin+awayWin)`, `decimal=odds>0?1+odds/100:1+100/abs(odds)`, `expectedReturn=p*decimal-1`. Reject invalid calendar/timing, completed/in-play/scored games, unknown settlement, malformed identity, participants/lines, unknown books, ambiguous events, future/providerless quotes. Deduplicate by normalized book/event/side, retain latest timestamp, reject conflicting simultaneous prices; complete pairs must remain coherent. Pick best book per game/side, stable ordering, cap five. Never mutate inputs.
- [x] Cover stale cutoff/generated/quote boundaries, exact cutoff threshold, 3% boundary, mismatched identities and kickoff, duplicate prices, conflicts, three-way markets, ties, missing fields, ranking, cap, and time advancing. Snapshot must refuse expired picks and deep-copy nested data. Validate explanations against source allowlist, dates, counterarguments, game identity and expiry; reject HTML/unsafe URLs and unknown citations.
- [x] Run the targeted tests and commit only these two files after green.

### Task 2: NFL desk, tracking and four-tab navigation

**Files:** Modify `src/nfl-desk.js`, `src/nfl-desk.css`, `src/originals.js`, `index.html`, `apps/nfl/src/app.js`, `apps/nfl/index.html`; create `test/nfl-guided-ui.test.mjs`; extend relevant existing tests only where changed navigation requires it.

**Consumes:** `NFLPicks.rank`, `snapshot`, `validateExplanation` from Task 1. Existing `NFLDesk.mount`, `marketComparison`, tracking store and host odds interface.
**Produces:** `NFLDesk.mount(...).setView(view)` for `week|picks|saved|performance`, preserving `setFilter` and old `requestOriginalView` tool routes. Host primary navigation has This Week, Top Picks, My Picks, Performance. Secondary Tools menu activates existing embedded views. Standalone NFL entry exposes equivalent destinations, using its relative paths rather than host-only routes.

- [x] Write jsdom integration tests before editing implementation: assert four primary labels, switching Top Picks renders an empty reason without odds requests, My Picks preserves saved key, Performance renders metrics, existing tool routes still work, and basketball navigation stays unchanged.
  ```js
  assert.deepEqual(primaryLabels,['This Week','Top Picks','My Picks','Performance']);
  topPicksButton.click();
  assert.match(panel.textContent,/No qualifying picks/);
  assert.equal(oddsRequests,0);
  ```
- [x] Run `node --test test/nfl-guided-ui.test.mjs` and confirm the missing navigation/Top Picks causes failures.
- [x] Load `nfl-picks.js` before the desk. Extract/reuse desk render fragments for freshness, odds action, performance and tracking. Add all-upcoming-this-week date filter without changing existing today/next grouping contract. Show up to five qualified opportunities, each with precise probability/value/timestamps and numerical supporting factors plus limitations. Show agent connection unavailable when there is no configured explanation; never invent a confidence percentage or news claim.
- [x] Reuse protected odds requests; no paid fetch on render or tab switch. Preserve provider metadata. Do not stamp tie-push semantics on unknown markets; no live picks qualify until an explicitly verified settlement mapping exists. Show that reason plainly. Re-render eligibility on visibility return and a lightweight clock interval while mounted; clean up timers on disposal. Recheck when tracking or navigating to bookmaker.
- [x] Add optional recommendation provenance to the existing tracked-record shape without changing key/version or invalidating old records. Reuse immutable forecast tracking and display tie/push/pending distinctions. Store exact selected-side quote, rule version and source provenance; refuse stale recommendation tracking. Existing ordinary forecast tracking remains available separately.
- [x] Restructure host and standalone NFL navigation to four destinations. Put old tools in a labeled select/menu, build/edit and saved sets under My Picks, calibration/history under Performance. Keep keyboard focus stable, announce errors, wrap on mobile and prevent horizontal overflow. Preserve old bridge selectors and deep links through aliases.
- [x] Cover valid and unavailable explanation rendering, source-text escaping, ranking with fixture odds, expired quotes disappearing, stale tracking rejection, tool navigation, storage immutability and no changes to other sports. Run all Sports Buddy tests and checks; commit after green.

### Task 3: Release-readiness verification and local preview

**Files:** Update `README.md` and `docs/validation.md` with qualification/limitations and actual validation outcomes.

**Consumes:** Tasks 1–2 behavior and test suites. **Produces:** A working local preview and factual verification record; no deployment.

- [x] Add regression assertions where verification reveals behavior gaps, see them fail, then make surgical fixes and rerun affected tests.
- [x] Run `npm test`, `npm run check`, `npm run build` in final-project. Use an available Python environment with `requirements-model.txt` installed and run `python -m unittest discover -s apps/nfl/model -p 'test_*.py'`. Run PS3 JS/integration/build checks if packaging or host paths changed.
- [x] Serve the built app locally on an available port. Use browser automation to check all four NFL destinations, secondary tools, phone-sized layout, team logos and a second sport. Capture a screenshot of the new NFL UI. Do not fetch paid odds solely to populate screenshots; fixture-only demonstrations must be labeled and never packaged.
- [x] Document model probability versus value versus evidence quality, honest empty states, manual paid-price refresh, current stale-data restrictions, absent AI connection, and unchanged browser-only saves. Record exact suite outcomes. Commit the review-ready feature locally without deploying.

## Plan review

Task 1's pick contract supplies Task 2; Task 2 does not retune the model or invent settlement evidence. Task 3 verifies integrated behavior rather than changing recommendation math. The approved spec explicitly permits no AI connection state: this release can calculate and explain numerical factors automatically, while an actual sourced language-model agent remains unavailable until a separate authorized provider integration exists. Verified settlement metadata is not present in current provider rows, so the default live shortlist must explain that limitation rather than manufacture candidates.

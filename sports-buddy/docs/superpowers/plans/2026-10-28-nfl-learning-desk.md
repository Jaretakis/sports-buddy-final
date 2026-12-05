# NFL Learning Desk Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Add a simple NFL game desk backed by measured winner probabilities, frozen tracking, repeatable training and team logos.

**Architecture:** Preserve the existing score model and saved records. Generate a separate winner JSON artifact with NumPy; consume it in a classic-script desk module and preserve future forecasts separately. Reuse the existing authenticated odds transport and shared team catalog.

**Tech Stack:** Python 3.12 / NumPy 2.3.5; existing JavaScript, Node test runner, jsdom; GitHub Actions; existing static Vite packaging.

**Spec:** `docs/superpowers/specs/2026-10-28-nfl-learning-desk-design.md` (approved by James in chat).

## Global Constraints

- Work in the existing assignments checkout, as previously requested; do not pull, merge or touch credentials.
- Preserve existing ridge/baseline model IDs, score means, pick schemas and storage keys.
- NFL game winners only; other-sport numerical models stay intact.
- Model and calibration use completed games strictly before prediction dates; same-date batches cannot leak scores.
- Missing or stale input is visible; no unverified claim of a profitable edge.
- Explicit odds load only, existing server credentials and quota unchanged.
- Render only allowlisted HTTPS logos; keep adjacent names and fallbacks.
- Write failing behavioral tests before production implementation; independently review each task.
- No push or production release in this implementation step; local commits and preview are reviewable outputs.

---

### Task 1: Versioned winner training and refresh

**Files:** Create `apps/nfl/model/winner.py`, `apps/nfl/model/test_winner.py`, `apps/nfl/data/winner-data.json`, `apps/nfl/data/winner-history.json`, `apps/nfl/model/winner-report.md`; modify `scripts/refresh-nfl.py`; create `.github/workflows/nfl-learning-refresh.yml` at repository root and necessary refresh tests.

**Interfaces:**

- Consume public NFL CSV, verified source provenance, existing `build.py` lagged features and ridge scoring helpers. Do not modify `build.py`'s existing output contract.
- `build_winners(source, provenance, output, history, report, now)` writes coherent staged JSON/report output.
- `winner-data.json` is `{schemaVersion:1, meta, evaluation, games}`. `meta` includes `generatedAt`, `dataThrough`, `sourceFetchedAt`, `sourceSha256`, `version`, `selectedModel`, `calibrated`, `trainingThrough`, `calibrationThrough`.
- Each game has `{id,season,week,home,away,kickoff,homeScore,awayScore,projectedHomeScore,projectedAwayScore,homeWin,awayWin,tie,inputs}`. Score fields are actuals/null; projected fields retain ridge means; probabilities sum to one. `inputs` contains at least `homeGames`, `awayGames`, `homeOffense`, `awayOffense`, `homeDefense`, `awayDefense`, `neutralSite`.
- `evaluation` includes `period`, `qualification`, `selectedModel`, and `candidates:[{id,label,games,brier,logLoss,accuracy,calibrationBins}]` on an identical decisive-game set. Empty metrics are null.
- `winner-history.json` is `{schemaVersion:1,forecasts:[]}`. A record carries the forecast game fields plus `forecastId`, `knownAt`, `modelVersion`, `dataThrough`; append future games only and preserve prior entries. Generation time does not establish a pregame forecast for an already started game.

- [x] Write tests that fail for missing winner training: probability sum/range, isolated calibration, future/same-day leakage, strict ordered partitions, null empty metrics, rejection if either Brier/log loss worsens, immutable history and transactional failure retention.

```python
def test_losing_candidate_cannot_replace_incumbent(self):
    old = dict(games=544, brier=.22, logLoss=.62)
    new = dict(games=544, brier=.21, logLoss=.63)
    self.assertFalse(winner.should_promote(old, new))
```

- [x] Run `python3 -m unittest discover -s apps/nfl/model -p 'test_winner.py'`; observe intended failures before implementation.
- [x] Implement standardized regularized logistic fitting, sigmoid calibration, existing-ridge incumbent, strict chronological evaluation, and selection. Use fixed recipe/settings and chronological fit/calibration windows before selection through 2023; disclose 2024–25 as previously seen retrospective comparisons. 2026 never selects recipe or tunes parameters. Refit selected recipe with a separate recent calibration window and record all cutoffs.

```python
def should_promote(incumbent, candidate):
    return (candidate['games'] >= 100
            and candidate['games'] == incumbent['games']
            and candidate['brier'] < incumbent['brier']
            and candidate['logLoss'] < incumbent['logLoss'])
```

- [x] Stage all source, app-data, history, model and report outputs in the refresh command before replacing live files. Use a failing fixture to verify the old files survive an unsuccessful train/validation.
- [x] Add weekly/manual workflow running Python tests, app tests/check/build and producing an update PR, without deploying or spending paid odds credits. Restrict update staging to generated NFL source/artifacts and reports.
- [x] Build the checked-in winner artifact from the current verified CSV, run all Python tests, record actual metrics and review the diff. Commit owned files only.

### Task 2: Today/Next NFL desk and immutable tracking

**Files:** Create `src/nfl-desk.js`, `src/nfl-desk.css`, `test/nfl-desk.test.mjs`; modify `index.html`, `src/originals.js`, `src/app.js` only where navigation needs integration; update test harnesses as necessary.

**Interfaces:**

- Expose `window.NFLDesk` with `mount(container, options)`, `open()`, and pure `groupGames(games,now)`, `marketComparison(game,rows,now)`, `track(game,meta,quote,storage,now)`, `grade(records,actuals)` for meaningful boundary tests.
- Consume Task 1 artifact contract and existing `window.SPORTS_BUDDY_DATA.teamCatalog`.
- Fetch the same-origin `apps/nfl/data/winner-data.json` and `winner-history.json`; validate the schema and probability/timestamp metadata before rendering, retain visible failure state.
- New tracking key: `sports-buddy-nfl-winner-tracking-v1`; never change existing save keys.
- Hosted odds come from `window.SPORTS_BUDDY_HOST.requestOdds({sport:'nfl'})`; local optional key lives in memory only. Use existing OddsCore adapter; match exact kickoff and both catalog identities. Use paired two-way markets and conditional winner probability. Stale threshold 15 minutes; ties disclosed separately; no numerical comparison for missing/invalid/stale/in-play data.

- [x] Add RED tests for Today/Next grouping, offseason/no games, no future final leakage, exact odds identity and stale behavior, p=.6 at -110 => break-even 11/21 and difference .076190476..., tracking reload/frozen values/post-kickoff/corrupt storage, grading identity, missing artifact and signed-out odds states.

```js
assert.equal(groupGames([future, final], now).next.length, 1);
assert.throws(() => track(started, meta, null, storage, now), /started/i);
assert.equal(marketComparison(game, staleRows, now).available, false);
```

- [x] Run `node --test test/nfl-desk.test.mjs` and observe RED before adding implementation.
- [x] Implement small, pure identity/math/storage helpers first. Validate externally loaded probabilities and timestamps, deep copy saved snapshots, and treat corrupt existing tracking as an error without overwriting it.
- [x] Add responsive cards, Today/Next controls, explicit Load current odds, source age, model performance, tracked history and explanation details. Render literal text/escaped values, retain previous quotes on network failure. No automated bets or bankroll advice.
- [x] Make Today’s Games the initial NFL subview without hiding/breaking other sport navigation or existing iframe views. Existing parent auth account bar remains untouched.
- [x] Run full JavaScript tests plus both builds; review and commit owned files.

### Task 3: Shared logos and final integration

**Files:** Create `src/team-logos.js`, optional `data/team-logos.js` mapping, `test/team-logos.test.mjs`; surgically modify `src/app.js`, `src/market-ui.js`, `src/sport-themes.js` and `src/nfl-desk.js` as needed; update `index.html` and test harness script order. Update README and validation/development records.

**Interfaces:** `window.TeamLogos.markup(sport, team)` returns safely escaped decorative fixed-size logo plus fallback; `resolve(sport,team)` uses exact sport/ID or normalized team-code aliases within the requested sport. Known image host only (`a.espncdn.com` / `a1.espncdn.com`), otherwise initials. DOM error handler reveals fallback once without retry loops. Source identity/URL is documented.

- [x] Write RED tests for cross-sport duplicate abbreviations, known logos, unknown/custom teams, unsafe URL rejection, broken-image initials, adjacent readable names and unchanged prediction values/storage.

```js
assert.equal(logos.resolve('mlb', {id:'custom', name:'Custom Club'}), null);
img.dispatchEvent(new window.Event('error'));
assert.equal(fallback.hidden, false);
```

- [x] Run targeted tests and observe RED.
- [x] Prefer logos already present in bundled public source snapshots. For catalog-only teams, obtain a validated official directory mapping; record source retrieval metadata and do not guess names across sports. Integrate with search cards, game cards, NFL desk, NFL matchup rows and the existing basketball presentation adapter. Preserve imported basketball bytes.
- [x] Verify desktop and narrow mobile in the browser, including broken logos, current/empty slate, explicit live-odds auth state, tracking reload and links back to existing NFL tools. Save screenshot evidence.
- [x] Run `npm run check`, `npm test`, Python model tests, both builds, and root PS3 regression tests. Document actual results, not assumed accuracy improvements.
- [x] Request independent whole-change review, fix consequential findings with RED/GREEN tests, and commit the reviewed work locally. Report preview URL, candidate selection result, test counts, and that production has not changed.

## Completion record — October 28, 2026

All three tasks and the whole-change review are complete. Final corrections cover future-season refits, prospective monitoring, Eastern/UTC night-game boundaries and return navigation. The local preview remains at http://127.0.0.1:5190/#nfl. Work remains local on the existing main checkout; no push/deployment or remote workflow run was performed.

Validation:128 final-project JavaScript tests;44 Python model tests;101 PS3 tests;2 database integration tests. Both builds and project checks passed. The two packaging checks are included in the101 PS3 count and were repeated after the last routing change.

Execution decisions and costs:

- Ruling: reuse the current assignments checkout/main — prior explicit existing-folder authorization persists — local commits only; no push or release in this step.
- Ruling: the pinned course names unavailable gpt-5.6-luna; use current gpt-6-luna with high reasoning for implementation and Terra for review — preserves inexpensive model preference; wrong allocation costs time/review effort.
- Ruling: active winner recipe is code-pinned and selection is a report/recommendation — an ordinary result refresh cannot change recipe identity — new candidate deployment requires reviewed code/config change; this may defer a better candidate until review.
- Ruling: without final-status evidence, reject scored rows on source/generation Eastern calendar date or within8h of kickoff — prevents live scores entering fitting — an early refresh can fail and retain previous valid data.
- Ruling: freeze recipe settings and promotion identity, refit eligible prior-season winner coefficients as seasons advance while preserving original scoremeans — satisfies refresh intent — if wrong, future winner forecasts need a reviewed recipe revision.
- Ruling: monitor at100 decisive timestamp-verified active-version forecasts; warn at historical-reference Brier+0.02 or logloss+0.05, descriptive different-cohort warning only, no retuning — fixed transparent guard rather than tuned2026 thresholds — may warn early or miss smaller drift.
- Ruling: correct load-bearing source-date and return-navigation defects with narrow TDD follow-ups and scoped confirmation rather than hand off known broken refresh/navigation — the fixes follow existing date/routing contracts and are deterministic/reversible — costs additional targeted review cycles beyond the normal single-wave cap.

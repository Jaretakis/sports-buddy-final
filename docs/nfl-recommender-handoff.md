# Current all-sports implementation checkpoint

See [unified verification](unified-sports-buddy-verification.md) for the newer all-sports work. The OpenAI key/model are now connected and a live explanation passed after API billing was enabled. Auto-recharge was observed OFF. Earlier local-only and disconnected-agent notes below are historical.

# NFL recommender handoff — December 6, 2026

## Release verified — December 6, 2026

Commit `40957564f4a6e680415169c17248b3ac9b00e9d0` is deployed to the separate Sports Buddy Final frontend and backend. Production: https://sports-buddy-final.vercel.app/sports/#nfl?view=recommendations. Vercel deployment: `dpl_E3sj8UznSXPdPv8GjbUduQdULPY2`. The additive `202612060001_nfl_agent_budget.sql` migration was applied successfully; no other pending migrations were applied.

The live backend version matched the commit; anonymous analysis and bracket access returned 401 and production-origin preflight succeeded. Browser verification completed Google sign-in, an explicit protected odds refresh (464 market sides), a five-selection shortlist, and an authenticated exact-selection analysis response. The response correctly reported `Agent unconfigured`; no OpenAI connection or paid OpenAI request was made. Cloud bracket save/reopen still needs its separate manual check. PS3 was not changed.

Large model/market disagreements were observed, including a model-estimated return above 200% on one underdog. These are unvalidated model estimates, not demonstrated betting edges. Calibration and out-of-sample evaluation remain necessary before staking recommendations or expansion to other sports. Recommended stakes remain unavailable. The previously documented expiry and freshness gates still apply.

The earlier local-only notes below describe the pre-release state and are superseded by this release record. Source changes remain on `feature/nfl-recommender`; deployment did not merge or push the Git branch.

## Start here

Continue in `/Users/jamesaretakis/.codex/worktrees/nfl-recommender/sports-buddy-final`, branch `feature/nfl-recommender`. Remote: https://github.com/Jaretakis/sports-buddy-final. This is the separate final-project repository, extending PS3. Read the course and project AGENTS.md before work. The original checkout is `/Users/jamesaretakis/Documents/si212/sports-buddy-final`; do not confuse it with this worktree.

The user approved the NFL-first design and implementation, requested a commit and handoff, and wants to conserve credits. They chose **build first; connect OpenAI later**. Do not expand to other sports until NFL is reviewed and approved. Do not deploy, merge, change accounts, or make paid provider calls without the corresponding user direction. Never modify PS3 or its deployed basketball app.

## What is built

- Recommendations is the default Sports Buddy entry. Desktop sidebar and mobile navigation provide direct destinations for recommendations, games, markets, saved picks, performance and advanced tools.
- Ranked shortlist of up to five eligible pregame NFL moneylines, sorted by model-estimated EV strictly above 2%, using the best eligible price per side. Empty results are intentional when evidence is insufficient.
- Analyze uses the exact clicked selection and price without asking the bettor for a probability or bankroll. It shows the model verdict, probabilities, no-vig context, EV, seeded 20,000-trial simulation and evidence status.
- Shared browser/backend math rejects started or scored events, stale quotes, mismatched teams/kickoffs, unsupported markets and unverified settlement rules. Local and server replies expire and revalidate when evidence changes.
- Authenticated `POST /api/nfl/analysis` resolves its own data; clients cannot supply authoritative probabilities. Optional bounded agent explanations use verified evidence and cannot invent prices, verdicts or stake sizes.
- Reviewed news preserves publication and retrieval dates, season/week scope, expiry and counterevidence. It supplies context, never an untested numerical adjustment.
- Offline Python research supports lagged EWMA, Elo, fitted Pythagorean strength and chronological logistic evaluation. Candidate models are not automatically promoted.

## Validation completed

Final checks on this branch:

- Root `npm test`: **135 passed, 0 failed**.
- `npm --prefix sports-buddy test`: **326 passed, 0 failed**.
- `npm --prefix sports-buddy run check`: passed syntax, source/data, news schema and credential-pattern checks.
- `npm run build`: passed after the final test fix.
- Python model/refresh/research suite: **52 passed** earlier in this implementation; no Python changes afterward.
- Focused reviewed-news/API/package regression: **80 passed**; actual packaged Edge Function Deno type check passed.
- Desktop and 390px mobile checks covered navigation, automatic analysis, focus restoration, search and source timestamp labels.

The final full sports run exposed a test that assumed history navigation finished within 20ms. It now waits for the real hash-change event with a bounded timeout; the same behavior assertions remain. An earlier date-dependent week fixture was also made deterministic without weakening week boundaries.

Tests and simulations establish software behavior, **not profitable betting performance**. Do not repeat broad suites without new changes or concerns; use targeted TDD for the next change.

## Data and quantitative limits

Public nflverse schedules were refreshed December 6: 272 scheduled 2026 games, 180 completed through December 3. Prior forecast records were retained (winner history 631 → 716; score history 5 → 6). Active recipe remains `winner-v1-ridge-locked-2026-10-28`, experimental and uncalibrated.

Recommended stake remains unavailable without reviewed model validation. Theoretical quarter-Kelly is research-only and capped at 5% of bankroll. Do not present simulation sampling error as model confidence or label picks guaranteed locks.

Only the narrowly reviewed DraftKings standard two-way full-game NFL moneyline settlement proof can qualify. Other books remain unverified. This policy expires **January 5, 2027 at 00:00 UTC**; extend it only after a new rules review. This deliberate scope avoids inferring tie settlement from bookmaker names.

The retained Houston–Pittsburgh Week 13 news context expires **December 7, 2026 at 01:20 UTC**. Expiry must remove it rather than silently make it current. Source refresh dates and news ages must remain visible.

## Release boundary and next steps

These feature changes are **local and committed, not deployed**. Existing live site: https://sports-buddy-final.vercel.app/sports/. Separate Supabase project: `uwnqxryyeieposgznlcc`. Google sign-in and protected live odds were previously observed on that site; authenticated cloud bracket save/reopen on the new database still needs manual verification.

1. Review the local NFL experience with the user. Root `npm start` serves localhost:5173; for packaged testing, build with only the public frontend configuration and run Vite preview on localhost:5173. Do not commit environment files. A local UI cannot verify the new backend route against the old deployed function.
2. On release approval, apply `supabase/migrations/202612060001_nfl_agent_budget.sql`, run `npm run version:write`, verify the packaged function, and release backend and frontend together. Old cached odds lacking raw sport/settlement metadata intentionally cannot qualify; refresh after the backend release.
3. Only when the user wants the conversational connection, set backend-only `OPENAI_API_KEY` and an explicit `OPENAI_MODEL`. Neither is connected by this feature. No paid OpenAI requests were made. Keep keys out of chat, Git and frontend variables.
4. Confirm signed-in automatic analysis, private saves/reopen and quota/error fallbacks end to end. Agent budget: 10 provider requests per user/rolling hour, 100 shared per UTC day; at most 3 requests, 1,200 aggregate output tokens and 30 seconds per explanation.
5. After NFL passes user review, design sport-specific probability and settlement adapters for other sports while reusing the UI, evidence validation and price calculations. Do not copy NFL distributions or validation claims across sports.

## Important files

- Spec: `docs/superpowers/specs/2026-12-06-nfl-recommender-design.md`
- Plan: `docs/superpowers/plans/2026-12-06-nfl-recommender.md`
- Quant/shared news: `sports-buddy/src/nfl-recommender.js`
- Settlement policy: `sports-buddy/src/nfl-settlement.js`
- UI: `sports-buddy/src/recommender-ui.js`
- Backend and quota setup: `docs/nfl-analysis-backend.md`, `supabase/functions/bracket-api/`
- Research: `sports-buddy/docs/nfl-quant-research.md`
- Deployment boundaries: `DEPLOY.md`

Implementation landmarks: `c81ac49`, `63428a3` (quant); `41d8dab`, `e4d3b2b` (backend); `faed15e`, `5437dfa`, `b4917a2` (UI); `104634e` (reviewed news). Specs and plan were committed before implementation. Do not edit ROUNDS.md by hand; its base was not yet confirmed for round recording.

The worktree has a local `node_modules` symlink for dependencies. Never stage it. This handoff contains no credentials or private user data.

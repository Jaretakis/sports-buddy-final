# Sports Buddy

A separate SI 212 final project extending Problem Set 3. This base preserves Bracket Buddy and Sports Buddy: basketball brackets, Google authentication and protected backend endpoints, saved-pick workflows, sport-specific scoring, NFL guided navigation, team logos and the tournament lab.

This repository starts with a fresh history. Existing features belong to the base; new final-project rounds will have separately committed specs, plans and implementations. The separate frontend and API are deployed. Google sign-in and protected live odds were verified on December 6. The NFL recommender was deployed from the tested feature branch on December 6; its optional OpenAI connection remains deferred. See DEPLOY.md for verification boundaries.

## Final-project rounds

Live app: https://sports-buddy-final.vercel.app/ · Base: `e18a1c2` (see `ROUNDS.md`).

### Round 1: NFL recommender

Ranked NFL moneyline selections for bettors, with the model's win chance, break-even price, no-vig market price, estimated expected return and a 20,000-trial simulation for each pick.

**Where to see it:** open the **NFL** tab. **Recommendations** is the first page (`/#nfl?view=recommendations`). Sign in with Google and press **Refresh live prices** to rank current sportsbook prices, then press **Analyze** on a selection for the full breakdown. **Model quality** at the bottom shows how the model scored on held-out games.

### Round 2: Five-sport app

One Sports Buddy dashboard that brings recommendations, the same expected-value analysis, model-quality reports and follow-up questions to all five sports: NCAA Basketball, NFL, NHL, MLB and College Football.

**Where to see it:** use the sport tabs across the top. Each sport's left sidebar has **Recommendations**, **Games**, **Market Board**, **Analysis**, **Saved Picks** and **Model quality** (for example `/#nhl?view=recommendations`). After signing in, **Load live prices** fills the recommendations. **Analyze** opens the analysis panel with suggested questions and a copyable bet slip. Basketball keeps its bracket builder under **Brackets**.

## Unified all-sports release

The final project now builds one Sports Buddy root dashboard, five sport tabs, integrated basketball saves, sport-specific quantitative analysis and a bounded question panel. See [verification and release boundaries](docs/unified-sports-buddy-verification.md). The original PS3 site is untouched.

## Local setup

Use Node.js 24. Run `npm ci --ignore-scripts`, then `npm start`. The root is the Vite frontend and `sports-buddy/` holds the multi-sport workspace. Backend code and migrations are in `supabase/`. Authentication and live odds need project configuration; keep credentials out of Git and browser code.

## Validation

- Root frontend/backend unit tests: `npm test`
- Sports workspace tests: `npm --prefix sports-buddy test`
- Source and data validation: `npm --prefix sports-buddy run check`
- Production build: `npm run build`

Copied-base preparation passed 103 root tests, 264 sports tests, source/data checks and the production build. These checks do not establish a working deployment or live provider connection for this new repository. New work uses test-driven development; the retained code was not retroactively developed with TDD.

## NFL recommender — December 6 release

The approved NFL-first design makes Recommendations the entry point at `/sports/#nfl?view=recommendations`. It ranks qualifying pregame moneylines by unconditional model-estimated expected return above 2%. Analyze evaluates the selected side and price without asking for a user probability. Direct sidebar destinations retain games, all markets, saved picks, performance and advanced tools. Other sports and the original basketball workspace are retained.

The shared engine separates model probability, paired-book no-vig context, expected value, simulation sampling error and evidence quality. Theoretical quarter-Kelly is capped at 5% of bankroll; recommended sizing is unavailable without reviewed validation. The current active ridge model is experimental and uncalibrated. News does not invent numerical probability adjustments. Unsupported markets, started games, stale data, mismatched events and unverified settlement rules cannot produce recommendations. An empty shortlist is a valid result.

Offline research uses lagged EWMA, Elo and fitted Pythagorean strength with chronological logistic evaluation. It does not promote a candidate automatically. See [research commands and limitations](sports-buddy/docs/nfl-quant-research.md) and [optional agent setup](docs/nfl-analysis-backend.md). The existing NFL source refresh script preserves prior forecasts and the pinned active recipe.

For a packaged local preview, configure only the public frontend values, run `npm run build`, then `npx vite preview --host localhost --port 5173`. Open `/sports/`. The new backend route and quota migration must be released together before live optional analysis can be tested. The matching production migration and feature deployment were completed on December 6; see DEPLOY.md for observed checks and remaining validation.

For the completed local checks, release boundaries and next-chat starting point, see [the NFL handoff](docs/nfl-recommender-handoff.md).

## Final-project record

`ROUNDS.md` records the deployed base and two feature rounds: the NFL recommender and the five-sport app. The original PS3 site is unchanged. Final-project submission metadata stays in the assignments repository's `project/SUBMIT.md`.

# Sports Buddy

A workspace for NCAA basketball, NFL, NHL, MLB and college football. This is James Aretakis's SI 212 final-project workspace, based on the approved local Sports Buddy app. On October 27, James approved publishing a copy at `/sports/` on Bracket Buddy, preserving the original basketball app and cloud brackets.

## Run locally

Install Node.js 24 and Python 3.9 or newer, then:

```sh
npm ci --ignore-scripts
npm start
```

Open **http://127.0.0.1:5190/**. Keep using that exact address: browser saves belong to an origin, so `localhost`, another port and the deployed basketball site have separate storage.

No account, password or API key is required. This local app has browser saves, not Google sign-in or cloud synchronization. Export backups before moving browsers, computers or addresses. The existing PS3 app's Google login and private cloud brackets remain in that app.

For the **connected local preview**, use the existing ignored `ps3/.env.local` configuration: build `ps3`, then run its installed Vite preview on `localhost:5173` and open `http://localhost:5173/sports/`. This uses the same protected Supabase odds service and Google account connection as the hosted app; no user-supplied Odds API key is needed. Building/previewing does not deploy. The original `127.0.0.1:5190` address remains a standalone workspace with separate browser saves. Locally prepared backend changes, such as new sportsbook-link metadata, do not take effect on the shared service until a later approved backend release.

## What is included

- **Basketball:** the imported standalone bracket builder, generator, grades, saved-bracket editor and original models. Its HTML is preserved byte for byte.
- **NFL:** weekly generation, custom picks, matchup forecasts, saved picks and evidence-linked news, plus a Prediction History tab comparing frozen forecasts with final scores and recorded DraftKings/FanDuel odds. Model v4 treats neutral venues explicitly; older forecasts retain their original model version and timestamp evidence.
- **NHL, MLB and college football:** schedule snapshots, optional public schedule refresh, team-specific scoring and defensive histories, optional scenario adjustments, simulation, custom matchups and separate saved pick sets. The score engine uses only earlier completed results and displays its data age and limited-history fallbacks. These remain experimental estimates; see [the scoring model and historical comparison](docs/scoring-model.md).
- **Market research:** quoted lines, price comparison, value calculator and timestamped-ledger analysis. Optional Odds API requests require the user's own key and quota. Keys stay in page memory and are not included in saves or backups. No live paid-provider requests were used during validation.
- **Local sportsbook-link prototype:** Betting Desk → Market Board now has a live-odds connection and load button. The Odds API's `includeLinks` option is requested on existing odds calls. For DraftKings/FanDuel, validated provider links are labeled “Open selection,” “Open market,” or “Open game,” using the deepest available link. Stale, started, snapshot and unsafe destinations have no active link; clicks recheck quote eligibility. This opens individual provider destinations, not an assembled parlay or an automatically placed bet. Real account/book coverage remains unverified. Local keys stay in page memory; the prepared hosted service changes keep the existing shared cache and request limits. This prototype has not been pushed or deployed.
- **Team logos:** a shared sport-scoped resolver adds ESPN directory logos to team search, NHL/MLB/college-football matchup cards, the NFL forecast desk and existing NFL views. Images are restricted to the two approved ESPN image hosts and fall back to initials; team names remain readable. The checked-in mapping records the public directory URLs and retrieval times in `data/team-logos.js`. Logo URLs are presentation only and never enter saved forecasts or picks. Embedded basketball gets its logos through the parent presentation adapter; the imported basketball HTML remains byte-identical.

The local server reads the latest NFL digest from an adjacent `nfl-buddy-local/data/news-insights.json`, when present. A standalone checkout uses the snapshot in `apps/nfl/data/news-insights.json`. News shows its review age and expiration, and never changes scores automatically. The NFL numerical model/data snapshot does not refresh merely because news does.

Prediction History preserves forecasts before rebuilding the numerical model. It joins final scores only when game identity and kickoff match. Each bookmaker is graded on the same games as the model, with no-vig two-way probabilities, explicit ties/pushes and quote timestamps. Missing FanDuel quotes stay missing until imported or captured through the optional provider connection. Reported closing fields retrieved after kickoff are displayed separately and excluded from verified pregame comparisons. See [history and import rules](apps/nfl/docs/history-schema.md).

Public ESPN feeds may fail or change. Failed refreshes retain the previous valid slate and picks. Bundled schedules and prices display their snapshot times; they are not live quotes.

## Verify and build

```sh
npm run check
npm test
npm run build
python3 -m unittest discover -s apps/nfl/model -p 'test_*.py'
npm run evaluate:scoring
```

`dist/` is a standalone static copy with the checked-in news snapshot. It is ignored by Git. The `ps3` Vite build packages the public assets separately under `/sports/` and injects its shared Google-auth connection. The GitHub release workflow tests both projects before deploying them together. Read [the integration roadmap](docs/main-app-integration.md) for the approved release boundaries.

## Refresh NFL results

Model rebuilding requires Python 3.12 and NumPy. The local bundled runtime already includes NumPy; another computer can install the pinned model dependency with `python3 -m pip install -r requirements-model.txt`.

```sh
python3 scripts/refresh-nfl.py
python3 -m unittest discover -s apps/nfl/model -p 'test_*.py'
```

On James's machine, use `/Users/jamesaretakis/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3` in place of `python3` for these two commands. The system Python can serve the app but lacks the model dependency.

The refresh records the public CSV's retrieval time/checksum, preserves existing forecasts, rebuilds the current snapshot, and archives only future games. Reload the browser afterwards. It does not fetch paid odds or change private pick saves. Capture bookmaker quotes before kickoff or import recorded snapshots in Prediction History; keys are optional and never committed or saved. [Development and TDD evidence](docs/development.md) records how the final-project integration was verified.

Keep credentials in ignored environment files or a deployment service's secret store. Do not commit provider keys, account tokens, downloaded OAuth JSON, saved picks or browser exports.

Data/source details: [provenance](docs/data-sources.md). Verification results are in [the validation record](docs/validation.md).

Scoring-data sources and reproduction: [college football](docs/scoring-cfb-sources.md), [NHL and MLB](docs/scoring-pro-sources.md). After regenerating a results JSON, run `npm run prepare:scoring` to validate it and rebuild its browser script. The cutoff and data sources are explicit in the fetch scripts; no automatic scoring-history refresh or new deployment is configured.

## NFL guided picks

The NFL redesign groups the workspace into **This Week**, **Top Picks**, **My Picks**, and **Performance**. Existing simulations, matchup analysis, ratings, news and history remain available as secondary tools. Other sports keep their existing navigation.

Top Picks uses the reviewed winner forecast automatically; it does not ask the user to supply a confidence percentage. It separates conditional model win probability, price break-even probability, model-estimated value, and evidence limitations. There is no guaranteed winning recommendation and no minimum number of weekly picks.

Eligibility requires an unstarted, exactly matched NFL game, forecast and result cutoff no more than eight days old, complete same-book two-way moneylines with provider timestamps no more than 15 minutes old, and verified tie-push settlement. Conditional expected return must be at least 3% (`conditionalWinProbability * decimalOdds - 1`). The five highest qualifying offers are shown, with one best price per event and side. These initial product thresholds are not evidence of profitability. Unknown settlement, missing odds or stale forecasts produce an explanation and **No qualifying picks**, never a fabricated opportunity.

The current odds adapter does not provide verified settlement metadata. Ordinary price comparisons can still work, but those quotes cannot enter Top Picks until that information is verified and supplied. Prices refresh on explicit request, not on every render or tab change. Schedule loading does not refresh model statistics; data refreshes still require the existing reviewed publishing process.

Numerical supporting factors come from the existing model. A separate language-model research connection is not configured by this redesign; the app must say when agent explanations are unavailable. Structured explanations require matching events, allowed sources, dates, counterarguments, and expiration before display. News never silently changes the forecast probabilities.

Sports saves and tracked snapshots remain browser-local. Recommendation tracking freezes the model/price/rule context rather than replacing historical selections with today's prediction. No wager is placed, and this feature does not request bankroll information or send private betting history to an AI provider.

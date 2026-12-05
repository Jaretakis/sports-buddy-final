# NFL and other sports: data roadmap

Prepared October 12, 2026. Research draft for discussion, not an approved implementation specification. No new predictor, data importer, or refresh job has been implemented.

## Recommended first release

Add an NFL weekly matchup view with predicted scores for both teams, expected margin, total points, and a calibrated win probability. Show prediction time, data freshness, model version, and an uncertainty range. Saved predictions should remain reproducible after later results arrive.

Use the March Madness experience as the product template: choose a model, generate picks, inspect matchups, make your own selections, get a grade, and save/reopen them. Keep the familiar dark theme, matchup cards, tabs, progress indicators and Google account controls. Add a sport selector with March Madness and NFL, plus an NFL season/week selector.

NFL needs a model trained on football results. The current basketball score display uses a grade-to-score heuristic; its values cannot serve as NFL training labels or coefficients.

## Match the March Madness setup

| Current basketball experience | Proposed NFL equivalent |
| --- | --- |
| Bracket Sim | **Weekly Sim:** load that week's scheduled games, run repeated outcome trials and generate a full set of picks. Display projected scores, win/tie probabilities, expected margin and total. Rerun or reset, then save the generated picks. |
| Build My Bracket | **Build My Picks:** choose outcomes for the week's games, optionally enter score guesses, import generated/saved picks and edit them. Show completed picks out of scheduled games. |
| Bracket grade | **My Picks Grade:** a 0–100 model-support score and letter grade for completed outcome picks, with explanations for risky choices. Each weekly game has equal weight. Grade guesses against model probabilities; score guesses receive a separate comparison with the model's score range. |
| Matchup Engine and score predictor | **Matchup Engine:** select two teams and venue context, compare predicted scores, probabilities and the main statistical differences. Distinguish scheduled-game predictions from hypothetical matchups. |
| Team Grades | **Team Ratings:** show offense, defense, recent form and an overall rating derived from historical NFL data. Explain the inputs and date. |
| Style Matchups | **Style Matchups:** compare passing/rushing efficiency, defensive strengths and pace once those features are available and tested. Hide unavailable comparisons instead of inventing values. |
| Upset Alerts | **Upset Alerts:** flag games where the model underdog still has a meaningful chance. Use a documented threshold; explain the probability rather than promising an upset. |
| My saved brackets | **My saved NFL picks:** name, save, reopen, rename and delete generated or custom selections using the same Google account. Keep each saved prediction's game IDs, season/week, model version, probabilities and prediction timestamp. |
| Model selector and test results | **NFL model selector:** offer the results baseline and any validated enhanced NFL model. Show football backtest results alongside each model. |

For the first grading proposal, compute 100 × the sum of probabilities for selected outcomes ÷ the sum of each game's highest outcome probability, rounded down. Use the existing A/B/C/D/F bands. Include a tie choice when the model supports ties. Label the result “model support,” since it rewards safer picks and does not predict a contest score. Use a fixed published grading model for all users in the same week; save its version with the grade.

When games finish, add actual results and a separate correct-picks/score-error summary. Keep the original pregame grade and prediction snapshot intact. Only count selections recorded before that game's kickoff toward the pregame accuracy summary; timestamp later edits separately. Handle postponed, canceled and unfinished games explicitly rather than marking them wrong.

### NFL playoff bracket: following release

Add **Playoff Sim** and **Build My Playoff Bracket** using the same visual winner-picking flow as March Madness. Support simulated advancement, championship selection, round-weighted grading, save/reopen and invalid downstream-pick clearing. Use confirmed postseason entrants and league-specific byes, seeding and reseeding rules, with those rules verified and covered by fixtures before implementation. Do not reuse the NCAA 64-team layout or fixed progression logic.

Only show this mode when a validated playoff field is available. Hypothetical fields can be considered separately and must be clearly labeled.

## Public data to use first

| Source | Purpose | Initial decision |
| --- | --- | --- |
| [nflverse schedules and results](https://nflreadr.nflverse.com/reference/load_schedules.html) | Game IDs, seasons, weeks, opponents, final scores, venue context and rest | Start here; supports both historical games and upcoming matchups |
| [nflverse play-by-play](https://nflreadr.nflverse.com/reference/load_pbp.html) | Derive prior-game offense/defense efficiency, success rate, pace and turnovers | Second stage; compare against the simpler results model |
| [nflreadpy](https://nflreadpy.nflverse.com/api/load_functions/) | Python access to schedules, team statistics, rosters and other feeds | Proposed importer; test availability and schemas before choosing dependencies |

The data repository publishes a [CC BY 4.0 license](https://github.com/nflverse/nflverse-data/blob/main/LICENSE.md). Record attribution and check the terms of each selected feed before redistributing raw data. Download snapshots with source URLs, retrieval timestamps and checksums; keep bulk files outside Git.

The [current update documentation](https://nflreadr.nflverse.com/articles/nflverse_data_schedule.html) lists frequent schedule updates, game-day/nightly statistics updates and daily injury updates. Actual injury coverage has not been verified. Participation data from 2023 onward arrives after the postseason, so it is unsuitable as an in-season input. Plan a Thursday correction refresh for play-by-play.

## Three approaches

1. **Results-first model — recommended starting point.** Use historical scores, rolling offense/defense strength, home advantage and rest. Small data volume and straightforward auditing.
2. **Play-by-play model.** Add lagged efficiency and pace features. More preparation work; adopt only if testing shows useful improvements.
3. **Commercial feed.** Consider later if dependable live updates or richer player availability become requirements. No vendor, subscription, or cost commitment is proposed yet.

## Data and accuracy experiment

- First audit the available 2015–2025 completed seasons and 2026 schedule/results. Separate regular season from playoffs and exclude preseason from the first model.
- Check unique game IDs, missing scores, postponements, neutral venues, overtime, team relocations/name aliases and missing rest values. Treat an NFL season as its source season label, even for playoff games held the next calendar year.
- Start with a rolling scoring baseline, then fit a regularized model for margin and total. Compare a boosting model only after the baseline is reproducible. Derive team score estimates consistently from predicted total and margin; constrain impossible negative scores.
- Use expanding chronological evaluation: train on earlier seasons, tune on later validation seasons, and reserve 2024–2025 as untouched final tests. If data availability changes this split, record the choice before fitting. Evaluate 2026 prospectively once the model is frozen.
- Features must use only information available before kickoff. Shift rolling statistics by one game. Do not include the game being predicted, end-of-season ratings, final observed weather, or odds without a verified pregame timestamp. Begin without odds.
- Report team-score, margin and total mean absolute error; winner Brier score/log loss; interval coverage; sample counts and season-by-season results. Include an NFL tie outcome rather than silently counting ties as losses.
- Select a more complex model only for a consistent improvement over the baseline. Do not claim exact-score accuracy or improvement before those tests run.

## Fit with Bracket Buddy

Proposed flow: public data snapshots → offline Python preparation/training → versioned compact model and weekly predictions → Supabase → an NFL tab on Vercel.

Use separate sport/season/game identifiers and NFL tables/routes. Existing NCAA 2026 brackets, saved picks, grading and simulation behavior must keep working. Public matchup predictions can be shared; each user's saved selections remain private under the existing Google sign-in and access policies.

Reuse the account/save interaction patterns and presentation components where practical; introduce an NFL record schema rather than trying to pass weekly picks through the basketball bracket validator. Preserve each sport's draft when switching tabs or completing Google sign-in. Generated and custom NFL picks must both reopen exactly as saved.

Train offline rather than during page requests. Refresh results after game days, rerun corrected statistics, and check for a new season automatically. Validate a new season's schedule before activating it; preserve older seasons and model versions. If a feed is stale or fails, retain the last validated snapshot and show its date.

## Delivery stages and checks

1. Audit a small schedule/results sample and document coverage, fields and attribution.
2. Build the chronological evaluation and publish a baseline report.
3. Compare additional features, select the model and establish uncertainty estimates.
4. Review the March Madness-style NFL weekly flow above, saved predictions and backend interfaces.
5. Implement and test imports, time cutoffs, model outputs, season rollover, private saves and existing basketball regressions before deployment. Verify the complete flow: generate → inspect → save → reload → reopen → import/edit → grade → save custom picks. Check draft preservation through Google sign-in, cross-user isolation, team-order score consistency and switching sports without losing work.
6. Design and validate NFL playoff advancement rules, then add the playoff simulation and custom bracket as a separate release.

## Later sports

Investigate NBA next, then MLB and NHL as separate data projects. Proposed modeling needs: basketball pace and efficiency; baseball starting pitchers and bullpen strength; hockey goalie availability and goal distributions. Sources, coverage and licenses for these sports still need research. Share ingestion/versioning infrastructure, but fit and validate a separate model for each sport.

## Existing PS3 follow-up

James deferred his friend's live publishing-permission check until tomorrow. It remains pending: the regular user's “Check publishing access” action should return the blocked 403 message while private bracket saving remains available.

# Sports Buddy model quality

The recommendations engine reads the generated `data/advisor-models.json`. Each non-NFL entry contains its scoring parameters, coverage by team, exact upcoming fixtures where verified, completed results cutoff, source retrieval times, and chronological evaluation. The NFL entry reports the independently pinned engine, whose forecasts and reviewed news are loaded from the canonical NFL artifacts. [NFL winner model report](../apps/nfl/model/winner-report.md)

| Sport | Results through UTC | Historical games | Teams meeting sample minimum | Held-out games | Candidate Brier / log loss | Reference Brier / log loss |
|---|---|---:|---:|---:|---:|---:|
| NCAA men's basketball | Dec 4, 2026 | 44,239 | 365 | 12,680 | .1902 / .5583 | .1943 / .5699 |
| NHL | Dec 4, 2026 | 3,249 | 32 | 458 | .2478 / .6887 | .2466 / .6863 |
| MLB | Oct 29, 2026 | 7,417 | 30 | 2,468 | .2477 / .6885 | .2482 / .6895 |
| College football | Dec 4, 2026 | 2,629 | 176 | 604 | .2028 / .5898 | .2075 / .6031 |
| NFL | Dec 3, 2026 | 67 prospective graded games | See canonical forecast | 179 retrospective | .2190 / .6257 | .2201 / .6279 |

Lower values are better for both scores. The non-NFL candidate and reference use the same sample of games. The report also provides the historical home-win baseline, neutral-site baseline of 50%, and ten calibration bins with observed wins and forecast probabilities. The basketball reference is a fixed scoring-margin forecast. The NHL, MLB and college football references use the existing score simulator with the same result delay and results available by that date. NFL's 2021–2023 selection comparison favored the incumbent. The 2026 retrospective comparison above did not change that selection.

The basketball and college football models fit a logistic winner probability from prior offense, defense, and venue. They learn terminal outcomes, including overtime. The NHL and MLB models fit independent score rates and use the historical home win share to allocate equal-score mass between the two terminal winners. Those rates come from final scores and the equal-score mass is a modeling quantity. Regulation-only NHL, three-way, spread, total, and prop probabilities remain unsupported. Pitcher, goalie, lineup, park, player, and injury information is unavailable in the joined historical inputs. [NHL standings procedures](https://www.nhl.com/info/standings-info/tie-breaking-procedure) [MLB extra-inning rules](https://www.mlb.com/glossary/rules/designated-runner)

Basketball regular-season and tournament results from the March 16, 2026 competition archive supply the historical fit and evaluation, with recent final scores from ESPN. ESPN team IDs link to an exact, unique school spelling from the competition archive before a recent score can update history. The catalog crosswalk resolved 353 identities. The separately evaluated seed-based tournament projection remains available in the bracket app. [Kaggle competition data](https://www.kaggle.com/competitions/march-machine-learning-mania-2026/data) [Tournament model results](../../model/model-results.json)

The builder fits once on the training slice, then scores the next chronological validation slice and the later test slice with the same parameters. Team scoring form can update as results become available. The feeds omit reliable publication times, so the builder uses a 48-hour availability delay after kickoff, or after the end of the recorded UTC date for historical basketball games. This assumption may miss exceptional cases such as suspended games whose original start is days before completion. Source days covering scheduled games after generation supply fixture identity only.

Basketball and college football outperformed both references in both slices. NHL did not outperform the existing simulator, and MLB did not outperform it in the validation slice. The NHL and MLB forecasts are exploratory. Baseball also lacks reviewed book-specific pitching and shortened-game conditions. Approved numerical staking remains unavailable across all five sports. The published evaluation measures winners, with no matched betting-return or staking validation.

For a current exact The Odds API two-way pair at DraftKings in the sports covered by the reviewed rule, the model requires a separately matched kickoff and venue, fresh completed results, an active settlement review, and an unconditional modeled return strictly above 2% before returning a potential-value result. The review covers standard full-game wins with overtime or a shootout, with hypothetical EV qualified when rules or venue remain unverified. This review expires January 5, 2027 UTC. [DraftKings general settlement rules](https://sportsbook.draftkings.com/help/general-betting-rules/general-rules?intendedSiteExp=US-SB) [The Odds API market definitions](https://the-odds-api.com/sports-odds-data/betting-markets.html)

## Rebuild

Supply the men's Kaggle data directory containing `MTeams.csv`, `MTeamSpellings.csv`, `MSeasons.csv`, `MRegularSeasonCompactResults.csv`, and `MNCAATourneyCompactResults.csv`. Supply a directory of public ESPN JSON scoreboards plus a `manifest.json` array. Each successful manifest item contains `sport`, `day` (YYYYMMDD), `url`, `file` (local filename), and `retrievedAt` (actual UTC timestamp). Failed retrievals use `error` with their `sport`, `day`, and `url`. The published artifact lists the exact requested URLs and observed retrieval times. Download timestamps from a later refresh naturally produce a different snapshot.

Use the official MLB schedule JSON and set `ADVISOR_MLB_FETCHED_AT` to its actual retrieval timestamp. A dash can stand in for the MLB path if its refresh failed. The builder retains a prior snapshot after a partial refresh and flags the refresh status. For the first build it uses the available historical archive and flags missing public coverage. Retain the source payloads outside the project checkout and never replace older published NFL forecast histories during this process.

```sh
ADVISOR_MLB_FETCHED_AT='2026-12-06T23:35:59Z' \
  node sports-buddy/scripts/build-advisor-models.mjs KAGGLE_DIR SCOREBOARD_CACHE MLB_SCHEDULE_JSON GENERATED_AT
```

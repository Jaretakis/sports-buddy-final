# Scoring model

`src/score-core.js` provides deterministic pregame score forecasts for NHL, MLB, and CFB. For a matchup on date `t`, it uses only completed games whose timestamps are strictly before `t` and before the dataset cutoff. Team history is limited to the sport window (NHL 20, MLB 40, CFB 10 games) and shrunk toward the date-aware league mean with empirical-Bayes prior weights (10, 20, and 5).

For team `i`, offense is points scored per game and defense is points allowed per game. The unadjusted expected score is additive:

```text
homeRaw = leagueMean + .55(homeOffense - leagueMean)
                    + .45(awayDefense - leagueMean)
awayRaw = leagueMean + .55(awayOffense - leagueMean)
                    + .45(homeDefense - leagueMean)
```

The opponent-defense terms are positive: allowing more points raises the opponent forecast. Non-neutral home advantage is split evenly around the league mean (`+homeAdvantage/2`, `-homeAdvantage/2`) so it changes the split without inflating the total. NHL uses a 50% blend of the team estimate with the league mean, selected on the older 2024 validation window; MLB and CFB use the full team estimate. Manual strengths remain a centered 0–100 overlay around 50.

NHL and MLB win probabilities use independent Poisson score distributions with equal-score probability split evenly between the two exposed terminal outcomes. CFB uses the existing conservative logistic margin with spread 10. The Poisson and logistic probabilities are approximations; they are not accuracy guarantees.

## Evaluation protocol

`scripts/evaluate-scoring.mjs` warms up on the first 30% of the 2024 season and reports the remaining 2024 validation games. The NHL blend was chosen using comparisons on this older window; the evaluator uses that fixed choice. It separately reports the 2025 complete season and available 2026 games. These are retrospective checks used during development, not a substitute for a frozen future evaluation. Every forecast is checked for valid team IDs, a pre-cutoff game date, and `dataThrough < game.date`.

The evaluator compares against the legacy app's constant score baseline: NHL 3.00, MLB 4.40, and CFB 27.00, with the configured home advantage split around the mean. Legacy win probabilities are logistic with spreads NHL 1.8, MLB 2.6, and CFB 10. The score metrics are MAE and RMSE; home-win Brier excludes ties.

Later-season results (2025 plus available 2026 games):

| Sport | Score MAE, baseline → model | Score RMSE, baseline → model | Brier, baseline → model |
| --- | ---: | ---: | ---: |
| NHL | 1.3740 → 1.3788 | 1.7312 → 1.7220 | 0.2496 → 0.2477 |
| MLB | 2.5204 → 2.5069 | 3.2228 → 3.2019 | 0.2489 → 0.2469 |
| CFB | 12.0577 → 10.8921 | 14.8385 → 13.4340 | 0.2352 → 0.1924 |

The NHL MAE is slightly worse on the later-season comparison even though RMSE and Brier improve. The model is intended to provide varied, auditable estimates from historical data; these results do not establish predictive accuracy, and the datasets and season coverage can change.

The windows can span seasons, including prior-season or playoff results early in a season. They do not account for opponent strength, roster turnover, starting goalies/pitchers, injuries or weather. NHL published final scores include the awarded shootout goal; MLB includes extra innings. Independent Poisson scoring and even tie splitting simplify both sports and have not been separately calibrated.

Data is a checked-in snapshot with an exclusive cutoff at 2026-10-14 00:00 UTC. Loading a schedule refreshes matchups, not these results. Team IDs absent from the history (including typed custom names) use a visible league-average fallback. Expected scores are deterministic; simulations sample outcomes, not new score means. NHL/MLB display two decimals to distinguish close expected values; those decimals do not imply that level of accuracy. Existing saved forecast objects are preserved exactly until explicit recalculation; saving the recalculated slate creates a new record.

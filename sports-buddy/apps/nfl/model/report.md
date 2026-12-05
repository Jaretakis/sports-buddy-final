# NFL offline model report

- Source: https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv
- Source SHA-256: `40c32a21631811e3f304d9b58966e37183fcaa531765f9803b487b12b57fa2e1`
- Snapshot through: 2026-11-09 (retrieved at: 2026-11-11T21:41:40.577063Z)
- Schedule clocks: nflverse documents `gametime` as Eastern time; kickoff values are converted with the DST-aware America/New_York zone to UTC, and missing clocks remain null.
- Coverage: regular-season 2024 (272 games), 2025 (272), 2026 (136 completed of 272 scheduled)

## Held-out validation

Both models use 2015–2023 training games with a chronological cutoff at the end of 2023 and are scored on completed 2024–2025 regular-season games (544 games). Results from 1999–2014 may initialize the rolling history, but are never included in fit rows. Features are lagged and same-date games are batched before state updates. The deployment coefficients are refit on completed 2015–2025 games for 2026 forecasts.

| Model | Games | Score MAE | Margin MAE | Total MAE | Brier | Log loss |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Results baseline | 544 | 7.5293 | 10.4167 | 10.3086 | 0.459 | 0.6616 |
| Ridge score model | 544 | 7.4758 | 10.3744 | 10.2494 | 0.4519 | 0.6536 |

## Tie probability check

Tie scales are fitted from training rows only using `(observed ties + 0.5) / (games + 1)` divided by the mean raw normal tie probability: baseline 0.1404, ridge 0.1446 for 2015–2023 validation forecasts; baseline 0.1262, ridge 0.1300 for the 2015–2025 deployment fit. The correction only reallocates probability mass and caps ties at 5%; it does not change score means, intervals, or features. It is a modest empirical correction and is not an overtime-calibrated NFL tie model.

| Season | Model | Completed | Observed ties | Expected ties | Brier | Log loss |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 2024 | baseline | 272 | 0 | 1.10 | 0.4611 | 0.6572 |
| 2024 | ridge | 272 | 0 | 1.10 | 0.4537 | 0.65 |
| 2025 | baseline | 272 | 1 | 1.10 | 0.4569 | 0.666 |
| 2025 | ridge | 272 | 1 | 1.09 | 0.45 | 0.6572 |
| 2026 | baseline | 136 | 1 | 0.49 | 0.4649 | 0.688 |
| 2026 | ridge | 136 | 1 | 0.49 | 0.4561 | 0.6762 |

## Method and limits

The baseline uses each team's last 8 completed games, with fixed shrinkage of points-for/against toward the last 256 completed-game league average (prior strength 4 games), an estimated training home advantage, and rolling margin form. Ridge uses the same lagged features with a fixed ridge penalty λ=10; hyperparameters were fixed in advance rather than tuned on the holdout.

Version 4 retains the source neutral-site flag. At neutral venues the baseline removes its home-advantage term, while ridge averages each team's estimates in both nominal home/away designations. No new fitted feature or tuned parameter is introduced. The same rule is used for residual variation and training-only tie-rate correction. Nonneutral score means retain their previous formulas. Archived version-3 forecasts remain unchanged and are evaluated separately from these rebuilt historical estimates.

Predicted scores and intervals are experimental summaries from residual variation. The probability adjustment addresses the obvious raw-normal tie overestimate without claiming a score-forecast gain; other candidate feature changes were not consistently better and were not included. The feed contains no injuries, betting odds, weather or play-style variables, and unknown future scores remain null.

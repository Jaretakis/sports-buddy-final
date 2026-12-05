# NFL efficiency candidate report

This is an offline candidate experiment using audited nflverse weekly team statistics. It does not modify the app or train a deployed model.

## Selection and data timing

- Model: standardized ridge score model with fixed football features and selected lambda `10.0`.
- Tuning: train 2015–2021, select lambda on validation 2022–2023.
- Comparison: refit through 2023, score 2024–2025; these seasons were already seen by previous models, so they are comparison holdouts rather than untouched new tests.
- Exploratory 2026: refit through 2025 and score the 78 completed games; all 272 scheduled 2026 games receive pregame predictions in the JSON artifact.
- HistGradientBoosting was skipped because sklearn is not installed in the bundled runtime.
- Same-date batches receive features before any stats or scores from that date update state. Future/current-week team-stat edits therefore cannot affect earlier or same-date features.

## Features

The candidate uses exponentially weighted, eight-game recent values with strong regression toward a league prior at season transitions. It includes pass EPA per dropback (`attempts + sacks_suffered`), rush EPA per carry, offensive plays, offensive turnover rate, sack rate, opponent pass/rush EPA allowed, rolling points for/against/differential, team history counts and availability masks, known rest gap, and the schedule's neutral-site flag. Historical OAK/SD/STL schedule codes are normalized to LV/LAC/LA for stat joins.

Missing team-stat rows use a league-prior fallback plus an explicit availability count/mask; they are never silently turned into zero production. Schedule points may still update the separate rolling-points component after a completed game.

## Side-by-side metrics

Probabilities use the same normal margin-to-outcome conversion as the existing model. They are included for initial score comparison; root integration can apply the final calibration.

| season | model | games | score MAE | margin MAE | total MAE | Brier |
|---:|---|---:|---:|---:|---:|---:|
| 2024 | Old ridge | 272 | 7.4708 | 10.3614 | 9.8915 | 0.4533 |
| 2024 | Efficiency candidate | 272 | 7.4015 | 10.35 | 9.8713 | 0.4512 |
| 2025 | Old ridge | 272 | 7.4642 | 10.3452 | 10.5901 | 0.4507 |
| 2025 | Efficiency candidate | 272 | 7.534 | 10.3305 | 10.8246 | 0.4534 |
| 2026 | Old ridge | 78 | 7.684 | 9.9756 | 11.7756 | 0.4766 |
| 2026 | Efficiency candidate | 78 | 7.8423 | 10.2718 | 12.0667 | 0.4942 |
| 2024–25 | Old ridge | 544 | 7.4675 | 10.3533 | 10.2408 | 0.452 |
| 2024–25 | Efficiency candidate | 544 | 7.4677 | 10.3403 | 10.348 | 0.4523 |

The candidate was not selected for integration review under the rule score MAE on combined 2024–2025 must be no worse than old ridge. This is an offline comparison decision, not a deployment action.

## Public helpers

- `build_features(schedule_rows, stats_dir) -> dict[game_id, feature]` builds point-in-time feature rows.
- `fit_candidate(...)` fits a date-bounded standardized ridge model.
- `tune_candidate(...)` performs the requested chronological lambda selection.
- `predict_candidate(...)`, `predict_rows(...)`, and `evaluate_predictions(...)` provide integration and audit hooks.

The JSON artifact contains 816 predictions for 2024–2026 (272 + 272 + 272 scheduled games), with actual scores left null for future 2026 games.

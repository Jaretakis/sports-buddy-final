# NFL model experiments

- Experiment version: `experiments-v1-decayed-opponent-ridge`
- Source snapshot: `games.csv` (SHA-256 `ab162740bc781e6df2217d8b7c1bdbd60bdf43435c5af6353131695d55125e7f`)
- Source coverage through: 2026-10-11
- Experiment runtime: 1.036 seconds on the bundled Python runtime.
- Inputs: completed results, calendar dates and schedule-derived days since each team's prior game.
- Excluded: weather, current-QB fields, odds, and any current-game outcome fields.

## Selection result

The fixed validation rule retains **Current ridge**. The lowest score MAE alone belongs to **Time-decayed opponent-adjusted ridge**, but no advanced candidate improves every tracked validation metric; the small score difference is treated as noise. No holdout tuning or broad hyperparameter search was used.

### Validation: 2022–2023

| Model | Games | Score MAE | Margin MAE | Total MAE | Brier | Log loss |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Current ridge | 543 | 7.403 | 9.7177 | 10.9088 | 0.4632 | 0.6891 |
| Time-decayed opponent-adjusted ridge | 543 | 7.3985 | 9.8169 | 10.9462 | 0.4659 | 0.6914 |
| Decayed ratings with season regression | 543 | 7.5809 | 9.8801 | 11.3634 | 0.4698 | 0.6961 |
| Decayed ratings with season and rest | 543 | 7.5648 | 9.8538 | 11.3635 | 0.4677 | 0.6937 |
| Decayed ratings with season, rest, and Elo outcomes | 543 | 7.5648 | 9.8538 | 11.3635 | 0.4857 | 0.7874 |

### Validation by season

| Model | 2022 score MAE | 2022 Brier | 2023 score MAE | 2023 Brier |
| --- | ---: | ---: | ---: | ---: |
| Current ridge | 7.2059 | 0.4642 | 7.5994 | 0.4622 |
| Time-decayed opponent-adjusted ridge | 7.152 | 0.4625 | 7.6441 | 0.4692 |
| Decayed ratings with season regression | 7.2814 | 0.4662 | 7.8794 | 0.4735 |
| Decayed ratings with season and rest | 7.2729 | 0.4654 | 7.8557 | 0.47 |
| Decayed ratings with season, rest, and Elo outcomes | 7.2729 | 0.4885 | 7.8557 | 0.4829 |

### 2024–2025 comparison

These seasons were already examined by the local app's earlier report; they are included here as a comparison, not described as an untouched test.

| Model | Games | Score MAE | Margin MAE | Total MAE | Brier | Log loss |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Current ridge | 544 | 7.4675 | 10.3533 | 10.2408 | 0.452 | 0.6731 |
| Time-decayed opponent-adjusted ridge | 544 | 7.3869 | 10.1897 | 10.2485 | 0.4435 | 0.6632 |
| Decayed ratings with season regression | 544 | 7.3923 | 10.1926 | 10.254 | 0.4432 | 0.663 |
| Decayed ratings with season and rest | 544 | 7.3994 | 10.2417 | 10.2373 | 0.4448 | 0.6645 |
| Decayed ratings with season, rest, and Elo outcomes | 544 | 7.3994 | 10.2417 | 10.2373 | 0.4542 | 0.6999 |

### Comparison by season

| Model | 2024 score MAE | 2024 Brier | 2025 score MAE | 2025 Brier |
| --- | ---: | ---: | ---: | ---: |
| Current ridge | 7.4708 | 0.4533 | 7.4642 | 0.4507 |
| Time-decayed opponent-adjusted ridge | 7.3081 | 0.4315 | 7.4658 | 0.4555 |
| Decayed ratings with season regression | 7.3079 | 0.431 | 7.4767 | 0.4553 |
| Decayed ratings with season and rest | 7.325 | 0.4334 | 7.4737 | 0.4562 |
| Decayed ratings with season, rest, and Elo outcomes | 7.325 | 0.4279 | 7.4737 | 0.4804 |

### Exploratory 2026

The 2026 rows are the 78 completed games in the snapshot. Candidate coefficients are frozen after fitting through 2025; the rating state updates sequentially with completed 2026 results only to score each later row. This is an exploratory retrospective, not a future forecast claim.

| Model | Games | Score MAE | Margin MAE | Total MAE | Brier | Log loss |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Current ridge | 78 | 7.684 | 9.9756 | 11.7756 | 0.4766 | 0.7157 |
| Time-decayed opponent-adjusted ridge | 78 | 7.7571 | 10.2526 | 11.7936 | 0.483 | 0.7251 |
| Decayed ratings with season regression | 78 | 7.7558 | 10.2474 | 11.791 | 0.4829 | 0.725 |
| Decayed ratings with season and rest | 78 | 7.766 | 10.2423 | 11.7756 | 0.4842 | 0.7263 |
| Decayed ratings with season, rest, and Elo outcomes | 78 | 7.766 | 10.2423 | 11.7756 | 0.4726 | 0.9995 |

## Method and limitations

The candidate ratings use exponentially decayed, opponent-adjusted points-for and points-against observations with an 84-day half-life, a fixed four-game league-average prior, and ridge λ=10. Season regression is one fixed scoring-trend feature. Rest uses calendar days since each team's previous completed game. The Elo variant uses fixed initial rating 1500, home adjustment 55, and K=20; it assigns zero probability to ties, so tie-game log loss is intentionally harsh.

The experiment cannot establish causal team strength or calibrated probabilities. It has no injuries, lineups, play style, weather, odds or verified current-QB timing. The 2024–2025 comparison is subject to prior examination, and 2026 is completed-game exploration. Any adoption should therefore require a later genuinely prospective evaluation.

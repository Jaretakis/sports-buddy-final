# Bracket Buddy model comparison

The downloaded Kaggle archive has men's tournament outcomes through 2025 and regular-season results and seeds for 2026. The analysis uses only men's data.

Two logistic models are now available in the app: seeds alone, and seeds plus regular-season statistics. The second uses opponent-adjusted scoring margin, net points per estimated possession, and win fraction. Its features come from the downloaded records, rather than the app's manually entered ratings.

## Historical test

Each test tournament was predicted with a model trained only on earlier tournaments, starting in 2003. No tournament results were used to calculate that season's team features. Regular-season records end on DayNum 132. Seeds are information available when a bracket is filled out. First Four games are included. The 2020 tournament was canceled and has no outcomes in the archive.

| Model | Games | Correct winner | Brier error ↓ | Log loss ↓ |
|---|---:|---:|---:|---:|
| Seeds alone | 268 | 70.1% | 0.1954 | 0.5728 |
| Historical game data | 268 | 70.9% | 0.1943 | 0.5700 |

| Test season | Seed Brier | Historical Brier | Seed log loss | Historical log loss |
|---|---:|---:|---:|---:|
| 2022 | 0.2202 | 0.2280 | 0.6294 | 0.6519 |
| 2023 | 0.2072 | 0.2095 | 0.6055 | 0.6169 |
| 2024 | 0.1948 | 0.1960 | 0.5679 | 0.5666 |
| 2025 | 0.1595 | 0.1436 | 0.4884 | 0.4445 |

The aggregate improvement is small: two additional correct winner picks out of 268. Most probability improvement came from 2025. This does not demonstrate a reliable improvement across seasons. These metrics evaluate individual matchup predictions with the actual opponents, rather than entire generated brackets or ESPN scoring.

The original grade model cannot be compared fairly with these historical tests because its subjective star, injury, momentum, DNA and Cinderella inputs are unavailable for past seasons. It remains selectable and is the initial default. Existing reference grades and notes remain in the app; they are not inputs to the two fitted models. Their accuracy was not verified by this analysis.

## Fitting and app behavior

The model uses a logistic link, no intercept, swapped matchup examples, training-only feature scaling and a fixed L2 penalty of 1.0. Newton iterations solve the convex fit; convergence and probability symmetry are checked. Opponent-adjusted margins are ridge least-squares ratings estimated from each season's regular games, with a home-court term and penalty 10. Estimated possessions use FGA − offensive rebounds + turnovers + 0.475 × free-throw attempts, averaged across the two teams. These settings were fixed before looking at the test scores; no held-out parameter search was performed.

The deployed coefficients are refitted on all available 2003–2025 tournaments. All 64 app teams were explicitly matched to Kaggle names. The data archive contains all 68 entrants, but the app retains its preselected First Four teams; it does not model those play-in choices. The dataset is a March 16 snapshot, not a live feed. No 2026 tournament outcomes are present or used.

Bracket games sample 1,000 Bernoulli trials from the selected model probability and draw a winner from their observed fraction. Displayed percentages use the fitted probability. Matchup Engine shows the exact fitted probability and the favored team. The fitted models do not estimate game scores or apply subjective injury and Cinderella bonuses.

`train.py` regenerates `model-results.json` and `held-out-predictions.csv` from the five CSV files in `data`. The JSON also includes ten-bin calibration summaries; bins have limited sample sizes. No dependencies beyond NumPy and pandas are required.

Source: [Kaggle March Machine Learning Mania 2026 data](https://www.kaggle.com/competitions/march-machine-learning-mania-2026/data), using the ZIP provided by the user. Data and analysis stay local; no files have been published.

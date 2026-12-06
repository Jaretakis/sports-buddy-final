# NFL winner model report

- Generated: 2026-12-06T20:04:35.671661Z
- Source SHA-256: `c4c4be366717ba20013ca9db43036e6393c6d4112bfb14458fbdc9cd662e2c75`
- Data through: 2026-12-03
- Active reviewed model: `ridge` (`winner-v1-ridge-locked-2026-10-28`)
- Selection recommendation (review only): `ridge`
- Active model training cutoff: 2026-01-04
- Active calibration cutoff: not applicable

## Chronological selection (2021–2023)

| Candidate | Games | Brier | Log loss | Accuracy |
|---|---:|---:|---:|---:|
| Ridge incumbent | 812 | 0.229226 | 0.650863 | 0.619458 |
| Regularized logistic | 812 | 0.230369 | 0.654139 | 0.624384 |
| Calibrated regularized logistic | 812 | 0.230817 | 0.655974 | 0.626847 |

Active recipe is pinned to reviewed ridge (winner-v1-ridge-locked-2026-10-28); selection recommends ridge for review only and never changes refresh outputs. Candidate selection uses decisive 2021-2023 games after train through 2018 and separate calibration through 2020. 2024-2025 were previously seen retrospective comparisons; 2026 was excluded from selection.
Selection fit cutoff: 2018-12-30; separate calibration cutoff: 2021-01-03.

Unchanged ridge score-model MAE on completed 2021–2023 games (ties included, n=815): 7.5736.

## Retrospective comparisons (not used for selection)

| Period | Candidate | Games | Brier | Log loss | Accuracy |
|---|---|---:|---:|---:|---:|
| 2024-2025 | Ridge incumbent | 543 | 0.224973 | 0.640711 | 0.637201 |
| 2024-2025 | Regularized logistic | 543 | 0.225245 | 0.641321 | 0.639042 |
| 2024-2025 | Calibrated regularized logistic | 543 | 0.225517 | 0.641922 | 0.635359 |
| 2026 | Ridge incumbent | 179 | 0.220074 | 0.627927 | 0.631285 |
| 2026 | Regularized logistic | 179 | 0.219039 | 0.62569 | 0.642458 |
| 2026 | Calibrated regularized logistic | 179 | 0.217945 | 0.623776 | 0.653631 |

These per-season chronological fits use only prior-season completed games. The results are descriptive and do not select or retune the pinned active recipe.

## Prospective monitoring

State: insufficient · active version: winner-v1-ridge-locked-2026-10-28 · period: 2026-10-29 to 2026-12-03.
Completed: 67 · decisive: 67 · ties excluded: 0 · minimum decisive games: 100.
Prospective Brier: 0.19203508335550956 · log loss: 0.5711947601892504. Historical 2021–2023 selection reference (different cohort, n=812): Brier 0.229226 · log loss 0.650863.
Warning thresholds are Brier +0.02 or log loss +0.05; fixed before prospective results. Insufficient evidence includes a missing reference. Healthy means thresholds were not crossed, not proof of profitability. This is a descriptive drift warning, not a significance, causal, bookmaker or profitability comparison; it never tunes the model.

## Method and limitations

The classifier is standardized L2 logistic regression (fixed λ=1) over lagged eight-game team offense, defense, margin form, game counts, and neutral-site status. A sigmoid layer is fit only on the separate chronological calibration period. Tied games are excluded from binary fitting and metrics; the existing ridge tie mass is retained for the three-outcome display. Score means remain the existing ridge outputs.

Historical per-game model fits use only seasons before each target season. Forecast history appends only games whose kickoff is after generation time and whose actual score is unknown. 2024–2025 were already seen during prior development and are retrospective; 2026 is excluded from selection. Results do not establish profitability. Injuries, weather, lineups, odds and play-by-play efficiency are not inputs.

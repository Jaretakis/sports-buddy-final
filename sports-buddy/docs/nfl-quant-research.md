# NFL moneyline research

The live analysis uses the published winner probabilities. The offline candidate evaluates how well lagged team results predict a decisive home win. Running the research command prints a JSON report and does not update forecasts, history or model selection.

## Reproduce an evaluation

From the project root, use Python 3.12 and a fresh environment. Save the report outside the active model directory.

```sh
python3.12 -m venv /tmp/nfl-research
/tmp/nfl-research/bin/python -m pip install -r sports-buddy/requirements-model.txt
/tmp/nfl-research/bin/python sports-buddy/apps/nfl/model/quant_research.py \
    sports-buddy/apps/nfl/data/games.csv \
    --winner-history sports-buddy/apps/nfl/data/winner-history.json \
    --assume-result-lag-hours 48 --test-seasons 2024 2025 2026 > /tmp/nfl-research.json
(cd sports-buddy/apps/nfl/model && /tmp/nfl-research/bin/python -B -m unittest test_quant_research)
node --test sports-buddy/test/nfl-recommender.test.mjs
```

The nflverse CSV provides Eastern local dates and kickoff times, team identifiers, venue and final scores. A missing kickoff excludes that row. The repository snapshot has no historical final-result publication times. Removing the lag option requires an explicit offset-aware `resultKnownAt` CSV column to use a result. Without that evidence, cohorts can be empty. The optional 48-hour lag is an assumption for sensitivity analysis. Delays and later score corrections can violate it. The JSON records the assumption and missing counts.

Scores filed after a target kickoff cannot affect that target. Games at one kickoff share the same prior state. A score and its pregame Elo update enter history only once their known time is strictly past. All scores, including ties, contribute to team histories. The win classifier and evaluation exclude ties. Franchise aliases such as LA/LAR are normalized.

## Candidate and incumbent

- Each team starts at Elo 1500. Elo uses K = 20, a 400-point scale, and equal venue weighting. The candidate learns a separate home-field coefficient using the training period and a neutral-site indicator.
- Lagged offensive and defensive points use fixed EWMA alpha = 0.30. The first observed game initializes the average. Histories carry across seasons, including postseason games. Old regimes and roster turnover can reduce accuracy.
- Pythagorean strength is PF^k / (PF^k + PA^k) on cumulative prior team points. On the training partition, bounded scalar optimization selects k in [1, 5] by head-to-head Log5 Brier score. Each fold records its frozen exponent. New teams, zero total points, and unknown venue yield missing features. Incomplete cases are excluded from fitting and scoring.
- For test season S, train on earlier seasons through S−2 with results known before the S−1 calibration interval. Fit training means, population standard deviations, and L2-regularized logistic coefficients only there. The penalty is fixed at 1 with an unpenalized intercept. Fit a sigmoid on S−1 logits and results known before S. Score S without refitting. At least 20 training games, 10 calibration games and both label classes in each fitting interval are required. These are fit-availability checks, not staking validation.
- The JSON includes sample sizes, fitted coefficients, scaling, ten reliability bins, Brier score and log loss. Lower Brier score and log loss are better. Calibration-bin counts and mean outcomes show where samples are sparse.
- For a paired comparison, read the earliest saved pregame forecast for the pinned ridge version and exact game ID, teams and kickoff. Use pHome / (pHome + pAway) on decisive games. Both models' matched scores use exactly the same games. Earlier seasons without prospective snapshots show an empty comparison. The candidate is a retrospective kickoff-time evaluation. The archive can predate kickoff by days, so information horizons can differ.

## Analysis equations

For decimal odds D, a successful unit stake returns D−1 in net profit. A loss returns −1 and a verified tie push returns zero. The unconditional EV is pWin × (D−1) − pLoss. The displayed decisive probability is p = pWin / (pWin + pLoss). Break-even is 1/D, the probability edge is p − 1/D, and conditional EV is p × D − 1.

The recommender uses the separately versioned `nfl-moneyline-unconditional-v2` profile. A game must be unscored and in the future. A score or non-pregame state from another book or market on that exact provider event invalidates the event across books. Forecast generation and the results cutoff must fall within eight days. A complete, exact-event two-way moneyline pair from one known book must carry the same provider timestamp within 15 minutes. Each row must explicitly specify `tieSettlement: "push"` and an HTTPS `settlementSource` identifying the reviewed applicable rule. The caller is responsible for verifying provenance. Current Odds API rows alone do not supply it. Only unconditional EV strictly above 2% qualifies. Ranking keeps the highest-return eligible book per side and returns up to five selections.

The selected price's no-vig baseline is its implied probability divided by the sum of both implied probabilities. Market edge compares p with that baseline. For example, +100 and −120 imply a first-side baseline of 11/23. A model assigning 0.60 win, 0.38 loss and 0.02 tie at +100 has unconditional EV 0.22. Simulated results show the mean net return and estimated Monte Carlo standard error from 20,000 seeded trials. The sampling error measures simulation noise only.

Theoretical quarter-Kelly is max(0, 0.25 × (pD − 1)/(D−1)), capped at 5%. The live analysis leaves recommended stake unavailable because the active artifact supplies no reviewed staking validation. Unsupported markets, expired prices and unknown settlement produce no sizing calculation. Missing injury, weather, efficiency and news inputs receive no numerical adjustment.

## Historical prices

The Python helpers accept already sourced NFL market records with explicit teams, event, sport, kickoff, provider timestamp and pregame state. Any supplied retrieval timestamp must also precede kickoff. An optional timezone-aware `now` fixes the observation cutoff for research replay. Invalid closing records leave all three measures unavailable. If all three observations are supplied, bet CLV requires opening time ≤ selection time ≤ closing time < kickoff. Opening movement can be computed without a bet, and a recorded bet and close can be compared when no opening snapshot exists. `market_baseline` validates exact opposing selections, book, event, market, provider timestamp and complementary spread or matching total. `price_changes` compares an actual recorded selection-time decimal price with its closing decimal price for bet CLV. Opening-to-closing uses the opening price in the numerator. Both ratios subtract one. A moved spread produces a separate point change and unavailable price comparison on a mismatched line. Archived data lacking a close stays missing. The CLI never synthesizes historical prices or quotes.

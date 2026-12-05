# NFL learning desk and team logos

Date: 2026-10-28
Project: `final-project` in the existing assignments checkout
Status: Approved by James on October 28, 2026; implemented, tested and independently reviewed locally. Not pushed or deployed.

## Approved direction

James approved improving Sports Buddy with machine learning, a simpler game-first interface, honest market comparisons, permanent prediction history, and controlled retraining. The first numerical release targets NFL game winners, as recommended in chat. James additionally requested team logos. Other sports retain their existing numerical models during this release.

The product goal is to help someone understand a matchup and the price available for it. A forecast, a bookmaker's implied probability, and evidence of a profitable strategy are different claims and must remain distinguishable.

## Current evidence

- The Sports Buddy source is in `final-project`; the PS3 build packages it at `/sports/`.
- NFL uses a versioned ridge score model, with lagged results and a simpler baseline. Its output is a static, dated JSON artifact.
- Existing Python refresh helpers preserve old forecast snapshots before rebuilding results. Existing history helpers require exact game identity, kickoff, and timestamp evidence before grading forecasts or matching pregame bookmaker quotes.
- The current app tests pass: 100 JavaScript tests and 21 Python model tests on October 28, 2026.
- The NFL efficiency candidate previously failed to improve consistently and was not deployed. This release will not silently enable it.
- The hosted Odds API transport already requires Google authentication, protects provider credentials, shares cached responses, and enforces a bounded quota.
- The team catalog contains 32 NFL, 32 NHL, 30 MLB, 362 basketball, and 762 college-football entries. Catalog entries have stable sport/team IDs but do not expose logos. Public ESPN snapshot responses already include many logo references.

## 1. Game-first interface

Add a prominent NFL **Today's Games** entry to Sports Buddy and make it the initial NFL view. Use the title **Today's Games** with a clearly labeled **Next games** group when no NFL games occur on the user's local calendar date. Never present old games as today's slate. Retain the multi-sport home page and all existing workspaces; a home-page action opens this new NFL view.

Each matchup card shows:

- Away and home logos, full team names, kickoff in the user's timezone, and scheduled/live/final state.
- Projected scores, with their original ridge model attribution, and the selected winner model's probability.
- Conditional two-way win probability for moneyline comparisons, with the separate NFL tie probability disclosed. Do not compare an unconditional three-way probability with a two-way bookmaker market.
- Best fresh available moneyline per side, bookmaker, break-even probability, and quote retrieval/update times. Missing or stale odds are explicit.
- Model-versus-market difference expressed in percentage points. Treat this as an experimental difference, not a verified profitable edge or staking recommendation.
- An expandable **Why this forecast?** section listing the inputs actually used, model/version, training/calibration cutoffs, data-through date, and missing inputs. Do not invent injury, weather, goalie, pitcher, or news effects.
- **Track prediction**, **Compare prices**, and a link to the existing NFL workspace/history. Tracking creates a new immutable browser-local entry; it does not place a bet or modify a saved pick set.

Use simple filters: Today, Next games, and team search. Detailed evaluation is behind a **Model performance** section rather than mixed into every card. Mobile layouts stack cards and keep buttons and probability labels readable.

Odds loading remains explicit through the existing protected host transport; ordinary navigation and rendering do not spend provider credits. Use one obvious **Load current odds** action on the new desk. Existing direct-key local mode remains optional; no key is persisted or embedded in public output.

## 2. NFL winner learning pipeline

Keep original score predictions, model version, saved records, and archives intact. Introduce a separate versioned winner artifact and training module rather than changing the meaning of the existing `ridge` model ID. Predicted score means do not change merely because a probability calibration changes.

### Models and features

Use the existing results model as the incumbent comparison. Test a regularized logistic winner classifier using lagged team offense, defense, form, available-history counts, and neutral-site context. Compare a calibrated version using a sigmoid calibration layer fitted on a separate chronological window. No new package dependency is required beyond the existing NumPy runtime for this first candidate; complex tree ensembles are a later experiment if justified.

Features must use completed games strictly before the target date; all games on one date are batched before results update state. Do not fit against schedule rows with unknown results. Ties are handled explicitly: binary training/evaluation excludes tied outcomes, while the app's moneyline comparison discloses the conditional definition. Preserve the existing independently estimated tie mass for presentation.

In this release, inputs that the project does not yet ingest reliably—injuries, starting-lineup availability, weather, play-by-play efficiency and extracted news—remain identified limitations. Additional features require their own timestamped data ingestion and candidate evaluation before inclusion.

### Chronological evaluation and promotion

Use chronological training/calibration/selection partitions. Fix model and calibration settings using only seasons through 2023; use 2024–2025 for a disclosed retrospective comparison. These seasons were already viewed during prior development and are not an untouched future test. Hold 2026 out of recipe selection and report it separately as an exploratory/prospective period according to actual forecast timestamp evidence.

Report sample sizes, binary Brier score, log loss, accuracy, calibration bins, and score MAE for the unchanged score model. Bookmaker comparisons use the identical verified pregame matched-game set and remove the margin from paired same-book moneylines. Retrospective rebuilt forecasts and forecasts recorded before kickoff get separate labels and denominators.

Choose the new winner recipe only if it improves both Brier score and log loss over the incumbent on the declared comparison set, with adequate completed samples. A worse candidate remains visible in the evaluation report but is not selected for cards. If calibration does not help, retain the better uncalibrated candidate or incumbent and label it accurately. Never market an unselected calibration as active.

Regular refreshes refit only a previously evaluated recipe using completed historical rows and a separate recent calibration window. Save the fit cutoff and calibration cutoff. A new recipe or feature set needs a fresh chronological comparison; it cannot be promoted from one profitable week. A prospective monitoring report flags degradation; it does not retune on its own test results or promise continual improvement.

### Public artifacts

Create a small versioned JSON artifact with source checksum, source retrieval time, generated time, data-through date, model/training/calibration metadata, candidate comparison metrics, selected model ID, and game forecasts. Validate probability ranges, sum/conditional definitions, unique identity, finite metrics, and data timing before publication. No personal tracked picks, credentials, account data, or user exports enter the artifact.

## 3. Learn from results without rewriting history

For every tracked forecast, preserve game ID, home/away identity, kickoff, model/version, probability, score projection, input/data timestamp, and actual recording time. Save the price and bookmaker only if present and fresh at tracking time; saving does not imply that a user placed a bet at that price.

When results arrive, join them by full game identity. Never replace saved probabilities or score means with a newer model. Rescheduled/mismatched games remain ungraded until resolved; do not attach a final to a different kickoff. Games already started can be viewed but cannot become new pregame tracking entries. Unknown/missing probabilities or timestamps cannot produce a numeric edge.

Track completed count, Brier score, log loss, and calibration over frozen forecasts. Display the number of comparable games and distinguish browser-local tracking from repository-published historical artifacts. Preserve all existing NFL and other-sport storage keys and schema meanings.

## 4. Repeatable refresh and release

Extend the existing refresh command to stage source download, current results, winner training/report, and future forecast artifacts before publishing a coherent set. Validate all staged output first; an invalid download, fit failure, or schema failure leaves the last valid app files available. Existing archives are append-only and preserve their original bytes/values.

Add a weekly scheduled GitHub workflow plus manual dispatch. It fetches the public NFL result source, runs model tests, rebuilds candidates/artifacts, runs app validation and regression tests, and prepares a reviewable data/model update pull request. It does not deploy a new recipe, change account permissions, buy a historical API plan, or spend Odds API credits. The existing deployment workflow publishes the approved artifact when its update is intentionally landed on main. Surface the artifact's age even when the scheduled refresh fails or waits for review.

This separates automatic collection/training from approval to change a production model. The first implementation is verified locally before a new production release; a scheduled workflow's first remote run must be verified before claiming that scheduled updates are operating.

## 5. Team logos

Provide a shared, sport-scoped team identity/logo resolver. Prefer public logo URLs already supplied by the source feeds; generate a checked-in allowlisted mapping for catalog teams when needed using official public team-directory responses. Do not depend on a school name alone to identify a franchise or silently substitute another team.

Display logos on the new NFL desk, search results, existing NHL/MLB/CFB game cards, and NFL matchup cards where the existing rendering allows a small surgical change. For embedded basketball, add logos through the existing presentation adapter without changing the imported original HTML, probabilities, winners, or model code.

Only HTTPS logo URLs from the known source image host are rendered. Images have fixed dimensions, lazy loading, and an error fallback to team initials. Never hide the adjacent team name when an image fails. Logos are decorative when the adjacent name already supplies the accessible label, and never convey winner/probability state by themselves. Do not persist transient image URLs in prediction saves.

## 6. Test-driven development and acceptance

Write a failing test for each new behavior, run it to confirm the intended failure, implement the smallest production change, rerun, and refactor while green. Use real fixtures and production functions; network responses are injected only at the provider boundary. Test results must not be manufactured from expected metrics.

Required model tests:

1. Changing a future or same-date score cannot alter an earlier feature/forecast.
2. Training, calibration and evaluation windows are disjoint and ordered.
3. A synthetic overconfident classifier can be calibrated using only its calibration set; test outcomes cannot affect calibration parameters.
4. Probabilities are finite and bounded; ties are excluded explicitly from binary metrics; empty samples have absent metrics rather than fabricated zeros.
5. A candidate that loses either required metric is not promoted.
6. Refresh failure preserves the last valid artifact; repeated inputs do not mutate old forecast history.

Required UI/market tests:

1. Local-date Today/Next grouping excludes completed/stale games and handles the NFL offseason with an honest empty state.
2. Moneyline identity includes sport, both teams and kickoff; wrong teams, stale quotes, live quotes and mismatched starts do not create a current pregame comparison.
3. Model conditional probability, tie mass, break-even and percentage-point difference are independently verified with hand-calculated fixtures.
4. Signed-out hosted odds requests remain disabled, keys are absent from the frontend, explicit load works, and failed loads preserve the previous valid quotes and their original age.
5. Tracked forecasts survive reload unchanged; later model/odds updates do not overwrite them; post-kickoff tracking and corrupt-storage overwrite are blocked.
6. Logo URL validation, duplicate abbreviations across sports, unknown teams, broken images and readable adjacent names work without modifying predictions or picks.
7. Existing browser saves, imports, embedded views, Google host bridge and root basketball/cloud bracket flows remain covered by regression tests.

Verification includes the complete JavaScript suite, Python model suite, both app builds, hosted packaging checks, and browser walkthroughs on desktop/mobile. Record actual evaluation results and any candidate rejection in documentation. Do not claim improved accuracy or live deployment solely because tests pass.

## Delivery boundaries

This design adds the first NFL winner learning workflow and logos across the available team views. It does not retrain NHL/MLB/CFB, add player-prop predictions, automate staking or bet placement, change saved-pick ownership, or request new paid services. Those features would require separate model/data evidence and scope.

# NFL Recommender and Analysis Agent

## Goal and approved direction

Sports Buddy becomes an NFL betting research recommender for bettors who want model-supported advice. The primary journey is select a game, see ranked selections, and press Analyze for an automatic evidence-based verdict. No user probability, uncertainty, or bankroll input is required for analysis. NFL alone is in scope until its acceptance tests and human review pass. The desktop shell follows the Figma sidebar concept; phones use a navigation drawer and an agent panel.

Figma concept: https://www.figma.com/design/9U9T19tshcXhcfn983qiyJ

## Observed starting point

The Market Board lists all game-market sides. Its Analyze price action sends the user to Value Lab and requires their own probability estimate. It does not consult the winner model. The new repository's winner-data.json was generated November 11, has a November 9 results cutoff, uses the pinned ridge winner model, and has calibration inactive. Its report explicitly excludes injury, lineup, weather, odds and play-by-play efficiency as numerical model inputs. These limitations must stay visible rather than being covered by confident language.

Existing NFLPicks qualification is deliberately strict: future unscored games, exact teams and kickoff, a complete coherent two-way same-book moneyline pair, verified tie-push settlement, provider prices no older than 15 minutes, forecast/results no older than eight days, and minimum 3% conditional model-estimated return. Preserve these gates and immutable saved prediction history. Current Odds API rows do not establish tie settlement; do not assume it from a bookmaker name.

## Primary experience

The NFL landing screen is Recommendations. Left navigation exposes Recommendations, Games, Market Board, My Picks, Performance and News directly; advanced simulation and settings remain directly reachable in a secondary group. Existing sport switching and original basketball brackets remain usable. URL state identifies both sport and view, survives reload, and supports browser back/forward. Selecting another sport must not retain an NFL recommendation or analysis.

Recommendations offers a game selector (All upcoming or one game), search, data status and a single load/refresh action. It initially renders cached validated results without creating an automatic paid provider request. After sign-in, one explicit refresh retrieves current sportsbook prices through the existing protected backend and loads the published model artifacts. No blank panel on loading, error, missing key, or no qualifying selection.

Show at most five qualified NFL pregame moneyline selections ranked by model-estimated expected return, with deterministic tie breakers by kickoff and identity. Each compact card shows team, game, market, book, quote time, model probability, break-even probability, probability edge, estimated return, and an Analyze button. Positive model value is experimental, not proof of profitability. Do not label a bet a lock or guaranteed.

All Markets remains available for inspecting every line. Spreads, totals, props, and in-play lines may be browsed, but their analysis explicitly says the current winner model cannot support that market. A selected row never silently changes to the opposite team or a different line.

## Quantitative contract

Let D be decimal odds, pW/pL/pT the model's unconditional win/loss/tie masses (sum one). For verified ties returned as pushes, unconditional EV per unit is pW * (D - 1) - pL. Conditional non-tie probability p = pW / (pW + pL), break-even = 1/D, probability edge = p - 1/D, and conditional EV = p * D - 1. Display conditional and unconditional quantities with their definitions, never compare them interchangeably. Existing 3% ranking gate remains on conditional expected return. A high win probability does not imply value at a poor price.

Do not rank when tie settlement is unknown, data is stale, kickoff has passed, scores are present, model probabilities or dates are invalid, event identity is ambiguous, a market has three outcomes, or the quote pair is incomplete. A same-team/same-day match without exact kickoff is insufficient. Return specific exclusion reasons and coverage counts.

Monte Carlo simulations sample win/loss/tie from the validated model probabilities and apply the verified payout rule. Use a seeded generator for reproducibility, 20,000 trials, and show trial count and sampling error. The exact EV equation remains authoritative for ranking; simulation does not create confidence or validate the probability model. Tests compare simulation estimates to analytical values within a documented sampling tolerance. Never reconstruct historical odds or forecasts after results are known.

Confidence is not an invented percentage or a human-entered slider. Show model probability separately from evidence status. Automatic verdicts are Potential value (passes gates), No model edge (supported comparison below threshold), or Unable to assess (missing/stale/unsupported inputs). An uncalibrated model is explicitly labeled experimental; no high-confidence badge or statistical confidence interval is asserted without a justified method and matching evaluation data. Historical accuracy is not the selected bet's chance of success.

## Season data and news

Refresh public NFL schedules and completed results using the existing refresh pipeline, preserving historical predictions, model recipe/version and saved storage. Rebuild features only from information available before the forecast. Publish actual retrieval timestamps and results cutoffs. Advanced-stat feature candidates include lagged EPA/play, success rate, opponent-adjusted efficiency and pressure measures; they cannot become active inputs until chronological evaluation demonstrates a justified improvement against the pinned baseline. Missing advanced statistics appear as unavailable, not zero.

The agent can read vetted news records with source URL, publication/event dates, affected teams, confidence, counterevidence and expiry. Expired news is excluded from current supporting evidence. Distinguish reported facts from inference. Injury or lineup scenarios may be discussed with explicit assumptions. Numerical news adjustments require an independently tested parameterization; no language-model-created point spread shifts or probability bonuses. Initial release explains current quantitative outputs and their missing injury/weather/efficiency inputs honestly. Training a new advanced-stat model is a subsequent reviewed iteration, not a hidden change to the pinned model.

## One-click agent architecture

A selected selection identity is sent to a new authenticated analysis endpoint in the separate Sports Buddy Final Supabase backend. The server resolves authoritative model and quote inputs rather than trusting browser-supplied probabilities. It uses the same deterministic qualification and quantitative functions as the ranking UI. Browser data is a display cache, not an authority for recommendations.

The bounded OpenAI Responses tool loop exposes get_selection_analysis and get_game_evidence with strict schemas. Tool results contain the exact selection, verdict, equations, model metadata, exclusions, source timestamps and allowed news citations. Force quantitative tool retrieval before explanation; reject unknown tool names, malformed arguments, cross-game access and excessive tool rounds. Maximum three rounds and 1,200 output tokens per answer; 30-second deadline, per-user throttling and a shared daily call budget enforced server-side. No arbitrary URL fetching, code execution, secrets access, wager placement or account actions.

The server owns the verdict and numeric fields. The agent writes explanatory text referencing only supplied evidence; it cannot override a rejected selection, change the probabilities or invent sources. Invalid or failed generated responses fall back to the verified deterministic explanation with an explicit Agent unavailable status. A missing OPENAI_API_KEY leaves model analysis functional but identifies the conversational agent as unconfigured. Store API keys only in backend secrets, never VITE variables, browser storage or the repository. Send only the selected public game context and bounded user question to OpenAI; never send Google tokens, account identity, saved private brackets or bankroll data. Responses use store:false.

Desktop Analyze opens the right panel with the selected game attached, an immediate quantitative verdict, and optional agent explanation. Mobile opens the same analysis as a full-width panel with a clear back control. It asks no questions needed to recompute facts the app already holds. Manual Value Lab stays under advanced tools for optional hypothetical calculations and is no longer the NFL Analyze destination.

## Failures and accessibility

Refresh and analysis failures retain last valid data with its age visible and disable current recommendation claims on expiry. Revalidate quote/start times when Analyze is pressed, when tracking a recommendation, and before opening a bookmaker destination. Avoid duplicate submissions and paid requests on navigation. Keep loading/error/no-edge states readable, keyboard reachable and announced through aria-live. Drawer/panel close restores focus to the invoking control; Escape closes transient panels. Bracket workspace can expand by collapsing the right panel; do not shrink or recenter its internal geometry for the NFL layout.

## TDD acceptance gates

1. A hand-checked +100 moneyline with pW=.60, pL=.38, pT=.02 has unconditional EV .22, conditional probability .6122449, and conditional EV .2244898. A -200 quote on that same selection has negative EV despite being the predicted favorite.
2. Fresh eligible candidates sort by expected return, use stable tie breakers, deduplicate same selections across books, and expose the actual best eligible book. Reversing teams, kickoff mismatches, malformed probabilities, unknown settlement, stale data, conflicting quote pairs and in-play rows cannot qualify.
3. Analyze from an NFL Market Board row automatically displays the exact selected side's verdict and evidence without displaying probability/bankroll input fields. Unsupported markets have an explanatory unavailable state; no substituted moneyline.
4. Expired news, unavailable statistics and absent model evaluation never increase confidence or produce invented citations. Seeded simulation converges to analytical EV and cannot replace it.
5. Agent endpoint rejects anonymous access and client-tampered quantitative inputs, enforces budgets/deadlines, bounds tool execution, validates evidence and does not leak secrets. Fake provider responses exercise the real endpoint/tool loop; one controlled live test verifies configuration separately.
6. Refresh preserves historical forecasts and storage keys. Existing Google login, basketball generate/save/edit, sport switching and browser saves still work.
7. Keyboard, reload/back navigation and phone/desktop layout checks pass. No horizontal page overflow on a 390px phone; bracket canvas may scroll within its own region.

## Delivery sequence and boundaries

Commit this spec, obtain review, then commit the implementation plan separately before feature code. Build and observe failing tests first for ranking/automatic analysis; then minimal implementation, backend agent, sidebar integration and regression checks. Keep the first release local/reviewable until tests pass; deployment is a separate final action. Do not modify the original PS3 repository/backend/site or expand to other sports.

The final-project base hash still needs the student's confirmation before its ROUNDS record can be completed. This document does not edit that record or count existing copied features as new rounds.

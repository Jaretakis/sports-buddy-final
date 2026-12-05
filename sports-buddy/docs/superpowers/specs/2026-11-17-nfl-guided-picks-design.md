# NFL guided picks and navigation

Status: proposed design for user review; implementation and deployment pending.

## Scope

Start with NFL in Sports Buddy. Other sports and the basketball app keep their current behavior. Preserve Google authentication, existing browser saves, tracked forecast history, and the reviewed NFL model version. Do not change the unrelated PS5 workflow file currently modified in the checkout.

The user wants fewer tabs, automatic analysis instead of human confidence inputs, and a weekly shortlist of the strongest opportunities. The public label is **Top Picks**, with the subtitle **This week's strongest signals**. Do not call an outcome guaranteed, a must-bet, or a lock.

## Navigation

Expose four NFL tabs in both the hosted wrapper and embedded NFL workspace:

1. **This Week**: upcoming slate, prices, projections, freshness, and relevant updates. Today/next are filters inside this view.
2. **Top Picks**: qualifying NFL moneyline opportunities, ordered by conditional model expected return. Display the qualification rules and an honest empty state.
3. **My Picks**: existing saved selections, building/editing picks, and tracked selections with their outcomes. Keep current save formats and storage keys.
4. **Performance**: existing model evaluation, calibration, and prospective tracking. Distinguish retrospective results from genuinely pregame recorded forecasts.

Move simulations, matchup explanations, team ratings, news, and upset context into expandable game details. Preserve access to existing tools through a secondary Tools menu inside the relevant view; do not silently remove functionality. Put sportsbook comparison within game details rather than a fifth primary tab. Preserve old deep links by translating them to the new view or tool.

## Automatic analysis

Separate three concepts: model win probability, estimated value at the current price, and quality of supporting evidence. Do not collapse them into an invented confidence percentage.

The tested numerical engine computes probability, break-even price, conditional expected return, and qualification. A sourced analysis agent explains supporting factors, counterevidence, and uncertainty. It cannot override numerical outputs or make news-driven probability adjustments. Human confidence sliders are not required for the NFL recommendation flow; preserve any old what-if adjustments inside an explicitly labeled advanced tool.

An actual agent explanation requires an authenticated server-side model connection. Never put model or odds credentials in browser code, request a key in chat, or present deterministic templates as generated agent research. If no model connection is configured, show the numerical analysis and an explicit explanation-unavailable state. Before adding a new model provider or transmitting account data, settle that integration separately. Send only public matchup evidence and aggregate model outputs; do not send bankroll or personal betting history.

Agent output is structured: matchup identity, generated time, cited evidence with publication/event dates, supporting factors, counterarguments, missing inputs, and expiration. Reject malformed output, unsupported citations, and nonmatching events. Render source content as untrusted text. Never fabricate injury, weather, or lineup knowledge. Insufficient evidence is a valid result.

## Top Picks qualification, first release

NFL pregame moneylines only. No props, spreads, totals, parlays, or automated wager placement.

An offer qualifies only when all conditions hold:

- Exact, unambiguous mapping between forecast and provider event, teams, kickoff, and market settlement rules.
- A versioned forecast generated before kickoff, finite probabilities, and no known final result at creation.
- Results cutoff no more than eight days old and forecast generated no more than eight days ago, measured at display time. These are initial eligibility rules, not a claim that eight-day data is optimal; display both dates.
- A complete two-outcome same-book NFL moneyline market, provider timestamps at most 15 minutes old, no future clock mismatch, and kickoff still in the future. No bundled or retrieval-only timestamps qualify.
- Use conditional decisive-game probabilities only for a two-way market whose tie treatment is verified as a push. Exclude unknown tie rules and three-way markets. Do not apply unconditional two-way formulas to three-outcome settlement.
- Conditional expected net return per unit, `p * decimalOdds - 1`, is at least 0.03. Label this **model-estimated value**, not proven profitability. The threshold is a product filter pending evaluation, not a learned optimum.

Deduplicate providers and offers; choose the best current qualifying price for each event/side and show the bookmaker. Show at most five picks, with stable ties resolved by kickoff and event ID. Display model probability, break-even probability, edge in percentage points, estimated return, timestamps, model version, and evidence limitations. A favorite with high win probability is not automatically a value pick.

Recheck time and eligibility on display and before tracking or sportsbook navigation. Expired offers disappear from the shortlist and remain visible as expired in history. Missing prices, stale data, or an empty shortlist must not fall back to old recommendations. State **No qualifying picks** and explain what is missing. No minimum number of weekly recommendations.

## Persistence and operational behavior

Keep historical forecasts immutable. Tracking a recommendation stores the exact model version, forecast generation time, quote identity, bookmaker price and timestamp, eligibility-rule version, and explanation provenance. Regrading uses the stored snapshot, never a current replacement quote. Preserve ties/pushes and unsettled outcomes explicitly. Browser-only sports saves remain browser-only in this release.

Show data age prominently on all four tabs. A successful deployment is not evidence of fresh statistics. Fail closed for Top Picks when source freshness cannot be verified. The existing scheduled refresh opens review pull requests; this redesign does not silently enable automatic merging or deployment of regenerated data.

Do not automatically poll paid odds on every render or tab switch. Reuse a valid fetched response and offer an explicit Refresh prices action; label the refresh time. Shared/server caching must preserve provider timestamps and current authorization checks.

## Implementation boundaries

Primary integration points: `src/originals.js`, NFL desk rendering/bridges in the shared app, `apps/nfl/src/app.js`, existing market adapters, and related styles/tests. Add a pure NFL qualification/ranking module rather than embedding decision logic in markup. Identify the precise host/iframe event interfaces in the implementation plan. Existing authentication and protected odds endpoints are reused.

The local checkout is behind the published NFL update. Reconcile public main before implementation, after confirming open edits are saved; preserve unrelated work. Do not use the older local artifacts to overwrite the newer published data.

## Verification

Use TDD for qualification, ranking, navigation, and history behavior. Cover hand-calculated probabilities/returns; threshold boundaries; both cutoff and forecast age; quote expiry; bad event mapping; tie settlement; duplicate and conflicting prices; unknown market metadata; final and in-play games; missing model output; empty shortlist; and time advancing while a view is open.

Test four primary tabs in the host and standalone NFL app, old-tool/deep-link access, keyboard navigation, mobile layout, unchanged save formats, immutable tracked records, and isolation from basketball/NHL/MLB/CFB. Agent explanations must be tested for source provenance, invalid output, unavailable connection, and expiration. Run existing app/model/integration checks before publishing. Verify live navigation and freshness after an explicitly authorized deployment.

## Release sequence

Review this spec, then write the implementation plan. Build and test locally first. Ask for review of the working NFL experience before production deployment. Expansion to other sports requires the user's later approval.

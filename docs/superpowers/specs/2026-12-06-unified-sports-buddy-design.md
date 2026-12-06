# Unified Sports Buddy product

## User direction and definition of done

Sports Buddy is the product. The main domain must open its recommendations dashboard, not a Bracket Buddy landing page with another Sports Buddy window. Keep Google authentication, private basketball brackets, the existing sports tools, and the approved NFL quantitative engine. Add an accessible follow-up agent panel and finish the navigation, source status and release evidence across NCAA Basketball, NFL, NHL, MLB and College Football. The separate PS3 site and backend remain untouched.

This replaces the earlier product arrangement that kept the bracket app at the root. The user explicitly expanded this release to all five existing sports. Each sport has its own prominent tab and the same recommendations, games, markets, agent, saved-pick and performance experience. NFL-only delivery does not satisfy this release.

## Approaches considered

1. Recommended: one Sports Buddy shell and account session, retaining working basketball components behind an internal basketball route. This preserves tested saves while removing the product split.
2. A root redirect to the current sports page is cheaper but leaves the separate login and basketball experiences intact; it does not satisfy the request.
3. Rebuilding every simulator and backend would discard tested functionality and add unnecessary migration risk.

## One app and navigation

Serve the Sports Buddy shell at `/`. Prominent sport tabs select NCAA Basketball, NFL, NHL, MLB or College Football. A persistent sidebar within each sport provides recommendations, games, markets, analysis, saved picks and performance; NCAA Basketball also provides bracket generation, editing and grading. Changing sport preserves the selected workspace where sensible and clears incompatible quote/chat context. Use the user-supplied Figma Community design as the visual base: https://www.figma.com/design/HH5DRovPVaDuCfnQHhZV41/betting-website--Community-?node-id=0-1 . The inspected Home frame is 1:49, header 1:1140, compact market/content list 1:666 and right chat rail 1:1247. Adapt its charcoal surfaces, rounded cards, compact pill navigation, red primary actions and right-side chat arrangement to Sports Buddy. Retain sport/team accents and accessible contrast. Replace casino-specific content with actual games, model evidence and the agent; do not add deposit/shop/gambling transaction features. This explicit visual reference supersedes the earlier light-palette choice. Use responsive native CSS and existing components, not a new framework. Important tasks are reachable with one navigation action. Advanced research tools remain secondary.

Old `/sports/` links and their sport/view hashes continue to work and resolve into the same product. Google login and callback keep the user in Sports Buddy and restore their intended internal destination. Replace product-facing Bracket Buddy branding, outbound workspace banners and duplicate headers with Sports Buddy language. Account settings, sign-out and login state belong to the shell.

Basketball generation, manual editing, grading, matchup prediction and cloud saves remain accessible inside this navigation. Reuse the existing tested basketball code, but show one visible product header and navigation. No new browser tab or separately branded page is used for these workflows. If a same-origin embedded component remains necessary for legacy code, it is visually integrated and uses the same account; it cannot become a second user-facing product. Backend routes and existing records are not reset or copied.

## Agent panel

Analyze opens the selected game/market assessment in a right-hand panel on desktop and a full-width panel on mobile. Include a visible question field, Send, a small transcript, and suggested questions such as Why this pick?, What are the risks?, and How is EV calculated? Questions go to the existing authenticated analysis endpoint with the exact selected quote; never send private brackets, Google tokens or bankroll information to OpenAI.

The server reloads authoritative evidence for each question through sport-specific adapters. Generalize the NFL analysis route behind a tested sport-aware interface while preserving the existing NFL endpoint for compatibility. The selected sport, event, teams, market, participant, line and quote identity must agree across the client, model and provider; reject cross-sport requests. Each sport’s agent reads only evidence and quantitative outputs supported for that sport. Bound questions to the existing 600-character limit, enforce the existing per-user/shared budgets and 1,200-output-token maximum, and disable duplicate sends while waiting. Each exchange is grounded independently in the selected quote; the UI must not imply the model remembers unsent conversation. Keep conversation in memory only; switching quote, account or sport clears it. Handle expired prices, changed evidence, quota limits and provider failures visibly. Escape all text. The agent cannot override quantitative outputs or invent research.

The existing sentence-selection implementation is restrictive: improve explanations only within verified evidence and the approved numeric contract. Any richer generated response must have a strict schema, cite allowed evidence IDs, and leave numbers/verdicts server-owned. Retain an honest fallback when live AI is unavailable. The OpenAI connection is already verified with the user's saved backend key; automatic recharge was observed OFF. Do not expose or replace the key.

## Quantitative analysis and validation

Keep the implemented decimal conversion, paired-book de-vigging, unconditional EV with tie pushes, deterministic simulation, strict EV >2% qualification and quarter-Kelly research calculation. Clearly distinguish model probability from market no-vig probability, probability edge from EV, and simulation sampling error from model uncertainty. Spreads, totals and props may display real prices but cannot receive unsupported model probabilities in any sport. Implement and test a probability adapter for each sport using its actual available historical data and scoring assumptions; never rebrand NFL outputs as other-sport forecasts. NHL regulation/three-way markets differ from full-game moneylines, MLB and basketball overtime rules differ from NFL ties, and College Football overtime requires its own settlement handling. Paired-book de-vigging must cover the full outcome set for the exact market. Only independently reviewed market settlement rules qualify for recommendations.

Run the existing offline chronological research pipeline and extend its validated interfaces to the available public historical data for all five sports. Use sport-appropriate modeling: basketball and football efficiency/margin or logistic models, hockey goal-rate models with explicit regulation/overtime distinctions, and baseball run-rate models with team and available pitching inputs. Estimate parameters using historical training data rather than copying NFL constants. Keep the current working sport simulators accessible while evaluating replacements. Compare candidate and incumbent performance against appropriate held-out baselines using Brier score, log loss and calibration counts. Check leakage and team sample coverage. Publish the actual validation outcome and model provenance in a compact user-facing Model quality view. Promote no candidate unless the documented evaluation supports it; otherwise keep the incumbent explicitly experimental and withhold actionable stake recommendations. Large model/market disagreements require prominent uncertainty context, not an automatic confidence boost.

Reviewed news retains sources, dates, counterevidence and expiry. No numerical injury/news adjustment can be claimed without historical inputs and separate validation. Expose that limitation clearly per sport. Each adapter reports sample size, data cutoff, model version, evaluation status and unsupported inputs. If a sport has insufficient historical evidence for a market, its analysis and agent must explain that limitation and return no qualifying pick rather than invent confidence. This release does not manufacture missing advanced efficiency or player data.

## Odds loading and bet-slip handoff

The backend odds key is already verified. Fix misleading hosted-mode copy that says to connect a key when the server connection exists. Distinguish signed out, prices not loaded, event required, no coverage, stale prices, quota limits and provider errors. Display source update and retrieval times. Props require an event and market; provide direct clear controls and no invented recommendations. Refresh is explicit to protect provider quota.

A selection can be copied to a readable slip containing game, market, side, line, quoted odds, bookmaker and timestamps. Use only bookmaker links actually supplied and validated by the provider. Label whether a link opens a game, market or selection. Do not promise a prefilled parlay, cross-platform transfer, Polymarket mapping or automatic bet placement without a supported integration. No wagers are placed.

## Test and release gates

Commit this spec, obtain user review, then commit a separate implementation plan before code. Use TDD for root routing, legacy-link compatibility, login return destinations, integrated basketball saves, chat lifecycle/error handling, quote binding, hosted odds status, slip export and model-report presentation. Preserve math, privacy, RLS and save regressions.

Run targeted tests during implementation and complete the relevant root/sports suites, source checks, backend packaging/type checks, Python research tests and production build once for the final code. Check desktop and 390px mobile layouts, keyboard focus, the root dashboard, login/callback, basketball generate-save-reopen-edit, live odds and a small budgeted agent exchange for each sport, plus fixtures that prove a prediction cannot cross sport boundaries. Cover every sport tab on desktop and mobile. Never claim these tests demonstrate profitable betting.

Commit the completed product, update the handoff and deployment record, and push the reviewed feature branch to the public final-project repository after checking for secrets. Deploy the matching frontend/backend to the separate Sports Buddy Final projects and verify the main public URL. Do not merge unrelated coursework or alter PS3. Check final-project submission requirements separately; the student's own-words round record cannot be written by the agent.

## Remaining explicit limits

Tested numerical news adjustments, automatic cross-book parlay transfer and model profitability are not completed by renaming the shell. These require their own historical evidence and provider support. All five sports are implementation scope; validated coverage must be reported honestly for each. This specification delivers one unified all-sports product with five sport tabs, shared usability and agent capabilities, and individually tested quantitative adapters. An unavailable assessment must be tied to an actual data/validation limitation, never an unimplemented sport placeholder.

## Credit constraint

The user reports 14% of their weekly allowance remaining and asks not to exhaust it. Reuse inspected design components and current working logic, keep test runs focused until final integration, avoid broad repeated agent reviews, and checkpoint verified work with exact remaining tasks if completing the release would risk exhausting the allowance. Never present an unfinished checkpoint as the final product.

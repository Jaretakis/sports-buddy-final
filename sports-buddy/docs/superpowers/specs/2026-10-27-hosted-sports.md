# Approved Sports Buddy release

James approved this release in chat on October 27, 2026: add Sports Buddy at
`/sports/` on the live Bracket Buddy site, preserve Google login and basketball
saves, and protect live odds through the backend. New sport saves remain local
to the browser. `ODDS_API_KEY` is a GitHub Actions repository secret.

## Boundaries

- The existing `/`, `/login`, and `/auth/callback` routes and private bracket
  storage remain available. Add an ordinary Sports Buddy navigation link.
- Build Sports Buddy from `final-project`, with its five sport workspaces and
  readability fixes. Preserve all model versions and snapshots.
- Hosted Sports Buddy uses the same Supabase session as Bracket Buddy. Paid odds
  requests require a verified session. The hosted UI never asks for a provider key.
- Publish no provider or service-role credentials in HTML, JS, exports or logs.
- Add GET `/api/odds` to the existing verified backend, restricted to the five
  supported sports, game markets, and the already implemented prop markets.
- Cache provider responses for fifteen minutes, retaining their original retrieval
  time. Enforce durable per-user request and shared provider-credit limits.
  Defaults: ten requests per user per minute, twelve credits daily and 450 monthly.
  Charge conservatively before provider fetch, including failures. A shared cache
  miss lease prevents simultaneous duplicate provider requests.
- Only the Edge Function's Supabase-provided service role can reserve quota or
  read/write the odds cache. Browser roles cannot invoke quota RPCs or alter data.
- The deploy workflow copies `ODDS_API_KEY` from GitHub to Supabase through a fixed
  HTTPS Management API request; values are neither written to disk nor logged.
  Production build variables contain public Auth/API settings only.

## Verification and release

Use failing tests first for auth, validation, cache, quota, secret redaction, hosted
transport and build packaging. Run both app suites, basketball persistence/RLS,
Deno checking, and both builds. Inspect built assets for secret patterns. Push the
approved release and verify the exact deployment commit and public `/sports/`.
Never call the provider with the shared key during anonymous deployment checks.
New tables are additive; rollback keeps private basketball tables and data intact.

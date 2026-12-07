App: https://sports-buddy-final.vercel.app
API: https://uwnqxryyeieposgznlcc.supabase.co/functions/v1/bracket-api
Protected: /api/brackets

## Frontend release — December 6, 2026 (evening)

Commit `42a6b20587db29d3b5f778ed12bbdb54f737d58b` (`main` after merging pull requests #3 and #4) is deployed to the Sports Buddy Final frontend. Vercel deployment: `dpl_9Rq6VvLt7mRQEVMgB1FRfAinDLMK`. It was deployed manually with `vercel deploy --prod`. The CLI was run twice by mistake, so a second production deployment of the same commit also exists; the production alias points at `dpl_9Rq6VvLt7mRQEVMgB1FRfAinDLMK`.

This release changes only the frontend and documentation. Signed-out visitors to Recommendations now see "Live prices needed", with the 15-minute price-freshness rule explained and a sign-in button, instead of an unexplained "No qualifying selections". The backend, Edge Function and database were not redeployed, and no migrations were applied. The new GitHub Actions `Test` workflow passed on `main` for this commit. The served `/sports/` page was checked in a phone-sized browser and shows the new message. Signed-in behavior was not re-verified in this release.

## Release verified — December 6, 2026

Commit `40957564f4a6e680415169c17248b3ac9b00e9d0` is deployed to the separate Sports Buddy Final frontend and backend. Production: https://sports-buddy-final.vercel.app/sports/#nfl?view=recommendations. Vercel deployment: `dpl_E3sj8UznSXPdPv8GjbUduQdULPY2`. The additive `202612060001_nfl_agent_budget.sql` migration was applied successfully; no other pending migrations were applied.

The live backend version matched the commit; anonymous analysis and bracket access returned 401 and production-origin preflight succeeded. Browser verification completed Google sign-in, an explicit protected odds refresh (464 market sides), a five-selection shortlist, and an authenticated exact-selection analysis response. The response correctly reported `Agent unconfigured`; no OpenAI connection or paid OpenAI request was made. Cloud bracket save/reopen still needs its separate manual check. PS3 was not changed.

Large model/market disagreements were observed, including a model-estimated return above 200% on one underdog. These are unvalidated model estimates, not demonstrated betting edges. Calibration and out-of-sample evaluation remain necessary before staking recommendations or expansion to other sports. Recommended stakes remain unavailable. The previously documented expiry and freshness gates still apply.

The earlier local-only notes below describe the pre-release state and are superseded by this release record. Source changes remain on `feature/nfl-recommender`; deployment did not merge or push the Git branch.

## Verified setup and local feature work — December 6, 2026

Google sign-in was observed on the separate Sports Buddy Final site. Its protected live odds request returned 13 NFL events across nine books, including DraftKings and FanDuel, with provider timestamps. The key was checked by secret name only; its value was not read or committed. Authenticated cloud bracket save/reopen has not yet been manually verified on this new database.

The new NFL recommender is local feature work, not the deployed site. The source refresh now has a December 3 results cutoff and preserves the pinned active model and all prior forecast records. Its shared calculation and authenticated `/api/nfl/analysis` implementation are tested locally. The optional OpenAI connection is explicitly deferred. Before releasing, apply the additive agent-budget migration, package the current public data/shared scripts with `npm run version:write`, test the function and frontend, then deploy both artifacts. See [agent configuration and limits](docs/nfl-analysis-backend.md). Do not use a frontend variable for an OpenAI or odds provider secret.

The existing production API still reflects the deployed base. In particular, older cached odds may lack the source metadata required by the new recommender and are intentionally ineligible until a reviewed backend release and refresh. Local UI tests use clearly identified fixtures for positive-edge cases; production code contains no demo recommendations.

## Final-project setup — December 5, 2026

The separate Vercel frontend and Supabase database are deployed. All eight application tables have RLS enabled. The deployed API version is `ac330606819a83ef7056ebb590865b26eba5a2b0`. Anonymous and invalid-token private requests return 401; production-origin preflight succeeds and an untrusted origin is refused. James explicitly approved application-level session verification with gateway `verify_jwt = false`. The handler verifies users through Supabase Auth before private access.

Google-provider credentials and the new backend’s `ODDS_API_KEY` still need configuration. Authenticated save/reopen and live odds have not been verified on this new deployment. No owner has been assigned in the new database. The base is not ready to name in ROUNDS.md yet.

The retained PS3 notes below describe the source application’s historical setup, not verification of this new project. The old PS3 site and backend were not modified.

## Hosts

Vercel serves the Vite-built frontend. Supabase Auth provides Google sign-in, the `bracket-api` Edge Function verifies access tokens, and Supabase Postgres stores private and featured brackets. The source app lives in `ps3/` in this private assignments repository. Only built browser assets are published.

## Settings

| Setting | Location | Purpose |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Vercel production build and ignored local `.env.local` | Public Auth project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Vercel production build and ignored local `.env.local` | Public browser key, restricted by RLS |
| `VITE_API_BASE_URL` | Vercel production build and ignored local `.env.local` | Public backend base URL |
| `ALLOWED_ORIGINS` | Supabase function settings | Exact production and localhost origins |
| `SUPABASE_URL` | Supabase-provided backend runtime | Auth and database project URL |
| `SUPABASE_ANON_KEY` | Supabase-provided backend runtime | Client key; database requests also carry the caller's verified token |
| Google OAuth client ID and client secret | Supabase Authentication Google provider, entered by James | Google registration credentials; secret never goes in browser code or Git |
| Site URL and redirect allowlist | Supabase Authentication URL Configuration | Approved application return URLs |
| Authorized origins and redirect URI | Google Auth Platform Web application client | Frontend origins and hosted Supabase Auth callback |
| Google audience/test users | Google Auth Platform Audience | Accounts permitted while the registration is in testing |
| `SUPABASE_ACCESS_TOKEN_1` | GitHub Actions secret, mapped to `SUPABASE_ACCESS_TOKEN` inside deployment | CLI migrations, backend deployment and provider-secret setup |
| `VERCEL_TOKEN` | GitHub Actions secret | Tested frontend deployment |
| `ODDS_API_KEY` | GitHub Actions repository secret, copied to Supabase runtime | Protected live sports odds; never a Vite/browser setting |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase-provided backend runtime only | Access to the private odds cache and quota RPCs; never used for user bracket queries |
| `SUPABASE_PROJECT_REF` | GitHub Actions variable | Production project identifier |
| `VERCEL_ORG_ID` | GitHub Actions variable | Vercel organization identifier |
| `VERCEL_PROJECT_ID` | GitHub Actions variable | Vercel frontend identifier |
| `API_BASE_URL` | GitHub Actions variable | Public backend URL for release verification |
| `GITHUB_SHA` | GitHub-provided CI environment | Exact commit embedded into the backend version module |

The pinned Supabase CLI uses its authenticated login role to apply migrations; the database password is not required by this workflow. It stays with James in the Supabase account. The final application backend does not use a service-role credential.

## Permissions

| Level | Allowed actions | Server/database enforcement |
| --- | --- | --- |
| Visitor | Run the simulator, use reference tools, read public `/api/version` | Private/featured/account routes return 401 without a verified session |
| Google user | Save, list, reopen, edit picks, rename and delete own brackets; read featured brackets | Verified user ID plus RLS; another user's private UUID returns 404 |
| Owner | All regular-user actions; publish a copy of own saved brackets and manage own featured copies | Trusted `app_owners` membership; regular-user owner actions return 403; ownership cannot be transferred |

The owner cannot access anyone else's private saved brackets. Clients cannot write the owner-membership table. Owner assignment is an explicit administrative step, never an automatic first-user rule.

## Data and release behavior

Private saves store the complete bracket snapshot, prediction model, season and schema version. Reopening restores exact picks without new random draws. Signing out clears private data from the screen. The Part A shared table is preserved separately; its rows are not silently assigned to an account.

**My Brackets → Edit** loads a private save into Build My Bracket. **Save changes** sends a validated full-record PATCH to the same private ID, and **Save a copy** creates a new row. Changing an early winner clears dependent picks; all 63 winners must be complete before saving. Edits keep the source prediction model and unchanged games' probabilities. The historical model still supplies the builder's grade. Requests delayed across an account switch or newer builder edits cannot restore stale picks. Like existing renames, concurrent changes to the same save use the last successful write.

Production migrations are additive. Hosted Postgres is independent of frontend/function artifacts, so deployment does not reset saves. This repository's GitHub Actions workflow (`.github/workflows/test.yml`) runs seven separate checks on every push and pull request: ESLint (warnings appear as line annotations), the frontend/backend tests, the sports workspace tests, the source and data checks, the Python NFL model tests, a Deno type check of the backend function, and the production build. It does not deploy. Vercel Git auto-deployment is disabled, so production deployments are made manually. Previews have no production settings.

## Verification status — October 12, 2026

- Frontend HTTPS URL is deployed; Supabase database migrations and authenticated function are deployed.
- Live `/api/version` returns a deployment commit and `/api/brackets` without sign-in returns 401.
- Google sign-in has been observed on localhost and on the public app. James reported that a friend also signed in with Google; that account's owner-denial check is still pending. Supabase's Site URL and exact production/local callback allowlist have been saved and verified in the dashboard.
- Local tests cover all three unchanged model outputs, exact reopening, save failures, duplicate requests, stale-session data, cross-user RLS, owner denials and HTTP persistence across backend restart.
- A Google-authenticated browser saved `PS3 verification bracket` through the live backend. Supabase host logs show POST `/api/brackets` returning 201 at 14:11:32, followed by private-list reads returning 200. Credentials and request bodies were not included in the captured log record.
- After redeploying both frontend and backend, that same bracket reopened with matching picks, model and summary (Duke champion, four first-round upsets). The host logs and browser confirmed the save/read requests.
- GitHub deployment variables and secrets are configured. Main-branch releases passed for the custom builder, score predictor and publishing-access probe. The workflow verifies the live backend commit before deploying the frontend. The class showcase PR is open with passing checks: https://github.com/umsi212F2026/student-showcase/pull/4. Its projectUrl matches App; githubUrl is omitted because the assignments repository is private.
- James explicitly approved assigning his current Google account as owner. The account was identified through the authenticated app's Account details and added to `app_owners`; the user directory was not queried. A live role/action check and a classmate's 403 check complete verification.

Use **My Brackets → Account tools → Check publishing access** for the live authorization test. It sends an empty JSON body to POST `/api/featured`: a regular user's request is refused with 403; an owner's request reaches title validation and returns 400. The invalid payload cannot publish a bracket. The app displays the result without exposing credentials. Have a classmate sign in and confirm the 403 result.

This document records current setup; it does not claim PS3 is complete.

## Sports Buddy release — October 27, 2026

James approved serving Sports Buddy at `/sports/` while retaining the basketball
homepage, Auth callbacks and private bracket APIs. `npm run build` packages only
public Sports Buddy assets, with a separate Google-auth host entry. Sports Buddy
and its embedded basketball/NFL saves remain local to the browser; the original
homepage keeps the existing per-user cloud basketball saves.

Set the repository secret at
[GitHub Actions secrets](https://github.com/Jaretakis/si212-assignments-Jaretaki/settings/secrets/actions):
name **`ODDS_API_KEY`**, value **the provider key only**. The deployment step sends
the key in a fixed HTTPS Management API request body; it is never written to disk,
passed on the command line or printed. Failures report only the HTTP status. The
Supabase deployment token needs **Edge Function Secrets: Write**
(`edge_functions_secrets_write`). No `VITE_` variable contains this secret.

`GET /api/odds` requires the same verified Google session as the bracket APIs.
The endpoint allows only the implemented sport/market combinations, with a 12s
upstream timeout and a bounded response. An additive migration creates service-role-only
cache and quota tables/RPCs. Shared cached prices retain their retrieval time for
15 minutes; failed upstream attempts still consume a conservative reservation.
Defaults are ten requests per user per minute, twelve provider credits per UTC day
and 450 per UTC calendar month. Board requests reserve three credits, props one.
These bounds protect a starter quota, including across function instances. They do
not account for requests made with the same key outside this app.

Rollback: deploy the previous application commit; do not remove or reset private
bracket data. The additive odds tables can remain unused. Verify `/api/version`,
anonymous `/api/odds` returns 401, the `/sports/` page loads and existing basketball
save/reopen works. Authenticated live provider responses require a signed-in browser
and are reported separately from offline regression results.

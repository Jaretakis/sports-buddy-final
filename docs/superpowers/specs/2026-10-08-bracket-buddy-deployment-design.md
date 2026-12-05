# Bracket Buddy deployment design

## Approved direction

Deploy the existing PS3 Bracket Buddy frontend on Vercel, use Supabase for the backend and Postgres database, and add Google sign-in through Supabase Auth. Each signed-in user manages private saved brackets. The owner manages featured brackets for other signed-in users to view. The user approved this direction in chat on October 8, 2026. This document makes that direction concrete for review before the implementation plan.

Project: `assignments/ps3/`. Specs and plans for this project live under `ps3/docs/superpowers/`. Existing PS2 work stays as submitted.

## Scope and user experience

Keep the current simulator, three model options, matchup engine, team grades, style comparisons and export. Preserve the basketball calculations and embedded model data. Add account and saved-bracket controls without rebuilding the whole interface in React.

Visitors can run the local simulator and inspect reference information. Sign-in is required to save or retrieve personal brackets and view featured brackets. A visitor choosing Save sees a sign-in prompt; dismissing it preserves the current bracket. Do not start an automatic redirect that would lose an unsaved simulation. Signing out clears personal saved-bracket lists and account information from the screen.

A signed-in user can save the generated bracket with a name, reopen it, rename it and delete it. Saving records the full bracket snapshot, selected model, tournament season and creation time. Reopening restores the snapshot and model choice rather than generating new winners. The app substitutes the user's display name in its title, with a generic Bracket Buddy fallback; it must render account names as text, never as HTML.

The owner can publish a copy of one of their own saved brackets to the featured collection, rename it and remove it. Featuring creates an explicit copy; later changes to the private original do not change the published snapshot. The owner does not get access to other users' private brackets. Saved snapshots are examples of the simulator's output, not official tournament results.

On failed saves, preserve the current simulation and display a useful retry message. Never display a success confirmation until the backend confirms the write. Disable repeated submissions while a request is pending. Expired sessions require sign-in again. Reopening a snapshot with an unsupported season or schema version produces a clear message rather than a partial bracket.

## Architecture

Vercel serves a Vite-built static frontend. Vite bundles the Supabase browser client and emits only browser assets to `dist/`. Source analysis files, ignored raw CSV data, server code and documentation must not be published as static assets. The current HTML remains the application's entry point; account and persistence modules are separate files.

Supabase Auth handles Google OAuth, session refresh and logout. A Supabase Edge Function named `bracket-api` provides the application's HTTP API. Supabase Postgres holds saved and featured bracket data. The frontend sends its Supabase access token in an Authorization Bearer header to protected routes. The function verifies the token using Supabase Auth and executes database requests with the caller's token, so row-level security remains active. It does not trust decoded claims without verification or user IDs supplied by the browser.

The backend base URL is the Supabase function URL ending in `/functions/v1/bracket-api`. Its routes have `/api/` paths relative to that base. For example, the grading version route is `{API}/api/version`; the protected path documented in DEPLOY.md is `/api/brackets`.

The function gateway must allow the public version request; authentication is enforced inside the function on every other application route. OPTIONS preflight returns no application data. CORS permits only explicitly configured localhost and live frontend origins, and headers Content-Type and Authorization. CORS is not used as an access-control substitute. Use the official Supabase Auth token-verification interface supported by the pinned client version.

## Data and authorization

Use versioned SQL migrations committed in `supabase/migrations/`.

| Table | Fields and constraints |
|---|---|
| `saved_brackets` | UUID id; user_id UUID referencing auth.users; title text of 1–100 trimmed characters; season integer; model text restricted to original, historical_logistic or seed_only; schema_version integer initially 1; snapshot JSONB; created_at and updated_at timestamps |
| `featured_brackets` | UUID id; title; season; model; schema_version; snapshot JSONB; published_by UUID referencing auth.users; created_at and updated_at timestamps |
| `app_owners` | user_id UUID referencing auth.users, primary key; provisioned by a trusted administrator, never writable through the public API |

RLS is enabled on all three tables. Users may select, insert, update and delete only saved_brackets rows whose user_id equals auth.uid(); updates cannot change ownership. Authenticated users may read featured_brackets. Only an app_owners member may create, edit or delete featured_brackets, and published_by must match the authenticated owner. Clients cannot add themselves to app_owners. A narrowly scoped database function checks owner membership without exposing the owner table or depending on user-editable profile metadata.

The API independently checks session identity and owner status, returning 401 for a missing or invalid session and 403 for an authenticated non-owner attempting an owner action. Accessing another user's private bracket returns 404. Database policies also prevent equivalent direct database API requests, including owner spoofing and role escalation.

No separate users table is necessary: auth.users supplies account identities. User display names are presentation metadata, never authorization evidence. Private list queries return metadata rather than all snapshot bodies.

## HTTP contract

| Method and path | Behavior |
|---|---|
| GET `/api/version` | Public; returns `{ "commit": "<deployed commit SHA>" }` from a build-generated module |
| GET `/api/brackets` | Signed-in user's private bracket metadata |
| POST `/api/brackets` | Saves `{title, season, model, schema_version, snapshot}`; server sets user_id |
| GET `/api/brackets/:id` | Retrieves one owned saved bracket, including snapshot |
| PATCH `/api/brackets/:id` | Changes title only; server updates updated_at |
| DELETE `/api/brackets/:id` | Deletes one owned saved bracket |
| GET `/api/featured` | Authenticated read of featured bracket metadata |
| GET `/api/featured/:id` | Authenticated read of a featured snapshot |
| POST `/api/featured` | Owner only; accepts `{saved_bracket_id, title}` and copies the owner's saved snapshot |
| PATCH `/api/featured/:id` | Owner only; changes featured title |
| DELETE `/api/featured/:id` | Owner only; removes featured copy |
| GET `/api/me` | Verified account id and server-derived is_owner boolean |

Use JSON responses and consistent `{error: {code, message}}` failures. Reject unsupported methods with 405, unknown routes with 404, malformed requests with 400, and payloads larger than 256 KiB with 413. Validate UUIDs, season 2026, allowed models and schema version 1. Validate the snapshot against the current SR structure: four named regions, required round game counts, two semifinals and one champion, valid known team names and seeds, winner/loser membership, finite probabilities in [0,1], and consistent progression. Do not accept arbitrary strings to be rendered as markup. Log request IDs, method, route and status; omit tokens, bracket bodies and personal account data.

## Google login configuration

James registers a Web application OAuth client in Google Cloud and configures its consent screen and audience. Request only openid, email and basic profile scopes; no Drive, Calendar or other Google data. Google returns to the production Supabase project's `/auth/v1/callback`. Supabase then returns to the frontend's `/auth/callback` route. The same hosted Auth project can serve localhost frontend testing, with separate frontend return URLs on the Supabase allowlist; automated tests use the separate local Supabase stack.

Local frontend return URL: `http://localhost:5173/auth/callback`. Production frontend return URL: the verified Vercel production origin plus `/auth/callback`. Google authorized callback: the actual production Supabase project's `https://<project-ref>.supabase.co/auth/v1/callback`. The exact hosted URLs are recorded after project creation, not invented in documentation.

Use a PKCE sign-in flow and exchange the returned authorization code through the Supabase client. Serve the callback through the frontend route fallback. Allow only approved app return paths. Google client ID and secret are entered by James directly into Supabase's Google provider settings; the secret is never placed in frontend code, Git or chat. James performs credential entry and consent steps in his account.

## Environments and settings

Production has its own hosted Supabase project and database. Automated tests use local Supabase with a disposable test database, not production. Preview deployments must not write production data; omit production Supabase configuration for previews unless a separate staging project is explicitly configured. In unconfigured previews, show an unavailable-account-features message while preserving the simulator.

| Setting | Location and purpose |
|---|---|
| `VITE_SUPABASE_URL` | Frontend build setting; public project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Frontend build setting; public client key, constrained by RLS |
| `VITE_API_BASE_URL` | Frontend build setting; public Edge Function base URL |
| `ALLOWED_ORIGINS` | Supabase function setting; explicit frontend origin allowlist |
| `SUPABASE_URL` and platform-provided client key | Supabase function runtime; create caller-scoped database client |
| Google client ID and client secret | Supabase Auth Google provider settings, entered directly by James |
| `SUPABASE_ACCESS_TOKEN` | GitHub deployment secret for Supabase CLI |
| `SUPABASE_DB_PASSWORD` | GitHub deployment secret for CLI migration operations |
| `SUPABASE_PROJECT_REF` | GitHub deployment setting identifying production |
| `VERCEL_TOKEN` | GitHub deployment secret for Vercel CLI |
| `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` | GitHub deployment settings identifying the frontend |

The application backend does not need an admin/service-role key. Deployment credentials are never included in the browser build. James enters secret values directly into provider or GitHub settings, not into chat or committed files. Local .env files remain ignored. Generated local Supabase test credentials are used only by local tests. Documentation lists setting names and destinations, not secret values.

## Deployment and durable data

Deploy from the assignments repository with Vercel root directory `ps3`. A GitHub Actions workflow runs on pushes to main and relevant pull requests. Pull requests run tests without production secrets or production writes. Main runs the same tests, applies additive production migrations, deploys the Edge Function, builds the frontend with production settings, and deploys the tested frontend artifact to Vercel. Use one workflow with serialized production deployments; do not let independent Vercel Git production deployments bypass the test gate. Configure the Vercel project accordingly.

Generate a version module inside the Edge Function deployment from GitHub's exact GITHUB_SHA. It is packaged with the function; do not rely on an environment variable that may become inconsistent with running code. The workflow checks the deployed backend version matches the triggering SHA before releasing the frontend. Fail deployment if tests, migrations, backend verification or build fail. A frontend release is not atomic with the backend; additive API/schema compatibility prevents the previous frontend from breaking during the transition.

Postgres rows survive frontend and function redeploys. Production migrations never reset the database or drop user data. Future migrations use additive changes and explicit data migration steps. Test saved data before and after redeployment. Keep deployment logs readable through the host CLI once James signs in; redact credentials.

The user requested Google login directly. This design targets PS3's final Google authentication state rather than introducing a shared-password phase. PS3 recommends basic auth as Part A and says to review the plan before building; this document does not claim those preliminary activities have been completed.

## Verification and completion criteria

- `npm start` starts the frontend on localhost:5173. README documents the local Supabase startup command and prerequisites separately.
- `npm test` runs application unit tests; a separate documented integration command runs HTTP and RLS tests against local Supabase. CI runs both and builds the frontend.
- Exercise saved bracket CRUD through the application's HTTP API, stop and restart the backend process, then read the saved bracket back; do not prove persistence by writing directly with SQL.
- Two test users cannot read, modify or delete one another's private data. Test direct database access as well as API access. Test attempts to change user_id and self-promote to owner.
- Missing, expired and invalid tokens receive 401. A regular user's owner action receives 403. `/api/version` works without sign-in.
- Owner featuring copies only an owned bracket. Removing or renaming the private original does not alter the featured copy.
- Browser verification covers Google callback, logout, expired session, failed save, private reopening, title rendering and current simulator behavior.
- Live verification confirms HTTPS frontend, actual Google sign-in, owner/non-owner enforcement, exact commit SHA, request logs and saved data surviving a second deployment.
- `DEPLOY.md` has actual App and API URLs and Protected: /api/brackets as its first three lines, followed by settings and role tables. Create it with real values after host setup.
- Submit the class showcase PR only after the live app checks pass. Use the verified App URL and omit githubUrl for this private assignments repository. Public display name is confirmed with James before publishing the card.

## Sources checked during design

- [Supabase Google sign-in](https://supabase.com/docs/guides/auth/social-login/auth-google)
- [Supabase redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)
- [Supabase row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Supabase Edge Function authorization](https://supabase.com/docs/guides/functions/auth)
- [Supabase automated testing](https://supabase.com/docs/guides/deployment/ci/testing)
- [Vercel Git deployment](https://vercel.com/docs/git)

Recheck SDK and CLI syntax against these official sources when pinning implementation dependencies. This spec approves the design; it does not assert that accounts, secrets, deployments or OAuth registration already exist.

# Deployment design confirmation and behavior checks

Reviewed October 8, 2026 using the pinned Superpowers brainstorming self-review: placeholders, internal consistency, scope and ambiguity. The user approved the written deployment design and specifically asked that the app continue functioning as it does now for each user.

Read together with [the approved deployment design](2026-10-08-bracket-buddy-deployment-design.md). This review clarifies implementation and acceptance criteria; it does not change the selected hosts or approved features. Application source has not been modified by this review.

## Conclusion

The architecture is suitable for the requested app: Vercel serves the frontend; Supabase runs the protected API, Google authentication and persistent Postgres storage. The current simulation engine stays in each user's browser. Authentication and saving are added around that engine. The design is ready to become an implementation plan with the clarifications below.

The review does not establish that a deployment already works. Google registration, provider settings, production URLs, database migrations, tests and live verification remain implementation work.

## Preserve current behavior for each user

| Current feature | Required behavior after deployment | Verification |
|---|---|---|
| Three model choices | Same default, coefficients, inputs and probability rules; each browser selects its own model | Fixed random sequence gives matching results before/after integration for each model; compare fitted probabilities for the same teams |
| Full simulation | Same 64 teams, region matchups, semifinal pairings and 63-game progression | Validate all rounds and advancement; run every model in the browser |
| Re-simulate and Reset | New simulations remain probabilistic; Reset clears the working bracket without deleting database saves | Run twice, reset, reopen a saved bracket, and confirm saves remain |
| Matchup Engine | Same team selection and probability presentation; original-model score display retained | Exercise original, historical and seed-only matchups, including swapped teams |
| Team Grades and Style Matchups | Existing information and interactions remain available | Visit both tabs and exercise selections before and after sign-in |
| Upset Alerts and summary stats | Recomputed from the currently generated or reopened snapshot | Compare champion, upset count, Cinderella label and alert details |
| ESPN export | Same guide, pick sheet and copy text using current picks | Compare exported picks before save and after reopening |
| Account independence | One user's model, current simulation and saved list do not change another user's browser | Two browser sessions choose different models, simulate, save and rename independently |
| Persistence | Saved picks and model survive logout, backend restart and redeployment | Retrieve through the app API after each event and compare snapshot contents |

Random brackets need not produce the same winner on separate ordinary runs. Preservation means retaining the probability calculations, sampling rules and features. Regression checks compare a controlled random sequence or the exact fitted probability rather than demanding identical random outcomes from two independent users.

## Clarifications for implementation

### 1. Preserve drafts across Google sign-in

The current app stores `SR` only in memory, so a full-page OAuth redirect would otherwise erase it. Immediately before an explicitly requested sign-in, store a versioned working draft in sessionStorage: snapshot, model, title and whether it came from a known signed-in account. Preserve the PKCE verifier using the Supabase client's supported storage. After successful callback, validate and restore the draft without running the simulator or automatically saving to the database.

An anonymous generated draft may be restored for the account completing that sign-in. A draft loaded from a private saved bracket may be restored only for the same verified account. Clear drafts after successful restoration, explicit discard or logout. Handle unavailable sessionStorage by explaining that the bracket cannot be preserved before navigation. Canceled/error callbacks offer recovery on the same browser tab. Never put tokens into custom draft storage or URLs.

### 2. Reopen all derived UI consistently

Set the selected model first, then assign the validated saved snapshot to `SR`, then restore the bracket view, statistics, upset alerts and export availability through one shared display routine. The existing model-change handler resets SR; do not call it after restoring the snapshot. Extract display-only logic from runSim if needed, preserving simulation calculations and sampling order. Reset remains a working-state action and does not delete saved rows.

### 3. Clear private state when the account changes

On logout or a different session identity, clear the personal saved list, any open private saved snapshot, owner controls and account-bound drafts. Prevent a request started under the previous account from populating the new account's screen when it resolves. Include the initiating account id in request-state checks. Do not cache personal API responses in a shared server cache or service worker. Database ownership always comes from the verified session, never the browser's request payload.

The published model and team data are intentionally common to everyone. Personal selections and results are not global server variables. Other users changing their model or saving brackets must not affect the current user's simulation.

### 4. Validate snapshots at both rendering and storage boundaries

The API validates saves, but an authenticated user may also call Supabase's database API directly. RLS protects ownership; it does not by itself validate arbitrary JSON content. Database constraints must enforce title length, season/model/schema restrictions, JSON object type and size limits. The frontend validates a retrieved snapshot before using it in existing HTML renderers, including checking every team name against the known roster. Unknown fields are discarded; malformed snapshots fail gracefully. Render user-controlled titles and profile names with textContent.

Owner membership checks use a carefully scoped security-definer function with a fixed search_path and qualified table names. The function checks only the current auth.uid(), accepts no arbitrary user id, and exposes no owner table contents. Public clients cannot insert owner memberships. After the owner completes Google sign-in, James grants that exact auth.users UUID through the trusted Supabase SQL dashboard; there is no first-user-becomes-owner rule.

### 5. Make public version and protected API routing explicit

Only exact GET /api/version and OPTIONS bypass application authentication. Validate tokens before returning data on every other recognized API route; test missing, expired and invalid tokens. The API base remains the bracket-api Edge Function URL; Protected: /api/brackets is relative to it. The frontend callback fallback must not intercept backend API requests.

The combined public-version/protected-data function requires application-level token verification because the gateway must admit anonymous version requests. Treat this as a documented route design, not as a workaround for authentication failures. Check the behavior against the pinned Supabase client and current Edge Function documentation during implementation.

### 6. Keep production release gates and account setup concrete

Use GitHub Actions with vercel build --prod followed by vercel deploy --prebuilt --prod after tests, migration checks and backend version verification pass. Disable competing Vercel Git production deployment triggers. Package GITHUB_SHA in the backend version module explicitly: prebuilt deployments do not supply all Vercel system build variables automatically. Keep database migrations additive and do not cancel an in-progress migration/deployment when a newer commit arrives.

Google's authorized callback is the hosted Supabase /auth/v1/callback URL; Supabase's allowlist includes the localhost and production frontend /auth/callback URLs. Configure the Google audience so the intended classmates can sign in, and test with a separate non-owner Google account. Record actual URLs after host setup. Production browser settings contain only the public project URL, publishable key and API base; administrative deployment credentials and Google's client secret remain outside browser assets and Git.

## PS3 requirements check

| Requirement | Design coverage |
|---|---|
| Hosted frontend, backend and relational database | Vercel frontend, Supabase Edge Function and production Postgres |
| Data survives redeploy; production database separate from tests | Hosted durable Postgres, additive migrations, disposable local test stack |
| Deploy waits for tests | Main deployment workflow runs unit, HTTP/RLS integration and frontend build checks before release |
| Public /api/version matches running commit | Build-generated backend SHA, verified before frontend production release |
| Google sign-in and two authorization levels | Supabase Auth; member and owner enforced by API and RLS |
| Secrets documented by name and destination | Settings table; dashboard/GitHub secret entry performed by James |
| DEPLOY.md and showcase | Actual verified URLs and role table after setup; showcase after live checks |
| Part A and Part B process | User requested Google directly; final-state design is approved. The optional recommended shared-password stage and coursework activities are not claimed complete |

The design contains no unresolved architecture choice requiring a repeat approval. The next workflow step is writing the implementation plan, with these acceptance checks included. Before building, PS3 calls for reviewing that plan and its answers about persistence, production isolation, secrets, test gates, OAuth registration, redirect URLs and scopes.

## Official references checked

- [Supabase Google sign-in](https://supabase.com/docs/guides/auth/social-login/auth-google): provider registration, required identity scopes and callback configuration.
- [Supabase Edge Function authentication](https://supabase.com/docs/guides/functions/auth): distinction between public and user-authenticated handlers.
- [Supabase row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security): database enforcement of caller-specific access.
- [Vercel deployment through GitHub Actions](https://vercel.com/kb/guide/how-can-i-use-github-actions-with-vercel): build/deploy separation, prebuilt artifacts and system environment caveats.

# Part A execution scope

The user's instruction to complete Part A selects the initial shared-password deployment stage. Execute in the existing PS3 folder on branch ps3-part-a-deployment. The approved final Google-login design remains the Part B target.

1. Preserve the existing simulator with deterministic regression tests for all three models.
2. Add a Vite frontend build, shared-login controls and saved-bracket CRUD without changing simulation calculations.
3. Implement Supabase Edge Function routes protected by HTTP Basic authentication. GET /api/version is the exception expressly required to be public by PS3; OPTIONS returns only CORS preflight metadata.
4. Use a separate part_a_brackets Postgres table. Enable RLS and revoke access from anonymous/authenticated database clients. Only the server's platform-provided service-role client accesses this temporary shared collection after the Basic authentication gate. This server-only credential is required for Part A because there is no Supabase user identity yet; replace this adapter with caller-scoped authorization in Part B. Never send the service credential to the frontend.
5. Store BASIC_AUTH_USERNAME, BASIC_AUTH_PASSWORD and ALLOWED_ORIGINS in Supabase function settings, entered by James. Browser-entered credentials stay in memory and are cleared on Disconnect; never store them in localStorage, files or logs.
6. Test validation, Basic auth, CRUD, frontend restoration and backend restart persistence against Postgres. CI repeats tests on a disposable local Postgres instance, and gates main deployments.
7. Provision Vercel frontend and Supabase backend/database once account access exists. Deploy, push a visible change, reopen previously saved data after redeploy and inspect request logs. Record verified live URLs in DEPLOY.md only after deployment.

## Four plan-review answers

- Data survives redeploy because production Postgres is independent of the frontend/function artifacts; migrations are additive.
- Production gets its own Supabase database. Tests use disposable local Postgres, never production.
- Basic username/password live in Supabase function settings; deployment tokens and DB password live in protected GitHub secrets; the backend service credential stays in Supabase's runtime. No secret is a frontend build setting.
- Deployment waits for unit/regression, Postgres HTTP persistence tests, backend checks and frontend build. A single GitHub Actions workflow releases main; competing Vercel Git deploys must be disabled.

## Execution status

At start: no provider projects or authenticated CLIs are available. The user is unsure whether a Vercel account already exists and has not created the Supabase account. Finish and verify local implementation first; provider setup and live checks require the user's account participation. Do not label Part A complete before the live checks pass.

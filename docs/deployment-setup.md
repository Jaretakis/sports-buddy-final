# Part A deployment setup

The Vercel project is `bracket-buddy`, and the free Supabase organization is Bracket Buddy. The Supabase database project must be created before connecting the backend. Live URLs have not been verified yet; this document is setup guidance, not a deployment-completion record.

## Settings James enters himself

Never send passwords, access tokens, or secret keys through chat. Enter each secret directly into its provider's dashboard. Share only setting names and non-secret project URLs.

| Setting | Location | Purpose |
| --- | --- | --- |
| Database password | Supabase project creation; GitHub production environment secret `SUPABASE_DB_PASSWORD` | Migration access |
| `BASIC_AUTH_USERNAME` | Supabase Edge Functions secrets | Part A shared username |
| `BASIC_AUTH_PASSWORD` | Supabase Edge Functions secrets | Part A shared password |
| `ALLOWED_ORIGINS` | Supabase Edge Functions secrets | Comma-separated exact frontend origins, including the verified production URL and `http://localhost:5173` for local use |
| `SUPABASE_ACCESS_TOKEN` | GitHub production environment secret | Backend deployment token |
| `VERCEL_TOKEN` | GitHub production environment secret | Frontend deployment token |
| `SUPABASE_PROJECT_REF` | GitHub production environment variable | Supabase project identifier |
| `VERCEL_ORG_ID` | GitHub production environment variable | Vercel team identifier |
| `VERCEL_PROJECT_ID` | GitHub production environment variable | Vercel project identifier |
| `API_BASE_URL` | GitHub production environment variable | Supabase URL ending in `/functions/v1/bracket-api` |
| `VITE_API_BASE_URL` | Vercel production build environment | Same public backend base URL |

Supabase provides `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to the backend runtime. The service-role credential stays on the server and is never a frontend build setting. Part A denies direct table access to anonymous and signed-in database clients; only the Basic-auth-protected backend uses this temporary shared collection.

## Release sequence

1. Create the Supabase project on the free plan. Enter and save its database password privately. Keep the Data API enabled, disable automatic table exposure, and enable automatic RLS.
2. Configure the settings above. Do not connect a second automatic Vercel Git deployment: the repository's workflow must be the release gate.
3. On a push to `main`, GitHub Actions runs simulator regression, API/validation, credentials, restart-persistence, backend type checks, and the frontend build. Deployment runs only after all checks pass.
4. The workflow applies additive Postgres migrations and deploys the backend. It embeds GitHub's `GITHUB_SHA` in `/api/version` and checks the live response before deploying the frontend.
5. The Vercel build runs from `ps3/` in the workflow. Its linked project root is that working directory. Only the built `dist/` frontend is published.

## Required live verification

- Verify the app loads over HTTPS and `/api/brackets` returns 401 without credentials.
- Connect through the live app, run and save a simulation, and reopen the exact saved picks and model.
- Push a visible change to `main`, wait for the gated release, and verify that change appears.
- Reopen the previously saved bracket after the release. Verify the public `/api/version` commit matches `main`.
- Inspect Supabase function logs for a live request. Logs contain request ID, method, route, and status; credentials and bracket bodies are excluded.
- Create `ps3/DEPLOY.md` only with verified App/API URLs and the required `Protected: /api/brackets` line. Record hosts and all setting names without secret values.

Part B replaces Basic authentication with Google sign-in and adds server-enforced user permissions. Preserve the Part A rows during that schema migration.

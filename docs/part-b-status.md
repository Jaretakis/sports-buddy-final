# Part B: Google sign-in page

The approved deployment design remains the target. This step adds `/login`, a Google OAuth client with PKCE callback handling at `/auth/callback`, sign-out, and temporary working-bracket recovery across the Google redirect. The simulator calculations remain unchanged. The frontend can be published before account configuration; an unconfigured page clearly disables Google sign-in and still offers the simulator.

Frontend published October 12, 2026: [Bracket Buddy](https://bracket-buddy-theta.vercel.app), [sign-in page](https://bracket-buddy-theta.vercel.app/login). This is an initial frontend release from the tested feature branch; it does not satisfy the final main auto-deployment or backend requirements. Browser verification confirmed the page loads and reports Google sign-in as unconfigured. All 22 unit/regression checks and the production build passed before publication.

## Activation

1. James creates the Supabase project and saves its database password privately.
2. In Google Cloud's Google Auth Platform, James registers a Web application client. Configure basic identity, email, and profile scopes only. Configure the audience and test users if the app remains in testing.
3. Set Google's authorized redirect URI to the actual Supabase project's `/auth/v1/callback` URL, copied from Supabase's Google provider settings. Use the deployed frontend origin and `http://localhost:5173` as the app origins.
4. James enables Google in Supabase Authentication providers and enters the Google client ID and secret there. Neither goes in chat or Git.
5. Supabase's redirect allowlist includes `http://localhost:5173/auth/callback` and the verified production frontend origin followed by `/auth/callback`. The Site URL is the verified production frontend origin.
6. Vercel production build settings need `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. These are public client configuration. The app deliberately accepts only a publishable key, never a service-role/secret key. Keep production configuration out of previews.

## Remaining Part B work

Google is now configured, and the published frontend has its public connection settings. The final API verifies Google/Supabase sessions, uses caller-scoped database requests and RLS, and supports private saves plus owner-only featured copies. The old Basic-auth code remains as a historical test fixture and is not the deployed entry point. Private saving and reopening after redeployment were observed with the signed-in Google account. Owner assignment, second-account live checks, deployment tokens/main auto-release and the showcase submission remain pending. See `../../DEPLOY.md` for the current audit.

Preserve the `part_a_brackets` table when adding the new private tables. Never assign its existing shared rows to an arbitrary first user. The existing approved design governs ownership and featuring.

Official setup: [Supabase Google sign-in](https://supabase.com/docs/guides/auth/social-login/auth-google).

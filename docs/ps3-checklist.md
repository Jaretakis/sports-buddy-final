# PS3 checklist — October 12, 2026

Checked against `ps3/INSTRUCTIONS.md`. Tested app files were copied onto `main` in a fresh commit without merging private branch history. Automatic deployment and the tests passed, owner assignment is approved and applied, and the class showcase PR is open with passing checks. A classmate's live 403 result remains to be confirmed.

## Grading requirements

| Requirement | Status | Evidence / remaining work |
| --- | --- | --- |
| HTTPS frontend and protected API | Pass | App and `/login` return 200. Live `/api/brackets` without credentials returns 401. |
| Frontend, backend and relational database deployed | Pass | Vercel frontend, Supabase Edge Function and hosted Postgres are deployed. Actual private saves have been written and reopened. |
| Public `/api/version` returns latest `main` commit | Pass for verified releases | Successful main releases were observed, including the custom builder and score predictor. Every release verifies the live backend version against GITHUB_SHA before deploying the frontend. |
| No secrets in Git history | Targeted checks pass | Credential-format scans found no matches for Google secrets, Supabase private/access keys, GitHub tokens or private-key headers. Local `.env.local`, `.vercel` and generated version files are ignored. This scan does not guarantee detection of arbitrary plaintext secrets or replace the grader's scanner. |
| Google OAuth and two server-enforced authorization levels | Live classmate check pending | Google login was observed on localhost and the public app; James reported a friend signed in. Regular/owner permissions pass API and direct RLS tests. James approved assigning his authenticated account as owner, and the live app exposes its Feature controls. The classmate must confirm the live publishing probe returns 403. |
| `DEPLOY.md` fixed first lines, hosts, setting names and role table | Pass | Required App/API/Protected lines, verified host URLs, configuration names and permissions are documented. No private setting values are included. |
| Class showcase PR with passing checks and correct card links | Pass | PR https://github.com/umsi212F2026/student-showcase/pull/4 is open and its validate check passed. The approved public name is James Aretakis. projectUrl exactly matches App; githubUrl is omitted because this repository is private. |

## Deployment and behavior checks

- [x] Superpowers deployment design and implementation plan reviewed.
- [x] Simulator outputs preserved for all three prediction models.
- [x] Private bracket save, reopen, rename and delete implemented.
- [x] Reopening restores exact snapshot/model rather than generating new picks.
- [x] Failed saves preserve the working simulation; duplicate requests and stale account data are guarded.
- [x] Database RLS prevents cross-user reads/writes, ownership spoofing and client self-promotion.
- [x] Owner-only featured copies implemented; owner cannot read other users' private brackets.
- [x] Real saved bracket reopened after frontend and backend redeployment.
- [x] Supabase host logs showed POST `/api/brackets` returning 201, followed by successful reads.
- [x] CI deployment job depends on tests; official actions are pinned; releases are serialized.
- [x] Vercel's competing Git deployment trigger disabled.
- [x] Non-secret GitHub deployment variables configured.
- [x] James enters `VERCEL_TOKEN` and `SUPABASE_ACCESS_TOKEN` directly in GitHub Actions secrets.
- [x] Publish selected finished work to `main` without merging private branch history.
- [x] Correct Supabase token project access so linking succeeds.
- [x] Observe a successful automatic release from `main` and matching live commit.
- [x] Verify a visible main-push change and an earlier saved bracket after that automatic release: Build My Bracket appeared after workflow `38315363419`, and Custom bracket verified reopened with Duke champion and all 63 picks available for editing and grading.
- [x] Assign owner membership to the explicitly approved authenticated account, identified through the app's Account details rather than a user-directory query.
- [x] Verify public Google login; James reported a second real Google login.
- [ ] Verify a second real account's owner action returning 403.
- [x] Open the class showcase PR and confirm its checks pass: PR #4, validate SUCCESS.

## Fresh verification in this checklist run

| Check | Result |
| --- | --- |
| `npm test` | 46 passed, including save/reopen, inline rename, custom picks/grades, OAuth drafts, all score-predictor views, and the safe owner/regular-user publishing probe |
| `npm run test:integration` | 2 passed, 0 failed; shared, generated private and custom private saves survive backend process restart |
| `npm run build` | Passed |
| Deno check of deployed backend entry point | Passed |
| Live frontend `/` and `/login` | HTTP 200 |
| Live `/api/version` | HTTP 200; deployed commit recorded above |
| Live unauthenticated `/api/brackets` | HTTP 401 |
| GitHub deployment settings | Both deployment secrets and the production environment are configured; the release workflow passed |
| Showcase PR | PR #4 OPEN; validate SUCCESS; local showcase schema validation and build passed |

For the remaining live test, have a classmate refresh the app, sign in with their Google account and select **My saved brackets → Check publishing access**. They should see **Publishing blocked (403)**. The probe submits an invalid body to the actual owner-only POST `/api/featured` action, so no featured copy can be created; owners reach title validation, while regular users are blocked before it. Record the classmate's result when confirmed.

## Later work requested by James

Generated bracket saving now supplies a default name rather than rejecting an empty field. Rename uses an inline form because the in-app browser does not support `prompt()`. Build My Bracket supports all 63 picks, clears invalid downstream picks, grades historical-model support and saves completed custom snapshots through the same authenticated API/RLS. A generated save with an automatic name and a custom bracket save were verified from the local frontend against the hosted backend. Grades are model support, not predicted tournament accuracy or pool performance.

Annual basketball updates and an in-app agent are still pending while PS3 is finished. The current simulator and validators use the 2026 field. The local SI212 slides mention **PS5: Agent in a workflow**, but no detailed in-app-agent assignment instructions were found. Annual rollover must eventually update versioned rosters, season statistics and tournament seeds while preserving historical saved brackets; it must not silently relabel 2026 data as a new season.

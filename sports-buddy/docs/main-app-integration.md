# Main-app integration

James approved the first hosted release on October 27, 2026: add Sports Buddy at
`/sports/`, link from the existing Bracket Buddy app, preserve Google login and
private basketball saves, and protect provider access in the backend. The written
scope is in `superpowers/specs/2026-10-27-hosted-sports.md`.

New-sport saves remain browser-only for this release. The hosted basketball export
also has browser saves; the existing Bracket Buddy homepage remains the place for
Google-account cloud brackets. Standalone localhost usage still supports a personal,
memory-only provider connection. Hosted usage shares Google Auth and never asks for
the provider key. GitHub `ODDS_API_KEY` is installed as a Supabase runtime secret.

The following roadmap remains relevant for broader integration, especially cloud
storage for all sports and independently evaluated future models:

Before expanding that integration:

1. Verify each sport's generate → save → reopen → edit → save flow, including cancelled dialogs, unavailable storage, invalid imports and failed schedule/news refreshes.
2. Preserve basketball engine/model outputs and the NFL model version; compare known fixtures before any engine refactor. Keep NHL/MLB/CFB estimates explicitly experimental until historical evaluation exists.
3. Design authenticated per-user storage for each sport. The local app currently has no Google login or cloud saves. Define database ownership rules, migration/import mapping, and row-level access tests before enabling cloud writes.
4. Decide whether basketball stays a separate workspace or becomes a React route. Port one view at a time; retain a rollback to the working deployed app.
5. Move optional paid provider credentials to a protected backend with request limits. Frontend memory-only entry is for this local research workspace.
6. Test data freshness, seasonal rollover, expired news, mobile navigation and accessibility. Add independently evaluated data models for new sports before claiming score accuracy.
7. Review a preview deployment and approve release scope before changing production. Keep NFL research automation separate until its destination is deliberately changed.

Do not merge this repository's history into the public coursework repository. Bring across reviewed implementation commits or finished files only after deciding the integration scope.

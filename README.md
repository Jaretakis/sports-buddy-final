# Sports Buddy

A separate SI 212 final project extending Problem Set 3. This base preserves Bracket Buddy and Sports Buddy: basketball brackets, Google authentication and protected backend endpoints, saved-pick workflows, sport-specific scoring, NFL guided navigation, team logos and the tournament lab.

This repository starts with a fresh history. Existing features belong to the base; new final-project rounds will have separately committed specs, plans and implementations. The separate frontend and API are deployed; Google-provider credentials and live-odds configuration are pending. No new AI agent is connected yet. See DEPLOY.md for current verification.

## Local setup

Use Node.js 24. Run `npm ci --ignore-scripts`, then `npm start`. The root is the Vite frontend and `sports-buddy/` holds the multi-sport workspace. Backend code and migrations are in `supabase/`. Authentication and live odds need project configuration; keep credentials out of Git and browser code.

## Validation

- Root frontend/backend unit tests: `npm test`
- Sports workspace tests: `npm --prefix sports-buddy test`
- Source and data validation: `npm --prefix sports-buddy run check`
- Production build: `npm run build`

Copied-base preparation passed 103 root tests, 264 sports tests, source/data checks and the production build. These checks do not establish a working deployment or live provider connection for this new repository. New work uses test-driven development; the retained code was not retroactively developed with TDD.

## Final-project record

`ROUNDS.md` will identify the deployed base and two new feature rounds. The original PS3 site is unchanged. Final-project submission metadata stays in the assignments repository's `project/SUBMIT.md`.

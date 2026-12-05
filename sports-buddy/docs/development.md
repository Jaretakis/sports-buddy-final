# Final-project integration

The approved Sports Buddy preview was migrated into `assignments/final-project`
on October 25, 2026, using the course-pinned Superpowers workflow. This is a
bounded integration of an existing app rather than a new architecture. Scope:
weekly NFL results, immutable forecast history, per-book odds imports/optional
connection, compatible browser saves, neutral venues and regression coverage.
PS3, its deployment and unrelated assignment files are outside this change.

The current canonical development folder is this final-project directory. Its
default address stays `http://127.0.0.1:5190/`; changing the hostname or port gives
the browser a different save store. Standalone NFL Buddy uses its existing 5180
address and separate storage. Existing pick formats and keys are preserved.

## TDD evidence

The earlier preview was already implemented and tested before the request for
TDD. It is retained as existing code; it is not retroactively described as
test-first development.

For the final-project integration, a new startup/history regression test was
written and executed against the unchanged original app before integrating the
approved changes. The real app failed with `6 !== 7`: stale Week 6 news overrode
a fresh Week 7 schedule. After integrating the approved history view and the
minimal startup fix, the same test passed. It exercises the real UI, frozen
forecast grading, per-book matched sample and saved-pick storage; only external
data fetching is replaced by controlled offline fixtures.

A second test-first cycle ran the real verification script against valid Week 8
and completed-season fixtures. All three tests first exposed the hard-coded Week
7 check, including its acceptance of stale metadata. Deriving the expected week
from the latest season's pending schedule (or final scheduled week) made all three
pass. This prevents ordinary future refreshes from breaking validation.

Additional history tests cover immutable archive/quote IDs, version preservation,
game identity, pregame cutoffs, missing odds, per-book normalization, shared
comparison denominators, ties, pushes, malformed/credential-bearing imports,
provider mapping and corrupt storage. Existing simulation/save/import tests are
kept as regression tests. The history tab does not place wagers or fetch paid
data automatically.

Weekly refresh first persists the old archive, then validates/rebuilds source
data, then archives only new future forecasts. Tests exercise failure recovery,
same-date leakage guards, neutral-team swap invariance, truthful timestamps and
same-input idempotence. Archived scores remain unchanged after new actuals arrive.

Verification commands and results are maintained in [validation](validation.md).

## Shared team logos and final integration — October 28, 2026

Team-logo behavior was developed test first. The new behavioral suite initially failed because the shared resolver and mapping did not exist. It now covers exact sport-scoped IDs (including duplicate abbreviations), NFL legacy code aliases, unknown/custom teams, an unsafe logo URL, lazy loading, broken-image initials, readable adjacent names, search/game-card integration, unchanged model output and storage, and repeated embedded-basketball adapter passes without editing the imported HTML.

The checked-in `data/team-logos.js` mapping was generated from the five official ESPN public team-directory responses already retrieved on October 28, 2026. It has 1,218 records across basketball (362), NFL (32), NHL (32), MLB (30) and college football (762). The asset includes each endpoint, retrieval time and returned count. Runtime validation accepts only HTTPS images from `a.espncdn.com` or `a1.espncdn.com`; unknown teams and invalid image hosts use initials.

The GitHub deployment workflow now installs pinned NumPy under Python 3.12 and runs the NFL model suite before build/deploy. The weekly refresh workflow pins the reviewed Python setup and pull-request action commits. A PS3 package regression builds the actual hosted output and checks that both site shells load the copied logo data/helper while test/model files stay out of the package. The imported basketball app is not edited.

See [validation](validation.md) for the observed checks and their limits.
Development artifacts, local exports, caches, dependencies and secrets remain
outside the commit. No push or deployment is part of this change.

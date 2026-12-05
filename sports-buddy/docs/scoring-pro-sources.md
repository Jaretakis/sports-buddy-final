# Pro scoring data sources and coverage

The checked-in files `data/scoring-nhl.json` and `data/scoring-mlb.json` are
normalized, completed-game snapshots used by the scoring model.  Both files
have schema version 1 and the strict UTC cutoff `2026-10-14T00:00:00Z`:
records whose official game timestamp is at or after that instant are omitted.
Scores are finite, non-negative integers; IDs are strings; games are sorted by
date and then ID; and duplicate game IDs are removed.

## NHL

The source is ESPN's public, keyless monthly NHL scoreboard endpoint.  This is
an ESPN provider feed, not the NHL's official API:

`https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard?dates=YYYYMM&limit=1000`

The fetch script requests September through June for the 2024-25 and 2025-26
seasons, and September plus October 2026 for the 2026-27 season through the
cutoff.  ESPN's event status must be completed, both competitor scores must be
numeric, and the event must explicitly identify season type 2 (regular season)
or 3 (postseason).  Type 1 preseason events and events with missing season
type metadata are excluded; regular-season and playoff games (types 2 and 3)
are retained.  The NHL scoreboard also publishes
the February 2025 4 Nations Face-Off using national-team IDs.  Those records
are excluded because they are not NHL clubs in the repository's ESPN
`teamCatalog`.  The `neutral` field comes from ESPN's `competition.neutralSite`.
ESPN final scores are retained exactly as published, including the awarded
shootout goal for `Final/SO` games.  The scoring model therefore treats those
outcomes as ordinary numeric final scores; this is a Poisson approximation
limitation because an awarded shootout goal is not a regulation or overtime
goal.  `Final/2OT` games remain ordinary scored overtime games.  For
non-shootout games, the fetcher compares ESPN's final score with its period
totals and conservatively excludes a record when they disagree rather than
inventing a correction.  That removes ESPN events `401869770`
(Anaheim–Edmonton: published final 6–4 versus period total/recap 7–4) and
`401892450` (Detroit–Ottawa: published final 5–3 versus period total 4–3).

Coverage in the current snapshot:

| Season | Games | Date range represented |
| --- | ---: | --- |
| 2024-25 | 1,398 | 2024-10-04 through 2025-06-18 |
| 2025-26 | 1,393 | 2025-10-07 through 2026-06-15 |
| 2026-27 | 96 | 2026-09-29 through 2026-10-13 23:45Z |

The JSON contains 32 ESPN team IDs from `data/sports-data.js`, including the
current Utah ID.  Historical names are normalized to the catalog name so a
team's identifier remains stable when its display name changes.

## MLB

The source is MLB Advanced Media's official public Stats API schedule:

`https://statsapi.mlb.com/api/v1/schedule?sportId=1&startDate=YYYY-01-01&endDate=YYYY-12-31&hydrate=team`

One full-year request is made for each of 2024, 2025, and 2026.  Records are
kept when `status.abstractGameState` is `Final`, the game timestamp is before
the cutoff, and the game type is one of `R`, `F`, `D`, `L`, or `W` (regular
season and completed postseason).  Spring-training and exhibition/international
game types are excluded.  Stats API provides an
official home/away assignment but no `neutralSite` property, so normalized MLB
records use `neutral: false` rather than inferring a venue designation.

MLB IDs in the source are MLB IDs, so the script maps each source
`team.abbreviation` (with documented aliases `CWS→CHW`, `KCR/KCA→KC`,
`SDP→SD`, `SFG→SF`, `TBR→TB`, `WSN→WSH`, `NYA→NYY`, `NYN→NYM`, and
`OAK→ATH`) to the matching ESPN ID, code, and name in the repository's
`teamCatalog`.  An exact normalized team name is used as the fallback; an
unmapped team causes that game to be skipped instead of creating an ID.

Coverage in the current snapshot is 2,472 games for 2024, 2,477 for 2025,
and 2,457 for 2026 (7,406 total; 30 teams).  The 2026 records end on
2026-10-13 because the requested cutoff is midnight at the start of October
14 UTC.

## Reproduction

Run `python3 scripts/fetch-pro-scoring-data.py` from the project root.  Raw
responses are cached only in `/private/tmp/sports-buddy-scoring`; they are not
part of the repository.  `--nhl-only` and `--mlb-only` regenerate one sport.
The script writes only the two normalized JSON files and prints compact game
and team counts.

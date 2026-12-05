# CFB scoring data sources

`data/scoring-cfb.json` contains only completed NCAA college-football games
reported by ESPN, filtered to the 2024, 2025, and 2026 seasons and pinned at
`2026-10-14T00:00:00Z`. The fetch is intentionally cutoff-safe: games at or
after that instant are excluded, so the 2026 season has no future leakage.

The refresh script is [`scripts/fetch-cfb-data.py`](../scripts/fetch-cfb-data.py).
It requests one public ESPN scoreboard season query per calendar year:

- `https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard?dates=2024&limit=500&groups=80`
- `https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard?dates=2025&limit=500&groups=80`
- `https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard?dates=2026&limit=500&groups=80`

Each returned event is checked by ESPN event ID, event season, ISO timestamp,
final/completed status, home/away team IDs, and finite nonnegative scores.
Team IDs are retained only when they match the CFB catalog in
`data/sports-data.js`; duplicate event IDs are dropped and games are sorted
chronologically. The generated JSON records the exact source URLs and retrieval
timestamp.

At this retrieval the three responses contained 960 (calendar query 2024),
959 (2025), and 949 (2026) source events. After selecting seasons 2024--2026,
the cutoff, final statuses, valid scores, and catalog-matched teams, the file
contains 2,371 games: 965 in season 2024, 958 in 2025, and 448 in 2026, with
245 referenced teams. The latest included event is `2026-10-13T23:00Z`.
There are no duplicate event IDs, unknown team references, or zero-zero games
in the output.

ESPN's endpoint has an observed limit quirk: `limit=1000` can return a
25-event truncated response, while `limit=500` returns the full season response
(about 950 events for each requested year at this refresh). The script therefore
uses 500 and reports source-event and filter counts on stdout. Raw responses are
cached only in a temporary directory for the duration of the run and are not
committed.

Coverage is limited to games exposed by ESPN's public scoreboard endpoint and
to teams present in this repository's CFB catalog. It does not fabricate
ratings or infer missing scores; malformed, non-final, unknown-team, duplicate,
and post-cutoff events are excluded.

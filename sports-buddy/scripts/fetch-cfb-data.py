#!/usr/bin/env python3
"""Fetch an auditable, completed-game CFB dataset from ESPN's public API.

The ESPN site scoreboard endpoint has a surprising limit behavior: values of
1000 (the tempting value for a season query) can return only 25 events, while
500 returns the full season response.  Keep that fact explicit here so a later
refresh does not silently lose games.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parents[1]
API = "https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard"
SEASONS = (2024, 2025, 2026)
CUTOFF = "2026-10-14T00:00:00Z"
QUERY_LIMIT = 500


def load_cfb_catalog() -> dict[str, dict[str, str]]:
    source = (ROOT / "data" / "sports-data.js").read_text(encoding="utf-8")
    marker = source.find("=")
    if marker < 0:
        raise RuntimeError("data/sports-data.js has no JSON assignment")
    payload = json.loads(source[marker + 1 :].rstrip().rstrip(";"))
    catalog = {}
    team_catalog = payload.get("teamCatalog", {})
    entries = team_catalog.values() if isinstance(team_catalog, dict) else team_catalog
    for entry in entries:
        if entry.get("sport") != "cfb":
            continue
        team_id = str(entry.get("id", ""))
        if team_id and entry.get("name") and entry.get("code"):
            catalog[team_id] = {
                "id": team_id,
                "name": str(entry["name"]),
                "code": str(entry["code"]),
            }
    if not catalog:
        raise RuntimeError("no CFB teams found in data/sports-data.js")
    return catalog


def fetch_scoreboard(year: int, cache_dir: Path) -> tuple[str, dict]:
    query = {"dates": str(year), "limit": str(QUERY_LIMIT), "groups": "80"}
    url = f"{API}?{urlencode(query)}"
    request = Request(url, headers={"User-Agent": "sports-buddy-cfb-data/1.0"})
    with urlopen(request, timeout=60) as response:
        raw = response.read()
    # A temporary cache keeps raw API payloads out of the public repository.
    (cache_dir / f"scoreboard-{year}.json").write_bytes(raw)
    return url, json.loads(raw)


def parse_iso(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def is_completed(competition: dict, event: dict) -> bool:
    statuses = [
        event.get("status", {}).get("type", {}),
        competition.get("status", {}).get("type", {}),
    ]
    # ESPN marks normal and overtime finishes as completed/post.  Require the
    # completed flag when present, and reject explicit scheduled/in-progress
    # states even if a stale score is attached.
    for status in statuses:
        state = str(status.get("state", "")).lower()
        name = str(status.get("name", "")).upper()
        if state in {"pre", "in", "postponed", "canceled", "cancelled"}:
            return False
        if status.get("completed") is True or name.startswith("STATUS_FINAL"):
            return True
    return False


def score(value: object) -> int | None:
    try:
        number = float(str(value))
    except (TypeError, ValueError):
        return None
    if not math.isfinite(number) or number < 0 or number != int(number):
        return None
    return int(number)


def convert_events(payloads: list[dict], catalog: dict[str, dict[str, str]]) -> tuple[list[dict], dict[str, int]]:
    cutoff = parse_iso(CUTOFF)
    games: dict[str, dict] = {}
    stats = {
        "eventsSeen": 0,
        "excludedAfterCutoff": 0,
        "excludedNotFinal": 0,
        "excludedMalformed": 0,
        "excludedUnknownTeam": 0,
        "duplicateEventIds": 0,
    }
    for payload in payloads:
        for event in payload.get("events", []):
            stats["eventsSeen"] += 1
            event_id = str(event.get("id", ""))
            date_text = event.get("date")
            season = event.get("season", {}).get("year")
            if not event_id or season not in SEASONS or not isinstance(date_text, str):
                stats["excludedMalformed"] += 1
                continue
            try:
                event_date = parse_iso(date_text)
            except ValueError:
                stats["excludedMalformed"] += 1
                continue
            if event_date >= cutoff:
                stats["excludedAfterCutoff"] += 1
                continue
            competition = (event.get("competitions") or [{}])[0]
            if not is_completed(competition, event):
                stats["excludedNotFinal"] += 1
                continue
            competitors = competition.get("competitors") or []
            home = next((item for item in competitors if item.get("homeAway") == "home"), None)
            away = next((item for item in competitors if item.get("homeAway") == "away"), None)
            if not home or not away:
                stats["excludedMalformed"] += 1
                continue
            home_id = str(home.get("id", ""))
            away_id = str(away.get("id", ""))
            home_score = score(home.get("score"))
            away_score = score(away.get("score"))
            if home_id not in catalog or away_id not in catalog:
                stats["excludedUnknownTeam"] += 1
                continue
            if home_score is None or away_score is None:
                stats["excludedMalformed"] += 1
                continue
            if event_id in games:
                stats["duplicateEventIds"] += 1
                continue
            games[event_id] = {
                "id": event_id,
                "date": date_text,
                "season": int(season),
                "homeId": home_id,
                "awayId": away_id,
                "homeScore": home_score,
                "awayScore": away_score,
                "neutral": bool(competition.get("neutralSite", False)),
            }
    return sorted(games.values(), key=lambda item: (item["date"], item["id"])), stats


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("-o", "--output", type=Path, default=ROOT / "data" / "scoring-cfb.json")
    args = parser.parse_args()
    catalog = load_cfb_catalog()
    with tempfile.TemporaryDirectory(prefix="sports-buddy-cfb-") as temporary:
        cache_dir = Path(temporary)
        source_urls = []
        payloads = []
        for year in SEASONS:
            url, payload = fetch_scoreboard(year, cache_dir)
            source_urls.append(url)
            payloads.append(payload)
    games, stats = convert_events(payloads, catalog)
    used_team_ids = {game["homeId"] for game in games} | {game["awayId"] for game in games}
    teams = {team_id: catalog[team_id] for team_id in sorted(used_team_ids, key=lambda item: int(item))}
    result = {
        "schemaVersion": 1,
        "sport": "cfb",
        "retrievedAt": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "cutoff": CUTOFF,
        "sourceUrls": source_urls,
        "teams": teams,
        "games": games,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    summary = {
        "output": str(args.output),
        "sourceEvents": stats["eventsSeen"],
        "games": len(games),
        "teams": len(teams),
        "dateRange": [games[0]["date"], games[-1]["date"]] if games else [],
        "seasonCounts": {str(year): sum(game["season"] == year for game in games) for year in SEASONS},
        "filters": stats,
    }
    print(json.dumps(summary, separators=(",", ":")))
    return 0


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""Fetch completed NHL and MLB games for the Sports Buddy scoring datasets.

Sources are public, keyless endpoints.  Raw responses are cached outside the
repository under /private/tmp so the checked-in files contain only the small,
stable normalized data contract.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import math
import re
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parents[1]
CUTOFF = "2026-10-14T00:00:00Z"
RAW_ROOT = Path("/private/tmp/sports-buddy-scoring")
ESPN_NHL_BASE = "https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard"
MLB_BASE = "https://statsapi.mlb.com/api/v1/schedule?sportId=1"


def read_catalog() -> dict[str, dict[str, dict[str, str]]]:
    """Read the repository's ESPN team IDs rather than inventing identifiers."""
    text = (ROOT / "data/sports-data.js").read_text(encoding="utf-8")
    payload = json.loads(text.split("=", 1)[1].rstrip(";\n"))
    catalog: dict[str, dict[str, dict[str, str]]] = {"nhl": {}, "mlb": {}}
    for item in payload.get("teamCatalog", []):
        if item.get("sport") in catalog:
            team_id = str(item["id"])
            catalog[item["sport"]][team_id] = {
                "id": team_id,
                "name": str(item["name"]),
                "code": str(item["code"]),
            }
    return catalog


def fetch_json(url: str, cache_path: Path, attempts: int = 3) -> dict:
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    if cache_path.exists():
        return json.loads(cache_path.read_text(encoding="utf-8"))
    error: Exception | None = None
    for attempt in range(attempts):
        try:
            request = Request(url, headers={"User-Agent": "sports-buddy-local/1.0"})
            with urlopen(request, timeout=60) as response:
                raw = response.read()
            cache_path.write_bytes(raw)
            return json.loads(raw)
        except (HTTPError, URLError, TimeoutError, json.JSONDecodeError) as exc:
            error = exc
            if attempt + 1 < attempts:
                time.sleep(0.7 * (attempt + 1))
    raise RuntimeError(f"could not fetch {url}: {error}")


def months(start_year: int, start_month: int, end_year: int, end_month: int) -> list[str]:
    result: list[str] = []
    year, month = start_year, start_month
    while (year, month) <= (end_year, end_month):
        result.append(f"{year:04d}{month:02d}")
        month += 1
        if month == 13:
            year += 1
            month = 1
    return result


def finite_score(value: object) -> int | float | None:
    try:
        score = float(value)  # ESPN scores are strings; MLB scores are numbers.
    except (TypeError, ValueError):
        return None
    if not math.isfinite(score) or score < 0 or score != math.floor(score):
        return None
    return int(score)


def parse_iso(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def before_cutoff(value: str) -> bool:
    return parse_iso(value) < parse_iso(CUTOFF)


def nhl_season(date: str) -> str | None:
    dt = parse_iso(date)
    # NHL seasons begin in September and end in June.
    if dt.month >= 9:
        season = f"{dt.year}-{str(dt.year + 1)[-2:]}"
    else:
        season = f"{dt.year - 1}-{str(dt.year)[-2:]}"
    return season if season in {"2024-25", "2025-26", "2026-27"} else None


def get_nhl(catalog: dict[str, dict[str, dict[str, str]]]) -> tuple[dict, list[str], dict[str, str]]:
    requested = (
        months(2024, 9, 2025, 6)
        + months(2025, 9, 2026, 6)
        + months(2026, 9, 2026, 10)
    )
    urls = {
        month: f"{ESPN_NHL_BASE}?dates={month}&limit=1000" for month in requested
    }
    payloads: dict[str, dict] = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        futures = {
            pool.submit(fetch_json, url, RAW_ROOT / "nhl" / f"{month}.json"): month
            for month, url in urls.items()
        }
        for future in concurrent.futures.as_completed(futures):
            payloads[futures[future]] = future.result()

    teams: dict[str, dict[str, str]] = {}
    games: dict[str, dict] = {}
    for payload in payloads.values():
        for event in payload.get("events", []):
            date = event.get("date")
            season = nhl_season(date) if isinstance(date, str) else None
            if not season or not isinstance(date, str) or not before_cutoff(date):
                continue
            # ESPN labels preseason as type 1.  Keep regular season (2) and
            # playoffs (3), which are the completed league games used for
            # scoring history.
            # Do not infer a regular-season event when ESPN omits metadata.
            # Only an explicit regular (2) or postseason (3) type is accepted.
            if (event.get("season") or {}).get("type") not in (2, 3):
                continue
            competition = (event.get("competitions") or [{}])[0]
            if not competition.get("status", event.get("status", {})).get("type", {}).get("completed", False):
                continue
            status_detail = str(competition.get("status", event.get("status", {})).get("type", {}).get("detail", ""))
            competitors = competition.get("competitors") or []
            home = next((c for c in competitors if c.get("homeAway") == "home"), None)
            away = next((c for c in competitors if c.get("homeAway") == "away"), None)
            if not home or not away:
                continue
            home_id, away_id = str(home.get("team", {}).get("id", "")), str(away.get("team", {}).get("id", ""))
            home_score, away_score = finite_score(home.get("score")), finite_score(away.get("score"))
            if not home_id or not away_id or home_score is None or away_score is None:
                continue
            # NHL scoreboard also contains the 2025 4 Nations Face-Off.  Its
            # national-team IDs are not NHL teams in the repository catalog,
            # so omit those games instead of inventing team mappings.
            if home_id not in catalog["nhl"] or away_id not in catalog["nhl"]:
                continue
            # ESPN has occasionally published a final score that disagrees
            # with the period totals.  Do not invent a corrected score.  A
            # shootout's awarded goal is intentionally retained in the final
            # score, so inspect those separately from ordinary/OT games.
            if status_detail not in {"Final/SO", "Final/2OT"}:
                period_mismatch = False
                for competitor in (home, away):
                    linescores = competitor.get("linescores") or []
                    if not linescores:
                        continue
                    period_total = sum(float(line.get("value", 0)) for line in linescores)
                    if period_total != float(competitor.get("score")):
                        period_mismatch = True
                        break
                if period_mismatch:
                    continue
            for competitor, team_id in ((home, home_id), (away, away_id)):
                team = competitor.get("team", {})
                if team_id not in teams:
                    teams[team_id] = dict(catalog["nhl"].get(team_id, {
                        "id": team_id,
                        "name": str(team.get("displayName") or team.get("name") or team_id),
                        "code": str(team.get("abbreviation") or team_id),
                    }))
            game_id = str(event.get("id", ""))
            if not game_id:
                continue
            games[game_id] = {
                "id": game_id,
                "date": date,
                "season": season,
                "homeId": home_id,
                "awayId": away_id,
                "homeScore": home_score,
                "awayScore": away_score,
                "neutral": bool(competition.get("neutralSite", False)),
            }
    result = {
        "schemaVersion": 1,
        "sport": "nhl",
        "retrievedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "cutoff": CUTOFF,
        "sourceUrls": [urls[m] for m in requested],
        "teams": dict(sorted(teams.items(), key=lambda pair: (pair[1]["name"], pair[0]))),
        "games": sorted(games.values(), key=lambda game: (game["date"], game["id"])),
    }
    return result, requested, urls


MLB_CODE_ALIASES = {
    "ATH": "ATH", "OAK": "ATH", "CWS": "CHW", "KCR": "KC", "KCA": "KC",
    "SDP": "SD", "SFG": "SF", "TBR": "TB", "WSN": "WSH", "NYA": "NYY", "NYN": "NYM",
}


def get_mlb(catalog: dict[str, dict[str, dict[str, str]]]) -> tuple[dict, list[str]]:
    urls = [
        f"{MLB_BASE}&startDate={year}-01-01&endDate={year}-12-31&hydrate=team"
        for year in (2024, 2025, 2026)
    ]
    payloads = [
        fetch_json(url, RAW_ROOT / "mlb" / f"{year}.json")
        for year, url in zip((2024, 2025, 2026), urls)
    ]
    by_code = {entry["code"].upper(): team_id for team_id, entry in catalog["mlb"].items()}
    by_name = {re.sub(r"[^a-z0-9]", "", entry["name"].lower()): team_id for team_id, entry in catalog["mlb"].items()}
    teams: dict[str, dict[str, str]] = {}
    games: dict[str, dict] = {}
    for payload in payloads:
        for day in payload.get("dates", []):
            for game in day.get("games", []):
                date = game.get("gameDate")
                if not isinstance(date, str) or not before_cutoff(date):
                    continue
                if game.get("status", {}).get("abstractGameState") != "Final" or game.get("gameType") not in {"R", "F", "D", "L", "W"}:
                    continue
                sides = game.get("teams", {})
                home, away = sides.get("home", {}), sides.get("away", {})
                resolved: list[tuple[dict, str | None]] = []
                for side in (home, away):
                    source_team = side.get("team", {})
                    raw_code = str(source_team.get("abbreviation") or "").upper()
                    code = MLB_CODE_ALIASES.get(raw_code, raw_code)
                    name_key = re.sub(r"[^a-z0-9]", "", str(source_team.get("name", "")).lower())
                    team_id = by_code.get(code) or by_name.get(name_key)
                    resolved.append((source_team, team_id))
                (home_team, home_id), (away_team, away_id) = resolved
                home_score, away_score = finite_score(home.get("score")), finite_score(away.get("score"))
                if not home_id or not away_id or home_score is None or away_score is None:
                    continue
                for source_team, team_id in ((home_team, home_id), (away_team, away_id)):
                    if team_id not in teams:
                        catalog_team = catalog["mlb"][team_id]
                        teams[team_id] = dict(catalog_team)
                game_id = str(game.get("gamePk", ""))
                if not game_id:
                    continue
                games[game_id] = {
                    "id": game_id,
                    "date": date,
                    "season": str(game.get("season")),
                    "homeId": home_id,
                    "awayId": away_id,
                    "homeScore": home_score,
                    "awayScore": away_score,
                    # Stats API exposes the official home/away assignment, but
                    # does not publish a neutralSite field; false is conservative.
                    "neutral": False,
                }
    result = {
        "schemaVersion": 1,
        "sport": "mlb",
        "retrievedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "cutoff": CUTOFF,
        "sourceUrls": urls,
        "teams": dict(sorted(teams.items(), key=lambda pair: (pair[1]["name"], pair[0]))),
        "games": sorted(games.values(), key=lambda game: (game["date"], game["id"])),
    }
    return result, urls


def write_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--nhl-only", action="store_true")
    parser.add_argument("--mlb-only", action="store_true")
    args = parser.parse_args()
    if args.nhl_only and args.mlb_only:
        parser.error("choose at most one of --nhl-only and --mlb-only")
    catalog = read_catalog()
    if not args.mlb_only:
        nhl, _, _ = get_nhl(catalog)
        write_json(ROOT / "data/scoring-nhl.json", nhl)
        print(json.dumps({"sport": "nhl", "games": len(nhl["games"]), "teams": len(nhl["teams"])}))
    if not args.nhl_only:
        mlb, _ = get_mlb(catalog)
        write_json(ROOT / "data/scoring-mlb.json", mlb)
        print(json.dumps({"sport": "mlb", "games": len(mlb["games"]), "teams": len(mlb["teams"])}))


if __name__ == "__main__":
    main()

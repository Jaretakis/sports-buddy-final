"""Build the offline, results-only NFL forecast snapshot.

The source file is an nflverse schedule/results export.  This module keeps the
data preparation deliberately small and deterministic: every feature for a
game is made from completed games strictly before that game's calendar date.
Games on one date are processed as a batch, which avoids leaking one Sunday
score into another Sunday's pregame forecast.
"""

from __future__ import annotations

import csv
import hashlib
import itertools
import json
import math
import os
import sys
from collections import defaultdict, deque
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable, Mapping, Sequence
from zoneinfo import ZoneInfo

import numpy as np


SOURCE_URL = "https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv"
MODEL_VERSION = "results-v4-rolling8-ridge-lambda10-tiecal-neutral"
RIDGE_LAMBDA = 10.0
DEFAULT_LEAGUE_AVG = 21.0
PRIOR_GAMES = 4.0
FORM_WINDOW = 8
LEAGUE_WINDOW = 256
OUTPUT_SEASONS = (2024, 2025, 2026)
TEAM_ALIASES = {"OAK": "LV", "SD": "LAC", "STL": "LA"}


def normalize_team(code: str) -> str:
    """Use current app codes for franchises that changed city/name."""

    return TEAM_ALIASES.get((code or "").strip().upper(), (code or "").strip().upper())


def _int_or_none(value: object) -> int | None:
    if value is None or str(value).strip() == "":
        return None
    return int(float(str(value)))


def _kickoff_iso(day: str, gametime: str) -> str | None:
    """Convert nflverse's Eastern kickoff clock to an unambiguous UTC ISO time.

    nflverse documents ``gametime`` as Eastern time regardless of venue.  A
    missing clock is left unknown rather than inventing midnight.
    """

    clean_time = (gametime or "").strip()
    if not day or len(clean_time) != 5 or clean_time[2] != ":":
        return None
    try:
        local = datetime.strptime(f"{day} {clean_time}", "%Y-%m-%d %H:%M").replace(
            tzinfo=ZoneInfo("America/New_York")
        )
    except ValueError:
        return None
    return local.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def prepare_rows(raw_rows: Iterable[Mapping[str, object]]) -> list[dict]:
    """Normalize REG rows while retaining source-stable IDs.

    The function accepts either CSV dictionaries or already-normalized rows,
    making it useful for small unit-test fixtures as well as the downloaded
    snapshot.
    """

    output: list[dict] = []
    seen: set[str] = set()
    for source in raw_rows:
        game_type = str(source.get("game_type", source.get("gameType", "REG"))).upper()
        if game_type != "REG":
            continue
        season = int(source.get("season", 0))
        week = int(float(str(source.get("week", 0))))
        game_id = str(
            source.get("game_id", source.get("id", f"{season}_{week}_{source.get('away_team')}_{source.get('home_team')}"))
        )
        if game_id in seen:
            raise ValueError(f"duplicate source game_id: {game_id}")
        seen.add(game_id)
        day = str(source.get("gameday", source.get("date", "")))
        away = normalize_team(str(source.get("away_team", source.get("away", ""))))
        home = normalize_team(str(source.get("home_team", source.get("home", ""))))
        away_score = source.get("away_score", source.get("awayScore"))
        home_score = source.get("home_score", source.get("homeScore"))
        venue = str(source.get("stadium", source.get("venue", "")) or source.get("location", "") or "Unknown")
        location = str(source.get("location", "") or "").strip()
        neutral_value = source.get("neutralSite")
        neutral_site = (
            location.lower() == "neutral"
            if neutral_value is None or str(neutral_value).strip() == ""
            else str(neutral_value).strip().lower() in {"1", "true", "yes"}
        )
        output.append(
            {
                "id": game_id,
                "season": season,
                "week": week,
                "gameday": day,
                "kickoff": _kickoff_iso(day, str(source.get("gametime", ""))),
                "home": home,
                "away": away,
                "homeScore": _int_or_none(home_score),
                "awayScore": _int_or_none(away_score),
                "venue": venue,
                "location": location,
                "neutralSite": neutral_site,
            }
        )
    return sorted(output, key=_row_sort_key)


def _row_sort_key(row: Mapping[str, object]) -> tuple:
    return (int(row["season"]), str(row["gameday"]), int(row["week"]), str(row["id"]))


def _batches(rows: Sequence[Mapping[str, object]]):
    ordered = sorted(rows, key=_row_sort_key)
    for _, group in itertools.groupby(ordered, key=lambda r: (int(r["season"]), str(r["gameday"]))):
        yield list(group)


def _new_state() -> dict:
    return {
        "teams": {},
        "points": 0.0,
        "completedGames": 0,
        "recentGames": deque(maxlen=LEAGUE_WINDOW),
    }


def _team_state(state: dict, team: str) -> dict:
    return state["teams"].setdefault(
        team,
        {"results": deque(maxlen=FORM_WINDOW)},
    )


def _league_avg(state: Mapping[str, object]) -> float:
    recent_games = state.get("recentGames", ())
    if not recent_games:
        return DEFAULT_LEAGUE_AVG
    return sum(home + away for home, away in recent_games) / (2.0 * len(recent_games))


def _team_snapshot(state: dict, team: str, league_avg: float | None = None) -> dict:
    league_avg = _league_avg(state) if league_avg is None else float(league_avg)
    team_data = state["teams"].get(team)
    if not team_data or not team_data["results"]:
        return {"offense": league_avg, "defense": league_avg, "form": 0.0, "games": 0}
    results = list(team_data["results"])
    games = float(len(results))
    # A small, fixed prior keeps week-one estimates from being dominated by a
    # team's short history while remaining entirely results based.
    points_for = sum(result[0] for result in results)
    points_against = sum(result[1] for result in results)
    offense = (points_for + PRIOR_GAMES * league_avg) / (games + PRIOR_GAMES)
    defense = (points_against + PRIOR_GAMES * league_avg) / (games + PRIOR_GAMES)
    margins = [result[2] for result in results]
    form = sum(margins) / len(margins) if margins else 0.0
    return {"offense": offense, "defense": defense, "form": form, "games": int(len(results))}


def _feature_vector(row: Mapping[str, object], state: dict) -> dict:
    league_avg = _league_avg(state)
    home = _team_snapshot(state, str(row["home"]), league_avg)
    away = _team_snapshot(state, str(row["away"]), league_avg)
    return {
        "leagueAvg": league_avg,
        "homeOffense": home["offense"],
        "homeDefense": home["defense"],
        "homeForm": home["form"],
        "homeGames": home["games"],
        "awayOffense": away["offense"],
        "awayDefense": away["defense"],
        "awayForm": away["form"],
        "awayGames": away["games"],
        "neutralSite": bool(row.get("neutralSite", False)),
    }


def _model_features(feature: Mapping[str, float]) -> list[float]:
    avg = float(feature["leagueAvg"])
    return [
        1.0,
        float(feature["homeOffense"]) - avg,
        float(feature["homeDefense"]) - avg,
        float(feature["awayOffense"]) - avg,
        float(feature["awayDefense"]) - avg,
        float(feature["homeForm"]),
        float(feature["awayForm"]),
    ]


def _update_state(state: dict, row: Mapping[str, object]) -> None:
    home_score = row.get("homeScore")
    away_score = row.get("awayScore")
    if home_score is None or away_score is None:
        return
    home_score = float(home_score)
    away_score = float(away_score)
    home = _team_state(state, str(row["home"]))
    away = _team_state(state, str(row["away"]))
    home["results"].append((home_score, away_score, home_score - away_score))
    away["results"].append((away_score, home_score, away_score - home_score))
    state["recentGames"].append((home_score, away_score))
    state["points"] += home_score + away_score
    state["completedGames"] += 1


def feature_snapshots(rows: Sequence[Mapping[str, object]]) -> dict[str, dict]:
    """Return each row's point-in-time features before its date batch."""

    state = _new_state()
    snapshots: dict[str, dict] = {}
    for batch in _batches(rows):
        for row in batch:
            snapshots[str(row["id"])] = _feature_vector(row, state)
        for row in batch:
            _update_state(state, row)
    return snapshots


def split_chronological(rows: Sequence[Mapping[str, object]], train_end_season: int) -> tuple[list[dict], list[dict]]:
    """Split by season while preserving chronological order within each side."""

    ordered = sorted((dict(row) for row in rows), key=_row_sort_key)
    return (
        [row for row in ordered if int(row["season"]) <= train_end_season],
        [row for row in ordered if int(row["season"]) > train_end_season],
    )


def collect_training_examples(
    rows: Sequence[Mapping[str, object]], min_season: int | None = None, max_season: int | None = None
) -> list[dict]:
    """Create lagged feature/score examples from a chronological source pass."""

    state = _new_state()
    examples: list[dict] = []
    for batch in _batches(rows):
        for row in batch:
            season = int(row["season"])
            if (
                row.get("homeScore") is not None
                and row.get("awayScore") is not None
                and (min_season is None or season >= min_season)
                and (max_season is None or season <= max_season)
            ):
                feature = _feature_vector(row, state)
                examples.append(
                    {
                        "row": row,
                        "feature": feature,
                        "x": _model_features(feature),
                        "homeScore": float(row["homeScore"]),
                        "awayScore": float(row["awayScore"]),
                    }
                )
        for row in batch:
            _update_state(state, row)
    return examples


def _safe_std(values: Sequence[float], fallback: float) -> float:
    if len(values) < 2:
        return fallback
    result = float(np.std(np.asarray(values, dtype=float), ddof=1))
    return result if math.isfinite(result) and result > 0.1 else fallback


def _baseline_means(feature: Mapping[str, float], params: Mapping[str, float]) -> tuple[float, float]:
    avg = float(feature["leagueAvg"])
    home_off = float(feature["homeOffense"]) - avg
    away_off = float(feature["awayOffense"]) - avg
    home_def = float(feature["homeDefense"]) - avg
    away_def = float(feature["awayDefense"]) - avg
    base = float(params["meanPoints"])
    home_adv = 0.0 if feature.get("neutralSite", False) else float(params["homeAdvantage"])
    return (
        base + 0.55 * home_off + 0.45 * away_def + home_adv / 2.0,
        base + 0.55 * away_off + 0.45 * home_def - home_adv / 2.0,
    )


def _ridge_means(feature: Mapping[str, float], params: Mapping[str, object]) -> tuple[float, float]:
    x = np.asarray(_model_features(feature), dtype=float)
    coefs = np.asarray(params["coefficients"], dtype=float)
    home, away = float(x @ coefs[:, 0]), float(x @ coefs[:, 1])
    if feature.get("neutralSite", False):
        # A neutral venue has no meaningful home designation. Average each
        # team's estimate in both designations using the existing fitted model.
        swapped = dict(feature)
        for suffix in ("Offense", "Defense", "Form", "Games"):
            swapped[f"home{suffix}"] = feature[f"away{suffix}"]
            swapped[f"away{suffix}"] = feature[f"home{suffix}"]
        swapped_x = np.asarray(_model_features(swapped), dtype=float)
        home = (home + float(swapped_x @ coefs[:, 1])) / 2.0
        away = (away + float(swapped_x @ coefs[:, 0])) / 2.0
    return home, away


def _prediction(
    home_mean: float,
    away_mean: float,
    score_std: float,
    margin_std: float,
    total_std: float,
    tie_scale: float | None = None,
) -> dict:
    home_mean = max(0.0, min(60.0, home_mean))
    away_mean = max(0.0, min(60.0, away_mean))
    probs = outcome_probabilities(home_mean - away_mean, margin_std, tie_scale=tie_scale)
    interval = 1.28 * score_std
    return {
        "homeScore": round(home_mean, 1),
        "awayScore": round(away_mean, 1),
        "homeWin": probs["homeWin"],
        "awayWin": probs["awayWin"],
        "tie": probs["tie"],
        "marginStd": round(margin_std, 2),
        "totalStd": round(total_std, 2),
        "homeRange": [max(0, int(round(home_mean - interval))), int(round(home_mean + interval))],
        "awayRange": [max(0, int(round(away_mean - interval))), int(round(away_mean + interval))],
    }


def outcome_probabilities(
    margin: float, margin_std: float = 10.0, tie_scale: float | None = None
) -> dict[str, float]:
    """Convert a margin forecast to mutually exclusive outcomes.

    With the default ``None`` tie scale this is the original normal-margin
    conversion.  A fitted tie scale changes only the tie mass (capped at 5%),
    preserving the conditional home/away split among non-ties.
    """

    sd = max(float(margin_std), 1e-6)

    def cdf(value: float) -> float:
        return 0.5 * (1.0 + math.erf(value / math.sqrt(2.0)))

    lower = cdf((-0.5 - float(margin)) / sd)
    upper = cdf((0.5 - float(margin)) / sd)
    raw_values = {
        "awayWin": max(1e-12, lower),
        "tie": max(1e-12, upper - lower),
        "homeWin": max(1e-12, 1.0 - upper),
    }
    if tie_scale is None:
        values = raw_values
    else:
        raw_non_tie = raw_values["homeWin"] + raw_values["awayWin"]
        scaled_tie = min(0.05, max(0.0, raw_values["tie"] * float(tie_scale)))
        values = {
            "homeWin": (1.0 - scaled_tie) * raw_values["homeWin"] / raw_non_tie,
            "awayWin": (1.0 - scaled_tie) * raw_values["awayWin"] / raw_non_tie,
            "tie": scaled_tie,
        }
    total = sum(values.values())
    return {key: round(value / total, 12) for key, value in values.items()}


def _fit_tie_scale(
    examples: Sequence[Mapping[str, object]], params: Mapping[str, object], model_id: str
) -> float:
    """Fit an empirical tie-rate multiplier using training rows only."""

    raw_tie_probabilities: list[float] = []
    observed_ties = 0
    for example in examples:
        if model_id == "baseline":
            home, away = _baseline_means(example["feature"], params)
        else:
            home, away = _ridge_means(example["feature"], params)
        raw = outcome_probabilities(home - away, params["marginStd"])
        raw_tie_probabilities.append(raw["tie"])
        if example["homeScore"] == example["awayScore"]:
            observed_ties += 1
    n = len(examples)
    mean_raw_tie = float(np.mean(raw_tie_probabilities)) if raw_tie_probabilities else 0.0
    smoothed_observed_rate = (observed_ties + 0.5) / (n + 1.0)
    if mean_raw_tie <= 0.0:
        return 1.0
    return smoothed_observed_rate / mean_raw_tie


def _fit_ridge(examples: Sequence[Mapping[str, object]]) -> np.ndarray:
    x = np.asarray([example["x"] for example in examples], dtype=float)
    y = np.asarray([[example["homeScore"], example["awayScore"]] for example in examples], dtype=float)
    regularizer = np.eye(x.shape[1], dtype=float) * RIDGE_LAMBDA
    regularizer[0, 0] = 0.0
    left = x.T @ x + regularizer
    right = x.T @ y
    try:
        return np.linalg.solve(left, right)
    except np.linalg.LinAlgError:
        return np.linalg.lstsq(left, right, rcond=None)[0]


def fit_model_bundle(rows: Sequence[Mapping[str, object]], min_season: int | None, max_season: int) -> dict:
    """Fit fixed-parameter baseline and ridge coefficients on lagged examples."""

    examples = collect_training_examples(rows, min_season=min_season, max_season=max_season)
    if not examples:
        raise ValueError("no completed games available for model fitting")
    mean_points = float(np.mean([(e["homeScore"] + e["awayScore"]) / 2.0 for e in examples]))
    home_advantage = float(np.mean([e["homeScore"] - e["awayScore"] for e in examples]))
    baseline_params = {"meanPoints": mean_points, "homeAdvantage": home_advantage}
    coefficients = _fit_ridge(examples)
    ridge_params = {"coefficients": coefficients.tolist()}

    baseline_score_residuals: list[float] = []
    ridge_score_residuals: list[float] = []
    baseline_margin_residuals: list[float] = []
    ridge_margin_residuals: list[float] = []
    baseline_total_residuals: list[float] = []
    ridge_total_residuals: list[float] = []
    for example in examples:
        actual_home, actual_away = example["homeScore"], example["awayScore"]
        baseline_home, baseline_away = _baseline_means(example["feature"], baseline_params)
        ridge_home, ridge_away = _ridge_means(example["feature"], ridge_params)
        baseline_score_residuals.extend((actual_home - baseline_home, actual_away - baseline_away))
        ridge_score_residuals.extend((actual_home - ridge_home, actual_away - ridge_away))
        baseline_margin_residuals.append((actual_home - actual_away) - (baseline_home - baseline_away))
        ridge_margin_residuals.append((actual_home - actual_away) - (ridge_home - ridge_away))
        baseline_total_residuals.append((actual_home + actual_away) - (baseline_home + baseline_away))
        ridge_total_residuals.append((actual_home + actual_away) - (ridge_home + ridge_away))
    baseline_params.update(
        scoreStd=_safe_std(baseline_score_residuals, 13.0),
        marginStd=_safe_std(baseline_margin_residuals, 14.0),
        totalStd=_safe_std(baseline_total_residuals, 16.0),
    )
    ridge_params.update(
        scoreStd=_safe_std(ridge_score_residuals, 13.0),
        marginStd=_safe_std(ridge_margin_residuals, 14.0),
        totalStd=_safe_std(ridge_total_residuals, 16.0),
    )
    baseline_params.update(
        tieScale=_fit_tie_scale(examples, baseline_params, "baseline"),
        tieScaleMethod="training-only smoothed empirical tie rate; not overtime calibrated",
    )
    ridge_params.update(
        tieScale=_fit_tie_scale(examples, ridge_params, "ridge"),
        tieScaleMethod="training-only smoothed empirical tie rate; not overtime calibrated",
    )
    return {
        "baseline": baseline_params,
        "ridge": ridge_params,
        "games": len(examples),
        "minSeason": min_season,
        "maxSeason": max_season,
    }


def _predict_pair(feature: Mapping[str, float], bundle: Mapping[str, object], model_id: str) -> dict:
    if model_id == "baseline":
        params = bundle["baseline"]
        home, away = _baseline_means(feature, params)
    elif model_id == "ridge":
        params = bundle["ridge"]
        home, away = _ridge_means(feature, params)
    else:
        raise ValueError(f"unknown model: {model_id}")
    return _prediction(
        home,
        away,
        params["scoreStd"],
        params["marginStd"],
        params["totalStd"],
        tie_scale=params.get("tieScale"),
    )


def _ratings_snapshot(state: dict, teams: Sequence[str]) -> list[dict]:
    avg = _league_avg(state)
    result = []
    for team in sorted(set(teams)):
        values = _team_snapshot(state, team, avg)
        rating = (values["offense"] - avg) + (avg - values["defense"])
        result.append(
            {
                "team": team,
                "offense": round(values["offense"], 2),
                "defense": round(values["defense"], 2),
                "form": round(values["form"], 2),
                "games": values["games"],
                "rating": round(rating, 2),
            }
        )
    return result


def _metric_value(value: float) -> float:
    return round(float(value), 4)


def evaluate_games(games: Sequence[Mapping[str, object]], model_id: str) -> dict:
    """Evaluate completed output games using the exact multiclass metrics."""

    completed = [game for game in games if game.get("homeScore") is not None and game.get("awayScore") is not None]
    if not completed:
        return {"games": 0, "scoreMAE": None, "marginMAE": None, "totalMAE": None, "brier": None, "logLoss": None}
    score_errors: list[float] = []
    margin_errors: list[float] = []
    total_errors: list[float] = []
    brier: list[float] = []
    logloss: list[float] = []
    for game in completed:
        pred = game["predictions"][model_id]
        actual_home = float(game["homeScore"])
        actual_away = float(game["awayScore"])
        score_errors.extend((abs(pred["homeScore"] - actual_home), abs(pred["awayScore"] - actual_away)))
        margin_errors.append(abs((pred["homeScore"] - pred["awayScore"]) - (actual_home - actual_away)))
        total_errors.append(abs((pred["homeScore"] + pred["awayScore"]) - (actual_home + actual_away)))
        outcome = "homeWin" if actual_home > actual_away else "awayWin" if actual_home < actual_away else "tie"
        brier.append(sum((float(pred[key]) - (1.0 if key == outcome else 0.0)) ** 2 for key in ("homeWin", "awayWin", "tie")))
        logloss.append(-math.log(max(float(pred[outcome]), 1e-12)))
    return {
        "games": len(completed),
        "scoreMAE": _metric_value(np.mean(score_errors)),
        "marginMAE": _metric_value(np.mean(margin_errors)),
        "totalMAE": _metric_value(np.mean(total_errors)),
        "brier": _metric_value(np.mean(brier)),
        "logLoss": _metric_value(np.mean(logloss)),
    }


def _source_checksum(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def read_source_provenance(
    source_path: str | os.PathLike[str], provenance_path: str | os.PathLike[str] | None = None
) -> dict[str, object]:
    """Read and verify the retrieval metadata for a local source snapshot.

    The CSV's filesystem timestamp is intentionally ignored.  A copied source
    with the same sidecar therefore retains its original retrieval timestamp.
    Missing metadata is represented as ``unknown``; a present but mismatched
    checksum is an error because it could silently pair the wrong timestamp
    with the data.
    """

    source = Path(source_path)
    sidecar = Path(provenance_path) if provenance_path is not None else source.parent / "source-meta.json"
    checksum = _source_checksum(source)
    if not sidecar.exists():
        return {"sourceUrl": SOURCE_URL, "fetchedAt": "unknown", "sha256": checksum, "verified": False}
    try:
        metadata = json.loads(sidecar.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise ValueError(f"invalid provenance sidecar: {sidecar}") from exc
    if not isinstance(metadata, dict):
        raise ValueError(f"invalid provenance sidecar: {sidecar}")
    source_url = str(metadata.get("sourceUrl", ""))
    fetched_at = str(metadata.get("fetchedAt", ""))
    declared_hash = str(metadata.get("sha256", "")).lower()
    if source_url != SOURCE_URL:
        raise ValueError(f"provenance sourceUrl does not match the configured source: {sidecar}")
    if declared_hash != checksum:
        raise ValueError(
            f"provenance checksum mismatch for {source}: sidecar={declared_hash or 'missing'} actual={checksum}"
        )
    if not fetched_at or fetched_at == "unknown":
        raise ValueError(f"verified provenance must include a retrieval timestamp: {sidecar}")
    try:
        parsed = datetime.fromisoformat(fetched_at.replace("Z", "+00:00"))
    except ValueError as exc:
        raise ValueError(f"invalid provenance fetchedAt: {sidecar}") from exc
    if parsed.tzinfo is None:
        raise ValueError(f"provenance fetchedAt must include a timezone: {sidecar}")
    return {"sourceUrl": source_url, "fetchedAt": fetched_at, "sha256": checksum, "verified": True}


def _read_source(path: Path) -> list[dict]:
    with path.open(newline="", encoding="utf-8") as handle:
        return prepare_rows(csv.DictReader(handle))


def _latest_completed_date(rows: Sequence[Mapping[str, object]]) -> str:
    dates = [str(row["gameday"]) for row in rows if row.get("homeScore") is not None and row.get("awayScore") is not None]
    return max(dates) if dates else "unknown"


def _default_week(rows: Sequence[Mapping[str, object]], latest_season: int) -> int:
    season_rows = [row for row in rows if int(row["season"]) == latest_season]
    unplayed = [int(row["week"]) for row in season_rows if row.get("homeScore") is None or row.get("awayScore") is None]
    return min(unplayed) if unplayed else max(int(row["week"]) for row in season_rows)


def build_dataset(
    source_path: str | os.PathLike[str],
    output_path: str | os.PathLike[str],
    report_path: str | os.PathLike[str] | None = None,
    provenance_path: str | os.PathLike[str] | None = None,
) -> dict:
    """Build and save app-data.json, returning the same in-memory payload."""

    source = Path(source_path)
    provenance = read_source_provenance(source, provenance_path)
    rows = _read_source(source)
    if not rows:
        raise ValueError("source contains no regular-season rows")
    holdout_bundle = fit_model_bundle(rows, min_season=2015, max_season=2023)
    deployment_bundle = fit_model_bundle(rows, min_season=2015, max_season=2025)
    selected = [row for row in rows if int(row["season"]) in OUTPUT_SEASONS]
    teams = sorted({str(row["home"]) for row in selected} | {str(row["away"]) for row in selected})

    state = _new_state()
    output_games: list[dict] = []
    ratings: dict[str, list[dict]] = {}
    seen_rating_weeks: set[tuple[int, int]] = set()
    for batch in _batches(rows):
        first = batch[0]
        season, week = int(first["season"]), int(first["week"])
        if season in OUTPUT_SEASONS and (season, week) not in seen_rating_weeks:
            ratings[f"{season}-{week}"] = _ratings_snapshot(state, teams)
            seen_rating_weeks.add((season, week))
        for row in batch:
            if season not in OUTPUT_SEASONS or int(row["season"]) not in OUTPUT_SEASONS:
                continue
            feature = _feature_vector(row, state)
            bundle = holdout_bundle if season in (2024, 2025) else deployment_bundle
            output_games.append(
                {
                    "id": row["id"],
                    "season": int(row["season"]),
                    "week": int(row["week"]),
                    "home": row["home"],
                    "away": row["away"],
                    "kickoff": row["kickoff"],
                    "homeScore": row["homeScore"],
                    "awayScore": row["awayScore"],
                    "venue": row["venue"],
                    "neutralSite": row["neutralSite"],
                    "predictions": {
                        "baseline": _predict_pair(feature, bundle, "baseline"),
                        "ridge": _predict_pair(feature, bundle, "ridge"),
                    },
                }
            )
        for row in batch:
            _update_state(state, row)

    checksum = str(provenance["sha256"])
    latest_season = max(int(row["season"]) for row in rows)
    completed_2026 = sum(
        1 for row in rows if int(row["season"]) == latest_season and row.get("homeScore") is not None and row.get("awayScore") is not None
    )
    scheduled_2026 = sum(1 for row in rows if int(row["season"]) == latest_season)
    fetched_at = str(provenance["fetchedAt"])
    notice = (
        f"Offline nflverse regular-season snapshot through {_latest_completed_date(rows)}; "
        f"{latest_season} has {completed_2026} of {scheduled_2026} games completed. "
        f"Only lagged last-{FORM_WINDOW}-game points-for/against and margin results are used; "
        f"league scoring uses the last {LEAGUE_WINDOW} completed games. Weather, odds, injuries, "
        "style inputs and current-game actuals are excluded. Score ranges and normal-derived "
        "outcome probabilities use a modest training-only tie-rate correction and remain "
        "experimental, not calibrated. Neutral venues remove the baseline home edge and "
        "average ridge estimates across both team designations. Source SHA-256: "
        f"{checksum}."
    )
    payload = {
        "meta": {
            "sourceUrl": SOURCE_URL,
            "fetchedAt": fetched_at,
            "sourceSha256": checksum,
            "dataThrough": _latest_completed_date(rows),
            "latestSeason": latest_season,
            "defaultWeek": _default_week(rows, latest_season),
            "modelVersion": MODEL_VERSION,
            "notice": notice,
        },
        "models": [
            {
                "id": "baseline",
                "label": "Results baseline",
                "description": "Eight-game rolling points-for/against averages with fixed shrinkage, estimated home advantage except at neutral venues, and training-only tie-rate correction.",
                "metrics": evaluate_games([game for game in output_games if game["season"] in (2024, 2025)], "baseline"),
                "trainingRange": "2015-2023",
                "testRange": "2024-2025",
                "version": MODEL_VERSION,
            },
            {
                "id": "ridge",
                "label": "Ridge score model",
                "description": "Regularized eight-game lagged team offense/defense/form score model (fixed lambda 10) with neutral-site team-designation averaging and training-only tie-rate correction.",
                "metrics": evaluate_games([game for game in output_games if game["season"] in (2024, 2025)], "ridge"),
                "trainingRange": "2015-2023",
                "testRange": "2024-2025",
                "version": MODEL_VERSION,
            },
        ],
        "games": output_games,
        "ratings": ratings,
    }
    destination = Path(output_path)
    destination.parent.mkdir(parents=True, exist_ok=True)
    with destination.open("w", encoding="utf-8") as handle:
        json.dump(payload, handle, indent=2, allow_nan=False)
        handle.write("\n")
    if report_path is not None:
        _write_report(Path(report_path), payload, checksum, holdout_bundle, deployment_bundle, scheduled_2026, completed_2026)
    return payload


def _write_report(path: Path, payload: Mapping[str, object], checksum: str, holdout: Mapping[str, object], deployment: Mapping[str, object], scheduled_2026: int, completed_2026: int) -> None:
    models = payload["models"]
    holdout_tie_scales = {model_id: float(holdout[model_id]["tieScale"]) for model_id in ("baseline", "ridge")}
    deployment_tie_scales = {model_id: float(deployment[model_id]["tieScale"]) for model_id in ("baseline", "ridge")}
    lines = [
        "# NFL offline model report",
        "",
        f"- Source: {SOURCE_URL}",
        f"- Source SHA-256: `{checksum}`",
        f"- Snapshot through: {payload['meta']['dataThrough']} (retrieved at: {payload['meta']['fetchedAt']})",
        "- Schedule clocks: nflverse documents `gametime` as Eastern time; kickoff values are converted with the DST-aware America/New_York zone to UTC, and missing clocks remain null.",
        f"- Coverage: regular-season 2024 ({sum(g['season'] == 2024 for g in payload['games'])} games), 2025 ({sum(g['season'] == 2025 for g in payload['games'])}), 2026 ({completed_2026} completed of {scheduled_2026} scheduled)",
        "",
        "## Held-out validation",
        "",
        "Both models use 2015–2023 training games with a chronological cutoff at the end of 2023 and are scored on completed 2024–2025 regular-season games (544 games). Results from 1999–2014 may initialize the rolling history, but are never included in fit rows. Features are lagged and same-date games are batched before state updates. The deployment coefficients are refit on completed 2015–2025 games for 2026 forecasts.",
        "",
        "| Model | Games | Score MAE | Margin MAE | Total MAE | Brier | Log loss |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]
    for model in models:
        metrics = model["metrics"]
        lines.append(
            f"| {model['label']} | {metrics['games']} | {metrics['scoreMAE']} | {metrics['marginMAE']} | {metrics['totalMAE']} | {metrics['brier']} | {metrics['logLoss']} |"
        )
    lines += [
        "",
        "## Tie probability check",
        "",
        f"Tie scales are fitted from training rows only using `(observed ties + 0.5) / (games + 1)` divided by the mean raw normal tie probability: baseline {holdout_tie_scales['baseline']:.4f}, ridge {holdout_tie_scales['ridge']:.4f} for 2015–2023 validation forecasts; baseline {deployment_tie_scales['baseline']:.4f}, ridge {deployment_tie_scales['ridge']:.4f} for the 2015–2025 deployment fit. The correction only reallocates probability mass and caps ties at 5%; it does not change score means, intervals, or features. It is a modest empirical correction and is not an overtime-calibrated NFL tie model.",
        "",
        "| Season | Model | Completed | Observed ties | Expected ties | Brier | Log loss |",
        "| --- | --- | ---: | ---: | ---: | ---: | ---: |",
    ]
    for season in (2024, 2025, 2026):
        season_games = [game for game in payload["games"] if game["season"] == season]
        observed_ties = sum(
            game["homeScore"] is not None
            and game["awayScore"] is not None
            and game["homeScore"] == game["awayScore"]
            for game in season_games
        )
        for model_id in ("baseline", "ridge"):
            metrics = evaluate_games(season_games, model_id)
            expected_ties = sum(float(game["predictions"][model_id]["tie"]) for game in season_games if game["homeScore"] is not None and game["awayScore"] is not None)
            lines.append(
                f"| {season} | {model_id} | {metrics['games']} | {observed_ties} | {expected_ties:.2f} | {metrics['brier'] if metrics['brier'] is not None else '—'} | {metrics['logLoss'] if metrics['logLoss'] is not None else '—'} |"
            )
    lines += [
        "",
        "## Method and limits",
        "",
        f"The baseline uses each team's last {FORM_WINDOW} completed games, with fixed shrinkage of points-for/against toward the last {LEAGUE_WINDOW} completed-game league average (prior strength {int(PRIOR_GAMES)} games), an estimated training home advantage, and rolling margin form. Ridge uses the same lagged features with a fixed ridge penalty λ={int(RIDGE_LAMBDA)}; hyperparameters were fixed in advance rather than tuned on the holdout.",
        "",
        "Version 4 retains the source neutral-site flag. At neutral venues the baseline removes its home-advantage term, while ridge averages each team's estimates in both nominal home/away designations. No new fitted feature or tuned parameter is introduced. The same rule is used for residual variation and training-only tie-rate correction. Nonneutral score means retain their previous formulas. Archived version-3 forecasts remain unchanged and are evaluated separately from these rebuilt historical estimates.",
        "",
        "Predicted scores and intervals are experimental summaries from residual variation. The probability adjustment addresses the obvious raw-normal tie overestimate without claiming a score-forecast gain; other candidate feature changes were not consistently better and were not included. The feed contains no injuries, betting odds, weather or play-style variables, and unknown future scores remain null.",
        "",
    ]
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines), encoding="utf-8")


def main(argv: Sequence[str] | None = None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    root = Path(__file__).resolve().parents[1]
    source = Path(argv[0]) if argv else root / "data" / "games.csv"
    output = Path(argv[1]) if len(argv) > 1 else root / "data" / "app-data.json"
    report = Path(argv[2]) if len(argv) > 2 else root / "model" / "report.md"
    provenance = Path(argv[3]) if len(argv) > 3 else None
    build_dataset(source, output, report, provenance)
    print(f"wrote {output}")
    print(f"wrote {report}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

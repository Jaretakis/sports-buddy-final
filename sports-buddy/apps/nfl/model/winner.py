"""Chronological NFL winner modeling, evaluation, and transactional refresh."""
from __future__ import annotations

import copy
import csv
import hashlib
import json
import math
import os
import shutil
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Callable, Mapping, Sequence
from zoneinfo import ZoneInfo

import numpy as np

try:
    from . import build, refresh_week
except ImportError:
    import build
    import refresh_week

ACTIVE_MODEL = "ridge"
LOCKED_REFERENCES = {"ridge": {"brier": 0.229226, "logLoss": 0.650863, "games": 812}}
ACTIVE_VERSION = "winner-v1-ridge-locked-2026-10-28"
VERSION = ACTIVE_VERSION
MIN_PROMOTION_GAMES = 100
FEATURE_NAMES = ("homeOffense", "homeDefense", "awayOffense", "awayDefense",
                 "homeForm", "awayForm", "homeGames", "awayGames", "neutralSite")
EPSILON = 1e-12


def _sigmoid(value: float) -> float:
    value = max(-35.0, min(35.0, float(value)))
    return 1.0 / (1.0 + math.exp(-value))


def _logit(probability: float) -> float:
    p = min(1.0 - 1e-9, max(1e-9, float(probability)))
    return math.log(p / (1.0 - p))


def _feature_vector(feature: Mapping[str, object]) -> np.ndarray:
    average = float(feature["leagueAvg"])
    values = [
        float(feature["homeOffense"]) - average,
        float(feature["homeDefense"]) - average,
        float(feature["awayOffense"]) - average,
        float(feature["awayDefense"]) - average,
        float(feature["homeForm"]), float(feature["awayForm"]),
        float(feature["homeGames"]) / 8.0, float(feature["awayGames"]) / 8.0,
        1.0 if feature.get("neutralSite") else 0.0,
    ]
    return np.asarray(values, dtype=float)


def _examples(rows: Sequence[Mapping[str, object]]) -> list[dict]:
    snapshots = build.feature_snapshots(rows)
    output = []
    for row in sorted(rows, key=build._row_sort_key):
        feature = snapshots[str(row["id"])]
        output.append({"row": row, "feature": feature, "x": build._model_features(feature),
                       "homeScore": row.get("homeScore"), "awayScore": row.get("awayScore")})
    return output


def _validate_completed_chronology(rows: Sequence[Mapping[str, object]], fetched_at: datetime,
                                   generated_at: datetime) -> None:
    """Reject completed rows too recent to establish a final result safely."""
    eastern = ZoneInfo("America/New_York")
    retrieval_day = fetched_at.astimezone(eastern).date()
    for row in rows:
        home, away = row.get("homeScore"), row.get("awayScore")
        if home is None and away is None:
            continue
        if home is None or away is None:
            raise ValueError(f"completed game {row.get('id')} has only one actual score")
        game_date = datetime.fromisoformat(str(row["gameday"])).date()
        if game_date > retrieval_day or game_date > generated_at.astimezone(eastern).date():
            raise ValueError(f"completed game {row.get('id')} is after source retrieval or generation")
        kickoff = row.get("kickoff")
        if kickoff:
            kickoff_at = datetime.fromisoformat(str(kickoff).replace("Z", "+00:00"))
            if kickoff_at.tzinfo is None:
                raise ValueError(f"completed game {row.get('id')} kickoff must include a timezone")
            if kickoff_at > fetched_at or kickoff_at > generated_at:
                raise ValueError(f"completed game {row.get('id')} kickoff is after source retrieval or generation")
        if game_date == retrieval_day:
            raise ValueError(f"completed game {row.get('id')} falls inside the conservative cutoff window")
        if kickoff:
            kickoff_at = datetime.fromisoformat(str(kickoff).replace("Z", "+00:00"))
            cutoff = min(fetched_at, generated_at) - timedelta(hours=8)
            if kickoff_at > cutoff:
                raise ValueError(f"completed game {row.get('id')} falls inside the conservative cutoff window")


def _target(example: Mapping[str, object]) -> int | None:
    if example.get("homeScore") is None or example.get("awayScore") is None:
        return None
    home, away = float(example["homeScore"]), float(example["awayScore"])
    if home == away:
        return None
    return int(home > away)


def _standardizer(examples: Sequence[Mapping[str, object]]) -> tuple[np.ndarray, np.ndarray]:
    raw = np.asarray([_feature_vector(example["feature"]) for example in examples], dtype=float)
    means = np.mean(raw, axis=0)
    scales = np.std(raw, axis=0)
    scales[~np.isfinite(scales) | (scales < 1e-8)] = 1.0
    return means, scales


def _design(examples: Sequence[Mapping[str, object]], means: np.ndarray, scales: np.ndarray) -> np.ndarray:
    raw = np.asarray([_feature_vector(example["feature"]) for example in examples], dtype=float)
    return np.column_stack((np.ones(len(raw)), (raw - means) / scales))


def fit_classifier(examples: Sequence[Mapping[str, object]]) -> dict:
    """Fit fixed L2 logistic regression on decisive games only."""
    selected = [example for example in examples if _target(example) is not None]
    if len(selected) < 2 or len({_target(item) for item in selected}) < 2:
        raise ValueError("winner classifier needs decisive examples from both outcomes")
    means, scales = _standardizer(selected)
    x = _design(selected, means, scales)
    y = np.asarray([_target(item) for item in selected], dtype=float)
    beta = np.zeros(x.shape[1], dtype=float)
    penalty = np.eye(x.shape[1], dtype=float)
    penalty[0, 0] = 0.0
    for _ in range(100):
        p = np.clip(1.0 / (1.0 + np.exp(-np.clip(x @ beta, -30, 30))), 1e-8, 1 - 1e-8)
        gradient = x.T @ (p - y) + beta * penalty.diagonal()
        weights = p * (1 - p)
        hessian = (x.T * weights) @ x + penalty
        try:
            step = np.linalg.solve(hessian, gradient)
        except np.linalg.LinAlgError:
            step = np.linalg.lstsq(hessian, gradient, rcond=None)[0]
        beta -= step
        if float(np.max(np.abs(step))) < 1e-8:
            break
    if not np.all(np.isfinite(beta)):
        raise ValueError("winner classifier produced non-finite coefficients")
    return {"means": means.tolist(), "scales": scales.tolist(), "coefficients": beta.tolist(),
            "games": len(selected), "through": max(str(item["row"]["gameday"]) for item in selected)}


def classifier_logit(feature: Mapping[str, object], params: Mapping[str, object]) -> float:
    means = np.asarray(params["means"], dtype=float)
    scales = np.asarray(params["scales"], dtype=float)
    beta = np.asarray(params["coefficients"], dtype=float)
    x = np.concatenate(([1.0], (_feature_vector(feature) - means) / scales))
    return float(x @ beta)


def fit_calibrator(logits: Sequence[float], labels: Sequence[int]) -> tuple[float, float]:
    """Fit a two-parameter sigmoid calibration layer to a separate window."""
    if len(logits) != len(labels):
        raise ValueError("calibration logits and labels must have equal length")
    if len(logits) < 2 or len(set(int(value) for value in labels)) < 2:
        raise ValueError("calibration needs both decisive outcomes")
    x = np.column_stack((np.ones(len(logits)), np.asarray(logits, dtype=float)))
    y = np.asarray(labels, dtype=float)
    beta = np.asarray([0.0, 1.0])
    penalty = np.zeros((2, 2), dtype=float)
    for _ in range(100):
        p = np.clip(1.0 / (1.0 + np.exp(-np.clip(x @ beta, -30, 30))), 1e-8, 1 - 1e-8)
        gradient = x.T @ (p - y) + penalty @ beta
        hessian = (x.T * (p * (1 - p))) @ x + penalty + np.eye(2) * 1e-8
        step = np.linalg.solve(hessian, gradient)
        beta -= step
        beta[1] = max(0.0, beta[1])
        if float(np.max(np.abs(step))) < 1e-8:
            break
    if not np.all(np.isfinite(beta)):
        raise ValueError("calibration produced non-finite coefficients")
    return float(beta[0]), float(beta[1])


def calibrate_logit(logit: float, params: Sequence[float]) -> float:
    return _sigmoid(float(params[0]) + float(params[1]) * float(logit))


def probabilities(home_probability: float, tie_probability: float) -> dict[str, float]:
    """Combine conditional two-way win probability with ridge tie mass."""
    home = float(home_probability)
    tie = float(tie_probability)
    if not math.isfinite(home) or not math.isfinite(tie) or not 0 <= home <= 1 or not 0 <= tie < 1:
        raise ValueError("winner and tie probabilities must be finite and bounded")
    result = {"homeWin": (1.0 - tie) * home, "awayWin": (1.0 - tie) * (1.0 - home), "tie": tie}
    total = sum(result.values())
    return {key: value / total for key, value in result.items()}


def metrics(probabilities_: Sequence[float], labels: Sequence[int]) -> dict:
    if len(probabilities_) != len(labels):
        raise ValueError("probabilities and labels must have equal length")
    if not labels:
        return {"games": 0, "brier": None, "logLoss": None, "accuracy": None, "calibrationBins": []}
    probs = [float(value) for value in probabilities_]
    clean_labels = [float(value) for value in labels]
    if (any(not math.isfinite(value) or value < 0 or value > 1 for value in probs)
            or any(not math.isfinite(value) or value not in (0.0, 1.0) for value in clean_labels)):
        raise ValueError("metrics require finite probabilities and binary labels")
    probs = [min(1 - 1e-12, max(1e-12, value)) for value in probs]
    labels = [int(value) for value in clean_labels]
    bins = []
    for index in range(10):
        low, high = index / 10, (index + 1) / 10
        members = [(p, int(y)) for p, y in zip(probs, labels) if low <= p < high or (index == 9 and p == 1)]
        if members:
            bins.append({"low": low, "high": high, "games": len(members),
                         "meanProbability": round(sum(p for p, _ in members) / len(members), 6),
                         "observedRate": round(sum(y for _, y in members) / len(members), 6)})
    n = len(labels)
    return {"games": n,
            "brier": round(sum((p - y) ** 2 for p, y in zip(probs, labels)) / n, 6),
            "logLoss": round(-sum(y * math.log(p) + (1 - y) * math.log(1 - p) for p, y in zip(probs, labels)) / n, 6),
            "accuracy": round(sum((p >= .5) == bool(y) for p, y in zip(probs, labels)) / n, 6),
            "calibrationBins": bins}


def should_promote(incumbent: Mapping[str, object], candidate: Mapping[str, object]) -> bool:
    return (int(candidate.get("games", 0)) >= MIN_PROMOTION_GAMES
            and candidate.get("games") == incumbent.get("games")
            and incumbent.get("brier") is not None and candidate.get("brier") is not None
            and incumbent.get("logLoss") is not None and candidate.get("logLoss") is not None
            and float(candidate["brier"]) < float(incumbent["brier"])
            and float(candidate["logLoss"]) < float(incumbent["logLoss"]))


def chronological_partitions(rows: Sequence[Mapping[str, object]]) -> dict:
    seasons = sorted({int(row["season"]) for row in rows})
    definitions = {"train": (2015, 2018), "calibration": (2019, 2020),
                   "selection": (2021, 2023), "retrospective": (2024, 2025), "prospective": (2026, 9999)}
    result = {}
    for name, (start, end) in definitions.items():
        present = [season for season in seasons if start <= season <= end]
        result[name] = {"seasons": present,
                        "from": f"{present[0]}-01-01" if present else None,
                        "through": f"{present[-1]}-12-31" if present else None}
    return result


def _season_examples(examples: Sequence[Mapping[str, object]], start: int, end: int) -> list[dict]:
    return [dict(item) for item in examples if start <= int(item["row"]["season"]) <= end and _target(item) is not None]


def _predict_ridge(example: Mapping[str, object], bundle: Mapping[str, object]) -> tuple[float, float, float, float]:
    pred = build._predict_pair(example["feature"], bundle, "ridge")
    denom = max(EPSILON, pred["homeWin"] + pred["awayWin"])
    conditional_home = pred["homeWin"] / denom
    return conditional_home, pred["tie"], pred["homeScore"], pred["awayScore"]


def _candidate_metrics(examples, probabilities_) -> dict:
    labels = [_target(item) for item in examples]
    return metrics(probabilities_, labels)


def _selection(rows, examples) -> tuple[dict, dict, dict, dict]:
    train = _season_examples(examples, 2015, 2018)
    calibration = _season_examples(examples, 2019, 2020)
    test = _season_examples(examples, 2021, 2023)
    if not train or not test:
        raise ValueError("insufficient pre-2024 rows for chronological selection")
    logistic = fit_classifier(train)
    raw_cal_logits = [classifier_logit(item["feature"], logistic) for item in calibration]
    cal_labels = [_target(item) for item in calibration]
    calibrator = fit_calibrator(raw_cal_logits, cal_labels) if len(set(cal_labels)) > 1 else None
    ridge_bundle = build.fit_model_bundle(rows, min_season=2015, max_season=2018)
    ridge_probs, logistic_probs, calibrated_probs = [], [], []
    for item in test:
        ridge_p, _, _, _ = _predict_ridge(item, ridge_bundle)
        logit = classifier_logit(item["feature"], logistic)
        ridge_probs.append(ridge_p)
        logistic_probs.append(_sigmoid(logit))
        calibrated_probs.append(calibrate_logit(logit, calibrator) if calibrator else _sigmoid(logit))
    candidates = {
        "ridge": _candidate_metrics(test, ridge_probs),
        "logistic": _candidate_metrics(test, logistic_probs),
        "logistic-calibrated": _candidate_metrics(test, calibrated_probs),
    }
    chosen = "ridge"
    eligible = [key for key in ("logistic", "logistic-calibrated") if should_promote(candidates["ridge"], candidates[key])]
    if eligible:
        chosen = min(eligible, key=lambda key: (candidates[key]["brier"], candidates[key]["logLoss"]))
    return candidates, chosen, logistic, (calibrator, ridge_bundle)


def _score_mae(examples: Sequence[Mapping[str, object]], ridge_bundle: Mapping[str, object]) -> float | None:
    scored = [item for item in examples if item.get("homeScore") is not None and item.get("awayScore") is not None]
    if not scored:
        return None
    errors = []
    for item in scored:
        _, _, home_mean, away_mean = _predict_ridge(item, ridge_bundle)
        errors.extend((abs(home_mean - float(item["homeScore"])), abs(away_mean - float(item["awayScore"]))))
    return round(sum(errors) / len(errors), 4)


def _score_game_count(examples: Sequence[Mapping[str, object]]) -> int:
    """Count every completed score pair, including tied games."""
    return sum(1 for item in examples
               if item.get("homeScore") is not None and item.get("awayScore") is not None)


def _chronological_comparison(rows, examples, seasons: Sequence[int]) -> dict:
    outputs = {"ridge": ([], []), "logistic": ([], []), "logistic-calibrated": ([], [])}
    comparison_seasons = []
    for season in seasons:
        test = _season_examples(examples, season, season)
        if not test:
            continue
        train_end = season - 3
        train = _season_examples(examples, 2015, train_end)
        calibration = _season_examples(examples, train_end + 1, season - 1)
        if len(train) < 2 or len({_target(item) for item in train}) < 2:
            continue
        classifier = fit_classifier(train)
        calibrator = None
        if len(calibration) >= 2 and len({_target(item) for item in calibration}) > 1:
            calibrator = fit_calibrator([classifier_logit(item["feature"], classifier) for item in calibration],
                                        [_target(item) for item in calibration])
        ridge_bundle = build.fit_model_bundle(rows, min_season=2015, max_season=season - 1)
        for item in test:
            label = _target(item)
            ridge_probability, _, _, _ = _predict_ridge(item, ridge_bundle)
            logit = classifier_logit(item["feature"], classifier)
            values = {"ridge": ridge_probability, "logistic": _sigmoid(logit),
                      "logistic-calibrated": calibrate_logit(logit, calibrator) if calibrator else _sigmoid(logit)}
            for key, probability in values.items():
                outputs[key][0].append(probability)
                outputs[key][1].append(label)
        comparison_seasons.append(season)
    labels = {"ridge": "Ridge incumbent", "logistic": "Regularized logistic",
              "logistic-calibrated": "Calibrated regularized logistic"}
    candidates = [{"id": key, "label": labels[key], **metrics(*values)} for key, values in outputs.items()]
    return {"seasons": comparison_seasons, "games": candidates[0]["games"], "candidates": candidates,
            "qualification": "Chronological retrospective comparison only; these results were previously seen and do not change recipe selection."}


def append_future_history(history: Mapping[str, object], games: Sequence[Mapping[str, object]], now: str,
                          model_version: str, data_through: str, source_sha256: str | None = None) -> dict:
    result = copy.deepcopy(dict(history))
    if result.get("schemaVersion") != 1 or not isinstance(result.get("forecasts"), list):
        raise ValueError("unsupported winner-history schema")
    instant = datetime.fromisoformat(now.replace("Z", "+00:00"))
    if instant.tzinfo is None:
        raise ValueError("history knownAt must include a timezone")
    known_ids = set()
    for record in result["forecasts"]:
        if not isinstance(record, dict) or any(not record.get(key) for key in
                ("forecastId", "id", "home", "away", "kickoff", "modelVersion", "knownAt", "dataThrough")):
            raise ValueError("winner-history contains an incomplete forecast identity")
        if record["forecastId"] in known_ids:
            raise ValueError("winner-history contains duplicate forecast IDs")
        known_at = datetime.fromisoformat(str(record["knownAt"]).replace("Z", "+00:00"))
        kickoff_at = datetime.fromisoformat(str(record["kickoff"]).replace("Z", "+00:00"))
        if known_at.tzinfo is None or kickoff_at.tzinfo is None or known_at > kickoff_at or known_at > instant:
            raise ValueError("winner-history forecast time is invalid or after kickoff")
        known_ids.add(record["forecastId"])
    for game in games:
        kickoff = game.get("kickoff")
        if (not kickoff or not game.get("home") or not game.get("away")
                or game.get("homeScore") is not None or game.get("awayScore") is not None):
            continue
        try:
            kickoff_time = datetime.fromisoformat(str(kickoff).replace("Z", "+00:00"))
            if kickoff_time.tzinfo is None:
                continue
            started = kickoff_time <= instant
        except ValueError:
            continue
        if started:
            continue
        snapshot_source = str(source_sha256 or game.get("sourceSha256") or "")
        content = {key: value for key, value in game.items() if key not in {"forecastId", "knownAt", "modelVersion", "dataThrough"}}
        identity = {"game": content, "modelVersion": model_version, "sourceSha256": snapshot_source}
        snapshot_id = hashlib.sha256(json.dumps(identity, sort_keys=True, separators=(",", ":"),
            allow_nan=False).encode("utf-8")).hexdigest()
        forecast_id = f"{game['id']}|{game['home']}|{game['away']}|{game['kickoff']}|{model_version}|{snapshot_id}"
        if forecast_id in known_ids:
            continue
        record = copy.deepcopy(dict(game))
        record.update({"forecastId": forecast_id, "knownAt": now, "modelVersion": model_version,
                       "dataThrough": data_through, "sourceSha256": snapshot_source, "snapshotId": snapshot_id})
        result["forecasts"].append(record)
        known_ids.add(forecast_id)
    return result


def prospective_monitor(records, actuals, reference, version):
    """Grade only frozen, pre-kickoff forecasts of the active version."""
    by_id, ambiguous = {}, set()
    for actual in actuals:
        if actual.get("id") in by_id:
            ambiguous.add(actual.get("id"))
        by_id[actual.get("id")] = actual
    latest = {}
    for record in records:
        actual = by_id.get(record.get("id"))
        if not actual or record.get("id") in ambiguous or record.get("modelVersion") != version:
            continue
        if any(record.get(k) != actual.get(k) for k in ("home", "away", "kickoff")):
            continue
        if record.get("homeScore") is not None or record.get("awayScore") is not None or record.get("state") not in (None, "pre", "scheduled") or actual.get("state") in ("pre", "scheduled", "in", "cancelled", "canceled"):
            continue
        try:
            kickoff = datetime.fromisoformat(record["kickoff"].replace("Z", "+00:00"))
            known = datetime.fromisoformat(record["knownAt"].replace("Z", "+00:00"))
            cutoff = datetime.strptime(record["dataThrough"], "%Y-%m-%d").date()
            home, away, tie = (float(record[k]) for k in ("homeWin", "awayWin", "tie"))
            hs, aws = float(actual["homeScore"]), float(actual["awayScore"])
            if (kickoff.tzinfo is None or known.tzinfo is None or known >= kickoff or cutoff >= kickoff.date()
                    or any(not math.isfinite(v) for v in (home, away, tie, hs, aws))
                    or min(home, away, tie, hs, aws) < 0 or home + away <= 0 or abs(home + away + tie - 1) > 1e-7):
                continue
        except (KeyError, TypeError, ValueError):
            continue
        key = (record["id"], record["home"], record["away"], record["kickoff"])
        if key not in latest or known > latest[key][0]:
            latest[key] = (known, kickoff, home / (home + away), hs, aws)
    decisive = [(p, int(hs > aws)) for _, _, p, hs, aws in latest.values() if hs != aws]
    brier = sum((p - y) ** 2 for p, y in decisive) / len(decisive) if decisive else None
    loss = sum(-math.log(max(1e-15, p if y else 1-p)) for p, y in decisive) / len(decisive) if decisive else None
    valid_ref = isinstance(reference, dict) and all(isinstance(reference.get(k), (int, float)) and math.isfinite(reference[k]) and reference[k] >= 0 for k in ("brier", "logLoss"))
    state = "insufficient" if len(decisive) < 100 or not valid_ref else ("degraded" if brier > reference["brier"] + .02 or loss > reference["logLoss"] + .05 else "healthy")
    dates = sorted(v[1].astimezone(ZoneInfo("America/New_York")).date().isoformat() for v in latest.values())
    return {"state": state, "modelVersion": version, "minimum": 100, "thresholds": {"brier": .02, "logLoss": .05},
            "reference": {"period": "2021–2023 selection (different cohort)", "games": reference.get("games") if valid_ref else None, "brier": reference["brier"] if valid_ref else None, "logLoss": reference["logLoss"] if valid_ref else None},
            "completed": len(latest), "decisive": len(decisive), "ties": len(latest)-len(decisive), "brier": brier, "logLoss": loss,
            "periodStart": dates[0] if dates else None, "dataThrough": dates[-1] if dates else None}


def _game_record(item, winner_probability, tie_probability, projected_home, projected_away) -> dict:
    row, feature = item["row"], item["feature"]
    probs = probabilities(winner_probability, tie_probability)
    return {"id": str(row["id"]), "season": int(row["season"]), "week": int(row["week"]),
            "home": str(row["home"]), "away": str(row["away"]), "kickoff": row.get("kickoff"),
            "homeScore": row.get("homeScore"), "awayScore": row.get("awayScore"),
            "projectedHomeScore": round(float(projected_home), 1), "projectedAwayScore": round(float(projected_away), 1),
            **probs, "inputs": {"homeGames": int(feature["homeGames"]), "awayGames": int(feature["awayGames"]),
                "homeOffense": round(float(feature["homeOffense"]), 2), "awayOffense": round(float(feature["awayOffense"]), 2),
                "homeDefense": round(float(feature["homeDefense"]), 2), "awayDefense": round(float(feature["awayDefense"]), 2),
                "homeForm": round(float(feature["homeForm"]), 2), "awayForm": round(float(feature["awayForm"]), 2),
                "neutralSite": bool(feature["neutralSite"])}}


def _validate_payload(payload: Mapping[str, object]) -> None:
    if payload.get("schemaVersion") != 1 or not isinstance(payload.get("games"), list):
        raise ValueError("invalid winner-data schema")
    seen = set()
    for game in payload["games"]:
        identity = (game.get("id"), game.get("home"), game.get("away"), game.get("kickoff"))
        if any(value is None for value in identity[:3]) or identity in seen:
            raise ValueError("winner games need unique full game identity")
        seen.add(identity)
        probs = [float(game[name]) for name in ("homeWin", "awayWin", "tie")]
        if any(not math.isfinite(p) or p < 0 or p > 1 for p in probs) or abs(sum(probs) - 1) > 1e-9:
            raise ValueError("winner probabilities are invalid")
        for key in ("homeScore", "awayScore"):
            if game[key] is not None and not math.isfinite(float(game[key])):
                raise ValueError("actual game scores must be finite or null")
    if payload["evaluation"].get("selectedModel") != payload["meta"].get("selectedModel"):
        raise ValueError("winner selected model metadata disagrees")
    score_games = payload["evaluation"].get("scoreModelGames")
    if not isinstance(score_games, int) or score_games < 0:
        raise ValueError("score-model evaluation needs a completed-game sample count")


def _read_history(path: Path) -> dict:
    if not path.exists():
        return {"schemaVersion": 1, "forecasts": []}
    value = json.loads(path.read_text(encoding="utf-8"))
    if value.get("schemaVersion") != 1 or not isinstance(value.get("forecasts"), list):
        raise ValueError("unsupported winner-history schema")
    return value


def _write_json(path: Path, payload: Mapping[str, object]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def build_winners(source, provenance, output, history, report, now) -> dict:
    """Build validated winner forecast, immutable future history and report."""
    source_path = Path(source)
    if isinstance(provenance, (str, os.PathLike)):
        checked = build.read_source_provenance(source_path, provenance)
    else:
        checked = dict(provenance)
    actual_hash = hashlib.sha256(source_path.read_bytes()).hexdigest()
    if (checked.get("sha256") != actual_hash or not checked.get("verified")
            or checked.get("sourceUrl") != build.SOURCE_URL or not checked.get("fetchedAt")):
        raise ValueError("winner generation requires verified source provenance")
    generated_time = datetime.fromisoformat(now.replace("Z", "+00:00"))
    fetched_time = datetime.fromisoformat(str(checked["fetchedAt"]).replace("Z", "+00:00"))
    if generated_time.tzinfo is None or fetched_time.tzinfo is None:
        raise ValueError("winner generation and source retrieval times must include a timezone")
    if fetched_time > generated_time:
        raise ValueError("verified source retrieval is after generation time")
    rows = build._read_source(source_path)
    if not rows:
        raise ValueError("source contains no regular-season rows")
    _validate_completed_chronology(rows, fetched_time, generated_time)
    examples = _examples(rows)
    candidates, recommended, selection_classifier, selection_fit = _selection(rows, examples)
    selected = ACTIVE_MODEL
    calibration_params, _ = selection_fit
    current_year = max(int(row["season"]) for row in rows)
    latest_completed = build._latest_completed_date(rows)

    # The immutable recipe is refit with disjoint recent calibration data for
    # current-season forecasts; selection never sees 2024 onward.
    fit_end = max(2018, current_year - 3)
    cal_start, cal_end = fit_end + 1, current_year - 1
    deployment_train = _season_examples(examples, 2015, fit_end)
    deployment_cal = _season_examples(examples, cal_start, cal_end)
    if selected == "ridge":
        deployment_classifier = None
    else:
        deployment_classifier = fit_classifier(deployment_train)
    if deployment_classifier and deployment_cal:
        deployment_calibrator = fit_calibrator(
            [classifier_logit(item["feature"], deployment_classifier) for item in deployment_cal],
            [_target(item) for item in deployment_cal])
    elif deployment_classifier:
        deployment_calibrator = None
    else:
        deployment_calibrator = None
    # Keep score projections identical to the reviewed app score recipe.
    # Retrospective 2024/2025 use its fixed 2015-2023 holdout fit; 2026 uses
    # its 2015-2025 deployment fit. Recommendations never alter these fits.
    holdout_score_bundle = build.fit_model_bundle(rows, min_season=2015, max_season=2023)
    deployment_ridge = build.fit_model_bundle(rows, min_season=2015, max_season=2025)

    # Historical game probabilities use per-season model fits trained only on
    # seasons before the target season. Selection decision remains frozen.
    output_games = []
    cache = {}
    for item in examples:
        season = int(item["row"]["season"])
        if season < 2024:
            continue
        if season not in cache:
            train_through = max(2015, season - 3)
            calibration_start, calibration_end = train_through + 1, season - 1
            train_examples = _season_examples(examples, 2015, train_through)
            classifier = fit_classifier(train_examples) if len(train_examples) > 1 else None
            cal_examples = _season_examples(examples, calibration_start, calibration_end)
            calibrator = (fit_calibrator([classifier_logit(ex["feature"], classifier) for ex in cal_examples],
                                         [_target(ex) for ex in cal_examples])
                          if classifier and len({_target(ex) for ex in cal_examples}) > 1 else None)
            ridge_bundle = build.fit_model_bundle(rows, min_season=2015, max_season=season - 1)
            cache[season] = classifier, calibrator, ridge_bundle
        classifier, calibrator, ridge_bundle = cache[season]
        score_bundle = holdout_score_bundle if season in (2024, 2025) else deployment_ridge
        _, tie, projected_home, projected_away = _predict_ridge(item, score_bundle)
        ridge_conditional, _, _, _ = _predict_ridge(item, score_bundle if season in (2024, 2025) else ridge_bundle)
        if selected == "ridge" or classifier is None:
            home_probability = ridge_conditional
        else:
            logit = classifier_logit(item["feature"], classifier)
            home_probability = calibrate_logit(logit, calibrator) if selected == "logistic-calibrated" and calibrator else _sigmoid(logit)
        output_games.append(_game_record(item, home_probability, tie, projected_home, projected_away))

    active_training = [item for item in examples if 2015 <= int(item["row"]["season"]) < current_year and item["homeScore"] is not None and item["awayScore"] is not None]
    active_calibration = deployment_cal if selected == "logistic-calibrated" and deployment_calibrator is not None else []
    meta = {"generatedAt": now, "dataThrough": latest_completed, "sourceFetchedAt": checked["fetchedAt"],
            "sourceSha256": actual_hash, "version": VERSION, "selectedModel": selected,
            "calibrated": bool(active_calibration),
            "trainingThrough": max((item["row"]["gameday"] for item in active_training), default="unknown"),
            "calibrationThrough": max((item["row"]["gameday"] for item in active_calibration), default=None)}
    candidate_rows = [{"id": key, "label": {"ridge": "Ridge incumbent", "logistic": "Regularized logistic",
                      "logistic-calibrated": "Calibrated regularized logistic"}[key], **value}
                      for key, value in candidates.items()]
    score_selection = [item for item in examples if 2021 <= int(item["row"]["season"]) <= 2023]
    selection_train = _season_examples(examples, 2015, 2018)
    selection_calibration = _season_examples(examples, 2019, 2020)
    selection_cutoffs = {
        "trainingThrough": max((item["row"]["gameday"] for item in selection_train), default="unknown"),
        "calibrationThrough": max((item["row"]["gameday"] for item in selection_calibration), default="unknown"),
    }
    evaluation = {"period": "2021-2023 chronological selection; 2024-2025 retrospective comparison; 2026 exploratory",
                  "qualification": f"Active recipe is pinned to reviewed {ACTIVE_MODEL} ({ACTIVE_VERSION}); selection recommends {recommended} for review only and never changes refresh outputs. Candidate selection uses decisive 2021-2023 games after train through 2018 and separate calibration through 2020. 2024-2025 were previously seen retrospective comparisons; 2026 was excluded from selection.",
                  "selectedModel": selected, "recommendedModel": recommended, "candidates": candidate_rows,
                  "selectionCutoffs": selection_cutoffs,
                  "scoreModelMAE": _score_mae(score_selection, selection_fit[1]),
                  "scoreModelGames": _score_game_count(score_selection),
                  "retrospectiveComparisons": {
                      "2024-2025": _chronological_comparison(rows, examples, (2024, 2025)),
                      "2026": _chronological_comparison(rows, examples, (2026,))}}
    old_history = _read_history(Path(history))
    evaluation["prospectiveMonitor"] = prospective_monitor(old_history["forecasts"], output_games, LOCKED_REFERENCES.get(selected), VERSION)
    payload = {"schemaVersion": 1, "meta": meta, "evaluation": evaluation, "games": output_games}
    _validate_payload(payload)
    updated_history = append_future_history(old_history, output_games, now, VERSION, latest_completed, actual_hash)
    report_lines = ["# NFL winner model report", "", f"- Generated: {now}", f"- Source SHA-256: `{actual_hash}`",
        f"- Data through: {latest_completed}", f"- Active reviewed model: `{selected}` (`{ACTIVE_VERSION}`)",
        f"- Selection recommendation (review only): `{recommended}`",
        f"- Active model training cutoff: {meta['trainingThrough']}",
        f"- Active calibration cutoff: {meta['calibrationThrough'] or 'not applicable'}", "",
        "## Chronological selection (2021–2023)", "", "| Candidate | Games | Brier | Log loss | Accuracy |", "|---|---:|---:|---:|---:|"]
    for candidate in candidate_rows:
        report_lines.append(f"| {candidate['label']} | {candidate['games']} | {candidate['brier']} | {candidate['logLoss']} | {candidate['accuracy']} |")
    report_lines += ["", evaluation["qualification"],
        f"Selection fit cutoff: {selection_cutoffs['trainingThrough']}; separate calibration cutoff: {selection_cutoffs['calibrationThrough']}.", "",
        f"Unchanged ridge score-model MAE on completed 2021–2023 games (ties included, n={evaluation['scoreModelGames']}): {evaluation['scoreModelMAE']}.", "",
        "## Retrospective comparisons (not used for selection)", "",
        "| Period | Candidate | Games | Brier | Log loss | Accuracy |", "|---|---|---:|---:|---:|---:|"]
    for period, block in evaluation["retrospectiveComparisons"].items():
        for candidate in block["candidates"]:
            report_lines.append(f"| {period} | {candidate['label']} | {candidate['games']} | {candidate['brier']} | {candidate['logLoss']} | {candidate['accuracy']} |")
    monitor = evaluation["prospectiveMonitor"]
    report_lines += ["", "These per-season chronological fits use only prior-season completed games. The results are descriptive and do not select or retune the pinned active recipe.",
        "", "## Prospective monitoring", "", f"State: {monitor['state']} · active version: {monitor['modelVersion']} · period: {monitor['periodStart']} to {monitor['dataThrough']}.",
        f"Completed: {monitor['completed']} · decisive: {monitor['decisive']} · ties excluded: {monitor['ties']} · minimum decisive games: {monitor['minimum']}.",
        f"Prospective Brier: {monitor['brier']} · log loss: {monitor['logLoss']}. Historical 2021–2023 selection reference (different cohort, n={monitor['reference']['games']}): Brier {monitor['reference']['brier']} · log loss {monitor['reference']['logLoss']}.",
        "Warning thresholds are Brier +0.02 or log loss +0.05; fixed before prospective results. Insufficient evidence includes a missing reference. Healthy means thresholds were not crossed, not proof of profitability. This is a descriptive drift warning, not a significance, causal, bookmaker or profitability comparison; it never tunes the model.",
        "", "## Method and limitations", "",
        "The classifier is standardized L2 logistic regression (fixed λ=1) over lagged eight-game team offense, defense, margin form, game counts, and neutral-site status. A sigmoid layer is fit only on the separate chronological calibration period. Tied games are excluded from binary fitting and metrics; the existing ridge tie mass is retained for the three-outcome display. Score means remain the existing ridge outputs.",
        "", "Historical per-game model fits use only seasons before each target season. Forecast history appends only games whose kickoff is after generation time and whose actual score is unknown. 2024–2025 were already seen during prior development and are retrospective; 2026 is excluded from selection. Results do not establish profitability. Injuries, weather, lineups, odds and play-by-play efficiency are not inputs.", ""]
    Path(output).parent.mkdir(parents=True, exist_ok=True)
    Path(history).parent.mkdir(parents=True, exist_ok=True)
    Path(report).parent.mkdir(parents=True, exist_ok=True)
    _write_json(Path(output), payload)
    _write_json(Path(history), updated_history)
    Path(report).write_text("\n".join(report_lines), encoding="utf-8")
    return payload


def write_fixture_csv(rows: Sequence[Mapping[str, object]], path: Path) -> None:
    """Test utility: serialize normalized rows as the source's public CSV shape."""
    fields = ["game_id", "season", "game_type", "week", "gameday", "gametime", "away_team", "home_team",
              "away_score", "home_score", "stadium", "location"]
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields)
        writer.writeheader()
        for row in rows:
            writer.writerow({"game_id": row["id"], "season": row["season"], "game_type": "REG", "week": row["week"],
                "gameday": row["gameday"], "gametime": "13:00", "away_team": row["away"], "home_team": row["home"],
                "away_score": row["awayScore"], "home_score": row["homeScore"], "stadium": "Fixture", "location": "Home"})


def refresh_transaction(root: Path, *, source_path: Path | None = None, provenance_path: Path | None = None,
                        now: str | None = None, build_hook: Callable | None = None) -> dict:
    """Stage and validate all refresh outputs, then replace the live set together."""
    root = Path(root)
    data_dir = root / "apps/nfl/data"
    model_dir = root / "apps/nfl/model"
    data_dir.mkdir(parents=True, exist_ok=True)
    now = now or datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    targets = [data_dir / "games.csv", data_dir / "source-meta.json", data_dir / "app-data.json",
               data_dir / "forecast-history.json", model_dir / "report.md", data_dir / "winner-data.json",
               data_dir / "winner-history.json", model_dir / "winner-report.md"]
    with tempfile.TemporaryDirectory(prefix="nfl-learning-refresh-", dir=data_dir) as directory:
        stage = Path(directory)
        staged = {path.name: stage / path.name for path in targets}
        src = Path(source_path) if source_path else data_dir / "games.csv"
        prov = Path(provenance_path) if provenance_path else data_dir / "source-meta.json"
        shutil.copyfile(src, staged["games.csv"])
        shutil.copyfile(prov, staged["source-meta.json"])
        previous_app = data_dir / "app-data.json"
        previous_history = data_dir / "forecast-history.json"
        if previous_app.exists(): shutil.copyfile(previous_app, staged["app-data.json"])
        if previous_history.exists(): shutil.copyfile(previous_history, staged["forecast-history.json"])
        previous_report = model_dir / "report.md"
        if previous_report.exists(): shutil.copyfile(previous_report, staged["report.md"])
        if (data_dir / "winner-history.json").exists():
            shutil.copyfile(data_dir / "winner-history.json", staged["winner-history.json"])
        if build_hook:
            build_hook(stage, staged)
        refresh_week.refresh(staged["games.csv"], staged["source-meta.json"], staged["app-data.json"],
                             staged["report.md"], staged["forecast-history.json"], clock=lambda: now)
        provenance = build.read_source_provenance(staged["games.csv"], staged["source-meta.json"])
        payload = build_winners(staged["games.csv"], provenance, staged["winner-data.json"],
                                staged["winner-history.json"], staged["winner-report.md"], now)
        required = [staged[path.name] for path in targets]
        if any(not path.exists() for path in required):
            raise ValueError("refresh did not produce the full NFL artifact set")
        json.loads(staged["app-data.json"].read_text(encoding="utf-8"))
        _validate_payload(json.loads(staged["winner-data.json"].read_text(encoding="utf-8")))
        json.loads(staged["forecast-history.json"].read_text(encoding="utf-8"))
        json.loads(staged["winner-history.json"].read_text(encoding="utf-8"))
        backups = {}
        replaced = []
        try:
            for target in targets:
                if target.exists():
                    backup = stage / (target.name + ".backup")
                    shutil.copyfile(target, backup)
                    backups[target] = backup
                target.parent.mkdir(parents=True, exist_ok=True)
                os.replace(staged[target.name], target)
                replaced.append(target)
        except Exception:
            for target in reversed(replaced):
                if target in backups:
                    os.replace(backups[target], target)
                else:
                    target.unlink(missing_ok=True)
            raise
    return payload

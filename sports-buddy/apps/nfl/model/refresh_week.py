"""Refresh local NFL data while preserving forecasts before replacing them.

Download the public CSV and its truthful retrieval sidecar separately. This
command verifies that sidecar, archives every previously unplayed forecast,
builds the new snapshot, and archives only the new snapshot's future games.
Existing archive entries are immutable and identified by the exact app-data
SHA-256. Source retrieval time, model cutoff, and forecast existence evidence
remain separate fields.
"""

from __future__ import annotations

import argparse
import copy
import hashlib
import json
import os
import subprocess
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable

try:
    from . import build
except ImportError:
    import build


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _date(value: str) -> datetime:
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        raise ValueError("forecast timestamp must include a timezone")
    return parsed


def _write_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    staging = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    try:
        staging.write_text(json.dumps(payload, indent=2, allow_nan=False) + "\n", encoding="utf-8")
        os.replace(staging, path)
    finally:
        staging.unlink(missing_ok=True)


def load_history(path: Path) -> dict:
    if not path.exists():
        return {"schemaVersion": 1, "archives": []}
    value = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(value, dict) or value.get("schemaVersion") != 1 or not isinstance(value.get("archives"), list):
        raise ValueError("unsupported forecast-history schema")
    ids = [archive.get("snapshotId") for archive in value["archives"]]
    if any(not item for item in ids) or len(set(ids)) != len(ids):
        raise ValueError("forecast history contains missing or duplicate snapshot IDs")
    return value


def legacy_git_evidence(raw: bytes, git_root: Path, commit: str, path: str) -> tuple[str, dict]:
    """Verify the exact old bytes before accepting a local Git timestamp."""
    full_commit = subprocess.check_output(["git", "rev-parse", "--verify", f"{commit}^{{commit}}"], cwd=git_root, text=True).strip()
    saved = subprocess.check_output(["git", "show", f"{full_commit}:{path}"], cwd=git_root)
    if saved != raw:
        raise ValueError("legacy Git snapshot differs from current app-data bytes")
    stamp = subprocess.check_output(["git", "show", "-s", "--format=%cI", full_commit], cwd=git_root, text=True).strip()
    stamp = _date(stamp).astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
    return stamp, {
        "type": "local-git-commit",
        "commit": full_commit,
        "path": path,
        "appDataSha256": hashlib.sha256(saved).hexdigest(),
        "qualification": "Local Git commit timestamp establishes saved snapshot provenance, not independently timestamped publication.",
    }


def archive_snapshot(
    history: dict,
    raw: bytes,
    archived_at: str,
    known_at: str,
    evidence: dict,
    *,
    future_only: bool = False,
) -> bool:
    """Append an immutable copy; a repeated exact snapshot is a no-op."""
    snapshot_id = hashlib.sha256(raw).hexdigest()
    if any(item["snapshotId"] == snapshot_id for item in history["archives"]):
        return False
    snapshot = json.loads(raw)
    instant = _date(known_at)
    games = []
    for game in snapshot["games"]:
        if game.get("homeScore") is not None or game.get("awayScore") is not None:
            continue
        if future_only and (not game.get("kickoff") or _date(game["kickoff"]) <= instant):
            continue
        games.append(copy.deepcopy(game))
    if not games:
        return False
    history["archives"].append({
        "schemaVersion": 1,
        "snapshotId": snapshot_id,
        "archivedAt": archived_at,
        "forecastKnownAt": known_at,
        "forecastKnownAtEvidence": copy.deepcopy(evidence),
        "sourceMeta": copy.deepcopy(snapshot["meta"]),
        "models": copy.deepcopy(snapshot["models"]),
        "games": games,
    })
    return True


def refresh(
    source: Path,
    provenance: Path,
    app_data: Path,
    report: Path,
    history_path: Path,
    *,
    legacy_root: Path | None = None,
    legacy_commit: str | None = None,
    legacy_path: str = "apps/nfl/data/app-data.json",
    clock: Callable[[], str] = now_iso,
) -> dict:
    checked = build.read_source_provenance(source, provenance)
    if not checked["verified"]:
        raise ValueError("weekly refresh requires verified source retrieval metadata")
    history = load_history(history_path)
    if app_data.exists():
        raw = app_data.read_bytes()
        previous = json.loads(raw)
        if legacy_commit:
            if legacy_root is None:
                raise ValueError("legacy Git evidence needs --legacy-git-root")
            known_at, evidence = legacy_git_evidence(raw, legacy_root, legacy_commit, legacy_path)
        elif previous.get("meta", {}).get("generatedAt"):
            known_at = previous["meta"]["generatedAt"]
            _date(known_at)
            evidence = {"type": "local-refresh", "qualification": "Recorded by the local refresh when this exact forecast snapshot was generated."}
        else:
            known_at = clock()
            evidence = {"type": "observed-existing-file", "qualification": "First observed at archive time; earlier forecast generation time is unknown. Only games kicking off after forecastKnownAt qualify as pregame forecasts."}
        if archive_snapshot(history, raw, clock(), known_at, evidence):
            # Persist the old predictions before invoking any builder. If a
            # rebuild fails, both the old app-data and this archive survive.
            _write_json(history_path, history)
        if previous["meta"].get("sourceSha256") == checked["sha256"] and previous["meta"].get("modelVersion") == build.MODEL_VERSION:
            return previous

    app_data.parent.mkdir(parents=True, exist_ok=True)
    report.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="nfl-refresh-", dir=app_data.parent) as directory:
        staging = Path(directory)
        payload = build.build_dataset(source, staging / "app-data.json", staging / "report.md", provenance)
        generated_at = clock()
        payload["meta"]["generatedAt"] = generated_at
        _write_json(staging / "app-data.json", payload)
        raw = (staging / "app-data.json").read_bytes()
        evidence = {"type": "local-refresh", "qualification": "Recorded by the local refresh when this exact forecast snapshot was generated."}
        archive_snapshot(history, raw, clock(), generated_at, evidence, future_only=True)
        _write_json(history_path, history)
        os.replace(staging / "report.md", report)
        os.replace(staging / "app-data.json", app_data)
    return payload


def main(argv: list[str] | None = None) -> int:
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=root / "data/games.csv")
    parser.add_argument("--provenance", type=Path, default=root / "data/source-meta.json")
    parser.add_argument("--app-data", type=Path, default=root / "data/app-data.json")
    parser.add_argument("--report", type=Path, default=root / "model/report.md")
    parser.add_argument("--history", type=Path, default=root / "data/forecast-history.json")
    parser.add_argument("--legacy-git-root", type=Path)
    parser.add_argument("--legacy-commit")
    parser.add_argument("--legacy-path", default="apps/nfl/data/app-data.json")
    args = parser.parse_args(argv)
    payload = refresh(args.source, args.provenance, args.app_data, args.report, args.history,
        legacy_root=args.legacy_git_root, legacy_commit=args.legacy_commit, legacy_path=args.legacy_path)
    print(f"NFL snapshot through {payload['meta']['dataThrough']}; default week {payload['meta']['defaultWeek']}")
    print(f"Forecast history: {args.history}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

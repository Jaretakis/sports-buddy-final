"""Guarantees that a refresh cannot silently rewrite prospective history."""

import copy
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

try:
    import refresh_week
except ModuleNotFoundError:
    from model import refresh_week


NOW = "2026-10-23T20:00:00Z"


def game(game_id, kickoff, score=None):
    return {"id": game_id, "season": 2026, "week": 7, "kickoff": kickoff,
        "away": "A", "home": "B", "awayScore": score, "homeScore": score,
        "predictions": {"baseline": {"homeScore": 21.5, "awayScore": 20.1}}}


def payload(games, version="old", source_hash="old-hash"):
    return {"meta": {"modelVersion": version, "sourceSha256": source_hash,
        "dataThrough": "2026-10-22", "defaultWeek": 7, "fetchedAt": "2026-10-13T13:00:00Z"},
        "models": [{"id": "baseline", "version": version}], "games": games}


class RefreshHistoryTests(unittest.TestCase):
    def test_archive_is_deep_immutable_and_repeated_sha_is_noop(self):
        old = payload([game("pending", "2026-10-25T17:00:00Z"), game("done", "2026-10-22T00:00:00Z", 20)])
        raw = json.dumps(old).encode()
        history = {"schemaVersion": 1, "archives": []}
        evidence = {"type": "test"}
        self.assertTrue(refresh_week.archive_snapshot(history, raw, NOW, NOW, evidence))
        stored = copy.deepcopy(history)
        old["games"][0]["predictions"]["baseline"]["homeScore"] = 99
        evidence["type"] = "changed"
        self.assertFalse(refresh_week.archive_snapshot(history, raw, "2026-11-01T00:00:00Z", NOW, evidence))
        self.assertEqual(history, stored)
        self.assertEqual(history["archives"][0]["snapshotId"], hashlib.sha256(raw).hexdigest())
        self.assertEqual([g["id"] for g in history["archives"][0]["games"]], ["pending"])

    def test_future_archive_excludes_thursday_and_unknown_or_elapsed_kickoff(self):
        games = [game("future", "2026-10-25T17:00:00Z"), game("thursday", "2026-10-22T00:00:00Z", 20),
            game("elapsed-result-unknown", "2026-10-22T00:00:00Z"), game("unknown-clock", None)]
        history = {"schemaVersion": 1, "archives": []}
        refresh_week.archive_snapshot(history, json.dumps(payload(games)).encode(), NOW, NOW, {}, future_only=True)
        self.assertEqual([g["id"] for g in history["archives"][0]["games"]], ["future"])

    def _files(self, root):
        source = root / "games.csv"
        source.write_text("fixture\n", encoding="utf-8")
        provenance = root / "source-meta.json"
        metadata = {"sourceUrl": refresh_week.build.SOURCE_URL, "fetchedAt": "2026-10-23T19:00:00Z",
            "sha256": hashlib.sha256(source.read_bytes()).hexdigest()}
        provenance.write_text(json.dumps(metadata), encoding="utf-8")
        app = root / "app-data.json"
        old = payload([game("old", "2026-10-25T17:00:00Z")])
        old["meta"]["generatedAt"] = "2026-10-15T15:54:12Z"
        app.write_text(json.dumps(old), encoding="utf-8")
        return source, provenance, app, root / "report.md", root / "history.json", metadata

    def test_archive_is_persisted_before_builder_and_survives_builder_failure(self):
        with tempfile.TemporaryDirectory() as directory:
            source, provenance, app, report, history, _ = self._files(Path(directory))
            original = app.read_bytes()
            def fail(*args):
                saved = json.loads(history.read_text())
                self.assertEqual(saved["archives"][0]["games"][0]["id"], "old")
                self.assertEqual(saved["archives"][0]["forecastKnownAt"], "2026-10-15T15:54:12Z")
                raise RuntimeError("fixture build failure")
            with patch.object(refresh_week.build, "build_dataset", side_effect=fail):
                with self.assertRaisesRegex(RuntimeError, "fixture build failure"):
                    refresh_week.refresh(source, provenance, app, report, history, clock=lambda: NOW)
            self.assertEqual(app.read_bytes(), original)
            self.assertEqual(len(json.loads(history.read_text())["archives"]), 1)

    def test_refresh_uses_actual_generation_time_and_same_source_repeated_is_noop(self):
        with tempfile.TemporaryDirectory() as directory:
            source, provenance, app, report, history, metadata = self._files(Path(directory))
            fresh = payload([game("future", "2026-10-25T17:00:00Z"), game("thursday", "2026-10-22T00:00:00Z", 20)],
                version=refresh_week.build.MODEL_VERSION, source_hash=metadata["sha256"])
            def builder(source, output, report, provenance):
                Path(output).write_text(json.dumps(fresh), encoding="utf-8")
                Path(report).write_text("new report", encoding="utf-8")
                return copy.deepcopy(fresh)
            with patch.object(refresh_week.build, "build_dataset", side_effect=builder) as build_mock:
                refresh_week.refresh(source, provenance, app, report, history, clock=lambda: NOW)
                first_app = app.read_bytes()
                first_history = history.read_bytes()
                refresh_week.refresh(source, provenance, app, report, history, clock=lambda: "2026-10-24T00:00:00Z")
                self.assertEqual(build_mock.call_count, 1)
            self.assertEqual(app.read_bytes(), first_app)
            self.assertEqual(history.read_bytes(), first_history)
            archives = json.loads(first_history)["archives"]
            self.assertEqual(len(archives), 2)
            self.assertEqual(archives[1]["forecastKnownAt"], NOW)
            self.assertEqual(archives[1]["sourceMeta"]["generatedAt"], NOW)
            self.assertNotEqual(archives[1]["forecastKnownAt"], archives[1]["sourceMeta"]["fetchedAt"])
            self.assertEqual([g["id"] for g in archives[1]["games"]], ["future"])
            self.assertEqual(report.read_text(), "new report")

    def test_legacy_evidence_rejects_different_git_bytes(self):
        with patch.object(refresh_week.subprocess, "check_output", side_effect=["abc123\n", b"different"]):
            with self.assertRaisesRegex(ValueError, "differs"):
                refresh_week.legacy_git_evidence(b"current", Path("/private/tmp"), "abc123", "app-data.json")


if __name__ == "__main__":
    unittest.main()

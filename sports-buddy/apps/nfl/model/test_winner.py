"""Behavioral tests for the separate, chronological winner model."""
import copy
import csv
import hashlib
import json
import math
import subprocess
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

try:
    import winner
except ModuleNotFoundError:
    from model import winner


def rows_fixture():
    rows = []
    for season in range(2015, 2027):
        for week in range(1, 5):
            day = f"{season}-10-{(week * 6):02d}"
            for index, (away, home) in enumerate((("A", "B"), ("C", "D"))):
                away_score = 14 + ((season + week + index) % 14)
                home_score = away_score + (5 if (season + week + index) % 3 else -4)
                rows.append({"game_id": f"{season}-{week}-{index}", "season": season,
                    "week": week, "game_type": "REG", "gameday": day,
                    "gametime": "13:00", "away_team": away, "home_team": home,
                    "away_score": str(away_score), "home_score": str(home_score),
                    "location": "Home"})
    return winner.build.prepare_rows(rows)


class WinnerBehaviorTests(unittest.TestCase):
    def test_monday_night_monitor_uses_source_date_and_passes_frontend_validation(self):
        actual = {"id": "night", "home": "A", "away": "B", "kickoff": "2026-10-27T00:15:00Z", "homeScore": 21, "awayScore": 10}
        forecast = {**actual, "homeScore": None, "awayScore": None, "homeWin": .7, "awayWin": .3, "tie": 0, "knownAt": "2026-10-26T12:00:00Z", "dataThrough": "2026-10-25", "modelVersion": winner.VERSION}
        monitor = winner.prospective_monitor([forecast], [actual], winner.LOCKED_REFERENCES["ridge"], winner.VERSION)
        project = Path(__file__).resolve().parents[3]
        script = """const fs=require('fs'),vm=require('vm');
          const root=process.argv[1], monitor=JSON.parse(fs.readFileSync(0,'utf8'));
          const data=JSON.parse(fs.readFileSync(root+'/apps/nfl/data/winner-data.json'));
          const history=JSON.parse(fs.readFileSync(root+'/apps/nfl/data/winner-history.json'));
          data.evaluation.prospectiveMonitor=monitor; const context={window:{},Date}; vm.createContext(context);
          vm.runInContext(fs.readFileSync(root+'/src/nfl-desk.js','utf8'),context);
          // Refresh rebuilds these artifacts before running this test. Validate at
          // publication time (or after the fixed Monday fixture), not a stale date.
          const now=Math.max(Date.parse('2026-10-28T14:00:00Z'),Date.parse(data.meta.generatedAt));
          context.window.NFLDesk.validateArtifacts(data,history,now);
        """
        result = subprocess.run(["node", "-e", script, str(project)], input=json.dumps(monitor), text=True, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((monitor["periodStart"], monitor["dataThrough"]), ("2026-10-26", "2026-10-26"))

    def test_prospective_monitor_uses_latest_eligible_active_forecasts(self):
        actuals = [{"id": str(i), "home": "A", "away": "B", "kickoff": "2026-10-01T12:00:00Z", "homeScore": 21, "awayScore": 10} for i in range(100)]
        records = [{**g, "homeScore": None, "awayScore": None, "homeWin": .7, "awayWin": .3, "tie": 0, "knownAt": "2026-09-30T12:00:00Z", "dataThrough": "2026-09-29", "modelVersion": winner.VERSION} for g in actuals]
        reference = {"brier": .1, "logLoss": .32}
        monitor = winner.prospective_monitor(records, actuals, reference, winner.VERSION)
        self.assertEqual(monitor["state"], "healthy")
        self.assertEqual(monitor["decisive"], 100)
        records.append({**records[0], "homeWin": .1, "awayWin": .9, "knownAt": "2026-10-01T11:00:00Z"})
        records.append({**records[1], "homeWin": .1, "awayWin": .9, "knownAt": "2026-10-01T12:00:00Z"})
        records.append({**records[2], "homeWin": .1, "awayWin": .9, "modelVersion": "old"})
        monitor = winner.prospective_monitor(records, actuals, reference, winner.VERSION)
        self.assertEqual(monitor["decisive"], 100)
        self.assertGreater(monitor["brier"], .09)
        self.assertEqual(winner.prospective_monitor(records[:99], actuals, reference, winner.VERSION)["state"], "insufficient")
        self.assertEqual(winner.prospective_monitor(records, actuals, {"brier": 0, "logLoss": 0}, winner.VERSION)["state"], "degraded")
        self.assertEqual(winner.prospective_monitor(records, actuals, None, winner.VERSION)["state"], "insufficient")
        actuals[0]["awayScore"] = 21
        self.assertEqual(winner.prospective_monitor(records, actuals, reference, winner.VERSION)["ties"], 1)

    def test_monitor_excludes_mismatched_live_and_invalid_temporal_records(self):
        actual = {"id": "x", "home": "A", "away": "B", "kickoff": "2026-10-01T12:00:00Z", "homeScore": 21, "awayScore": 10}
        base = {**actual, "homeScore": None, "awayScore": None, "homeWin": .7, "awayWin": .3, "tie": 0, "knownAt": "2026-09-30T12:00:00Z", "dataThrough": "2026-09-29", "modelVersion": winner.VERSION}
        for change in ({"home": "C"}, {"away": "C"}, {"kickoff": "2026-10-01T13:00:00Z"}, {"id": "other"}, {"state": "in"}, {"state": "post"}, {"knownAt": actual["kickoff"]}, {"dataThrough": "2026-10-01"}, {"modelVersion": "old"}):
            with self.subTest(change=change):
                self.assertEqual(winner.prospective_monitor([{**base, **change}], [actual], None, winner.VERSION)["completed"], 0)

    def test_future_season_refits_winner_but_preserves_score_and_tie(self):
        rows = rows_fixture()
        rows.append({"id": "2027-game", "season": 2027, "week": 1, "gameday": "2027-10-01", "kickoff": "2027-10-01T17:00:00Z", "home": "B", "away": "A", "homeScore": None, "awayScore": None, "venue": "Home", "location": "Home", "neutralSite": False})
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp)/"games.csv"
            winner.write_fixture_csv(rows, source)
            provenance = {"sourceUrl": winner.build.SOURCE_URL, "fetchedAt": "2027-09-01T12:00:00Z", "sha256": hashlib.sha256(source.read_bytes()).hexdigest(), "verified": True}
            data = winner.build_winners(source, provenance, Path(tmp)/"out.json", Path(tmp)/"history.json", Path(tmp)/"report.md", "2027-09-02T12:00:00Z")
            game = next(g for g in data["games"] if g["id"] == "2027-game")
            item = next(i for i in winner._examples(winner.build._read_source(source)) if i["row"]["id"] == "2027-game")
            old = winner._predict_ridge(item, winner.build.fit_model_bundle(rows, min_season=2015, max_season=2025))
            new = winner._predict_ridge(item, winner.build.fit_model_bundle(rows, min_season=2015, max_season=2026))
            self.assertAlmostEqual(game["homeWin"] / (game["homeWin"] + game["awayWin"]), new[0])
            self.assertNotAlmostEqual(old[0], new[0])
            self.assertEqual((game["projectedHomeScore"], game["projectedAwayScore"]), (round(old[2], 1), round(old[3], 1)))
            self.assertAlmostEqual(game["tie"], old[1])
            self.assertEqual(data["meta"]["trainingThrough"], "2026-10-24")
    def test_probabilities_are_bounded_and_sum_with_tie_mass(self):
        probs = winner.probabilities(0.73, 0.08)
        self.assertEqual(set(probs), {"homeWin", "awayWin", "tie"})
        self.assertTrue(all(math.isfinite(v) and 0 <= v <= 1 for v in probs.values()))
        self.assertAlmostEqual(sum(probs.values()), 1.0, places=12)

    def test_calibration_fit_uses_only_the_separate_calibration_pairs(self):
        # Thirty calibration observations with mildly overconfident scores.
        logits = [-2, -1, -0.5, 0.5, 1, 2] * 5
        labels = [0, 0, 1, 0, 1, 1] * 5
        params = winner.fit_calibrator(logits, labels)
        # A separate evaluation outcome is never an argument to this fit.
        changed_evaluation_labels = [1 - value for value in labels]
        self.assertEqual(params, winner.fit_calibrator(logits, labels))
        self.assertNotEqual(params, winner.fit_calibrator(logits, changed_evaluation_labels))
        self.assertGreater(params[1], 0)
        self.assertGreater(winner.calibrate_logit(0.2, params), 0.5)

    def test_future_and_same_day_scores_cannot_change_earlier_features(self):
        rows = rows_fixture()
        before = winner.build.feature_snapshots(rows)
        changed = copy.deepcopy(rows)
        target = next(i for i, row in enumerate(changed) if row["season"] == 2025 and row["week"] == 2)
        same_day = changed[target]["gameday"]
        for row in changed:
            if row["gameday"] >= same_day:
                row["homeScore"], row["awayScore"] = 60, 0
        after = winner.build.feature_snapshots(changed)
        for row in rows:
            if row["gameday"] <= same_day:
                self.assertEqual(before[row["id"]], after[row["id"]])

    def test_partitions_are_strictly_ordered_and_disjoint(self):
        parts = winner.chronological_partitions(rows_fixture())
        self.assertLess(parts["train"]["through"], parts["calibration"]["from"])
        self.assertLess(parts["calibration"]["through"], parts["selection"]["from"])
        self.assertLess(parts["selection"]["through"], parts["retrospective"]["from"])
        self.assertNotIn(2026, parts["selection"]["seasons"])

    def test_empty_binary_metrics_are_null(self):
        self.assertEqual(winner.metrics([], []), {"games": 0, "brier": None,
            "logLoss": None, "accuracy": None, "calibrationBins": []})

    def test_score_model_sample_count_includes_completed_ties(self):
        examples = [
            {"homeScore": 17, "awayScore": 17},
            {"homeScore": 24, "awayScore": 20},
            {"homeScore": None, "awayScore": None},
        ]
        self.assertEqual(winner._score_game_count(examples), 2)

    def test_binary_metrics_reject_invalid_probabilities_and_fractional_labels(self):
        for probabilities, labels in (([-.1], [0]), ([float("nan")], [1]), ([.6], [.5])):
            with self.subTest(probabilities=probabilities, labels=labels):
                with self.assertRaises(ValueError):
                    winner.metrics(probabilities, labels)

    def test_losing_candidate_cannot_replace_incumbent(self):
        old = dict(games=544, brier=.22, logLoss=.62)
        brier_wins_log_loss_loses = dict(games=544, brier=.21, logLoss=.63)
        log_loss_wins_brier_loses = dict(games=544, brier=.23, logLoss=.61)
        both_win = dict(games=544, brier=.21, logLoss=.61)
        self.assertFalse(winner.should_promote(old, brier_wins_log_loss_loses))
        self.assertFalse(winner.should_promote(old, log_loss_wins_brier_loses))
        self.assertTrue(winner.should_promote(old, both_win))

    def test_history_only_appends_future_forecasts_and_preserves_prior_records(self):
        original = {"schemaVersion": 1, "forecasts": [{"forecastId": "old", "id": "old", "home": "H", "away": "A",
            "kickoff": "2030-01-01T00:00:00Z", "knownAt": "2026-10-27T00:00:00Z", "modelVersion": "v1", "dataThrough": "2026-10-25"}]}
        frozen = copy.deepcopy(original)
        games = [
            {"id": "future", "home": "H", "away": "A", "kickoff": "2030-02-01T00:00:00Z", "homeScore": None, "awayScore": None,
             "homeWin": .5, "awayWin": .45, "tie": .05},
            {"id": "elapsed", "kickoff": "2020-01-01T00:00:00Z", "homeScore": None, "awayScore": None,
             "homeWin": .5, "awayWin": .45, "tie": .05},
        ]
        updated = winner.append_future_history(original, games, "2026-10-28T12:00:00Z", "v1", "2026-10-25")
        self.assertEqual(original, frozen)
        self.assertEqual([f["id"] for f in updated["forecasts"]], ["old", "future"])

    def test_rescheduled_or_reidentified_game_gets_a_distinct_history_entry(self):
        history = {"schemaVersion": 1, "forecasts": [{"forecastId": "x", "id": "g", "home": "H", "away": "A",
            "kickoff": "2030-01-01T00:00:00Z", "knownAt": "2026-10-27T00:00:00Z", "modelVersion": "v1", "dataThrough": "2026-10-25"}]}
        moved = {"id": "g", "home": "H", "away": "A", "kickoff": "2030-01-08T00:00:00Z",
            "homeScore": None, "awayScore": None, "homeWin": .5, "awayWin": .45, "tie": .05}
        updated = winner.append_future_history(history, [moved], "2026-10-28T12:00:00Z", "v1", "2026-10-25")
        self.assertEqual(len(updated["forecasts"]), 2)

    def test_changed_future_forecast_content_appends_and_identical_snapshot_is_idempotent(self):
        history = {"schemaVersion": 1, "forecasts": []}
        game = {"id": "g", "home": "H", "away": "A", "kickoff": "2030-01-01T00:00:00Z",
            "homeScore": None, "awayScore": None, "homeWin": .52, "awayWin": .43, "tie": .05,
            "projectedHomeScore": 24.0, "projectedAwayScore": 20.0,
            "inputs": {"homeGames": 8, "awayGames": 8}, "sourceSha256": "snapshot-one"}
        first = winner.append_future_history(history, [game], "2026-10-28T12:00:00Z", "ridge-v1", "2026-10-25")
        repeated = winner.append_future_history(first, [game], "2026-10-29T12:00:00Z", "ridge-v1", "2026-10-25")
        changed = copy.deepcopy(game)
        changed["homeWin"], changed["awayWin"] = .58, .37
        second = winner.append_future_history(repeated, [changed], "2026-11-04T12:00:00Z", "ridge-v1", "2026-11-01")
        self.assertEqual(len(first["forecasts"]), 1)
        self.assertEqual(len(repeated["forecasts"]), 1)
        self.assertEqual(len(second["forecasts"]), 2)
        self.assertEqual(second["forecasts"][0]["knownAt"], "2026-10-28T12:00:00Z")

    def test_active_recipe_is_pinned_when_selection_recommends_another_model(self):
        rows = rows_fixture()
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "games.csv"
            winner.write_fixture_csv(rows, source)
            provenance = {"sourceUrl": winner.build.SOURCE_URL, "fetchedAt": "2026-10-27T12:00:00Z",
                "sha256": hashlib.sha256(source.read_bytes()).hexdigest(), "verified": True}
            selected = winner._selection(rows, winner._examples(rows))
            changed_recommendation = (selected[0], "logistic-calibrated", selected[2], selected[3])
            with patch.object(winner, "_selection", return_value=changed_recommendation):
                data = winner.build_winners(source, provenance, Path(tmp)/"winner.json", Path(tmp)/"history.json",
                    Path(tmp)/"report.md", "2026-10-28T12:00:00Z")
            self.assertEqual(data["meta"]["selectedModel"], winner.ACTIVE_MODEL)
            self.assertEqual(data["meta"]["version"], winner.ACTIVE_VERSION)
            self.assertEqual(data["evaluation"]["recommendedModel"], "logistic-calibrated")

    def test_completed_rows_after_retrieval_or_generation_are_rejected(self):
        for day, fetched in (("2026-10-27", "2026-10-27T12:00:00Z"), ("2026-10-29", "2026-10-27T12:00:00Z")):
            with self.subTest(day=day):
                rows = rows_fixture()
                rows[-1]["gameday"] = day
                rows[-1]["kickoff"] = f"{day}T17:00:00Z"
                with tempfile.TemporaryDirectory() as tmp:
                    source = Path(tmp) / "games.csv"
                    winner.write_fixture_csv(rows, source)
                    provenance = {"sourceUrl": winner.build.SOURCE_URL, "fetchedAt": fetched,
                        "sha256": hashlib.sha256(source.read_bytes()).hexdigest(), "verified": True}
                    with self.assertRaisesRegex(ValueError, "completed.*after"):
                        winner.build_winners(source, provenance, Path(tmp)/"winner.json", Path(tmp)/"history.json",
                            Path(tmp)/"report.md", "2026-10-28T12:00:00Z")

    def test_recent_completed_rows_are_rejected_by_conservative_cutoff(self):
        cases = (
            ("same-day-one-minute", "2026-10-27", "12:57", "2026-10-27T16:58:00Z", "2026-10-27T17:00:00Z"),
            ("same-day-missing-kickoff", "2026-10-27", "", "2026-10-27T16:58:00Z", "2026-10-27T17:00:00Z"),
            ("prior-date-within-eight-hours", "2026-10-26", "23:00", "2026-10-27T09:00:00Z", "2026-10-27T10:00:00Z"),
        )
        for name, day, gametime, fetched, generated in cases:
            with self.subTest(name=name), tempfile.TemporaryDirectory() as tmp:
                rows = rows_fixture()
                source = Path(tmp) / "games.csv"
                winner.write_fixture_csv(rows, source)
                with source.open(newline="", encoding="utf-8") as handle:
                    source_rows = list(csv.DictReader(handle))
                    fields = source_rows[0].keys()
                source_rows[-1]["gameday"] = day
                source_rows[-1]["gametime"] = gametime
                with source.open("w", newline="", encoding="utf-8") as handle:
                    writer = csv.DictWriter(handle, fieldnames=fields)
                    writer.writeheader()
                    writer.writerows(source_rows)
                provenance = {"sourceUrl": winner.build.SOURCE_URL, "fetchedAt": fetched,
                    "sha256": hashlib.sha256(source.read_bytes()).hexdigest(), "verified": True}
                with self.assertRaisesRegex(ValueError, "conservative cutoff"):
                    winner.build_winners(source, provenance, Path(tmp)/"winner.json", Path(tmp)/"history.json",
                        Path(tmp)/"report.md", generated)

    def test_history_rejects_duplicate_or_incomplete_prior_records(self):
        corrupt = {"schemaVersion": 1, "forecasts": [{"forecastId": "x", "id": "g"}, {"forecastId": "x", "id": "g"}]}
        with self.assertRaisesRegex(ValueError, "duplicate|identity"):
            winner.append_future_history(corrupt, [], "2026-10-28T12:00:00Z", "v1", "2026-10-25")

    def test_build_winners_emits_contract_and_finite_probability_fields(self):
        rows = rows_fixture()
        rows.append({"id": "2022-tie-score-sample", "season": 2022, "week": 5, "gameday": "2022-12-31",
            "kickoff": "2022-12-31T18:00:00Z", "home": "B", "away": "A", "homeScore": 17,
            "awayScore": 17, "venue": "Home", "location": "Home", "neutralSite": False})
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "games.csv"
            winner.write_fixture_csv(rows, source)
            provenance = {"sourceUrl": winner.build.SOURCE_URL, "fetchedAt": "2026-10-27T12:00:00Z",
                "sha256": hashlib.sha256(source.read_bytes()).hexdigest(), "verified": True}
            (Path(tmp) / "source-meta.json").write_text(json.dumps(provenance), encoding="utf-8")
            out, history, report = (Path(tmp) / name for name in ("winner.json", "history.json", "report.md"))
            data = winner.build_winners(source, provenance, out, history, report, "2026-10-28T12:00:00Z")
            score_path = Path(tmp) / "existing-score.json"
            score_data = winner.build.build_dataset(source, score_path, provenance_path=Path(tmp) / "source-meta.json")
            self.assertEqual(data["schemaVersion"], 1)
            self.assertTrue({"generatedAt", "dataThrough", "sourceFetchedAt", "sourceSha256", "version",
                "selectedModel", "calibrated", "trainingThrough", "calibrationThrough"} <= data["meta"].keys())
            self.assertTrue({"period", "qualification", "selectedModel", "candidates"} <= data["evaluation"].keys())
            reference = data["evaluation"]["prospectiveMonitor"]["reference"]
            self.assertEqual((reference["brier"], reference["logLoss"], reference["games"]), (0.229226, 0.650863, 812))
            score_selection = [item for item in winner._examples(rows_fixture() + [rows[-1]]) if 2021 <= int(item["row"]["season"]) <= 2023]
            self.assertEqual(data["evaluation"]["scoreModelGames"], winner._score_game_count(score_selection))
            self.assertEqual(data["evaluation"]["scoreModelGames"], data["evaluation"]["candidates"][0]["games"] + 1)
            self.assertIn("ties included, n=", report.read_text(encoding="utf-8"))
            self.assertLess(data["evaluation"]["selectionCutoffs"]["trainingThrough"],
                data["evaluation"]["selectionCutoffs"]["calibrationThrough"])
            self.assertEqual(set(data["evaluation"]["retrospectiveComparisons"]), {"2024-2025", "2026"})
            for game in data["games"]:
                self.assertAlmostEqual(game["homeWin"] + game["awayWin"] + game["tie"], 1, places=10)
                self.assertTrue({"homeGames", "awayGames", "homeOffense", "awayOffense", "homeDefense",
                    "awayDefense", "neutralSite"} <= game["inputs"].keys())
                if game["season"] >= 2024:
                    expected = next(item for item in score_data["games"] if item["id"] == game["id"])["predictions"]["ridge"]
                    self.assertEqual(game["projectedHomeScore"], expected["homeScore"])
                    self.assertEqual(game["projectedAwayScore"], expected["awayScore"])
            if data["meta"]["selectedModel"] == "ridge":
                self.assertIsNone(data["meta"]["calibrationThrough"])
                self.assertEqual(data["meta"]["trainingThrough"], max(row["gameday"] for row in rows if row["season"] < 2026))
            self.assertTrue(out.exists() and history.exists() and report.exists())

    def test_full_pipeline_future_score_changes_leave_earlier_forecast_and_history_eligibility_unchanged(self):
        rows = rows_fixture()
        scheduled = winner.build.prepare_rows([{"game_id": "2026-5-X-Y", "season": "2026", "week": "5",
            "game_type": "REG", "gameday": "2026-11-07", "gametime": "13:00", "away_team": "X",
            "home_team": "Y", "away_score": "", "home_score": "", "location": "Home"}])[0]
        rows.append(scheduled)
        target = next(row for row in rows if row["season"] == 2026 and row["week"] == 2)

        def generate(sample, directory):
            source = directory / "games.csv"
            winner.write_fixture_csv(sample, source)
            provenance = {"sourceUrl": winner.build.SOURCE_URL, "fetchedAt": "2026-10-27T12:00:00Z",
                "sha256": hashlib.sha256(source.read_bytes()).hexdigest(), "verified": True}
            data = winner.build_winners(source, provenance, directory/"winner.json", directory/"history.json",
                directory/"report.md", "2026-10-28T12:00:00Z")
            return data, json.loads((directory/"history.json").read_text())

        with tempfile.TemporaryDirectory() as first_tmp, tempfile.TemporaryDirectory() as second_tmp:
            before, before_history = generate(rows, Path(first_tmp))
            changed = copy.deepcopy(rows)
            for row in changed:
                if row["gameday"] >= target["gameday"] and row.get("homeScore") is not None:
                    row["homeScore"] = (int(row["homeScore"]) + 13) % 60
                    row["awayScore"] = (int(row["awayScore"]) + 7) % 60
            after, after_history = generate(changed, Path(second_tmp))
        before_game = next(game for game in before["games"] if game["id"] == target["id"])
        after_game = next(game for game in after["games"] if game["id"] == target["id"])
        self.assertEqual((before_game["homeWin"], before_game["awayWin"], before_game["tie"], before_game["inputs"]),
            (after_game["homeWin"], after_game["awayWin"], after_game["tie"], after_game["inputs"]))
        self.assertEqual([game["id"] for game in before_history["forecasts"]], ["2026-5-X-Y"])
        self.assertEqual([game["id"] for game in after_history["forecasts"]], ["2026-5-X-Y"])

    def test_source_retrieval_must_precede_generation_time(self):
        rows = rows_fixture()
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "games.csv"
            winner.write_fixture_csv(rows, source)
            provenance = {"sourceUrl": winner.build.SOURCE_URL, "fetchedAt": "2026-10-29T12:00:00Z",
                "sha256": hashlib.sha256(source.read_bytes()).hexdigest(), "verified": True}
            with self.assertRaisesRegex(ValueError, "after generation"):
                winner.build_winners(source, provenance, Path(tmp)/"winner.json", Path(tmp)/"history.json",
                    Path(tmp)/"report.md", "2026-10-28T12:00:00Z")

    def test_refresh_failure_does_not_replace_any_published_winner_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            data_dir = root / "apps/nfl/data"
            model_dir = root / "apps/nfl/model"
            data_dir.mkdir(parents=True)
            model_dir.mkdir(parents=True)
            files = [data_dir / name for name in ("games.csv", "source-meta.json", "app-data.json", "forecast-history.json",
                "winner-data.json", "winner-history.json")] + [model_dir / name for name in ("report.md", "winner-report.md")]
            for path in files:
                path.write_text("old:" + path.name)
            (data_dir / "app-data.json").write_text(json.dumps({"meta": {"generatedAt": "2026-10-01T00:00:00Z",
                "sourceSha256": "old"}, "games": [], "models": []}))
            (data_dir / "forecast-history.json").write_text(json.dumps({"schemaVersion": 1, "archives": []}))
            before = [path.read_bytes() for path in files]
            bad_source = root / "bad-games.csv"
            bad_source.write_text("game_id,season,game_type,week,gameday,away_team,home_team,away_score,home_score\n")
            bad_provenance = root / "bad-source-meta.json"
            bad_provenance.write_text(json.dumps({"sourceUrl": winner.build.SOURCE_URL,
                "fetchedAt": "2026-10-27T12:00:00Z", "sha256": hashlib.sha256(bad_source.read_bytes()).hexdigest()}))
            with self.assertRaisesRegex(ValueError, "no regular-season rows"):
                winner.refresh_transaction(root, source_path=bad_source, provenance_path=bad_provenance,
                    now="2026-10-28T12:00:00Z")
            self.assertEqual([path.read_bytes() for path in files], before)


if __name__ == "__main__":
    unittest.main()

"""Regression tests for the offline NFL data builder.

These tests deliberately exercise the public, pure helpers in build.py.  They
are small enough to run without the multi-megabyte source snapshot and catch
the two leakage modes that are easiest to introduce in a weekly forecast:
using a later result and using another game from the same date.
"""

from __future__ import annotations

import copy
import hashlib
import json
import os
import shutil
import tempfile
from pathlib import Path
import unittest

try:
    import build
except ModuleNotFoundError:  # unittest discovery from the project root
    from model import build


def _row(game_id, day, away="A", home="B", away_score="", home_score="", season="2024"):
    return {
        "game_id": game_id,
        "season": season,
        "game_type": "REG",
        "week": "1",
        "gameday": day,
        "gametime": "13:00",
        "away_team": away,
        "home_team": home,
        "away_score": away_score,
        "home_score": home_score,
        "stadium": "Test Stadium",
        "location": "Home",
    }


class BuildSafetyTests(unittest.TestCase):
    def test_neutral_flag_survives_normalization_and_feature_creation(self):
        source = _row("neutral", "2026-10-25", season="2026")
        source["location"] = "Neutral"
        rows = build.prepare_rows([source])
        self.assertTrue(rows[0]["neutralSite"])
        self.assertTrue(build.prepare_rows(rows)[0]["neutralSite"])
        self.assertTrue(build.feature_snapshots(rows)["neutral"]["neutralSite"])

    def _venue_feature(self, neutral):
        return {
            "leagueAvg": 22.0,
            "homeOffense": 25.0, "homeDefense": 21.0, "homeForm": 5.0, "homeGames": 8,
            "awayOffense": 19.0, "awayDefense": 24.0, "awayForm": -2.0, "awayGames": 6,
            "neutralSite": neutral,
        }

    def test_baseline_removes_only_neutral_home_advantage(self):
        params = {"meanPoints": 22.0, "homeAdvantage": 4.0}
        ordinary = build._baseline_means(self._venue_feature(False), params)
        neutral = build._baseline_means(self._venue_feature(True), params)
        self.assertAlmostEqual(ordinary[0], 22 + .55 * 3 + .45 * 2 + 2)
        self.assertAlmostEqual(ordinary[1], 22 + .55 * -3 + .45 * -1 - 2)
        self.assertAlmostEqual(neutral[0], ordinary[0] - 2)
        self.assertAlmostEqual(neutral[1], ordinary[1] + 2)

    def test_ridge_nonneutral_formula_is_unchanged(self):
        feature = self._venue_feature(False)
        coefs = [[23.0, 20.0], [.4, .1], [.1, .5], [.2, .3], [.6, .2], [.1, -.2], [-.1, .3]]
        expected = tuple(sum(x * c[i] for x, c in zip(build._model_features(feature), coefs)) for i in (0, 1))
        observed = build._ridge_means(feature, {"coefficients": coefs})
        self.assertAlmostEqual(observed[0], expected[0], places=12)
        self.assertAlmostEqual(observed[1], expected[1], places=12)

    def test_neutral_team_designation_swaps_scores_and_winner_probabilities(self):
        original = self._venue_feature(True)
        swapped = dict(original)
        for suffix in ("Offense", "Defense", "Form", "Games"):
            swapped[f"home{suffix}"] = original[f"away{suffix}"]
            swapped[f"away{suffix}"] = original[f"home{suffix}"]
        common = {"scoreStd": 12.0, "marginStd": 14.0, "totalStd": 16.0, "tieScale": .2}
        bundle = {
            "baseline": {**common, "meanPoints": 22.0, "homeAdvantage": 4.0},
            "ridge": {**common, "coefficients": [[23.0, 20.0], [.4, .1], [.1, .5], [.2, .3], [.6, .2], [.1, -.2], [-.1, .3]]},
        }
        for model in ("baseline", "ridge"):
            first = build._predict_pair(original, bundle, model)
            second = build._predict_pair(swapped, bundle, model)
            self.assertEqual(first["homeScore"], second["awayScore"])
            self.assertEqual(first["awayScore"], second["homeScore"])
            self.assertAlmostEqual(first["homeWin"], second["awayWin"], places=10)
            self.assertAlmostEqual(first["awayWin"], second["homeWin"], places=10)
            self.assertAlmostEqual(first["tie"], second["tie"], places=10)

    def test_current_neutral_game_result_does_not_change_its_prediction(self):
        training = [_row("train", "2015-09-13", away_score="10", home_score="24", season="2015")]
        current = _row("neutral", "2026-10-25", away_score="7", home_score="31", season="2026")
        current["location"] = "Neutral"
        rows = build.prepare_rows(training + [current])
        changed = copy.deepcopy(rows)
        changed[-1].update(homeScore=0, awayScore=99)
        first_bundle = build.fit_model_bundle(rows, min_season=2015, max_season=2025)
        second_bundle = build.fit_model_bundle(changed, min_season=2015, max_season=2025)
        before = build.feature_snapshots(rows)["neutral"]
        after = build.feature_snapshots(changed)["neutral"]
        for model in ("baseline", "ridge"):
            self.assertEqual(build._predict_pair(before, first_bundle, model), build._predict_pair(after, second_bundle, model))

    def test_provenance_timestamp_survives_copy_with_different_mtime(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / "games.csv"
            copied = root / "copied-games.csv"
            source.write_text("fixture,data\n1,2\n", encoding="utf-8")
            checksum = hashlib.sha256(source.read_bytes()).hexdigest()
            sidecar_data = {
                "sourceUrl": build.SOURCE_URL,
                "fetchedAt": "2026-01-02T03:04:05.678Z",
                "sha256": checksum,
            }
            sidecar = root / "source-meta.json"
            sidecar.write_text(json.dumps(sidecar_data), encoding="utf-8")
            first = build.read_source_provenance(source, sidecar)

            shutil.copyfile(source, copied)
            copied_sidecar = root / "copied-source-meta.json"
            copied_sidecar.write_text(json.dumps(sidecar_data), encoding="utf-8")
            os.utime(copied, (1, 1))
            second = build.read_source_provenance(copied, copied_sidecar)
            self.assertEqual(first["fetchedAt"], second["fetchedAt"])
            self.assertEqual(first["sha256"], second["sha256"])

            copied_sidecar.write_text(
                json.dumps({**sidecar_data, "sha256": "0" * 64}), encoding="utf-8"
            )
            with self.assertRaises(ValueError):
                build.read_source_provenance(copied, copied_sidecar)

    def test_kickoff_conversion_uses_eastern_dst_and_unknown_clock_is_null(self):
        # 13:00 ET is 17:00 UTC during daylight time and 18:00 UTC after the
        # November fallback.  This is an exact fixture for nflverse's
        # documented Eastern-time gametime field.
        self.assertEqual(build._kickoff_iso("2024-09-08", "13:00"), "2024-09-08T17:00:00Z")
        self.assertEqual(build._kickoff_iso("2024-11-03", "13:00"), "2024-11-03T18:00:00Z")
        self.assertIsNone(build._kickoff_iso("2024-09-08", ""))
        self.assertIsNone(build._kickoff_iso("2024-09-08", "not-a-time"))

    def test_team_snapshots_use_at_most_eight_rolling_games(self):
        rows = build.prepare_rows(
            [
                _row(f"g{i}", f"2024-09-{i:02d}", away="A", home="B", away_score=str(i), home_score=str(40 - i))
                for i in range(1, 11)
            ]
        )
        snapshots = build.feature_snapshots(rows)
        self.assertEqual(snapshots["g10"]["homeGames"], 8)
        self.assertEqual(snapshots["g10"]["awayGames"], 8)

    def test_future_result_edits_do_not_change_earlier_features(self):
        rows = build.prepare_rows(
            [
                _row("g1", "2024-09-08", away_score="10", home_score="20"),
                _row("g2", "2024-09-15", away_score="14", home_score="17"),
                _row("g3", "2024-09-22", away_score="7", home_score="31"),
            ]
        )
        changed = copy.deepcopy(rows)
        changed[2]["awayScore"] = 99
        changed[2]["homeScore"] = 0

        before = build.feature_snapshots(rows)
        after = build.feature_snapshots(changed)
        self.assertEqual(before["g1"], after["g1"])
        self.assertEqual(before["g2"], after["g2"])

    def test_same_date_games_share_a_cutoff_before_any_score_is_added(self):
        rows = build.prepare_rows(
            [
                _row("g1", "2024-09-08", away="A", home="B", away_score="10", home_score="20"),
                _row("g2", "2024-09-08", away="C", home="D", away_score="7", home_score="24"),
                _row("g3", "2024-09-15", away="A", home="C", away_score="", home_score=""),
            ]
        )
        changed = copy.deepcopy(rows)
        changed[0]["awayScore"] = 50
        changed[0]["homeScore"] = 0
        before = build.feature_snapshots(rows)
        after = build.feature_snapshots(changed)
        self.assertEqual(before["g2"], after["g2"])
        self.assertNotEqual(before["g3"], after["g3"])

    def test_probability_outputs_are_normalized_and_include_ties(self):
        for margin in (-20.0, 0.0, 20.0):
            probs = build.outcome_probabilities(margin, margin_std=10.0)
            self.assertAlmostEqual(
                probs["homeWin"] + probs["awayWin"] + probs["tie"], 1.0, places=8
            )
            self.assertGreater(probs["tie"], 0.0)

    def test_tie_scale_reduces_raw_tie_and_preserves_conditional_winner_split(self):
        raw = build.outcome_probabilities(3.0, margin_std=10.0)
        scaled = build.outcome_probabilities(3.0, margin_std=10.0, tie_scale=0.1)
        self.assertAlmostEqual(scaled["tie"], raw["tie"] * 0.1, places=10)
        self.assertAlmostEqual(
            scaled["homeWin"] / (scaled["homeWin"] + scaled["awayWin"]),
            raw["homeWin"] / (raw["homeWin"] + raw["awayWin"]),
            places=10,
        )
        self.assertAlmostEqual(sum(scaled.values()), 1.0, places=8)

    def test_tie_scale_does_not_change_score_means_or_intervals(self):
        raw = build._prediction(21.4, 24.2, 13.0, 14.0, 15.0)
        calibrated = build._prediction(21.4, 24.2, 13.0, 14.0, 15.0, tie_scale=0.1)
        for key in ("homeScore", "awayScore", "marginStd", "totalStd", "homeRange", "awayRange"):
            self.assertEqual(raw[key], calibrated[key])

    def test_tie_probability_is_symmetric_and_winner_labels_swap(self):
        positive = build.outcome_probabilities(6.0, margin_std=10.0, tie_scale=0.2)
        negative = build.outcome_probabilities(-6.0, margin_std=10.0, tie_scale=0.2)
        zero = build.outcome_probabilities(0.0, margin_std=10.0, tie_scale=0.2)
        self.assertAlmostEqual(zero["homeWin"], zero["awayWin"], places=10)
        self.assertAlmostEqual(positive["homeWin"], negative["awayWin"], places=10)
        self.assertAlmostEqual(positive["awayWin"], negative["homeWin"], places=10)
        self.assertAlmostEqual(positive["tie"], negative["tie"], places=10)

    def test_tie_calibrator_ignores_holdout_results(self):
        rows = build.prepare_rows(
            [
                _row("train", "2015-09-13", away_score="10", home_score="10", season="2015"),
                _row("holdout", "2024-09-08", away_score="50", home_score="0", season="2024"),
            ]
        )
        changed = copy.deepcopy(rows)
        changed[1]["awayScore"] = 0
        changed[1]["homeScore"] = 50
        first = build.fit_model_bundle(rows, min_season=2015, max_season=2023)
        second = build.fit_model_bundle(changed, min_season=2015, max_season=2023)
        for model_id in ("baseline", "ridge"):
            self.assertEqual(first[model_id]["tieScale"], second[model_id]["tieScale"])

    def test_ids_are_source_stable_and_holdout_is_chronological(self):
        rows = build.prepare_rows(
            [
                _row("source-1", "2023-09-10", away_score="10", home_score="20", season="2023"),
                _row("source-2", "2024-09-10", away_score="10", home_score="20"),
            ]
        )
        self.assertEqual([row["id"] for row in rows], ["source-1", "source-2"])
        train, holdout = build.split_chronological(rows, train_end_season=2023)
        self.assertEqual([row["season"] for row in train], [2023])
        self.assertEqual([row["season"] for row in holdout], [2024])


if __name__ == "__main__":
    unittest.main()

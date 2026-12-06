import unittest
import pandas as pd
import numpy as np
from quant_research import (features, evaluate_fold, market_baseline, price_changes,
                            normalize_games, baseline_predictions)

def games():
    records = []
    for i, (day, known, home, away) in enumerate([
            (1, 2, 20, 10), (3, 4, 10, 30), (5, 9, 21, 14),
            (6, 7, 18, 9), (6, 8, 19, 6), (10, None, None, None)]):
        records.append(dict(id=str(i), season=2024, home="GB", away="CAR",
                            kickoff=pd.Timestamp(f"2024-09-{day:02}T12:00Z"),
                            resultKnownAt=pd.Timestamp(f"2024-09-{known:02}T01:00Z") if known else pd.NaT,
                            homeScore=home, awayScore=away, neutral=False))
    return pd.DataFrame(records)

class QuantTests(unittest.TestCase):
    def test_past_only_team_strength(self):
        frame = games()
        result = features(frame, exponent=2).set_index("id")
        self.assertTrue(np.isnan(result.loc["0", "homePyth"]))
        self.assertEqual(result.loc["0", "homeElo"], 1500)
        self.assertEqual(result.loc["1", "homeElo"], 1510)
        self.assertAlmostEqual(result.loc["1", "homePyth"], .8)
        self.assertAlmostEqual(result.loc["2", "homeEWMAFor"], 17)
        cols = ["homeEWMAFor","awayEWMAAgainst","homeElo","awayElo","homePyth"]
        pd.testing.assert_series_equal(result.loc["3", cols], result.loc["4", cols], check_names=False)
        frame.loc[2:, "homeScore"] = 99
        changed = features(frame, exponent=2).set_index("id")
        for gid in ["2", "3", "4"]:
            pd.testing.assert_series_equal(result.loc[gid, cols], changed.loc[gid, cols])

    def test_zero_points_and_missing_or_impossible_known_times(self):
        f = games()
        f.loc[0, ["homeScore","awayScore"]] = 0
        self.assertTrue(np.isnan(features(f, 2).iloc[1].homePyth))
        f.loc[0, "resultKnownAt"] = f.loc[0, "kickoff"]
        self.assertEqual(features(f, 2).iloc[1].homeElo, 1500)

    def test_fit_uses_only_past_partitions_and_persists_exponent(self):
        rows = []
        rng = np.random.default_rng(1001)
        for season in range(2020,2025):
            for i in range(30):
                start = pd.Timestamp(f"{season}-09-01", tz="UTC") + pd.Timedelta(days=i)
                h, a = rng.integers(8,35,2)
                rows.append(dict(id=f"{season}-{i}",season=season,home="GB" if i%2 else "CAR",
                                 away="CAR" if i%2 else "GB",homeScore=h,awayScore=a,neutral=i%5==0,
                                 kickoff=start,resultKnownAt=start+pd.Timedelta(hours=5)))
        f = pd.DataFrame(rows)
        before = evaluate_fold(f, 2024)
        self.assertEqual(before["status"], "evaluated")
        self.assertTrue(1 <= before["exponent"] <= 5)
        self.assertGreater(before["candidate"]["games"], 0)
        self.assertGreater(before["candidate"]["logLoss"], 0)
        self.assertEqual(sum(b["count"] for b in before["candidate"]["bins"]), before["candidate"]["games"])
        f.loc[f.season == 2024, "homeScore"] += 10
        after = evaluate_fold(f, 2024)
        self.assertEqual(before["fit"], after["fit"])
        self.assertEqual(before["exponent"], after["exponent"])
        self.assertEqual(evaluate_fold(f.iloc[:0], 2024)["status"], "insufficient-data")

    def test_repository_mapping_requires_explicit_result_availability(self):
        raw=pd.DataFrame([dict(game_id="g",season=2024,gameday="2024-09-01",gametime="20:00",
                               home_team="LA",away_team="SD",home_score=27,away_score=14,location="Neutral")])
        f=normalize_games(raw)
        self.assertEqual(f.iloc[0].kickoff, pd.Timestamp("2024-09-02T00:00:00Z"))
        self.assertTrue(pd.isna(f.iloc[0].resultKnownAt))
        self.assertEqual(f.iloc[0].home, "LAR")
        self.assertTrue(f.iloc[0].neutral)

    def test_missing_publication_times_yield_insufficient_cohort(self):
        f = games()
        f.loc[:, "resultKnownAt"] = pd.NaT
        f.loc[0, "season"] = 2023
        self.assertEqual(evaluate_fold(f, 2024)["status"], "insufficient-data")

    def test_market_pair_and_price_movement(self):
        base=dict(eventId="e",bookKey="b",market="spreads",updated="2024-10-01T12:00:00Z",
                  home="GB",away="CAR",participant="",marketOutcomeCount=2, start="2024-10-01T17:00:00Z",
                  state="pre",sport="nfl",timestampKind="provider")
        first=dict(base,selection="GB",odds=100,line=-3.5)
        second=dict(base,selection="CAR",odds=-120,line=3.5)
        self.assertAlmostEqual(market_baseline([first,second])[0],11/23)
        for change in [dict(line=4),dict(bookKey="c"),dict(updated="2024-10-02T12:00:00Z"),dict(selection="GB")]:
            self.assertIsNone(market_baseline([first,dict(second,**change)]))
        for change in [dict(sport=None), dict(sport="nba"), dict(start=None), dict(start=first["updated"]),
                       dict(state="in"), dict(awayScore=0), dict(timestampKind="retrieved")]:
            with self.subTest(invalid_baseline=change):
                self.assertIsNone(market_baseline([dict(first,**change),dict(second,**change)]))
        taken=dict(first,odds=120,updated="2024-10-01T13:00:00Z")
        close=dict(first,odds=-125,updated="2024-10-01T14:00:00Z")
        values=price_changes(first,taken,close)
        self.assertAlmostEqual(values["betCLV"],2.2/1.8-1)
        self.assertAlmostEqual(values["openingToClosing"],2/1.8-1)
        moved=price_changes(first,taken,dict(close,line=-4))
        self.assertIsNone(moved["betCLV"]); self.assertEqual(moved["openingLineMovement"],-.5)
        self.assertIsNone(price_changes(first,taken,None)["betCLV"])
        for change in [dict(state="in",homeScore=3),dict(updated=first["start"])]:
            invalid=price_changes(first,taken,dict(close,line=-4,**change))
            self.assertTrue(all(value is None for value in invalid.values()))

    def test_closing_price_requires_pregame_identity_and_chronology(self):
        opening = dict(eventId="e",bookKey="b",market="h2h",sport="nfl",selection="GB",line=None,
                       home="GB",away="CAR",participant="",state="pre",timestampKind="provider",
                       start="2024-10-01T17:00:00Z",updated="2024-10-01T11:00:00Z",odds=100)
        taken = dict(opening, updated="2024-10-01T12:00:00Z", odds=120)
        closing = dict(opening, updated="2024-10-01T16:59:59Z", odds=-150)
        for change in [dict(state="in"),dict(homeScore=0),dict(state="cancelled"),
                       dict(updated=opening["start"]),dict(updated="2024-10-01T17:00:30Z"),
                       dict(sport=None),dict(start=None),dict(updated=None),dict(state=None),
                       dict(retrievedAt="2024-10-01T17:00:30Z"),dict(timestampKind="retrieved")]:
            with self.subTest(change=change):
                result=price_changes(opening,taken,dict(closing,**change))
                self.assertIsNone(result["betCLV"])
                self.assertIsNone(result["openingToClosing"])
        for field in ["home","away","start","sport","eventId","bookKey","selection","market","state","updated"]:
            with self.subTest(missing=field):
                trio=[{k:v for k,v in row.items() if k!=field} for row in [opening,taken,closing]]
                self.assertIsNone(price_changes(*trio)["betCLV"])
        self.assertIsNone(price_changes(dict(opening,updated="2024-10-01T13:00:00Z"),taken,closing)["betCLV"])
        self.assertIsNone(price_changes(opening,dict(taken,updated="2024-10-01T17:00:01Z"),closing)["betCLV"])
        self.assertIsNone(price_changes(opening,taken,closing,now="2024-10-01T12:30:00Z")["betCLV"])
        self.assertAlmostEqual(price_changes(opening,None,closing)["openingToClosing"], .20)
        self.assertAlmostEqual(price_changes(None,taken,closing)["betCLV"], .32)

    def test_baseline_only_matches_archived_pregame_ridge_identity(self):
        r=dict(id="g",kickoff="2024-09-01T18:00:00Z",home="GB",away="CAR",homeScore=None,awayScore=None,
               knownAt="2024-08-31T12:00:00Z",dataThrough="2024-08-30",homeWin=.6,awayWin=.38,tie=.02,
               modelVersion="winner-v1-ridge-locked-2026-10-28")
        saved=baseline_predictions({"forecasts":[r,dict(r,id="late",knownAt=r["kickoff"]),dict(r,id="different",modelVersion="other")]})
        self.assertEqual(len(saved),1)
        self.assertAlmostEqual(next(iter(saved.values())),.6/.98)

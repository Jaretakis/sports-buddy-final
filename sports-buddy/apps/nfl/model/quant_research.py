"""Offline, chronological NFL moneyline research. The CLI only writes JSON to stdout."""
import argparse
from collections import defaultdict
from dataclasses import dataclass
import heapq
import json
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.optimize import minimize, minimize_scalar
from scipy.special import expit, logit

ALPHA, ELO_K = .30, 20
PINNED_RIDGE = "winner-v1-ridge-locked-2026-10-28"
ALIASES = {"LA":"LAR", "STL":"LAR", "OAK":"LV", "SD":"LAC", "WSH":"WAS", "JAC":"JAX"}
INPUTS = ["offenseDiff", "defenseDiff", "eloDiff", "pythDiff", "homeField"]
GAME_COLUMNS = {"game_id":"id", "home_team":"home", "away_team":"away",
                "home_score":"homeScore", "away_score":"awayScore", "season":"season"}


def decimal(price):
    if isinstance(price, (bool, np.bool_)):
        raise ValueError("Invalid American odds")
    number = float(price)
    if not np.isfinite(number) or not number.is_integer() or abs(number) < 100:
        raise ValueError("Invalid American odds")
    return 1 + (number/100 if number > 0 else -100/number)


def _instant(value):
    if pd.isna(value):
        return pd.NaT
    try:
        timestamp = pd.Timestamp(value)
        return timestamp.tz_convert("UTC") if timestamp.tzinfo is not None else pd.NaT
    except (ValueError, TypeError, OverflowError):
        return pd.NaT


def _same(first, second, fields):
    return all(first.get(field) == second.get(field) for field in fields)


def _line(row):
    value = row.get("line")
    return isinstance(value, (int, float)) and not isinstance(value,bool) and np.isfinite(value)


def _observation_time(row, now):
    """Return the provider timestamp only for a fully identified, observed pregame NFL price."""
    if not isinstance(row, dict) or row.get("sport")!="nfl" or row.get("state")!="pre":
        return pd.NaT
    fields = ("eventId","bookKey","market","home","away","selection")
    if not all(isinstance(row.get(k),str) and row[k].strip() for k in fields):
        return pd.NaT
    if (row["home"]==row["away"] or row.get("timestampKind")!="provider" or row.get("bundled") or
            row.get("homeScore") is not None or row.get("awayScore") is not None):
        return pd.NaT
    market, selection = row["market"], row["selection"]
    if market not in ("h2h","spreads","totals") or row.get("participant"):
        return pd.NaT
    if market=="totals" and selection.lower() not in ("over","under"):
        return pd.NaT
    if market!="totals" and selection not in (row["home"],row["away"]):
        return pd.NaT
    if (market=="h2h" and row.get("line") is not None) or (market!="h2h" and not _line(row)):
        return pd.NaT
    updated, kickoff = _instant(row.get("updated")), _instant(row.get("start"))
    if not (updated<kickoff and updated<=now):
        return pd.NaT
    if "retrievedAt" in row:
        retrieved = _instant(row["retrievedAt"])
        if not (updated<=retrieved<kickoff and retrieved<=now):
            return pd.NaT
    try:
        decimal(row.get("odds"))
    except (TypeError,ValueError,OverflowError):
        return pd.NaT
    return updated


def _same_market(a, b):
    return (_same(a,b,("eventId","bookKey","market","home","away","participant","sport")) and
            _instant(a["start"])==_instant(b["start"]))


def market_baseline(rows, *, now=None):
    """Proportional break-even normalization for a complete simultaneous pregame pair."""
    if not isinstance(rows,(list,tuple)) or len(rows)!=2:
        return None
    as_of = pd.Timestamp.now(tz="UTC") if now is None else _instant(now)
    a, b = rows
    times = [_observation_time(row,as_of) for row in rows]
    if any(pd.isna(t) for t in times) or times[0]!=times[1] or not _same_market(a,b):
        return None
    if any(row.get("marketOutcomeCount")!=2 for row in rows):
        return None
    if a["selection"].casefold()==b["selection"].casefold():
        return None
    if a["market"]=="spreads" and a["line"]!=-b["line"]:
        return None
    if a["market"]=="totals" and a["line"]!=b["line"]:
        return None
    implied = np.array([1/decimal(row["odds"]) for row in rows])
    return (implied / implied.sum()).tolist()


def price_changes(opening, taken, closing, *, now=None):
    """Compare observed prices on an exact pregame market through an identified close."""
    result = dict(openingToClosing=None, betCLV=None, openingLineMovement=None)
    as_of = pd.Timestamp.now(tz="UTC") if now is None else _instant(now)
    close_time = _observation_time(closing,as_of)
    if pd.isna(close_time):
        return result
    open_time = _observation_time(opening,as_of)
    for key, row, updated in (("openingToClosing",opening,open_time),("betCLV",taken,_observation_time(taken,as_of))):
        if not updated<=close_time or not _same_market(row,closing) or row["selection"]!=closing["selection"]:
            continue
        if key=="betCLV" and opening is not None:
            if not (open_time<=updated and _same_market(opening,closing) and opening["selection"]==closing["selection"]):
                continue
        if key=="openingToClosing" and closing["market"]=="spreads":
            result["openingLineMovement"] = closing["line"]-row["line"]
        if row.get("line")==closing.get("line"):
            result[key] = decimal(row["odds"])/decimal(closing["odds"])-1
    return result


def normalize_games(raw, assume_result_lag_hours=None):
    """nflverse gametime uses Eastern time. An unknown kickoff stays missing."""
    f = raw.rename(columns=GAME_COLUMNS)[list(GAME_COLUMNS.values())].copy()
    local = pd.to_datetime(raw.gameday.astype("string") + " " + raw.gametime.astype("string"),
                           format="%Y-%m-%d %H:%M", errors="coerce")
    f["kickoff"] = local.dt.tz_localize("America/New_York", ambiguous="NaT", nonexistent="NaT").dt.tz_convert("UTC")
    f["neutral"] = raw.location.map({"Neutral":True,"Home":False})
    for side in ("home","away"):
        f[side] = f[side].replace(ALIASES)
        f[side+"Score"] = pd.to_numeric(f[side+"Score"], errors="coerce")
    f["resultKnownAt"] = pd.Series(pd.NaT, dtype="datetime64[ns, UTC]", index=f.index)
    if assume_result_lag_hours is not None:
        if not np.isfinite(assume_result_lag_hours) or assume_result_lag_hours <= 0:
            raise ValueError("Result lag must be a positive number of hours.")
        scored = f.homeScore.notna() & f.awayScore.notna()
        f.loc[scored,"resultKnownAt"] = f.loc[scored,"kickoff"] + pd.Timedelta(hours=assume_result_lag_hours)
    if "resultKnownAt" in raw:
        explicit = pd.to_datetime(raw.resultKnownAt.map(_instant),utc=True)
        supplied = raw.resultKnownAt.notna()
        f.loc[supplied, "resultKnownAt"] = explicit.loc[supplied]
    return f


@dataclass
class TeamState:
    elo: float = 1500.0
    pf: float = 0.
    pa: float = 0.
    ewma_for: float = np.nan
    ewma_against: float = np.nan

    def update(self, scored, allowed, delta):
        self.elo += delta
        self.pf += scored
        self.pa += allowed
        if np.isnan(self.ewma_for):
            self.ewma_for, self.ewma_against = scored, allowed
        else:
            self.ewma_for += ALPHA * (scored-self.ewma_for)
            self.ewma_against += ALPHA * (allowed-self.ewma_against)


def _scored(home, away):
    return all(pd.notna(s) and np.isfinite(s) and s>=0 and float(s).is_integer() for s in (home,away))


def _history(frame):
    """At each kickoff apply only earlier available results; freeze every game's pregame Elo."""
    clean = frame.dropna(subset=["kickoff","home","away","id"]).copy()
    if clean.id.duplicated().any() or (clean.home==clean.away).any():
        raise ValueError("Game identities must be unique and teams distinct.")
    clean = clean.sort_values(["kickoff","id"])
    teams = defaultdict(TeamState)
    pending, records = [], []
    for start, batch in clean.groupby("kickoff",sort=False):
        while pending and pending[0][0] < start:
            _, _, h, a, hs, as_, delta = heapq.heappop(pending)
            teams[h].update(hs, as_, delta)
            teams[a].update(as_, hs, -delta)
        for g in batch.itertuples(index=False):
            record = g._asdict()
            for side in ("home","away"):
                state = teams[record[side]]
                record.update({side+"Elo":state.elo, side+"EWMAFor":state.ewma_for,
                               side+"EWMAAgainst":state.ewma_against, side+"PF":state.pf, side+"PA":state.pa})
            known = g.resultKnownAt
            if _scored(g.homeScore,g.awayScore) and pd.notna(known) and known>start:
                target = .5 if g.homeScore==g.awayScore else float(g.homeScore>g.awayScore)
                expect = expit(np.log(10)*(record["homeElo"]-record["awayElo"])/400)
                heapq.heappush(pending,(known,g.id,g.home,g.away,g.homeScore,g.awayScore,ELO_K*(target-expect)))
                record["target"] = target if target!=.5 else np.nan
            else:
                record["target"] = np.nan
            records.append(record)
    return pd.DataFrame(records)


def _strength(for_, against, exponent):
    a, b = np.power(for_,exponent), np.power(against,exponent)
    return np.divide(a,a+b,out=np.full_like(a,np.nan,dtype=float),where=a+b>0)


def _design(history, exponent):
    f = history.copy()
    for side in ("home","away"):
        f[side+"Pyth"] = _strength(f[side+"PF"].to_numpy(),f[side+"PA"].to_numpy(),exponent)
    f["offenseDiff"] = f.homeEWMAFor - f.awayEWMAFor
    f["defenseDiff"] = f.awayEWMAAgainst - f.homeEWMAAgainst
    f["eloDiff"] = f.homeElo - f.awayElo
    f["pythDiff"] = f.homePyth - f.awayPyth
    # A venue coefficient is learned in the logistic model, never baked into Elo.
    f["homeField"] = 1-f.neutral.astype(float)
    return f


def features(frame, exponent):
    if not np.isfinite(exponent) or exponent<=0:
        raise ValueError("Pythagorean exponent must be positive.")
    history = _history(frame)
    return history if history.empty else _design(history,exponent)


def _fit_logistic(x, y):
    """Intercept unpenalized, fixed unit L2 penalty on standardized predictors."""
    def objective(theta):
        logits = theta[0] + x @ theta[1:]
        error = expit(logits)-y
        loss = (np.logaddexp(0,logits)-y*logits).sum() + .5*(theta[1:]@theta[1:])
        grad = np.r_[error.sum(), x.T@error + theta[1:]]
        return loss, grad
    fit = minimize(objective,np.zeros(1+x.shape[1]),jac=True,method="L-BFGS-B")
    if not fit.success:
        raise ValueError("Logistic fit did not converge.")
    return fit.x


def _report(probabilities, labels):
    n = len(labels)
    if not n:
        return {"status":"insufficient-data","games":0,"brier":None,"logLoss":None,"bins":[]}
    p = np.clip(np.asarray(probabilities),1e-12,1-1e-12)
    y = np.asarray(labels)
    bins = []
    for band in range(10):
        mask = np.floor(p*10)==band
        bins.append({"lower":band/10,"count":int(mask.sum()),
                     "meanProbability":float(p[mask].mean()) if mask.any() else None,
                     "winRate":float(y[mask].mean()) if mask.any() else None})
    return {"status":"evaluated","games":n,"brier":float(np.mean((p-y)**2)),
            "logLoss":float(-np.mean(y*np.log(p)+(1-y)*np.log1p(-p))),"bins":bins}


def baseline_predictions(archive):
    """Earliest genuine pregame snapshot for each exact matchup and pinned version."""
    saved = {}
    for r in archive.get("forecasts",[]):
        if not isinstance(r,dict) or r.get("modelVersion")!=PINNED_RIDGE or not all(r.get(k) for k in ("id","home","away")):
            continue
        start, known = _instant(r.get("kickoff")), _instant(r.get("knownAt"))
        cutoff = pd.to_datetime(r.get("dataThrough"),errors="coerce",utc=True)
        if not (pd.notna(cutoff) and cutoff<=known<start) or r.get("homeScore") is not None or r.get("awayScore") is not None:
            continue
        mass = [r.get(k) for k in ("homeWin","awayWin","tie")]
        if not all(type(p) in (float,int) and np.isfinite(p) and 0<=p<=1 for p in mass):
            continue
        home, away, tie = mass
        if abs(home+away+tie-1)>1e-9 or not home+away:
            continue
        key = (r["id"],ALIASES.get(r["home"],r["home"]),ALIASES.get(r["away"],r["away"]),start)
        if key not in saved or known < saved[key][0]:
            saved[key] = (known,home/(home+away))
    return {key:value[1] for key,value in saved.items()}


def _evaluate(history, test_season, baseline):
    missing = {"status":"insufficient-data","testSeason":int(test_season)}
    if history.empty or history.target.isna().all():
        return missing
    cal_start = history.loc[history.season==test_season-1,"kickoff"].min()
    test_start = history.loc[history.season==test_season,"kickoff"].min()
    train = history.loc[(history.season<test_season-1) & (history.resultKnownAt<cal_start)].dropna(subset=["target"])
    # Fit k on strictly training-period team point histories and decisive labels.
    known = train[(train.homePF+train.homePA>0) & (train.awayPF+train.awayPA>0)]
    if len(known)<20 or not pd.notna(test_start):
        return missing
    def exponent_loss(k):
        h = _strength(known.homePF.to_numpy(),known.homePA.to_numpy(),k)
        a = _strength(known.awayPF.to_numpy(),known.awayPA.to_numpy(),k)
        # Log5 head-to-head comparison for two Pythagorean strengths.
        p = expit(logit(np.clip(h,1e-6,1-1e-6))-logit(np.clip(a,1e-6,1-1e-6)))
        return np.mean((p-known.target.to_numpy())**2)
    exponent = float(minimize_scalar(exponent_loss,bounds=(1,5),method="bounded").x)
    design = _design(history,exponent).dropna(subset=INPUTS+["target"])
    fit_rows = design[(design.season<test_season-1) & (design.resultKnownAt<cal_start)]
    calibration = design[(design.season==test_season-1) & (design.resultKnownAt<test_start)]
    test = design[design.season==test_season]
    if len(fit_rows)<20 or len(calibration)<10 or test.empty or min(fit_rows.target.nunique(),calibration.target.nunique())<2:
        return missing
    mean = fit_rows[INPUTS].mean().to_numpy()
    sd = fit_rows[INPUTS].std(ddof=0).replace(0,1).to_numpy()
    def standardized(rows):
        return (rows[INPUTS].to_numpy()-mean)/sd
    theta = _fit_logistic(standardized(fit_rows),fit_rows.target.to_numpy())
    def logits(rows):
        return theta[0]+standardized(rows)@theta[1:]
    platt = _fit_logistic(logits(calibration)[:,None],calibration.target.to_numpy())
    p = expit(platt[0]+platt[1]*logits(test))
    base, candidate, labels = [], [], []
    for row, prob in zip(test.itertuples(),p):
        key = (row.id,row.home,row.away,row.kickoff)
        if key in baseline:
            base.append(baseline[key]); candidate.append(prob); labels.append(row.target)
    return {"status":"evaluated","testSeason":int(test_season),"exponent":exponent,
            "trainingGames":len(fit_rows),"calibrationGames":len(calibration),
            "fit":{"features":INPUTS,"mean":mean.tolist(),"scale":sd.tolist(),"logistic":theta.tolist(),"platt":platt.tolist()},
            "candidate":_report(p,test.target.to_numpy()),
            "matchedArchive":{"ridge":_report(base,labels),"candidate":_report(candidate,labels)}}


def evaluate_fold(frame, test_season, baseline=None):
    return _evaluate(_history(frame),test_season,baseline or {})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("games", type=Path, help="nflverse games CSV")
    parser.add_argument("--winner-history",type=Path,help="Optional immutable pregame forecast archive")
    parser.add_argument("--assume-result-lag-hours",type=float,help="Explicit availability assumption when result timestamps are missing")
    parser.add_argument("--test-seasons",nargs="+",type=int,required=True)
    args = parser.parse_args()
    raw = pd.read_csv(args.games,low_memory=False)
    data = normalize_games(raw,args.assume_result_lag_hours)
    archive = baseline_predictions(json.loads(args.winner_history.read_text())) if args.winner_history else {}
    history = _history(data)
    print(json.dumps({"researchOnly":True,"assumedAvailabilityLagHours":args.assume_result_lag_hours,
                      "sourceRows":len(data),"missingKickoff":int(data.kickoff.isna().sum()),
                      "missingResultTimeForScoredGames":int((data.homeScore.notna() & data.awayScore.notna() & data.resultKnownAt.isna()).sum()),
                      "baselineVersion":PINNED_RIDGE,"folds":[_evaluate(history,s,archive) for s in sorted(set(args.test_seasons))]},
                     indent=2,allow_nan=False))


if __name__ == "__main__":
    main()

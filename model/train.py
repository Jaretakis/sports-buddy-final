"""Reproducible pre-tournament models; no tournament features enter training."""
from pathlib import Path
import json
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent
DATA = ROOT / 'data'
FEATURES = ['seed', 'schedule_adjusted_margin', 'net_efficiency', 'win_fraction']

def sigmoid(x):
    return 1 / (1 + np.exp(-np.clip(x, -40, 40)))

def fit(x, y):
    # Swapped examples enforce P(A beats B) = 1 - P(B beats A).
    x = np.concatenate([x, -x])
    y = np.concatenate([y, 1-y])
    scale = np.maximum(np.std(x, axis=0), 1e-8)
    z = x / scale
    w = np.zeros(z.shape[1])
    penalty = 1.0
    for _ in range(100):
        p = sigmoid(z @ w)
        gradient = z.T @ (p-y) + penalty*w
        hessian = (z.T * (p*(1-p))) @ z + penalty*np.eye(len(w))
        step = np.linalg.solve(hessian, gradient)
        w -= step
        if np.max(np.abs(step)) < 1e-9:
            break
    assert np.max(np.abs(z.T @ (sigmoid(z@w)-y)+penalty*w)) < 1e-5
    return w/scale

def metrics(y, p):
    p = np.clip(p, 1e-9, 1-1e-9)
    return {'games':len(y), 'log_loss':float(-np.mean(y*np.log(p)+(1-y)*np.log(1-p))),
            'brier':float(np.mean((p-y)**2)), 'accuracy':float(np.mean((p>=.5)==y))}

def main():
    compact = pd.read_csv(DATA/'MRegularSeasonCompactResults.csv')
    detailed = pd.read_csv(DATA/'MRegularSeasonDetailedResults.csv')
    tourney = pd.read_csv(DATA/'MNCAATourneyCompactResults.csv')
    seeds = pd.read_csv(DATA/'MNCAATourneySeeds.csv')
    names = pd.read_csv(DATA/'MTeams.csv').set_index('TeamID').TeamName.to_dict()
    assert compact.DayNum.max() <= 132 and detailed.DayNum.max() <= 132
    assert tourney.Season.max() == 2025
    assert not seeds.duplicated(['Season','TeamID']).any()
    seeds['seed_number'] = seeds.Seed.str[1:3].astype(int)
    seed_lookup = seeds.set_index(['Season','TeamID']).seed_number.to_dict()
    features = {}
    for season, games in detailed.groupby('Season'):
        cg = compact[compact.Season==season]
        ids = sorted(set(cg.WTeamID)|set(cg.LTeamID))
        index = {t:i for i,t in enumerate(ids)}
        # Least-squares margin ratings account for opponent strength, with
        # home-court term estimated solely from this season's regular games.
        design = np.zeros((len(cg), len(ids)+1))
        rows = np.arange(len(cg))
        design[rows, [index[t] for t in cg.WTeamID]] = 1
        design[rows, [index[t] for t in cg.LTeamID]] = -1
        design[:, -1] = cg.WLoc.map({'H':1,'A':-1,'N':0})
        ratings = np.linalg.solve(design.T@design + 10*np.eye(len(ids)+1),
                                  design.T@(cg.WScore-cg.LScore).to_numpy())
        accum = {t:np.zeros(5) for t in ids}
        for g in games.itertuples(index=False):
            wp = g.WFGA-g.WOR+g.WTO+.475*g.WFTA
            lp = g.LFGA-g.LOR+g.LTO+.475*g.LFTA
            possessions = (wp+lp)/2
            assert possessions > 0
            accum[g.WTeamID] += [1,1,g.WScore,g.LScore,possessions]
            accum[g.LTeamID] += [1,0,g.LScore,g.WScore,possessions]
        for t, a in accum.items():
            if (season,t) in seed_lookup:
                assert a[0]>0
                features[(int(season),int(t))] = np.array([
                    seed_lookup[(season,t)], ratings[index[t]],
                    100*(a[2]-a[3])/a[4], a[1]/a[0]])
    examples = []
    for g in tourney.itertuples(index=False):
        if g.Season < 2003:
            continue
        a,b = sorted([g.WTeamID,g.LTeamID])
        examples.append((g.Season,a,b,int(a==g.WTeamID),features[(g.Season,a)]-features[(g.Season,b)]))
    seasons = np.array([e[0] for e in examples])
    y = np.array([e[3] for e in examples])
    x = np.stack([e[4] for e in examples])
    assert np.isfinite(x).all()
    results, predictions = {}, []
    for season in [2022,2023,2024,2025]:
        train, test = seasons<season, seasons==season
        assert seasons[train].max()<seasons[test].min()
        results[str(season)] = {}
        for model, cols in [('seed_only',[0]),('historical_logistic',[0,1,2,3])]:
            coefficients = fit(x[train][:,cols],y[train])
            p = sigmoid(x[test][:,cols]@coefficients)
            results[str(season)][model] = metrics(y[test],p)
            for e,prob in zip([e for e in examples if e[0]==season],p):
                predictions.append({'season':season,'team_a':names[e[1]],'team_b':names[e[2]],
                                    'outcome':e[3],'model':model,'probability':float(prob)})
    pred = pd.DataFrame(predictions)
    overall = {}
    calibration = {}
    for model, group in pred.groupby('model'):
        overall[model] = metrics(group.outcome.to_numpy(),group.probability.to_numpy())
        calibration[model] = []
        bins = np.minimum((group.probability*10).astype(int),9)
        for bucket in sorted(bins.unique()):
            subset = group[bins==bucket]
            calibration[model].append({'bin':int(bucket),'games':len(subset),
                'predicted':float(subset.probability.mean()),'observed':float(subset.outcome.mean())})
    models = {}
    for model, cols in [('seed_only',[0]),('historical_logistic',[0,1,2,3])]:
        models[model] = {'features':[FEATURES[i] for i in cols],
                         'coefficients':fit(x[:,cols],y).tolist()}
    payload = {'source':'Kaggle March Machine Learning Mania 2026, downloaded archive dated March 16, 2026',
               'training_seasons':[2003,2025], 'evaluation':'Expanding-window tests, 2022–2025; each trained only on earlier seasons. Includes First Four.',
               'features':FEATURES,'models':models,'by_season':results,'overall':overall,'calibration':calibration,
               'teams_2026':[{'id':t,'name':names[t],'seed_label':seeds[(seeds.Season==2026)&(seeds.TeamID==t)].Seed.iloc[0],
                               'features':v.tolist()} for (s,t),v in features.items() if s==2026]}
    assert len(payload['teams_2026']) == 68
    # Deterministic mathematical checks of the deployed model.
    for model in models.values():
        cols = [FEATURES.index(f) for f in model['features']]
        w = np.array(model['coefficients'])
        assert np.allclose(sigmoid(x[:,cols]@w)+sigmoid(-x[:,cols]@w),1)
        assert sigmoid(np.zeros(len(cols))@w)==.5
    (ROOT/'model-results.json').write_text(json.dumps(payload,indent=2)+'\n')
    pred.to_csv(ROOT/'held-out-predictions.csv',index=False)
    print(json.dumps({'overall':overall,'by_season':results,'teams_2026':68},indent=2))

if __name__ == '__main__':
    main()

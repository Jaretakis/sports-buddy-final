/* Offline builds only. See advisor-models.md for source inputs and the coverage contract. */
import {readFile, writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import '../src/score-core.js';
import '../src/sports-advisor-core.js';

const {normalize,predict}=globalThis.SportsAdvisorCore;
const DAY=86400000;
const LAG=48;
const SETTINGS={
  basketball:{alpha:.16,min:8,age:290,fitEnd:'2023-07-01',validationEnd:'2024-07-01',kind:'margin'},
  nhl:{alpha:.10,min:12,age:200,fitEnd:'2025-09-01',validationEnd:'2026-09-01',kind:'poisson'},
  mlb:{alpha:.055,min:20,age:250,fitEnd:'2025-01-01',validationEnd:'2026-01-01',kind:'poisson'},
  cfb:{alpha:.22,min:5,age:365,fitEnd:'2025-07-01',validationEnd:'2026-07-01',kind:'margin'},
};
const RULES={
  basketball:'https://www.ncaa.org/championships/playing-rules/mens-basketball-playing-rules/',
  nhl:'https://www.nhl.com/info/standings-info/tie-breaking-procedure',
  mlb:'https://www.mlb.com/glossary/rules/designated-runner',
};
const KAGGLE='https://www.kaggle.com/competitions/march-machine-learning-mania-2026/data';
const MLB='https://statsapi.mlb.com/api/v1/schedule?sportId=1&startDate=2026-10-14&endDate=2026-12-06';
const BASE=new URL('../',import.meta.url);
const json=async path=>JSON.parse(await readFile(path,'utf8'));
const stamp=time=>new Date(time).toISOString();
const time=Date.parse;
const average=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;
const logistic=x=>1/(1+Math.exp(-x));
const result=g=>Number(g.homeScore>g.awayScore);
const state=(teams,id)=>teams.get(id)??{off:0,def:0,games:0,lastPlayed:null};

export function timeOrderedRows(games,{alpha,lagHours=LAG,asOf=Infinity}) {
  const sorted=games.map(game=>({...game,time:time(game.date)})).filter(game=>game.time<asOf)
    .sort((a,b)=>a.time-b.time || a.id.localeCompare(b.id));
  const outcomes=sorted.filter(game=>game.homeScore!==game.awayScore);
  const teams=new Map();
  let index=0;
  function release(until, inclusive=false) {
    const lag=lagHours*3600000;
    while (index<outcomes.length && (outcomes[index].time+lag<until || inclusive && outcomes[index].time+lag===until)) {
      const g=outcomes[index++];
      function update(id,off,def) {
        const before=state(teams,id), weight=before.games?alpha:1;
        teams.set(id,{off:before.off+weight*(off-before.off),def:before.def+weight*(def-before.def),
          games:before.games+1,lastPlayed:g.date});
      }
      update(g.homeId,g.homeScore,g.awayScore);
      update(g.awayId,g.awayScore,g.homeScore);
    }
  }
  const rows=outcomes.filter(g=>g.time+lagHours*3600000<=asOf).map(game=>{
    release(game.time);
    return {game,home:state(teams,game.homeId),away:state(teams,game.awayId)};
  });
  release(asOf,true);
  return {rows,teams,used:index};
}

function isCovered(row,min) {return Math.min(row.home.games,row.away.games)>=min;}
function features({game,home,away}) {return [(home.off-away.off)/10,(away.def-home.def)/10,game.neutral?0:1];}

function fit(rows,kind) {
  const games=rows.map(row=>row.game), local=games.filter(game=>!game.neutral);
  const mean=average(games.map(game=>(game.homeScore+game.awayScore)/2));
  const homeAdvantage=average(local.map(game=>game.homeScore-game.awayScore));
  const homeShare=(1+local.filter(game=>result(game)).length)/(local.length+2);
  if (kind==='poisson') {
    let inner=0, squares=0;
    for (const {game,home,away} of rows) {
      for (const [x,y,sign] of [[(home.off+away.def)/2,game.homeScore,1],[(away.off+home.def)/2,game.awayScore,-1]]) {
        const deviation=x-mean;
        inner+=deviation*(y-mean-(game.neutral?0:sign*homeAdvantage/2));
        squares+=deviation**2;
      }
    }
    const blend=Math.min(1,Math.max(0,inner/squares));
    return {kind,mean,homeAdvantage,blend,tieHomeShare:homeShare,homeShare};
  }
  const inputs=rows.map(row=>[features(row),result(row.game)]);
  const weights=[0,0,0];
  // Standardize units by ten points for optimization. An L2 penalty keeps fits finite.
  for (let step=0;step<280;step++) {
    const gradient=weights.map(value=>value*.002);
    for (const [x,y] of inputs) {
      const error=logistic(weights[0]*x[0]+weights[1]*x[1]+weights[2]*x[2])-y;
      for (let j=0;j<3;j++) gradient[j]+=error*x[j]/inputs.length;
    }
    for (let j=0;j<3;j++) weights[j]-=.25*gradient[j];
  }
  return {kind,mean,homeAdvantage,homeShare,weights:weights.map((w,j)=>j<2?w/10:w)};
}

function score(observations) {
  let brier=0, logLoss=0;
  const bins=Array.from({length:10},(_,i)=>({from:i/10,to:(i+1)/10,games:0,probabilitySum:0,wins:0}));
  for (const [prediction,y] of observations) {
    const p=Math.max(1e-10,Math.min(1-1e-10,prediction));
    brier+=(p-y)**2;
    logLoss-=y*Math.log(p)+(1-y)*Math.log1p(-p);
    const bin=bins[Math.floor(p*10)];
    bin.games++;bin.wins+=y;bin.probabilitySum+=p;
  }
  const games=observations.length;
  const calibration=bins.map(({probabilitySum,...bin})=>({...bin,meanProbability:bin.games?probabilitySum/bin.games:null}));
  return {games,brier:games?brier/games:null,logLoss:games?logLoss/games:null,calibration};
}

function evaluate(rows,parameters,incumbent,min) {
  const forecasts={candidate:[],baseline:[],incumbent:[]};
  for (const {game,home,away} of rows) {
    if (!isCovered({home,away},min)) continue;
    const p=predict(parameters,home,away,game.neutral)?.homeWin;
    const old=incumbent?incumbent.predict(incumbent.sports[0],{
      date:stamp(game.time-LAG*3600000),home:{id:game.homeId},away:{id:game.awayId},neutral:game.neutral,
    }).homeWin:logistic(.09*((home.off-home.def)-(away.off-away.def))+(game.neutral?0:.3));
    if (!Number.isFinite(p) || !Number.isFinite(old)) continue;
    const y=result(game);
    forecasts.candidate.push([p,y]);
    forecasts.baseline.push([game.neutral?.5:parameters.homeShare,y]);
    forecasts.incumbent.push([old,y]);
  }
  return {availableGames:rows.length,excludedGames:rows.length-forecasts.candidate.length,
    ...Object.fromEntries(Object.entries(forecasts).map(([name,items])=>[name,score(items)]))};
}

const lookup=(rows,name)=>[...new Set(rows.filter(x=>x.key===normalize(name)).map(x=>x.id))];
const makeNames=teams=>Object.entries(teams).flatMap(([id,team])=>[team.name,...(team.aliases??[])].map(name=>({id,key:normalize(name)}))).filter(x=>x.key);
const sourcesWithDates=rows=>rows.map(({url,retrievedAt,day,error})=>({url,retrievedAt:retrievedAt??null,day,...(error?{status:'failed'}:{status:'retrieved'})}));

async function loadBasketball(kaggleDir,catalog) {
  const csv=async name=>(await readFile(join(kaggleDir,name+'.csv'),'latin1')).trim().split(/\r?\n/).slice(1).map(line=>line.split(','));
  const [teamRows,spellingRows,seasons,regular,tournament]=await Promise.all([
    'MTeams','MTeamSpellings','MSeasons','MRegularSeasonCompactResults','MNCAATourneyCompactResults',
  ].map(csv));
  const teams={};
  for (const [id,name] of teamRows) teams[id]={name,aliases:[]};
  for (const [name,id] of spellingRows) if (teams[id] && name) teams[id].aliases.push(name);
  const names=makeNames(teams), sourceIds={}, candidates=new Map();
  for (const team of catalog) {
    // Use only exact published school spellings. The full ESPN name minus its
    // last word is another school-name candidate, never a fuzzy match.
    const matches=new Set([team.alias,team.name,team.name.split(' ').slice(0,-1).join(' ')].flatMap(name=>lookup(names,name)));
    if (matches.size!==1) continue;
    const [id]=matches;
    if (!candidates.has(id)) candidates.set(id,[]);
    candidates.get(id).push(team);
  }
  for (const [id,matches] of candidates) {
    if (matches.length!==1) continue;
    const [team]=matches;
    sourceIds[team.id]=id;
    teams[id].name=team.name;
  }
  for (const team of Object.values(teams)) team.aliases=[];
  for (const team of catalog) if (sourceIds[team.id] && team.alias) teams[sourceIds[team.id]].aliases.push(team.alias);
  const starts=new Map(seasons.map(([season,date])=>[season,time(date+' 00:00:00 UTC')]));
  const games=[...regular,...tournament].filter(([season])=>Number(season)>=2019).map(([season,day,w,ws,l,ls,location])=>{
    // A neutral game has no home side in the archive. Use IDs to orient it
    // independently of the result. Date-only records enter after end of day plus lag.
    const winHome=location==='H' || location==='N' && w<l;
    return {id:`kaggle-${season}-${day}-${w}-${l}`,date:stamp(starts.get(season)+(+day+1)*DAY-1),
      homeId:winHome?w:l,awayId:winHome?l:w,homeScore:Number(winHome?ws:ls),awayScore:Number(winHome?ls:ws),neutral:location==='N'};
  });
  return {sport:'basketball',teams,sourceIds,games,sourceUrls:[KAGGLE],retrievedAt:null};
}

function espnGame(event) {
  const c=event.competitions?.[0], status=c?.status?.type??event.status?.type;
  if (!c || ![2,3].includes(event.season?.type) || c.timeValid===false) return null;
  const home=c.competitors?.find(x=>x.homeAway==='home');
  const away=c.competitors?.find(x=>x.homeAway==='away');
  if (!home?.team?.id || !away?.team?.id || !Number.isFinite(time(event.date))) return null;
  return {id:String(event.id),date:event.date,homeId:String(home.team.id),awayId:String(away.team.id),
    homeScore:home.score==null?null:Number(home.score),awayScore:away.score==null?null:Number(away.score),
    neutral:typeof c.neutralSite==='boolean'?c.neutralSite:null,final:status?.completed===true,scheduled:status?.state==='pre'};
}

async function augment(dataset,catalog,refresh,cacheDir,asOf,mlbPath) {
  const {sport,teams}=dataset;
  const sourceIds=dataset.sourceIds??Object.fromEntries(catalog.map(t=>[t.id,t.id]));
  if (sport!=='basketball') for (const t of catalog) {
    if (teams[t.id]) teams[t.id].aliases=[t.alias,t.name].filter(Boolean);
  }
  if (sport==='nhl' && teams['129764']) teams['129764'].aliases.push('Utah Hockey Club');
  if (sport==='mlb' && teams['11']) teams['11'].aliases.push('Oakland Athletics');
  const rows=refresh.filter(row=>row.sport===sport);
  const candidates=[];
  let fetchedAt=dataset.retrievedAt;
  let recentSources=sourcesWithDates(rows);
  let status=rows.length && !rows.some(row=>row.error)?'complete':'partial';
  for (const row of rows) {
    if (row.error) continue;
    const feed=await json(join(cacheDir,row.file));
    candidates.push(...feed.events.map(espnGame).filter(Boolean));
    if (!fetchedAt || time(row.retrievedAt)>time(fetchedAt)) fetchedAt=row.retrievedAt;
  }
  if (sport==='mlb' && mlbPath) {
    const file=await json(mlbPath);
    const names=makeNames(teams);
    for (const g of file.dates.flatMap(date=>date.games)) {
      if (!['R','F','D','L','W'].includes(g.gameType) || !g.gameDate || g.status?.startTimeTBD) continue;
      const [home,away]=[g.teams.home,g.teams.away];
      const homeIds=lookup(names,home.team.name),awayIds=lookup(names,away.team.name);
      if (homeIds.length!==1 || awayIds.length!==1) continue;
      candidates.push({id:String(g.gamePk),date:g.gameDate,homeId:homeIds[0],awayId:awayIds[0],
        homeScore:home.score,awayScore:away.score,neutral:null,final:g.status.abstractGameState==='Final',
        scheduled:g.status.abstractGameState==='Preview'});
    }
    fetchedAt=process.env.ADVISOR_MLB_FETCHED_AT;
    if (!(time(fetchedAt)<=asOf)) throw Error('Set ADVISOR_MLB_FETCHED_AT to the actual source retrieval time.');
    recentSources=[{url:MLB,retrievedAt:fetchedAt,status:'retrieved'}];
    status='complete';
  }
  const fixtures=new Map(), games=new Map(dataset.games.map(g=>[g.id,g]));
  for (const g of candidates) {
    const homeId=sourceIds[g.homeId], awayId=sourceIds[g.awayId];
    if (!homeId || !awayId || homeId===awayId) continue;
    if (!teams[homeId] || !teams[awayId]) {
      if (sport!=='cfb') continue;
      for (const id of [homeId,awayId]) {
        const team=catalog.find(t=>t.id===id);
        if (!teams[id] && team) teams[id]={id,name:team.name,code:team.code,aliases:[team.alias].filter(Boolean)};
      }
    }
    if (!teams[homeId] || !teams[awayId]) continue;
    if (g.scheduled && time(g.date)>asOf && g.neutral!=null) fixtures.set(g.id,{id:g.id,start:g.date,homeId,awayId,neutral:g.neutral});
    if (g.final && [g.homeScore,g.awayScore].every(s=>Number.isInteger(s) && s>=0) && time(g.date)<asOf && !games.has(g.id)) {
      games.set(g.id,{id:g.id,date:g.date,homeId,awayId,homeScore:g.homeScore,awayScore:g.awayScore,neutral:g.neutral===true});
    }
  }
  return {...dataset,games:[...games.values()],fixtures:[...fixtures.values()],sourceFetchedAt:fetchedAt,
    refresh:{status,sources:recentSources,finalsAdded:games.size-dataset.games.length},
    sourceUrls:[...new Set([...dataset.sourceUrls,...recentSources.map(r=>r.url),RULES[sport]].filter(Boolean))],
    mappedTeamCount:sport==='basketball'?Object.keys(sourceIds).length:Object.keys(teams).length};
}

function buildSport(dataset,incumbentData,generatedAt) {
  const {sport,games,sourceFetchedAt,sourceUrls,fixtures,refresh,mappedTeamCount}=dataset;
  const cfg=SETTINGS[sport], asOf=time(generatedAt);
  const replay=timeOrderedRows(games,{alpha:cfg.alpha,asOf});
  const lag=LAG*3600000;
  const fitEnd=time(cfg.fitEnd),validationEnd=time(cfg.validationEnd);
  const training=replay.rows.filter(row=>row.game.time+lag<fitEnd && isCovered(row,cfg.min));
  const validation=replay.rows.filter(row=>row.game.time>=fitEnd && row.game.time+lag<validationEnd);
  const test=replay.rows.filter(row=>row.game.time>=validationEnd);
  if (training.length<100 || validation.length<100 || test.length<100) throw Error('Insufficient separated history for '+sport);
  const parameters=fit(training,cfg.kind);
  const incumbent=incumbentData?globalThis.ScoreCore.createEngine({[sport]:{...incumbentData,teams:dataset.teams,games,cutoff:generatedAt}}):null;
  const validationResult=evaluate(validation,parameters,incumbent,cfg.min);
  const testResult=evaluate(test,parameters,incumbent,cfg.min);
  const teams={};
  for (const [id,team] of replay.teams) {
    const provenance=dataset.teams[id];
    if (provenance) teams[id]={name:provenance.name,aliases:[...new Set(provenance.aliases??[])],...team};
  }
  const dataThrough=stamp(Math.max(...replay.rows.map(row=>row.game.time)));
  const trainThrough=stamp(training.at(-1).game.time);
  const winsComparison=report=>['incumbent','baseline'].every(key=>report.candidate.brier<report[key].brier &&
    report.candidate.logLoss<report[key].logLoss);
  const comparison=[validationResult,testResult].every(winsComparison)?'outperformed-references':'did-not-outperform-references';
  const quality={status:'experimental',comparison,stakingValidated:false,
    training:{games:training.length,through:trainThrough},
    validation:{startsAt:cfg.fitEnd,...validationResult},test:{startsAt:cfg.validationEnd,through:dataThrough,...testResult},
    baselineLabel:'Historical venue win rate, with 50% at neutral sites',
    incumbentLabel:incumbent?'Existing ScoreCore simulator with the same 48-hour lookup delay':'Fixed scoring-margin reference. Tournament projections use a separate evaluation.',
    resultAvailability:'The original sources omit reliable result publication timestamps. Outcomes become available 48 hours after recorded kickoff, or 48 hours after day end for date-only games.',
  };
  return {sport,meta:{version:`${sport}-advisor-ewma-v1`,selectedModel:cfg.kind==='poisson'?'EWMA scoring rates and Poisson terminal wins':'EWMA scoring form and logistic terminal wins',
    generatedAt,sourceFetchedAt,dataThrough,trainingThrough:trainThrough,calibrated:false,calibrationThrough:null,sampleSize:replay.used,
    minimumTeamGames:cfg.min,resultLagHours:LAG,maxTeamAgeDays:cfg.age,refreshStatus:refresh.status,sourceUrls,mappedTeamCount,
    teamsWithMinSamples:[...replay.teams.values()].filter(team=>team.games>=cfg.min && asOf-time(team.lastPlayed)<=cfg.age*DAY).length},
    refresh,quality,parameters,teams,fixtures};
}

export async function main([kaggleDir,cacheDir,mlbPath,generatedAt,output]) {
  if (!kaggleDir || !cacheDir || !generatedAt || !Number.isFinite(time(generatedAt))) {
    throw Error('Usage: node build-advisor-models.mjs KAGGLE_DIR SCOREBOARD_CACHE MLB_SCHEDULE_OR_DASH GENERATED_AT [OUTPUT]');
  }
  const [bundle,refresh,tourney,nfl]=await Promise.all([
    readFile(new URL('data/sports-data.js',BASE),'utf8').then(raw=>JSON.parse(raw.trim().slice('window.SPORTS_BUDDY_DATA='.length,-1))),
    json(join(cacheDir,'manifest.json')),json(new URL('../../model/model-results.json',import.meta.url)),
    json(new URL('apps/nfl/data/winner-data.json',BASE)),
  ]);
  const outputPath=output??new URL('data/advisor-models.json',BASE);
  const previous=await json(outputPath).catch(error=>{
    if (error.code!=='ENOENT') throw error;
    return null;
  });
  const sports={};
  for (const sport of Object.keys(SETTINGS)) {
    const catalog=bundle.teamCatalog.filter(team=>team.sport===sport);
    const original=sport==='basketball'?null:await json(new URL(`data/scoring-${sport}.json`,BASE));
    const dataset=sport==='basketball'?await loadBasketball(kaggleDir,catalog):structuredClone(original);
    const augmented=await augment(dataset,catalog,refresh,cacheDir,time(generatedAt),mlbPath==='-'?null:mlbPath);
    const prior=previous?.sports?.[sport];
    const canRetain=time(prior?.meta?.generatedAt)<=time(generatedAt) &&
      time(prior.meta.sourceFetchedAt)>time(original?.retrievedAt??'1900-01-01');
    if (augmented.refresh.status!=='complete' && canRetain) {
      sports[sport]={...prior,meta:{...prior.meta,refreshStatus:'partial'},refresh:{
        ...prior.refresh,status:'partial',latestAttempt:augmented.refresh.sources,
      }};
    } else {
      sports[sport]=buildSport(augmented,original,generatedAt);
    }
  }
  sports.basketball.quality.tournamentProjection={source:tourney.source,method:tourney.evaluation,
    sourceUrl:KAGGLE,lastReportedSeason:'2025',metrics:tourney.by_season['2025']};
  sports.nfl={sport:'nfl',meta:nfl.meta,quality:{status:'pinned',stakingValidated:false,
    source:'apps/nfl/model/winner-report.md',selectedModel:'winner-v1-ridge-locked-2026-10-28',
    selection:{period:'2021–2023',incumbent:{games:812,brier:.229226,logLoss:.650863},candidate:{games:812,brier:.230369,logLoss:.654139}},
    test:{period:'2026 retrospective',incumbent:{games:179,brier:.220074,logLoss:.627927},candidate:{games:179,brier:.219039,logLoss:.625690}},
    prospective:{period:'2026-10-29 to 2026-12-03',games:67,brier:.19203508335550956,logLoss:.5711947601892504,minimumGames:100}}};
  await writeFile(outputPath,JSON.stringify({schemaVersion:1,sports},null,2)+'\n');
}

if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) await main(process.argv.slice(2));

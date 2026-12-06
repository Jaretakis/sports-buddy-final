/* Sport-specific research forecasts. The NFL adapter preserves the pinned implementation. */
(function installSportsAdvisor(root) {
  'use strict';

  const SPORTS = new Set(['basketball','nhl','mlb','cfb']);
  const DAY = 86400000;
  const THRESHOLD = .02;
  const PRICE_AGE = 15 * 60000;
  const nameIndexes = new WeakMap();
  const VERSION = 'full-game-moneyline-v1';
  const RULE = Object.freeze({
    id:'draftkings-us-full-game-h2h-20261206',
    source:'https://sportsbook.draftkings.com/help/general-betting-rules/general-rules?intendedSiteExp=US-SB',
    marketSource:'https://the-odds-api.com/sports-odds-data/betting-markets.html',
    checkedAt:'2026-12-06T00:00:00Z',
    expiresAt:'2027-01-05T00:00:00Z',
  });
  const FINISH = {
    basketball:'Completed-game winners include NCAA basketball overtime. The margin model does not estimate a separate overtime probability.',
    cfb:'Completed-game winners include college football overtime possessions. The margin model does not estimate a separate overtime probability.',
    nhl:'Completed-game winners include overtime or a shootout. Final scores proxy for goal rates. A tie in the modeled score process is allocated to terminal wins using a historical home share, and is not a regulation draw estimate.',
    mlb:'Completed-game winners include extra innings. Final scores proxy for run rates. Score-process ties are allocated to terminal wins without modeling the extra-inning runner, starting pitcher, bullpen, or shortened-game rules.',
  };
  const list = value => Array.isArray(value) ? value : [];
  const finite = Number.isFinite;
  const text = value => typeof value === 'string' && value.trim() !== '';
  const iso = /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
  const instant = value => typeof value === 'string' && iso.test(value) ? Date.parse(value) : NaN;
  const sameInstant = (a,b) => finite(instant(a)) && instant(a) === instant(b);
  const clock = now => now instanceof Date ? now.getTime() : now;
  const scored = row => row.homeScore != null || row.awayScore != null;
  const own = (object,key) => object && Object.hasOwn(object,key) ? object[key] : undefined;
  const normalize = name => typeof name === 'string' ? name.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[’']/g,'').replace(/[^a-z0-9]+/g,' ').trim() : '';
  const nfl = () => root.NFLRecommender ?? (typeof require === 'function' ? require('./nfl-recommender.js') : null);
  const nflSettlement = () => root.NFLSettlement ?? (typeof require === 'function' ? require('./nfl-settlement.js') : null);

  function poisson(rate) {
    const probabilities=[Math.exp(-rate)];
    for (let k=1;k<=45;k++) probabilities.push(probabilities[k-1]*rate/k);
    const sum=probabilities.reduce((a,b)=>a+b,0);
    return probabilities.map(p=>p/sum);
  }
  function predict(parameters,home,away,neutral=false) {
    const {kind,mean,homeAdvantage,weights,blend,tieHomeShare}=parameters??{};
    if (![mean,homeAdvantage,home?.off,home?.def,away?.off,away?.def].every(finite)) return null;
    const homeField=neutral?0:1;
    const scoringBlend=kind==='margin'?1:blend;
    if (!(scoringBlend>=0 && scoringBlend<=2)) return null;
    const expected = (team,opponent,side) => mean+scoringBlend*((team.off+opponent.def)/2-mean)+side*homeField*homeAdvantage/2;
    const homeScore=Math.max(.01,expected(home,away,1)), awayScore=Math.max(.01,expected(away,home,-1));
    if (kind==='margin' && Array.isArray(weights) && weights.length===3 && weights.every(finite)) {
      const logit=weights[0]*(home.off-away.off)+weights[1]*(away.def-home.def)+weights[2]*homeField;
      const homeWin=1/(1+Math.exp(-logit));
      return {homeScore,awayScore,homeWin,awayWin:1-homeWin,tie:0,scoreTie:null};
    }
    if (kind!=='poisson' || !(tieHomeShare>=0 && tieHomeShare<=1) || homeScore>18 || awayScore>18) return null;
    const h=poisson(homeScore), a=poisson(awayScore);
    let awayBelow=0,above=0,scoreTie=0;
    for (let k=0;k<h.length;k++) {
      above+=h[k]*awayBelow;
      scoreTie+=h[k]*a[k];
      awayBelow+=a[k];
    }
    const homeWin=above+scoreTie*(neutral?.5:tieHomeShare);
    return {homeScore,awayScore,homeWin,awayWin:1-homeWin,tie:0,scoreTie};
  }

  function teamId(model,name) {
    const key=normalize(name);
    if (!key) return null;
    if (!nameIndexes.has(model)) {
      const aliases=new Map();
      for (const [id,team] of Object.entries(model.teams??{})) {
        for (const name of [team.name,...list(team.aliases)]) {
          const alias=normalize(name);
          if (alias) aliases.set(alias,aliases.has(alias) && aliases.get(alias)!==id?null:id);
        }
      }
      nameIndexes.set(model,aliases);
    }
    return nameIndexes.get(model).get(key)??null;
  }

  function nflInput({models,quotes,now,gameId}) {
    const data=models?.nfl ?? models?.sports?.nfl;
    const policies=nflSettlement();
    const safeQuotes=list(quotes).filter(row=>row?.sport==='nfl');
    const news=Array.isArray(data?.news)?data.news:nfl()?.reviewedNews(data?.news,now);
    return {quotes:policies?policies.applyPolicies(safeQuotes,now):safeQuotes,now,gameId,
      games:list(data?.games),meta:data?.meta,news,teamName:policies?.teamName};
  }

  function freshPrice(row,now) {
    if (row.source!=='The Odds API' || row.bundled!==false || row.state!=='pre' || scored(row) ||
        row.marketOutcomeCount!==2 || row.line!==null || (row.participant??'')!=='' ||
        !text(row.bookKey) || !text(row.book) || row.timestampKind!=='provider') return false;
    const update=instant(row.updated), retrieval=instant(row.retrievedAt);
    return update<=now && now-update<=PRICE_AGE && update<=retrieval && retrieval<=now &&
      Number.isSafeInteger(row.odds) && Math.abs(row.odds)>=100;
  }

  function pairFor(row,quotes,now) {
    const observations=list(quotes).filter(q=>q?.sport===row.sport && q.eventId===row.eventId);
    const sameMatch=q=>q.home===row.home && q.away===row.away && sameInstant(q.start,row.start);
    if (!observations.length || observations.some(q=>!sameMatch(q) || scored(q) || (text(q.state) && q.state!=='pre'))) return null;
    const h2h=observations.filter(q=>q.market==='h2h' && q.bookKey===row.bookKey);
    const known=q=>[row.home,row.away].includes(q.selection) && q.marketOutcomeCount===2;
    if (h2h.some(q=>!known(q))) return null;
    const latest=(name)=>{
      const matches=h2h.filter(q=>q.selection===name);
      if (!matches.length || matches.some(q=>!finite(instant(q.updated)))) return null;
      const time=Math.max(...matches.map(q=>instant(q.updated)));
      const newest=matches.filter(q=>instant(q.updated)===time);
      if (newest.some(q=>!freshPrice(q,now) || q.odds!==newest[0].odds || q.book!==row.book)) return null;
      return newest[0];
    };
    const selected=latest(row.selection), opposite=latest(row.selection===row.home?row.away:row.home);
    if (!selected || !opposite || !sameInstant(selected.updated,opposite.updated) ||
        !sameInstant(selected.updated,row.updated) || !sameInstant(selected.retrievedAt,row.retrievedAt) ||
        selected.odds!==row.odds) return null;
    const duplicatedEvent=list(quotes).some(q=>q?.sport===row.sport && q.market==='h2h' &&
      q.eventId!==row.eventId && sameMatch(q));
    return duplicatedEvent?null:{selected,opposite};
  }

  function settlement(row,now) {
    // Market metadata from the untrusted quote cannot grant settlement approval.
    // MLB also has sportsbook-specific starter and shortened-game conditions.
    if (row.sport==='mlb' || row.bookKey!=='draftkings') return {reason:'Reviewed full-game moneyline settlement is unavailable for this sport and bookmaker.'};
    if (!(instant(RULE.checkedAt)<=now && now<instant(RULE.expiresAt))) return {reason:'The reviewed full-game settlement rule has expired or is outside its validity period.'};
    return {rule:RULE};
  }

  function baseAnalysis(sport,row,model) {
    return {sport,verdict:'unavailable',eligible:false,reasons:[],metrics:null,simulation:null,
      game:null,quote:row??null,pairedQuote:null,side:null,meta:model?.meta??null,noVig:null,marketEdge:null,rulesVersion:VERSION,
      settlement:null,
      evidence:{news:[],sampleSize:model?.meta?.sampleSize??null,teamSamples:null,quality:model?.quality??null,
        validationReason:'Forecasts are experimental. Historical winner accuracy does not validate selection-level staking.'},
      limitations:[FINISH[sport],'Injuries, current lineups, weather and numerical news adjustments are unavailable.',
        'A positive expected return depends on uncertain model inputs. Simulation error measures sampling variation only.'].filter(Boolean)};
  }

  function analyzeOther({sport,row,quotes,models,now}, withSimulation) {
    const model=own(models?.sports,sport);
    const a=baseAnalysis(sport,row,model);
    const reject=reason=>{a.reasons=[reason];return a;};
    if (!finite(now) || !SPORTS.has(sport) || row?.sport!==sport) return reject('The quote does not match the requested sport.');
    if (row.market!=='h2h' || row.marketOutcomeCount!==2 || row.line!==null || (row.participant??'')!=='') {
      return reject('Analysis supports standard two-outcome full-game moneylines. No model probability is available for spreads, totals, props or regulation-only markets.');
    }
    const kickoff=instant(row.start);
    if (!text(row.eventId) || !(kickoff>now) || ![row.home,row.away].includes(row.selection) ||
        !text(row.home) || !text(row.away) || row.home===row.away || !freshPrice(row,now)) {
      return reject('A future game and a current two-way provider quote are required.');
    }
    const pair=pairFor(row,quotes,now);
    if (!pair) return reject('A current, complete same-book price pair for this exact event, teams and kickoff is required.');
    const meta=model?.meta;
    if ((models?.schemaVersion!==1 && models?.schemaVersion!==undefined) || model?.sport!==sport || !text(meta?.version)) {
      return reject('Versioned historical model data is unavailable for this sport.');
    }
    const generated=instant(meta.generatedAt), cutoff=instant(meta.dataThrough), fetched=instant(meta.sourceFetchedAt);
    const lag=meta.resultLagHours*3600000;
    if (!(lag>=0 && cutoff+lag<=generated && cutoff<=fetched && fetched<=generated && generated<=now && cutoff+lag<kickoff)) {
      return reject('The model results dates are invalid or future-dated for this event.');
    }
    const homeId=teamId(model,row.home), awayId=teamId(model,row.away);
    if (!homeId || !awayId || homeId===awayId) return reject('The historical team identity is missing or ambiguous.');
    const home=model.teams[homeId], away=model.teams[awayId];
    a.evidence.teamSamples={home:home.games,away:away.games};
    if (![home,away].every(team=>Number.isSafeInteger(team.games) && team.games>=meta.minimumTeamGames &&
        instant(team.lastPlayed)<=cutoff && cutoff-instant(team.lastPlayed)<=meta.maxTeamAgeDays*DAY)) {
      return reject('Both teams need sufficient recent historical results.');
    }

    const fixtures=list(model.fixtures).filter(game=>game.homeId===homeId && game.awayId===awayId && sameInstant(game.start,row.start));
    const matchingFixture=fixtures.length===1 && typeof fixtures[0].neutral==='boolean'?fixtures[0]:null;
    const neutral=matchingFixture?.neutral??true;
    const prediction=predict(model.parameters,home,away,neutral);
    const math=nfl();
    if (!prediction || !math) return reject('A forecast with finite sport-specific outcome probabilities is unavailable.');
    const side=row.selection===row.home?'home':'away';
    const other=side==='home'?'away':'home';
    const input={win:prediction[side+'Win'],loss:prediction[other+'Win'],tie:prediction.tie,odds:pair.selected.odds};
    const m=math.metrics(input);
    const opposingBreakEven=math.metrics({...input,odds:pair.opposite.odds}).breakEven;
    a.game={id:row.eventId,sourceGameId:matchingFixture?.id??null,home:homeId,away:awayId,kickoff:row.start,neutral,...prediction};
    a.side=side;
    a.metrics=m;
    a.quote=pair.selected;
    a.pairedQuote=pair.opposite;
    a.noVig=m.breakEven/(m.breakEven+opposingBreakEven);
    a.marketEdge=m.probability-a.noVig;
    if (withSimulation) a.simulation=math.simulate(input);
    const policy=settlement(row,now);
    a.settlement=policy.rule??null;
    if (policy.reason) a.reasons.push(policy.reason);
    if (model.quality?.comparison!=='outperformed-references') {
      a.reasons.push('The candidate has not outperformed both reference forecasts on the chronological validation and test windows.');
    }
    if (!matchingFixture) a.reasons.push('The venue for this exact kickoff is unverified. The displayed forecast assumes a neutral site.');
    if (now-cutoff>8*DAY || now-generated>8*DAY || meta.refreshStatus!=='complete') {
      a.reasons.push('The results cutoff is old or the latest source refresh was incomplete.');
    }
    if (Math.abs(a.marketEdge)>=.15) a.limitations.push('The model and market differ by at least 15 percentage points. Check the matchup, venue, and missing inputs before interpreting the estimate.');
    if (a.reasons.length) {
      a.verdict='exploratory';
      if (!a.settlement) a.limitations.push('The displayed EV assumes full-game settlement with no cancellation or void. The bookmaker’s rules for this quote are unverified.');
      return a;
    }
    a.eligible=m.expectedReturn-THRESHOLD>Number.EPSILON*Math.max(1,Math.abs(m.expectedReturn));
    a.verdict=a.eligible?'potential-value':'no-edge';
    a.reasons=[a.eligible?'The model-estimated unconditional return exceeds 2%.':'The model-estimated unconditional return does not exceed 2%.'];
    return a;
  }

  function analyze(input={}) {
    const now=clock(input.now??Date.now());
    const normalized={...input,now};
    if (input.sport==='nfl' && nfl()) {
      const canonical=nflInput(normalized);
      const identity=['sport','eventId','home','away','start','market','participant','line','bookKey','selection','odds',
        'updated','retrievedAt','state','source','homeScore','awayScore','timestampKind','bundled','marketOutcomeCount'];
      const row=canonical.quotes.find(quote=>identity.every(key=>quote[key]===input.row?.[key]));
      const a=nfl().analyzeSelection({...canonical,row:row??{...input.row,tieSettlement:null,settlementSource:null}});
      return {...a,sport:'nfl'};
    }
    return analyzeOther(normalized,true);
  }

  function rank(input={}) {
    const {sport,quotes,gameId}=input;
    const now=clock(input.now??Date.now());
    if (sport==='nfl' && nfl()) return nfl().rankSelections(nflInput({...input,now}));
    const expected=list(quotes).filter(row=>row?.sport===sport && row.market==='h2h' && (gameId==null || row.eventId===gameId));
    const picks=new Map(), exploratory=new Map(), excluded=[];
    for (const row of expected) {
      const a=analyzeOther({...input,row,now},false);
      if (!a.eligible) excluded.push({gameId:row.eventId,eventId:row.eventId,bookKey:row.bookKey,selection:row.selection,reason:a.reasons[0]});
      const target=a.eligible?picks:a.verdict==='exploratory'?exploratory:null;
      if (target) {
        const key=JSON.stringify([row.eventId,a.side]);
        const previous=target.get(key);
        if (!previous || a.metrics.expectedReturn>previous.metrics.expectedReturn ||
            a.metrics.expectedReturn===previous.metrics.expectedReturn && row.bookKey<previous.quote.bookKey) target.set(key,a);
      }
    }
    if (!expected.length) excluded.push({gameId:gameId??null,reason:'No matching provider moneyline quotes are available.'});
    const sorted=map=>[...map.values()].sort((a,b)=>b.metrics.expectedReturn-a.metrics.expectedReturn ||
      instant(a.quote.start)-instant(b.quote.start) || a.quote.eventId.localeCompare(b.quote.eventId) || a.side.localeCompare(b.side)).slice(0,5);
    const displayed=sorted(picks);
    for (const a of displayed) a.simulation=nfl().simulate({win:a.metrics.unconditionalProbability,
      loss:a.game[a.side==='home'?'awayWin':'homeWin'],tie:a.game.tie,odds:a.quote.odds});
    return {picks:displayed,exploratory:sorted(exploratory),excluded,rulesVersion:VERSION,
      coverage:{games:new Set(expected.map(row=>row.eventId)).size,qualifyingSelections:picks.size,displayed:displayed.length}};
  }

  const api={analyze,rank,predict,normalize};
  root.SportsAdvisorCore=api;
  if (typeof module==='object' && module.exports) module.exports=api;
})(globalThis);

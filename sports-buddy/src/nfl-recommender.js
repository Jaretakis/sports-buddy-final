/* NFL pregame moneyline research. This version ranks unconditional tie-push EV. */
(function (root) {
  'use strict';
  const RULES_VERSION = 'nfl-moneyline-unconditional-v2';
  const DAY = 86400000;
  const aliases = {LA:'LAR', OAK:'LV', SD:'LAC', STL:'LAR', JAC:'JAX', WSH:'WAS'};
  const codes = new Set('ARI ATL BAL BUF CAR CHI CIN CLE DAL DEN DET GB HOU IND JAX KC LAC LAR LV MIA MIN NE NO NYG NYJ PHI PIT SEA SF TB TEN WAS'.split(' '));
  const books = new Set('draftkings fanduel betmgm caesars williamhill_us betrivers betonlineag bovada lowvig mybookieag betus espnbet fanatics hardrockbet ballybet pointsbetus unibet_us wynnbet superbook pinnacle circa bet365 betway fliff thescore'.split(' '));
  const list = value => Array.isArray(value) ? value : [];
  const finite = Number.isFinite;
  const text = value => typeof value === 'string' && value.trim().length > 0;
  const norm = value => text(value) ? value.trim().toLowerCase() : '';
  const canonical = code => Object.hasOwn(aliases, code) ? aliases[code] : code;
  const bounded = value => finite(value) && value >= 0 && value <= 1;
  const scored = row => row.homeScore != null || row.awayScore != null;
  const clock = value => value instanceof Date ? value.getTime() : value;
  const compare = (a,b) => a === b ? 0 : a < b ? -1 : 1;
  function calendar(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return NaN;
    const ms = Date.parse(value+'T00:00:00Z');
    return finite(ms) && new Date(ms).toISOString().slice(0,10) === value ? ms : NaN;
  }
  function instant(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value)) return NaN;
    return finite(calendar(value.slice(0,10))) ? Date.parse(value) : NaN;
  }
  function secureSource(value) {
    if (!text(value) || value.length > 2048) return false;
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !!url.hostname && !url.username && !url.password;
    } catch { return false; }
  }
  function decimal(value) {
    const n = typeof value === 'string' && /^[+-]?\d+$/.test(value.trim()) ? Number(value) : value;
    if (!Number.isSafeInteger(n) || Math.abs(n) < 100) throw new RangeError('Invalid American moneyline price.');
    return n > 0 ? 1+n/100 : 1-100/n;
  }
  function validMass(win, loss, tie) {
    return [win,loss,tie].every(bounded) && win+loss > 0 && Math.abs(win+loss+tie-1) < 1e-9;
  }
  function metrics({win, loss, tie, odds, validated=false}={}) {
    if (!validMass(win,loss,tie)) throw new RangeError('Complete win, loss and tie probabilities must sum to one.');
    const decimalOdds = decimal(odds), probability = win/(win+loss), breakEven = 1/decimalOdds;
    const conditionalExpectedReturn = probability*decimalOdds-1;
    const theoreticalStake = Math.min(.05,Math.max(0,.25*conditionalExpectedReturn/(decimalOdds-1)));
    return {probability, unconditionalProbability:win, tie, decimalOdds, breakEven, edge:probability-breakEven,
      expectedReturn:win*(decimalOdds-1)-loss, conditionalExpectedReturn, theoreticalStake,
      recommendedStake:validated === true ? theoreticalStake : null};
  }
  function simulate({win, loss, tie, odds, seed=1, trials=20000}={}) {
    const {decimalOdds} = metrics({win,loss,tie,odds});
    if (!Number.isSafeInteger(trials) || trials<2 || trials>1000000 || !Number.isSafeInteger(seed)) throw new RangeError('Invalid simulation size or seed.');
    let state = seed>>>0, sum=0, squares=0;
    for (let i=0; i<trials; i++) {
      state = (Math.imul(1664525,state)+1013904223)>>>0;
      const u = state/4294967296, value = u<win ? decimalOdds-1 : u<win+loss ? -1 : 0;
      sum += value; squares += value*value;
    }
    const meanReturn = sum/trials;
    return {seed, trials, meanReturn, standardError:Math.sqrt(Math.max(0,squares/trials-meanReturn**2)/(trials-1))};
  }
  function metadataReason(meta, now) {
    if (!meta || !text(meta.version) || !text(meta.selectedModel) || typeof meta.calibrated !== 'boolean') return 'Complete versioned model metadata is required.';
    const gen=instant(meta.generatedAt), source=instant(meta.sourceFetchedAt), cutoff=calendar(meta.dataThrough),
      training=calendar(meta.trainingThrough), calibration=calendar(meta.calibrationThrough);
    if (![gen,source,cutoff,training].every(finite) || gen>now || source>gen || cutoff>source || training>cutoff ||
        (meta.calibrated ? !finite(calibration) || calibration>cutoff : meta.calibrationThrough!==null)) return 'Forecast dates or calibration metadata are invalid.';
    if (now-gen>8*DAY || now-cutoff>8*DAY) return 'Forecast or results cutoff is more than eight days old.';
    return null;
  }
  function indexInput({quotes,games,meta,now=Date.now(),teamName,news}={}) {
    const teams=new Map(), known=new Set(), ids=new Map(), matchups=new Map(), events=new Map(), byEvent=new Map();
    const nonPregameEvents=new Set();
    for (const code of codes) {
      const name=typeof teamName==='function' ? teamName(code) : '';
      if (!text(name) || norm(name)===norm(code)) continue;
      teams.set(norm(code),code); teams.set(norm(name),code); known.add(code);
    }
    for (const [alias,code] of Object.entries(aliases)) if (known.has(code)) teams.set(norm(alias),code);
    const keyFor = (home,away,time) => JSON.stringify([teams.get(norm(home)),teams.get(norm(away)),instant(time)]);
    function add(map,key,value) { if (!map.has(key)) map.set(key,[]); map.get(key).push(value); }
    const forecasts=list(games).filter(g=>g && typeof g==='object');
    for (const game of forecasts) { add(ids,game.id,game); add(matchups,keyFor(game.home,game.away,game.kickoff),game); }
    for (const quote of list(quotes)) {
      if (quote?.sport!=='nfl' || !text(quote.eventId)) continue;
      const key=keyFor(quote.home,quote.away,quote.start);
      if (scored(quote) || (text(quote.state) && quote.state!=='pre')) {
        nonPregameEvents.add(JSON.stringify([quote.eventId,key]));
      }
      if (quote.market!=='h2h') continue;
      add(events,key,quote); add(byEvent,quote.eventId,key);
    }
    return {now:clock(now), teams, known, ids, matchups, events, byEvent, nonPregameEvents, keyFor, forecasts, meta, news:list(news)};
  }
  const newsText = value => text(value) && value.length<=3000;
  function newsDate(value) {
    const timestamp=instant(value);
    return finite(timestamp) ? timestamp : calendar(value);
  }
  function sourceAvailableAt(value) {
    const timestamp=instant(value);
    // A calendar date alone gives no time of day.
    return finite(timestamp) ? timestamp : calendar(value)+DAY;
  }
  function validNewsSource(source,cutoff,availability) {
    if (!source || !secureSource(source.url) || !newsText(source.title) || !newsText(source.fact) ||
        !finite(newsDate(source.eventDate))) return false;
    const {publishedAt,retrievedAt}=source;
    if (publishedAt!==null && !(availability(publishedAt)<=cutoff)) return false;
    return (publishedAt!==null && retrievedAt===undefined) || availability(retrievedAt)<=cutoff;
  }
  function copyNewsSource({title,url,fact,publishedAt,eventDate,retrievedAt}) {
    return {title,url,fact,publishedAt,eventDate,...(retrievedAt===undefined?{}:{retrievedAt})};
  }
  function reviewedNews(digest,now=Date.now()) {
    const {schemaVersion,scope,season,week,reviewedAt,insights}=digest??{};
    const review=newsDate(reviewedAt), current=clock(now);
    if (schemaVersion!==1 || scope!=='context-only' || !Number.isSafeInteger(season) || season<1 ||
        !Number.isInteger(week) || week<1 || week>22 || !Array.isArray(insights) ||
        !finite(current) || !(review<=current)) return [];
    const ids=new Set(), records=[];
    for (const item of insights) {
      if (!item) return [];
      const {id,title,category,summary,whyItMatters,confidence,status,scoreAdjustment,expiresAt,teamCodes,stats,sources}=item;
      if (![id,title,category,summary,whyItMatters].every(newsText) || ids.has(id) ||
          !['low','medium','high'].includes(confidence) || !['watch','supported'].includes(status) || scoreAdjustment!==null ||
          !Array.isArray(teamCodes) || !teamCodes.length || teamCodes.some(code=>typeof code!=='string' || !codes.has(canonical(code))) ||
          !(newsDate(expiresAt)>review) || !Array.isArray(stats) ||
          !stats.every(stat=>stat && [stat.label,stat.value,stat.cutoff].every(newsText)) ||
          !Array.isArray(sources) || !sources.length || !sources.every(source=>validNewsSource(source,review,newsDate))) return [];
      ids.add(id);
      records.push({id,title,category,summary,whyItMatters,confidence,status,scoreAdjustment,expiresAt,season,week,reviewedAt,
        teamCodes:[...teamCodes],stats:stats.map(({label,value,cutoff})=>({label,value,cutoff})),sources:sources.map(copyNewsSource)});
    }
    return records;
  }
  function relevantNews(records,game,now) {
    const affected=new Set([canonical(game.home),canonical(game.away)]);
    return records.filter(item => item && text(item.id) && text(item.title) && text(item.summary) &&
      text(item.whyItMatters) && text(item.confidence) && newsDate(item.expiresAt)>now &&
      (item.reviewedAt===undefined || newsDate(item.reviewedAt)<=now) &&
      ((item.season===undefined && item.week===undefined) || (item.season===game.season && item.week===game.week)) &&
      (item.scoreAdjustment===undefined || item.scoreAdjustment===null) &&
      list(item.teamCodes).some(code=>affected.has(canonical(code))) && list(item.sources).length>0 &&
      item.sources.every(source=>validNewsSource(source,now,sourceAvailableAt) && newsDate(source.eventDate)<=now))
      .map(({id,title,summary,whyItMatters,confidence,expiresAt,sources})=>({id,title,summary,whyItMatters,confidence,expiresAt,
        sources:sources.map(copyNewsSource)}));
  }
  function priceReason(row, now) {
    if (row.marketOutcomeCount!==2 || row.line!=null || (row.participant??'')!=='' || row.bundled || row.state!=='pre' || scored(row)) return 'Only unscored, two-outcome pregame moneyline quotes are supported.';
    if (!books.has(norm(row.bookKey)) || !text(row.book) || /unknown/i.test(row.book)) return 'A known bookmaker is required.';
    if (row.tieSettlement!=='push' || !secureSource(row.settlementSource)) return 'Verified tie-push settlement and its rule source are unavailable.';
    if(row.settlementRuleId!=null || row.settlementCheckedAt!=null || row.settlementExpiresAt!=null){
      if(!text(row.settlementRuleId) || !(instant(row.settlementCheckedAt)<=now && now<instant(row.settlementExpiresAt)))
        return 'The settlement rule verification is missing or outside its validity period.';
    }
    const updated=instant(row.updated), retrieved=instant(row.retrievedAt);
    if (row.timestampKind!=='provider' || !finite(updated) || updated>now || now-updated>900000 ||
        (row.retrievedAt!==undefined && (!finite(retrieved) || retrieved<updated || retrieved>now))) return 'A provider quote within the last 15 minutes and valid retrieval time are required.';
    try { decimal(row.odds); } catch {return 'The American moneyline price is invalid.';}
    return null;
  }
  function resolvePair(rows, game, index, row) {
    const sides={home:[],away:[]};
    for (const q of rows.filter(q=>norm(q.bookKey)===norm(row.bookKey))) {
      const team=index.teams.get(norm(q.selection));
      const side=team===canonical(game.home)?'home':team===canonical(game.away)?'away':null;
      if (!side) return {reason:'The price group contains a third or unknown selection.'};
      sides[side].push(q);
    }
    const pair={};
    for (const [side,entries] of Object.entries(sides)) {
      if (!entries.length) return {reason:'A complete same-book pair is required.'};
      const latest=Math.max(...entries.map(q=>instant(q.updated)));
      if (!finite(latest)) return {reason:'The provider timestamp is invalid.'};
      const current=entries.filter(q=>instant(q.updated)===latest);
      const reason=current.map(q=>priceReason(q,index.now)).find(Boolean);
      if (reason) return {reason};
      if (new Set(current.map(q=>decimal(q.odds))).size!==1) return {reason:'Conflicting simultaneous prices are unavailable.'};
      pair[side]=current.slice().sort((a,b)=>compare(JSON.stringify(a),JSON.stringify(b)))[0];
    }
    if (instant(pair.home.updated)!==instant(pair.away.updated)) return {reason:'Opposing quotes have different provider timestamps.'};
    return {pair};
  }
  function analyze(row,index,withSimulation) {
    const {now,meta,teams}=index;
    const analysis={verdict:'unavailable',eligible:false,reasons:[],metrics:null,simulation:null,
      game:null,quote:row??null,pairedQuote:null,side:null,meta:meta??null,noVig:null,marketEdge:null,rulesVersion:RULES_VERSION,
      evidence:{news:[],sampleSize:null,teamSamples:null,validationReason:meta?.calibrated?'Reviewed selection-level staking validation is unavailable.':'The winner model has no active calibration or reviewed staking validation.'},
      limitations:['Quarter-Kelly assumes ties refund the stake.','Injuries, lineups, weather and advanced efficiency inputs are unavailable.',
        'Historical fitting can overfit. A positive expected return depends on the model probability.']};
    const reject=reason=>{analysis.reasons=[reason];return analysis;};
    if (!finite(now)) return reject('A valid current time is required.');
    if (row?.sport!=='nfl' || row.market!=='h2h' || row.line!=null || (row.participant??'')!=='') return reject('The NFL winner model supports pregame moneylines only.');
    const key=index.keyFor(row.home,row.away,row.start), matching=index.matchups.get(key)??[];
    if (matching.length!==1) return reject(matching.length?'Multiple forecasts match this event.':'No matching forecast for the exact home team, away team and kickoff.');
    const game=matching[0], home=canonical(game.home), away=canonical(game.away);
    analysis.game=game;
    const count=value=>Number.isSafeInteger(value) && value>=0 ? value : null;
    analysis.evidence.teamSamples={home:count(game.inputs?.homeGames),away:count(game.inputs?.awayGames)};
    if (!text(game.id) || index.ids.get(game.id).length!==1 || !index.known.has(home) || !index.known.has(away) || home===away) return reject('The forecast matchup is unknown or ambiguous.');
    const kickoff=instant(game.kickoff);
    if (!finite(kickoff) || kickoff<=now || scored(game) || (game.state!==undefined && game.state!=='pre')) return reject('A future unscored pregame forecast is required.');
    if (!validMass(game.homeWin,game.awayWin,game.tie)) return reject('Complete finite win, loss and tie probabilities are required.');
    const metaIssue=metadataReason(meta,now);
    if (metaIssue) return reject(metaIssue);
    if (meta.dataThrough>=new Date(kickoff).toISOString().slice(0,10)) return reject('Results must precede the forecast game day.');
    const selected=teams.get(norm(row.selection)), side=selected===home?'home':selected===away?'away':null;
    if (!side) return reject('The selected outcome does not match a forecast team.');
    analysis.side=side;
    const rows=index.events.get(key)??[];
    if (!text(row.eventId) || !rows.some(q=>q.eventId===row.eventId)) return reject('The selected provider event is unavailable.');
    if (new Set(rows.map(q=>q.eventId)).size!==1 || new Set(index.byEvent.get(row.eventId)).size!==1) return reject('The provider event identity is ambiguous.');
    if (index.nonPregameEvents.has(JSON.stringify([row.eventId,key]))) return reject('A provider observation marks this event as scored or no longer pregame.');
    const {pair,reason}=resolvePair(rows,game,index,row);
    if (reason) return reject(reason);
    const own=pair[side], other=pair[side==='home'?'away':'home'];
    const selectedIssue=priceReason(row,now);
    if (selectedIssue) return reject(selectedIssue);
    if (instant(row.updated)!==instant(own.updated) || decimal(row.odds)!==decimal(own.odds)) return reject('The selected price has changed or expired.');
    const input={win:game[side+'Win'],loss:game[side==='home'?'awayWin':'homeWin'],tie:game.tie,odds:own.odds};
    const m=metrics(input);
    analysis.metrics=m; analysis.quote=own; analysis.pairedQuote=other;
    analysis.noVig=m.breakEven/(m.breakEven+1/decimal(other.odds)); analysis.marketEdge=m.probability-analysis.noVig;
    // Guard the exact boundary against roundoff in the subtraction of two probability masses.
    analysis.eligible=m.expectedReturn-.02>Number.EPSILON*Math.max(1,Math.abs(m.expectedReturn));
    analysis.verdict=analysis.eligible?'potential-value':'no-edge';
    analysis.reasons=[analysis.eligible?'The unconditional expected return exceeds 2%.':'The unconditional expected return does not exceed 2%.'];
    analysis.evidence.news=relevantNews(index.news,game,now);
    if (withSimulation) analysis.simulation=simulate(input);
    return analysis;
  }
  function analyzeSelection(input={}) { return analyze(input.row,indexInput(input),true); }
  function rankSelections(input={}) {
    const index=indexInput(input), picks=[], excluded=[];
    const forecasts=index.forecasts.filter(g=>input.gameId==null || g.id===input.gameId);
    if (!forecasts.length) excluded.push({gameId:input.gameId??null,reason:'No matching forecast games are available.'});
    for (const game of forecasts) {
      const rows=index.events.get(index.keyFor(game.home,game.away,game.kickoff))??[];
      const best=new Map();
      if (!rows.length) excluded.push({gameId:game.id,reason:'No paired quotes match this forecast and kickoff.'});
      for (const row of rows) {
        const a=analyze(row,index,false);
        if (!a.eligible) {excluded.push({gameId:game.id,eventId:row.eventId,bookKey:row.bookKey,selection:row.selection,reason:a.reasons[0]});continue;}
        const previous=best.get(a.side);
        if (!previous || a.metrics.expectedReturn>previous.metrics.expectedReturn ||
          (a.metrics.expectedReturn===previous.metrics.expectedReturn && compare(a.quote.bookKey,previous.quote.bookKey)<0)) best.set(a.side,a);
      }
      picks.push(...best.values());
    }
    picks.sort((a,b)=>b.metrics.expectedReturn-a.metrics.expectedReturn || instant(a.game.kickoff)-instant(b.game.kickoff) ||
      compare(a.quote.eventId,b.quote.eventId) || compare(a.game.id,b.game.id) || compare(a.side,b.side));
    for (const a of picks.slice(0,5)) a.simulation=simulate({win:a.metrics.unconditionalProbability,loss:a.game[a.side==='home'?'awayWin':'homeWin'],tie:a.game.tie,odds:a.quote.odds});
    return {picks:picks.slice(0,5),excluded,rulesVersion:RULES_VERSION,coverage:{games:forecasts.length,qualifyingSelections:picks.length,displayed:Math.min(5,picks.length)}};
  }
  const api={metrics, simulate, analyzeSelection, rankSelections, reviewedNews, RULES_VERSION};
  root.NFLRecommender=api;
  if (typeof module==='object' && module.exports) module.exports=api;
})(globalThis);

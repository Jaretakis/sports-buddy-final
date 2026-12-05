/* Pure pregame qualification. Settlement evidence must be supplied by the caller. */
(function(root){
'use strict';
const RULES_VERSION='nfl-moneyline-v1';
const RULES=Object.freeze({maxForecastAgeMs:8*86400000,maxQuoteAgeMs:15*60000,minExpectedReturn:.03,maxPicks:5});
const CODES=new Set('ARI ATL BAL BUF CAR CHI CIN CLE DAL DEN DET GB HOU IND JAX KC LAC LAR LV MIA MIN NE NO NYG NYJ PHI PIT SEA SF TB TEN WAS'.split(' '));
const CODE_ALIASES={LA:'LAR',OAK:'LV',SD:'LAC',STL:'LAR',JAC:'JAX',WSH:'WAS'};
const canonicalCode=code=>Object.prototype.hasOwnProperty.call(CODE_ALIASES,code)?CODE_ALIASES[code]:code;
const BOOKS=new Set('draftkings fanduel betmgm caesars williamhill_us betrivers betonlineag bovada lowvig mybookieag betus espnbet fanatics hardrockbet ballybet pointsbetus unibet_us wynnbet superbook pinnacle circa bet365 betway fliff thescore'.split(' '));
const finite=n=>typeof n==='number'&&Number.isFinite(n);
const text=v=>typeof v==='string'&&v.trim().length>0;
const norm=v=>typeof v==='string'?v.trim().toLowerCase():'';
const copy=v=>JSON.parse(JSON.stringify(v));
const clock=value=>value instanceof Date?value.getTime():finite(value)?value:NaN;
function calendar(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return NaN;
 const [year,month,day]=value.split('-').map(Number),date=new Date(Date.UTC(year,month-1,day));
 return date.getUTCFullYear()===year&&date.getUTCMonth()===month-1&&date.getUTCDate()===day?date.getTime():NaN;
}
function date(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value)||!Number.isFinite(calendar(value.slice(0,10))))return NaN;
 return Date.parse(value);
}
const probability=value=>finite(value)&&value>=0&&value<=1;
const american=value=>typeof value==='string'&&/^[+-]?\d+$/.test(value.trim())?Number(value):value;
const decimal=odds=>odds>0?1+odds/100:1+100/Math.abs(odds);
const scored=game=>game.homeScore!==null&&game.homeScore!==undefined||game.awayScore!==null&&game.awayScore!==undefined;
function metadataReason(meta,now){
 if(!meta||!text(meta.version)||!text(meta.selectedModel)||typeof meta.calibrated!=='boolean')return 'Complete versioned forecast metadata is required.';
 const generated=date(meta.generatedAt),fetched=date(meta.sourceFetchedAt),cutoff=calendar(meta.dataThrough),training=calendar(meta.trainingThrough),calibration=meta.calibrationThrough===null?null:calendar(meta.calibrationThrough);
 if(![generated,fetched,cutoff,training].every(Number.isFinite)||fetched>generated||generated>now||cutoff>generated||training>cutoff||meta.calibrated!==Number.isFinite(calibration)||calibration!==null&&(!Number.isFinite(calibration)||calibration>cutoff))return 'Forecast dates or calibration metadata are invalid.';
 if(now-cutoff>RULES.maxForecastAgeMs)return 'Results cutoff is more than eight days old.';
 if(now-generated>RULES.maxForecastAgeMs)return 'Forecast was generated more than eight days ago.';
 return null;
}
function gameReason(game,meta,now,teamName){
 if(!game||!text(game.id)||!CODES.has(canonicalCode(game.home))||!CODES.has(canonicalCode(game.away))||canonicalCode(game.home)===canonicalCode(game.away)||typeof teamName!=='function'||![game.home,game.away].map(canonicalCode).every(code=>text(teamName(code))&&teamName(code)!==code)||!Number.isFinite(date(game.kickoff)))return 'Forecast matchup identity is invalid or unknown.';
 if(![game.homeWin,game.awayWin,game.tie].every(probability)||Math.abs(game.homeWin+game.awayWin+game.tie-1)>1e-7||game.homeWin+game.awayWin<=0)return 'Complete finite winner probabilities are required.';
 if((game.state??'pre')!=='pre'||scored(game)||date(game.kickoff)<=now)return 'Only unscored, future pregame forecasts qualify.';
 if(date(meta.generatedAt)>=date(game.kickoff)||meta.dataThrough>=game.kickoff.slice(0,10)||meta.trainingThrough>=game.kickoff.slice(0,10)||meta.calibrationThrough!==null&&meta.calibrationThrough>=game.kickoff.slice(0,10))return 'Forecast and results must precede kickoff.';
 return null;
}
function namesFor(game,teamName){
 const names=code=>[canonicalCode(code),...Object.keys(CODE_ALIASES).filter(alias=>canonicalCode(alias)===canonicalCode(code)),teamName(canonicalCode(code))].map(norm);
 return {home:names(game.home),away:names(game.away)};
}
const gameIdentity=game=>JSON.stringify([canonicalCode(game.home),canonicalCode(game.away),date(game.kickoff)]);
function quoteReason(row,now){
 if(row.sport!=='nfl'||row.market!=='h2h'||row.marketOutcomeCount!==2||row.tieSettlement!=='push'||row.state!=='pre'||row.bundled||row.line!==null&&row.line!==undefined||row.participant!==undefined&&row.participant!=='')return 'A two-way pregame moneyline with explicit tie-push settlement is required.';
 if(!BOOKS.has(norm(row.bookKey))||!text(row.book)||/unknown/i.test(row.book)||!text(row.eventId))return 'A known bookmaker and provider event identity are required.';
 const updated=date(row.updated),retrieved=row.retrievedAt===undefined?null:date(row.retrievedAt),odds=american(row.odds);
 if(row.timestampKind!=='provider'||!Number.isFinite(updated)||updated>now||now-updated>RULES.maxQuoteAgeMs||retrieved!==null&&(!Number.isFinite(retrieved)||retrieved>now||retrieved<updated))return 'A fresh provider timestamp with no future clock mismatch is required.';
 if(!finite(odds)||Math.abs(odds)<100)return 'The moneyline price is invalid.';
 return null;
}
function rank({games,meta,quotes,now=Date.now(),teamName}={}){
 const ms=clock(now),result={picks:[],excluded:[],rulesVersion:RULES_VERSION};
 const exclude=(game,code,reason)=>result.excluded.push({gameId:game?.id??null,code,reason});
 if(!Number.isFinite(ms)){exclude(null,'invalid-time','A valid current time is required.');return result;}
 if(!Array.isArray(games)||!games.length){exclude(null,'no-games','No upcoming forecast games are available.');return result;}
 const metaReason=metadataReason(meta,ms);
 if(metaReason){for(const game of games)exclude(game,'forecast-unavailable',metaReason);return result;}
 const ids=new Map(),identities=new Map();
 for(const game of games){if(!game)continue;ids.set(game.id,(ids.get(game.id)??0)+1);const key=gameIdentity(game);identities.set(key,(identities.get(key)??0)+1);}
 for(const game of games){
  const invalid=gameReason(game,meta,ms,teamName);
  if(invalid){exclude(game,'game-unavailable',invalid);continue;}
  if(ids.get(game.id)>1||identities.get(gameIdentity(game))>1){exclude(game,'ambiguous-forecast','More than one forecast maps to this event.');continue;}
  const names=namesFor(game,teamName),matching=(Array.isArray(quotes)?quotes:[]).filter(row=>row&&row.sport==='nfl'&&row.market==='h2h'&&names.home.includes(norm(row.home))&&names.away.includes(norm(row.away))&&date(row.start)===date(game.kickoff)&&text(row.eventId));
  const eventIds=new Set(matching.map(row=>norm(row.eventId)));
  if(eventIds.size>1){exclude(game,'ambiguous-event','Multiple provider events map to this matchup and kickoff.');continue;}
  const buckets=new Map();
  for(const row of matching){
   const side=names.home.includes(norm(row.selection))?'home':names.away.includes(norm(row.selection))?'away':null;
   const key=JSON.stringify([norm(row.eventId),norm(row.bookKey)]);
   if(!buckets.has(key))buckets.set(key,{home:[],away:[],unknown:false});
   if(!side){buckets.get(key).unknown=true;continue;}buckets.get(key)[side].push(row);
  }
  const candidates=[];let missingReason='No fresh complete same-book moneyline with verified tie-push settlement is available.';
  for(const bucket of buckets.values()){
   if(bucket.unknown){missingReason='Unexpected third or unknown moneyline outcomes cannot qualify.';continue;}
   const pair={};let valid=true;
   for(const side of ['home','away']){
    const rows=bucket[side],latest=Math.max(...rows.map(row=>date(row.updated))),current=rows.filter(row=>date(row.updated)===latest);
    if(!current.length){valid=false;continue;}
    const reason=current.map(row=>quoteReason(row,ms)).find(Boolean);
    if(reason){missingReason=reason;valid=false;continue;}
    if(new Set(current.map(row=>american(row.odds))).size!==1){missingReason='Conflicting simultaneous bookmaker prices cannot qualify.';valid=false;continue;}
    pair[side]=current.slice().sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))[0];
   }
   if(!valid||!pair.home||!pair.away)continue;
   if(date(pair.home.updated)!==date(pair.away.updated)){missingReason='The latest bookmaker prices do not form a coherent pair.';continue;}
   missingReason='No paired price meets the minimum 3% model-estimated return.';
   for(const side of ['home','away']){
    const row=pair[side],p=game[side+'Win']/(game.homeWin+game.awayWin),decimalOdds=decimal(american(row.odds)),expectedReturn=p*decimalOdds-1;
    if(expectedReturn<RULES.minExpectedReturn-1e-12)continue;
    const expires=Math.min(date(game.kickoff),date(meta.generatedAt)+RULES.maxForecastAgeMs,calendar(meta.dataThrough)+RULES.maxForecastAgeMs,date(pair.home.updated)+RULES.maxQuoteAgeMs,date(pair.away.updated)+RULES.maxQuoteAgeMs);
    candidates.push({gameId:game.id,eventId:row.eventId,home:game.home,away:game.away,homeName:teamName(canonicalCode(game.home)),awayName:teamName(canonicalCode(game.away)),kickoff:game.kickoff,side,selection:teamName(canonicalCode(game[side])),probability:p,tie:game.tie,decimalOdds,breakEven:1/decimalOdds,edge:p-1/decimalOdds,expectedReturn,quote:copy(row),pairedQuote:copy(pair[side==='home'?'away':'home']),game:copy(game),meta:copy(meta),rulesVersion:RULES_VERSION,expiresAt:new Date(expires).toISOString()});
   }
  }
  for(const side of ['home','away']){const best=candidates.filter(p=>p.side===side).sort((a,b)=>b.expectedReturn-a.expectedReturn||norm(a.quote.bookKey).localeCompare(norm(b.quote.bookKey)))[0];if(best)result.picks.push(best);}
  if(!candidates.length)exclude(game,'no-qualifying-price',buckets.size?missingReason:'No paired prices match the forecast identity and kickoff.');
 }
 result.picks.sort((a,b)=>b.expectedReturn-a.expectedReturn||date(a.kickoff)-date(b.kickoff)||a.eventId.localeCompare(b.eventId)||a.gameId.localeCompare(b.gameId)||a.side.localeCompare(b.side));
 result.picks=result.picks.slice(0,RULES.maxPicks);return result;
}
function snapshot(pick,now=Date.now()){
 if(!pick||pick.rulesVersion!==RULES_VERSION)throw Error('A qualifying recommendation is required.');
 const names={[canonicalCode(pick.home)]:pick.homeName,[canonicalCode(pick.away)]:pick.awayName};
 const fresh=rank({games:[pick.game],meta:pick.meta,quotes:[pick.quote,pick.pairedQuote],now,teamName:code=>names[code]}).picks.find(candidate=>candidate.side===pick.side);
 const fields=['gameId','eventId','home','away','homeName','awayName','kickoff','side','selection','probability','tie','decimalOdds','breakEven','edge','expectedReturn','rulesVersion','expiresAt'];
 if(!fresh||fields.some(field=>fresh[field]!==pick[field]))throw Error('Recommendation is expired, altered, or no longer eligible.');
 return {...copy(pick),recordedAt:new Date(clock(now)).toISOString()};
}
const plainText=(value,max=1000)=>text(value)&&value.length<=max&&!/[<>\u0000-\u001f\u007f]/.test(value);
const keys=(object,allowed)=>object&&typeof object==='object'&&!Array.isArray(object)&&Object.keys(object).every(key=>allowed.includes(key));
const bounded=(value,min,max)=>Array.isArray(value)&&value.length>=min&&value.length<=max&&[...value.keys()].every(index=>Object.prototype.hasOwnProperty.call(value,index));
function safeURL(value){
 if(!plainText(value,2048)||/\s/.test(value))return false;
 try{const url=new URL(value);return url.protocol==='https:'&&!!url.hostname&&!url.username&&!url.password;}catch{return false;}
}
function validateExplanation(value,{gameId,now=Date.now(),allowedSources=[]}={}){
 const ms=clock(now),topKeys=['gameId','generatedAt','expiresAt','evidence','supportingFactors','counterarguments','missingInputs'];
 if(!keys(value,topKeys)||!plainText(gameId,128)||value.gameId!==gameId||!Number.isFinite(ms))return null;
 const generated=date(value.generatedAt),expires=date(value.expiresAt);
 if(!Number.isFinite(generated)||!Number.isFinite(expires)||generated>ms||expires<=ms||expires<=generated)return null;
 if(!bounded(value.evidence,1,12)||!bounded(value.supportingFactors,1,8)||!bounded(value.counterarguments,1,8)||!bounded(value.missingInputs,0,12)||!value.missingInputs.every(input=>plainText(input,300))||!Array.isArray(allowedSources))return null;
 const ids=new Set();
 for(const evidence of value.evidence){
  if(!keys(evidence,['id','url','title','publishedAt','eventDate'])||!plainText(evidence.id,128)||ids.has(evidence.id)||!plainText(evidence.title,300)||!safeURL(evidence.url)||!Number.isFinite(date(evidence.publishedAt))||date(evidence.publishedAt)>generated||!Number.isFinite(calendar(evidence.eventDate)))return null;
  const allowed=allowedSources.some(source=>typeof source==='string'?source===evidence.url:source&&source.id===evidence.id&&source.url===evidence.url);
  if(!allowed)return null;ids.add(evidence.id);
 }
 for(const factor of [...value.supportingFactors,...value.counterarguments]){
  if(!keys(factor,['text','citations'])||!plainText(factor.text)||!bounded(factor.citations,1,12)||new Set(factor.citations).size!==factor.citations.length||!factor.citations.every(id=>ids.has(id)))return null;
 }
 return copy(value);
}
root.NFLPicks={rank,snapshot,validateExplanation,RULES,RULES_VERSION};
})(typeof window==='object'?window:globalThis);

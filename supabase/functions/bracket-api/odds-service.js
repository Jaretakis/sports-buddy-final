const SPORTS={
  basketball:{api:'basketball_ncaab',props:['player_points','player_rebounds','player_assists']},
  nfl:{api:'americanfootball_nfl',props:['player_pass_yds','player_rush_yds','player_reception_yds','player_receptions']},
  nhl:{api:'icehockey_nhl',props:['player_shots_on_goal','player_points','player_total_saves']},
  mlb:{api:'baseball_mlb',props:['pitcher_strikeouts','batter_hits','batter_total_bases']},
  cfb:{api:'americanfootball_ncaaf',props:['player_pass_yds','player_rush_yds','player_reception_yds']},
};
const BOARD_MARKETS=['h2h','spreads','totals'];
export const oddsSportKey=sport=>Object.hasOwn(SPORTS,sport)?SPORTS[sport].api:null;
export function quoteQuery(sport,{eventId,market}){
  const params=new URLSearchParams({sport});
  if(BOARD_MARKETS.includes(market))return params;
  if(!Object.hasOwn(SPORTS,sport)||!SPORTS[sport].props.includes(market))return null;
  params.set('eventId',eventId);params.set('market',market);
  return params;
}
const MAX_RESPONSE_BYTES=4*1024*1024;
const REQUEST_TIMEOUT_MS=12_000;
const BAD_REQUEST={status:400,message:'The odds request is invalid.'};
const UNAVAILABLE={status:503,message:'Live odds are temporarily unavailable. Try again shortly.'};

function fail(error){throw error;}
function queryShape(params){
  if(!(params instanceof URLSearchParams))fail(BAD_REQUEST);
  const allowed=new Set(['sport','eventId','market']);
  for(const [key] of params)if(!allowed.has(key))fail(BAD_REQUEST);
  for(const key of allowed)if(params.getAll(key).length>1)fail(BAD_REQUEST);
  const sport=params.get('sport'),eventId=params.get('eventId'),market=params.get('market');
  const config=SPORTS[sport];if(!config)fail(BAD_REQUEST);
  if(eventId!==null){
    if(!/^[0-9a-f]{32}$/i.test(eventId)||!market||!config.props.includes(market))fail(BAD_REQUEST);
    return {sport,apiSport:config.api,eventId:eventId.toLowerCase(),market,markets:[market],cacheKey:`prop:${sport}:${eventId.toLowerCase()}:${market}`,cost:1};
  }
  if(market!==null&&!BOARD_MARKETS.includes(market))fail(BAD_REQUEST);
  const markets=market?[market]:BOARD_MARKETS;
  return {sport,apiSport:config.api,market,markets,cacheKey:`board:${sport}:${market??'all'}`,cost:3};
}

async function readBoundedJson(response){
  const reader=response.body?.getReader();if(!reader)fail(UNAVAILABLE);
  const chunks=[];let size=0;
  while(true){
    const {done,value}=await reader.read();if(done)break;
    size+=value.byteLength;
    if(size>MAX_RESPONSE_BYTES){await reader.cancel();fail(UNAVAILABLE);}
    chunks.push(value);
  }
  const bytes=new Uint8Array(size);let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{fail(UNAVAILABLE);}
}

function sportsbookLink(bookKey,value){
 const domain={draftkings:'draftkings.com',fanduel:'fanduel.com'}[bookKey];
 if(!domain||typeof value!=='string'||value.length>2048)return null;
 try{
  const url=new URL(value);
  if(url.protocol!=='https:'||url.username||url.password||url.port||url.hash||!(url.hostname===domain||url.hostname.endsWith('.'+domain)))return null;
  const parameters=new Set(['marketid','selectionid','marketids','selectionids','eventid','eventids','outcomes','betslipid']);
  for(const [key,value] of url.searchParams)if(!parameters.has(key.toLowerCase())||!/^[A-Za-z0-9.,:;_|+=-]+$/.test(value))return null;
  return url.href;
 }catch{return null;}
}

function validateResponse(data,markets,eventId){
  if(eventId?(!data||typeof data!=='object'||Array.isArray(data)):!Array.isArray(data))fail(UNAVAILABLE);
  const events=eventId?[data]:data;
  if(events.length>2000)fail(UNAVAILABLE);
  const cleanEvents=[];
  for(const event of events){
    if(!event||typeof event!=='object'||Array.isArray(event)||typeof event.id!=='string'||!event.id||event.id.length>128||
      typeof event.home_team!=='string'||event.home_team.length>200||typeof event.away_team!=='string'||event.away_team.length>200||
      !Array.isArray(event.bookmakers)||event.bookmakers.length>100)fail(UNAVAILABLE);
    if(eventId&&event.id!==eventId)fail(UNAVAILABLE);
    if(event.commence_time!==undefined&&typeof event.commence_time!=='string')fail(UNAVAILABLE);
    const cleanEvent={id:event.id,home_team:event.home_team,away_team:event.away_team,bookmakers:[]};
    if(typeof event.commence_time==='string')cleanEvent.commence_time=event.commence_time;
    if(typeof event.sport_key==='string')cleanEvent.sport_key=event.sport_key;
    // Preserve the presence of scores, including zero, without retaining arbitrary provider metadata.
    for(const field of ['scores','score','homeScore','awayScore','home_score','away_score']){
      const value=event[field];
      if(value!=null && !(Array.isArray(value)&&value.length===0))cleanEvent.observedScore=true;
    }
    for(const field of ['completed','live','isLive','in_play','state','status']){
      const value=event[field];
      if(value!=null)cleanEvent[field]=typeof value==='boolean'||(typeof value==='string'&&value.length<=64)?value:'unknown';
    }
    for(const bookmaker of event.bookmakers){
      if(!bookmaker||typeof bookmaker!=='object'||Array.isArray(bookmaker)||!Array.isArray(bookmaker.markets)||bookmaker.markets.length>100)fail(UNAVAILABLE);
      for(const field of ['key','title','last_update'])if(bookmaker[field]!==undefined&&typeof bookmaker[field]!=='string')fail(UNAVAILABLE);
      const cleanBookmaker={markets:[]};
      const bookLink=sportsbookLink(bookmaker.key,bookmaker.link);if(bookLink)cleanBookmaker.link=bookLink;
      for(const field of ['key','title','last_update'])if(typeof bookmaker[field]==='string')cleanBookmaker[field]=bookmaker[field];
      for(const market of bookmaker.markets){
        if(!market||typeof market!=='object'||Array.isArray(market)||typeof market.key!=='string'||!markets.includes(market.key)||
          !Array.isArray(market.outcomes)||market.outcomes.length>200)fail(UNAVAILABLE);
        if(market.last_update!==undefined&&typeof market.last_update!=='string')fail(UNAVAILABLE);
        const cleanMarket={key:market.key,outcomes:[]};
        // Preserve an explicit settlement conflict through the sanitizing cache boundary.
        if([event,bookmaker,market,...market.outcomes].some(value=>value?.nflSettlementConflict===true||['tieSettlement','settlementSource','settlementRuleId','settlementCheckedAt','settlementExpiresAt'].some(key=>value?.[key]!=null)))cleanMarket.nflSettlementConflict=true;
        const marketLink=sportsbookLink(bookmaker.key,market.link);if(marketLink)cleanMarket.link=marketLink;
        if(typeof market.last_update==='string')cleanMarket.last_update=market.last_update;
        for(const outcome of market.outcomes){
          if(!outcome||typeof outcome!=='object'||Array.isArray(outcome)||typeof outcome.name!=='string'||!outcome.name||
            typeof outcome.price!=='number'||!Number.isFinite(outcome.price)||
            (outcome.point!==undefined&&outcome.point!==null&&(typeof outcome.point!=='number'||!Number.isFinite(outcome.point)))||
            (outcome.description!==undefined&&typeof outcome.description!=='string'))fail(UNAVAILABLE);
          const cleanOutcome={name:outcome.name,price:outcome.price};
          const outcomeLink=sportsbookLink(bookmaker.key,outcome.link);if(outcomeLink)cleanOutcome.link=outcomeLink;
          if(typeof outcome.point==='number')cleanOutcome.point=outcome.point;
          if(typeof outcome.description==='string')cleanOutcome.description=outcome.description;
          cleanMarket.outcomes.push(cleanOutcome);
        }
        cleanBookmaker.markets.push(cleanMarket);
      }
      cleanEvent.bookmakers.push(cleanBookmaker);
    }
    cleanEvents.push(cleanEvent);
  }
  return eventId?cleanEvents[0]:cleanEvents;
}

function reservationFailure(status){
  if(status==='rate_limited'||status==='budget_exceeded')return {status:429,message:'The odds request limit has been reached. Try again later.'};
  if(status==='user_budget_exceeded')return {status:429,message:'You have reached today\'s live-odds limit for your account. Previous quotes were retained.'};
  if(status==='unknown_event')return {status:400,message:'Load this sport\'s odds board before requesting player props for one of its games.'};
  if(status==='invalid')return BAD_REQUEST;
  if(status==='pending')return {status:503,message:'Odds for this market are already being fetched. Try again shortly.'};
  return UNAVAILABLE;
}

/** @param {{apiKey?:string,repository:any,fetcher?:typeof fetch,now?:()=>number}} options */
export function createOddsService({apiKey,repository,fetcher=fetch,now=()=>Date.now()}){
  return {
    async query(userId,params){
      const request=queryShape(params);
      if(!apiKey||typeof apiKey!=='string')fail(UNAVAILABLE);
      let reservation;
      try{reservation=await repository.reserve(userId,request.cacheKey,request.cost);}catch{fail(UNAVAILABLE);}
      if(reservation?.status==='cached')return {data:reservation.data,fetchedAt:reservation.fetchedAt,cached:true};
      if(reservation?.status!=='leased')fail(reservationFailure(reservation?.status));
      const leaseId=reservation.leaseId;
      // Refund the credit only when the provider certainly did not charge: it answered with an error,
      // or the connection failed before any answer. A timeout or an invalid successful answer keeps it.
      let completed=false,refundable=false;
      try{
        const endpoint=new URL(`https://api.the-odds-api.com/v4/sports/${request.apiSport}${request.eventId?`/events/${request.eventId}`:''}/odds`);
        endpoint.searchParams.set('apiKey',apiKey);
        endpoint.searchParams.set('regions','us');
        endpoint.searchParams.set('markets',request.markets.join(','));
        endpoint.searchParams.set('oddsFormat','american');
        endpoint.searchParams.set('includeLinks','true');
        const controller=new AbortController();
        const timeout=setTimeout(()=>controller.abort(),REQUEST_TIMEOUT_MS);
        let data;
        try{
          let response;
          try{response=await fetcher(endpoint.toString(),{method:'GET',headers:{Accept:'application/json'},signal:controller.signal});}
          catch(error){refundable=!controller.signal.aborted;throw error;}
          if(!response?.ok){refundable=true;fail(UNAVAILABLE);}
          data=validateResponse(await readBoundedJson(response),request.markets,request.eventId);
        }finally{clearTimeout(timeout);}
        const fetchedAt=new Date(now()).toISOString();
        await repository.complete(request.cacheKey,leaseId,data,fetchedAt);
        completed=true;
        return {data,fetchedAt,cached:false};
      }catch{
        fail(UNAVAILABLE);
      }finally{
        if(!completed){try{await (refundable&&repository.refund?repository.refund:repository.release)(request.cacheKey,leaseId);}catch{}}
      }
    },
  };
}

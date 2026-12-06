import {selectionRequest} from './nfl-analysis-service.js';
import {oddsSportKey,quoteQuery} from './odds-service.js';

const safely=async work=>{try{return await work();}catch{return null;}};
const match=(row,id)=>['sport','eventId','market','selection','line','participant','bookKey'].every(key=>row[key]===id[key]);

function exactQuote(rows,id,request){
  const candidates=rows.filter(row=>match(row,id));
  if(!candidates.length)return {reason:'The selected quote is unavailable on the current board for this sport.'};
  const providerRows=candidates.filter(row=>row.timestampKind==='provider'&&Number.isFinite(Date.parse(row.updated)));
  const latest=Math.max(...providerRows.map(row=>Date.parse(row.updated)));
  const newest=providerRows.filter(row=>Date.parse(row.updated)===latest);
  if(!newest.length)return {reason:'The selected quote has no verified provider timestamp.'};
  if(latest!==Date.parse(request.expectedUpdated)||newest.some(row=>row.odds!==request.expectedOdds)){
    return {reason:'The selected price or timestamp changed. Refresh prices and select the current quote.'};
  }
  return {row:newest[0]};
}

/** @param {{loadQuotes:(userId:string,id:any)=>Promise<any>,loadModels:()=>Promise<any>,explain?:((options:any)=>Promise<any>)|null,reserveBudget?:((userId:string)=>Promise<boolean>)|null,clock?:()=>number}} options */
export function createSportsAnalysisService({loadQuotes,loadModels,explain=null,reserveBudget=null,clock=Date.now}){
  return {async analyze(userId,request){
    const {sport,...fields}=request??{};
    const providerSport=typeof sport==='string'&&oddsSportKey(sport);
    if(!providerSport||Array.isArray(request))throw {status:400};
    const id={sport,...selectionRequest(fields)};
    if(!id.bookKey||fields.expectedOdds===undefined||fields.expectedUpdated===undefined)throw {status:400};
    const params=quoteQuery(sport,id);
    const [board,models]=await Promise.all([params?safely(()=>loadQuotes(userId,id)):null,safely(loadModels)]);
    let rows=[],selected;
    if(!params)selected={reason:'This market has no supported authoritative quote source.'};
    else if(board?.data){
      const events=Array.isArray(board.data)?board.data:[board.data];
      if(events.some(event=>event?.id===id.eventId&&event.sport_key!==providerSport)){
        selected={reason:'The provider event could not be verified for the requested sport.'};
      }else{
        const scoped=events.filter(event=>event?.sport_key===providerSport);
        rows=globalThis.OddsCore.fromOddsApi(scoped,{sport,fetchedAt:board.fetchedAt,now:clock()}).rows;
        if(sport==='nfl')rows=globalThis.NFLSettlement.applyPolicies(rows,clock());
        selected=exactQuote(rows,id,fields);
      }
    }else selected={reason:'Current authoritative prices are unavailable. Refresh the odds board and try again.'};

    function current(){
      const analysis=globalThis.SportsAdvisorCore.analyze({sport,row:selected.row??id,quotes:rows,models,now:clock()});
      if(selected.reason)analysis.reasons=[selected.reason];
      return analysis;
    }
    function fallback(analysis,status,detail=''){
      return {analysis,agent:{status,evidenceIds:[],text:[detail,...analysis.reasons,analysis.evidence.validationReason].filter(Boolean).join(' ')}};
    }
    const analysis=current();
    if(!explain||analysis.verdict==='unavailable')return fallback(analysis,explain?'unavailable':'unconfigured');

    let limited=false;
    const agent=await safely(()=>explain({analysis,question:fields.question??'',reserveCall:async()=>{
      const reserved=await safely(()=>reserveBudget?.(userId));
      if(reserved!==true)limited=true;
      return reserved===true;
    }}));
    const latest=current();
    const stable=latest.verdict===analysis.verdict&&JSON.stringify(latest.evidence)===JSON.stringify(analysis.evidence);
    return stable&&agent?{analysis:latest,agent}:fallback(latest,'unavailable',limited?'The explanation request limit was reached.':'');
  }};
}

const keys=new Set(['eventId','market','selection','line','participant','bookKey','expectedOdds','expectedUpdated','question']);
const boundedString=(value,max)=>typeof value==='string' && value.length<=max && !/[\u0000-\u001f\u007f]/.test(value);
export function selectionRequest(body){
  if(!body || typeof body!=='object' || Array.isArray(body) || Object.keys(body).some(k=>!keys.has(k)) ||
    !['eventId','market','selection'].every(k=>boundedString(body[k],k==='selection'?200:128) && body[k].trim()) ||
    !(body.line===null || Number.isFinite(body.line)) ||
    (Object.hasOwn(body,'participant') && !boundedString(body.participant,200)) ||
    (Object.hasOwn(body,'bookKey') && !(boundedString(body.bookKey,80) && body.bookKey.trim())) ||
    (Object.hasOwn(body,'question') && !boundedString(body.question,600)) ||
    (Object.hasOwn(body,'expectedOdds') && !(Number.isSafeInteger(body.expectedOdds) && Math.abs(body.expectedOdds)>=100)) ||
    (Object.hasOwn(body,'expectedUpdated') && !(boundedString(body.expectedUpdated,40) && Number.isFinite(Date.parse(body.expectedUpdated)))))
    throw {status:400};
  const {eventId,market,selection,line,participant='',bookKey}=body;
  return {eventId,market,selection,line,participant,...(bookKey?{bookKey}:{})};
}
function resolveQuote(rows,id,request) {
  const candidates=rows.filter(row=>row.eventId===id.eventId && row.market===id.market && row.selection===id.selection &&
    row.line===id.line && row.participant===id.participant && (!id.bookKey || row.bookKey===id.bookKey));
  if(!candidates.length)return {reason:'The exact selected quote is unavailable from the current NFL board.'};
  if(new Set(candidates.map(q=>q.bookKey)).size!==1)return {reason:'The selected bookmaker is ambiguous.'};
  const times=candidates.map(row=>Date.parse(row.updated));
  const latest=Math.max(...times);
  const row=candidates.find((_,i)=>times[i]===latest);
  if(!row)return {reason:'The selected quote has no valid provider timestamp.'};
  if((request.expectedOdds!==undefined && row.odds!==request.expectedOdds) ||
    (request.expectedUpdated!==undefined && Date.parse(row.updated)!==Date.parse(request.expectedUpdated)))
    return {reason:'The selected price or timestamp changed. Refresh the board and select the current quote.'};
  return {row};
}
const fallback=(analysis,status)=>({status,evidenceIds:[],text:analysis.reasons.join(' ')+' '+analysis.evidence.validationReason});

/** @param {{loadForecasts:()=>Promise<any>,loadQuotes:(userId:string)=>Promise<any>,loadNews?:()=>Promise<any[]>,explain?:((options:any)=>Promise<any>)|null,reserveBudget?:((userId:string)=>Promise<boolean>)|null,clock?:()=>number}} options */
export function createNFLAnalysisService({loadForecasts,loadQuotes,loadNews=async()=>[],explain=null,reserveBudget=null,clock=Date.now}){
  return {async analyze(userId,request){
    const id=selectionRequest(request),supported=id.market==='h2h' && id.line===null && !id.participant;
    const fetchSafely=async fn=>{try{return await fn();}catch{return null;}};
    const [forecast,board,news]=supported?await Promise.all([
      fetchSafely(loadForecasts),fetchSafely(()=>loadQuotes(userId)),fetchSafely(loadNews)
    ]):[null,null,[]];
    function currentAnalysis(now){
      let rows=[],reason=null;
      if(supported){
        try{
          if(!board || !Array.isArray(board.data))throw Error();
          const parsed=globalThis.OddsCore.fromOddsApi(board.data,{sport:'nfl',fetchedAt:board.fetchedAt,now});
          rows=globalThis.NFLSettlement.applyPolicies(parsed.rows,now);
        }catch{reason='Current authoritative NFL odds are unavailable.';}
        if(!reason && (!forecast || forecast.schemaVersion!==1 || !Array.isArray(forecast.games)))reason='The published NFL forecast is unavailable.';
      }
      const selected=supported && !reason?resolveQuote(rows,id,request):{};
      reason??=selected.reason;
      const analysis=globalThis.NFLRecommender.analyzeSelection({row:selected.row??{sport:'nfl',...id},quotes:rows,
        games:forecast?.games,meta:forecast?.meta,news,now,teamName:globalThis.NFLSettlement.teamName});
      if(reason)analysis.reasons=[reason];
      return analysis;
    }
    const analysis=currentAnalysis(clock());
    if(!explain || analysis.verdict==='unavailable')return {analysis,agent:fallback(analysis,explain?'unavailable':'unconfigured')};
    try{
      const agent=await explain({analysis,question:request.question??'',reserveCall:()=>reserveBudget?.(userId)});
      const latest=currentAnalysis(clock());
      if(latest.verdict==='unavailable' || JSON.stringify(latest.evidence.news)!==JSON.stringify(analysis.evidence.news))return {analysis:latest,agent:fallback(latest,'unavailable')};
      return {analysis:latest,agent:agent??fallback(latest,'unavailable')};
    }catch{
      const latest=currentAnalysis(clock());
      return {analysis:latest,agent:fallback(latest,'unavailable')};
    }
  }};
}

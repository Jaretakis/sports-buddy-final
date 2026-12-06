export function createHostedOddsClient({baseUrl,getSession,fetcher=fetch}){
  async function requestAnalysis(payload,sportAware){
    const label=sportAware?'Sports':'NFL';
    if(!baseUrl)throw Error(label+' analysis is not configured.');
    const destination=new URL(baseUrl);
    const local=destination.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(destination.hostname);
    if((destination.protocol!=='https:'&&!local)||destination.username||destination.password||destination.search||destination.hash)
      throw Error(`A secure ${label} analysis endpoint must be configured.`);
    const before=await getSession();
    if(!before?.access_token||!before.user?.id)throw Error(`Sign in with Google to request ${label} analysis.`);
    const keys=['eventId','market','selection','line','bookKey','participant','expectedOdds','expectedUpdated','question'];
    if(sportAware)keys.push('sport');
    const body=JSON.stringify(Object.fromEntries(keys.filter(k=>payload[k]!==undefined).map(k=>[k,payload[k]])));
    if(new TextEncoder().encode(body).length>4096 || (payload.question?.length??0)>600)throw Error(`The ${label} analysis request is too large.`);
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),35000);
    try{
      const response=await fetcher(baseUrl.replace(/\/$/,'')+`/api/${sportAware?'sports':'nfl'}/analysis`,{
        method:'POST',headers:{Authorization:'Bearer '+before.access_token,'Content-Type':'application/json'},
        body,cache:'no-store',signal:controller.signal,redirect:'error'
      });
      const result=await response.json().catch(()=>null);
      const after=await getSession();
      if(after?.user?.id!==before.user.id)throw Error('Your account changed. Open analysis again.');
      if(!response.ok)throw Error(label+' analysis is unavailable. Try again later.');
      const verdicts=['unavailable','potential-value','no-edge'];
      if(sportAware)verdicts.push('exploratory');
      if(!verdicts.includes(result?.analysis?.verdict)||
        !Array.isArray(result.analysis.reasons)||!['available','unavailable','unconfigured'].includes(result.agent?.status)||
        typeof result.agent.text!=='string')throw Error(label+' analysis response was not recognized.');
      return result;
    }catch(error){
      if(error.name==='AbortError')throw Error(label+' analysis timed out.');
      throw error;
    }finally{clearTimeout(timer);}
  }
  return {requestNFLAnalysis:payload=>requestAnalysis(payload,false),requestSportsAnalysis:payload=>requestAnalysis(payload,true),async requestOdds({sport,eventId,market}){
    if(!baseUrl)throw Error('Live odds are not configured yet.');
    const before=await getSession();
    if(!before?.access_token||!before.user?.id)throw Error('Sign in with Google to load live odds.');
    const query=new URLSearchParams({sport});
    if(eventId)query.set('eventId',eventId);
    if(market)query.set('market',market);
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
    try{
      const response=await fetcher(baseUrl.replace(/\/$/,'')+'/api/odds?'+query,{
        headers:{Authorization:'Bearer '+before.access_token},cache:'no-store',signal:controller.signal
      });
      const result=await response.json();
      const after=await getSession();
      if(after?.user?.id!==before.user.id)throw Error('Your account changed. Load the odds again.');
      if(!response.ok)throw Error(result.error?.message??'Live odds are unavailable. Try again later.');
      if(!result||!result.data||!Number.isFinite(Date.parse(result.fetchedAt)))throw Error('The odds response was not recognized.');
      return result;
    }catch(error){
      if(error.name==='AbortError')throw Error('The odds request timed out. Try again later.');
      throw error;
    }finally{clearTimeout(timer);}
  }};
}

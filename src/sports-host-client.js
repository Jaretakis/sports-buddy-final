export function createHostedOddsClient({baseUrl,getSession,fetcher=fetch}){
  return {async requestOdds({sport,eventId,market}){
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

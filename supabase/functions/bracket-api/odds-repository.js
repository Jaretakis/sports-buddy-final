/** The client passed here must use the Edge Function's service-role key. */
export function createOddsRepository(client){
  async function rpc(name,args){
    const {data,error}=await client.rpc(name,args);
    if(error)throw Error('Odds storage is unavailable.');
    return data;
  }
  return {
    reserve:(userId,cacheKey,cost)=>rpc('reserve_odds_request',{p_user_id:userId,p_cache_key:cacheKey,p_credit_cost:cost}),
    complete:(cacheKey,leaseId,data,fetchedAt)=>rpc('complete_odds_request',{p_cache_key:cacheKey,p_lease_id:leaseId,p_data:data,p_fetched_at:fetchedAt}),
    release:(cacheKey,leaseId)=>rpc('release_odds_lease',{p_cache_key:cacheKey,p_lease_id:leaseId}),
    refund:(cacheKey,leaseId)=>rpc('refund_odds_request',{p_cache_key:cacheKey,p_lease_id:leaseId}),
    async getCached(cacheKey){
      const result=await rpc('read_odds_cache',{p_cache_key:cacheKey});
      return result??null;
    },
  };
}

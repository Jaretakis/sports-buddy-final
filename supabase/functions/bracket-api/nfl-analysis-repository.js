export function createNFLAnalysisRepository(client){
  return {async reserveBudget(userId){
    const {data,error}=await client.rpc('reserve_nfl_agent_call',{p_user_id:userId});
    return !error && data===true;
  }};
}

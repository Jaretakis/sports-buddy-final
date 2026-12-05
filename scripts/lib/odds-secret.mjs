export async function configureOddsSecret({key,projectRef,accessToken,fetcher=fetch}){
  if(!key||!/^[A-Za-z0-9_-]{10,200}$/.test(key))throw Error('ODDS_API_KEY is missing or invalid.');
  if(!/^[a-z0-9]{20}$/.test(projectRef??'')||!accessToken)throw Error('Supabase deployment settings are missing or invalid.');
  let response;
  try{
    response=await fetcher(`https://api.supabase.com/v1/projects/${projectRef}/secrets`,{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
      headers:{Authorization:'Bearer '+accessToken,'Content-Type':'application/json'},
      body:JSON.stringify([{name:'ODDS_API_KEY',value:key}])
    });
  }catch{throw Error('Could not reach Supabase to configure the protected odds secret.');}
  await response.body?.cancel();
  if(!response.ok){
    const hint=response.status===403?' Supabase token needs Edge Function Secrets: Write (edge_functions_secrets_write).':'';
    throw Error(`Supabase secret configuration failed: HTTP ${response.status}.${hint}`);
  }
}

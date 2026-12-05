export function readGoogleConfig(env){
  try{
    const url=new URL(env.VITE_SUPABASE_URL);
    const key=env.VITE_SUPABASE_PUBLISHABLE_KEY;
    if(url.protocol!=='https:'||url.username||url.password||!key?.startsWith('sb_publishable_'))return {enabled:false};
    return {enabled:true,url:url.origin,key};
  }catch{return {enabled:false};}
}

export function createGoogleAuth(client,{origin,supabaseUrl}){
  let exchange;
  return {
    async signIn(){
      const {data,error}=await client.auth.signInWithOAuth({provider:'google',options:{
        redirectTo:origin+'/auth/callback',scopes:'openid email profile',skipBrowserRedirect:true
      }});
      if(error||!data?.url)throw Error('Google sign-in could not start. Please try again.');
      const target=new URL(data.url);
      if(target.origin!==new URL(supabaseUrl).origin||target.pathname!=='/auth/v1/authorize')throw Error('Google sign-in returned an unexpected destination.');
      return target.href;
    },
    async finishCallback(search){
      const params=new URLSearchParams(search);
      if(params.has('error'))throw Error('Google sign-in was cancelled or declined. Your simulator is still available.');
      const code=params.get('code');
      if(!code)throw Error('The sign-in link is incomplete. Please try again.');
      exchange??=client.auth.exchangeCodeForSession(code);
      const {data,error}=await exchange;
      if(error||!data?.session)throw Error('This sign-in link could not be completed. Please start again.');
      return data.session;
    },
    async getSession(){const {data,error}=await client.auth.getSession();if(error)throw Error('Your account could not be loaded.');return data.session;},
    async signOut(){const {error}=await client.auth.signOut({scope:'local'});if(error)throw Error('Sign-out failed. Please try again.');},
    onChange(callback){return client.auth.onAuthStateChange((_event,session)=>callback(session)).data.subscription;}
  };
}

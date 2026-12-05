import {createClient} from '@supabase/supabase-js';
import {createGoogleAuth,readGoogleConfig} from './google-auth.js';
import {saveOAuthDraft,takeOAuthDraft} from './oauth-draft.js';
import './google-login.css';

export async function startGoogleLogin(env){
  const config=readGoogleConfig(env);
  const auth=config.enabled?createGoogleAuth(createClient(config.url,config.key,{
    auth:{flowType:'pkce',detectSessionInUrl:false,persistSession:true,autoRefreshToken:true}
  }),{origin:location.origin,supabaseUrl:config.url}):null;
  const cleanup=await mountGoogleLogin({document,location,history,storage:sessionStorage,auth,bracketApp:window.bracketApp});
  return {auth,cleanup};
}

export async function mountGoogleLogin({document,location,history,storage,auth,bracketApp}){
  const page=document.createElement('section');page.className='bb-login';page.hidden=true;page.setAttribute('aria-label','Bracket Buddy sign in');
  page.innerHTML=`<div class="bb-login-layout">
    <div><a class="bb-login-brand" href="/">BRACKET <span>BUDDY</span></a>
      <p class="bb-login-kicker">MARCH MADNESS, YOUR WAY</p>
      <h1>Your bracket.<br>Your <span>game.</span></h1>
      <p class="bb-login-intro">Find your picks. Compare the matchups. Build a bracket you can stand behind.</p>
      <div class="bb-login-features"><div><strong>64</strong><small>Bracket teams</small></div><div><strong>3</strong><small>Prediction models</small></div><div><strong>1,000×</strong><small>Matchup trials</small></div></div>
    </div>
    <div class="bb-login-card"><h2 data-heading>Welcome to Bracket Buddy</h2>
      <p data-intro>Start with your Google account, or jump into the simulator.</p>
      <button class="bb-google" data-google><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M21.6 12.23c0-.71-.06-1.39-.18-2.05H12v3.88h5.38a4.6 4.6 0 0 1-2 3.02v2.51h3.23c1.89-1.74 2.99-4.3 2.99-7.36z"/><path fill="#34A853" d="M12 22c2.7 0 4.96-.9 6.61-2.41l-3.23-2.51c-.9.6-2.04.96-3.38.96-2.6 0-4.81-1.75-5.6-4.1H3.06v2.59A10 10 0 0 0 12 22z"/><path fill="#FBBC05" d="M6.4 13.94A6 6 0 0 1 6.09 12c0-.67.11-1.32.31-1.94V7.47H3.06A10 10 0 0 0 2 12c0 1.61.38 3.14 1.06 4.53z"/><path fill="#EA4335" d="M12 5.96c1.47 0 2.79.51 3.83 1.51l2.87-2.87A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.94 5.47l3.34 2.59c.79-2.35 3-4.1 5.6-4.1z"/></svg><span data-google-label>Continue with Google</span></button>
      <p class="bb-login-status" data-auth-status role="status" aria-live="polite"></p>
      <div class="bb-login-divider">OR</div>
      <button class="bb-login-guest" data-guest>Try the simulator</button>
      <p class="bb-login-foot">No Google account needed to explore the bracket tools.</p>
    </div></div>`;
  document.body.append(page);
  const account=document.createElement('button');account.className='bb-account-link';account.textContent='Sign in';
  document.querySelector('header')?.append(account);
  const google=page.querySelector('[data-google]'),label=page.querySelector('[data-google-label]'),status=page.querySelector('[data-auth-status]');
  let session=null,busy=false;
  const previousInert=new Map();
  function show(){
    page.hidden=false;
    for(const element of document.body.children){if(element!==page&&!previousInert.has(element)){previousInert.set(element,element.inert);element.inert=true;}}
    page.querySelector('[data-guest]').focus();
  }
  function close(){page.hidden=true;for(const [element,value] of previousInert)element.inert=value;previousInert.clear();}
  function render(){
    const name=session?.user?.user_metadata?.full_name??session?.user?.user_metadata?.name;
    account.textContent=session?'My account':'Sign in';
    page.querySelector('[data-heading]').textContent=session?'You’re signed in':'Welcome to Bracket Buddy';
    page.querySelector('[data-intro]').textContent=session?(typeof name==='string'?'Welcome, '+name+'.':'Your Google account is connected.'):'Start with your Google account, or jump into the simulator.';
    label.textContent=session?'Sign out':'Continue with Google';google.disabled=!auth||busy;
    page.querySelector('[data-guest]').textContent=session?'Open the simulator':'Try the simulator';
    if(!auth)status.textContent='Google sign-in is being connected. You can use the simulator now.';
  }
  account.onclick=()=>{history.pushState(null,'','/login');show();};
  page.querySelector('.bb-login-brand').onclick=event=>{event.preventDefault();history.pushState(null,'','/');close();};
  page.querySelector('[data-guest]').onclick=()=>{history.pushState(null,'','/');close();};
  google.onclick=async()=>{
    if(!auth||busy)return;busy=true;render();
    try{
      if(session){await auth.signOut();session=null;storage.removeItem('bracket-buddy-oauth-draft-v1');status.textContent='Signed out.';}
      else{
        const snapshot=bracketApp?.snapshot();
        try{saveOAuthDraft(storage,bracketApp?.workingDraft?.()??(snapshot?{title:'Working bracket',season:2026,schema_version:1,model:bracketApp.model(),snapshot}:null));}
        catch{throw Error('Your current bracket could not be kept for sign-in. Export it first, then try again.');}
        status.textContent='Opening Google sign-in…';
        const target=await auth.signIn();location.assign(target);
      }
    }catch(error){status.textContent=error.message;}
    finally{busy=false;render();}
  };
  const popstate=()=>location.pathname==='/login'?show():close();
  document.defaultView.addEventListener('popstate',popstate);
  let subscription;
  render();
  if(location.pathname==='/login'||location.pathname==='/auth/callback')show();
  if(auth){
    try{
      if(location.pathname==='/auth/callback'){
        const search=location.search;
        history.replaceState(null,'','/login');
        session=await auth.finishCallback(search);
        const draft=takeOAuthDraft(storage,session.user.id);
        if(draft)bracketApp?.restore(draft);
        history.replaceState(null,'','/');close();
      }else session=await auth.getSession();
      subscription=auth.onChange(next=>{session=next;render();});
    }catch(error){status.textContent=error.message;}
    render();
  }else if(location.pathname==='/auth/callback'){
    history.replaceState(null,'','/login');
  }
  return ()=>{subscription?.unsubscribe();document.defaultView.removeEventListener('popstate',popstate);close();account.remove();page.remove();};
}

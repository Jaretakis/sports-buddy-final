import {createClient} from '@supabase/supabase-js';
import {readGoogleConfig} from './google-auth.js';
import {createHostedOddsClient} from './sports-host-client.js';

const config=readGoogleConfig(import.meta.env);
const client=config.enabled?createClient(config.url,config.key,{
  auth:{flowType:'pkce',detectSessionInUrl:false,persistSession:true,autoRefreshToken:true}
}):null;
const getSession=async()=>{
  if(!client)return null;
  const {data,error}=await client.auth.getSession();
  if(error)throw Error('Your Google account could not be checked. Sign in again.');
  return data.session;
};
const transport=createHostedOddsClient({baseUrl:import.meta.env.VITE_API_BASE_URL,getSession});
const host=window.SPORTS_BUDDY_HOST;
host.requestOdds=transport.requestOdds;host.requestNFLAnalysis=transport.requestNFLAnalysis;host.ready=true;
const bar=document.createElement('aside');bar.className='sports-host-account';
bar.style.cssText='display:flex;flex-wrap:wrap;gap:14px;align-items:center;padding:12px 4%;background:white;border-bottom:1px solid #c9d7e2;font:13px/1.5 system-ui;color:#183047';
bar.innerHTML='<a href="/" style="color:#1656a7;font-weight:700">← Bracket Buddy &amp; cloud brackets</a><span data-sports-account role="status">Checking Google account…</span><a href="/login" style="color:#1656a7" data-sports-login>Sign in with Google</a><span>Sports saves stay in this browser.</span>';
document.body.prepend(bar);
const update=session=>{
  host.signedIn=Boolean(session?.user?.id);
  bar.querySelector('[data-sports-account]').textContent=host.signedIn?'Google account connected':'Sign in to load live odds';
  bar.querySelector('[data-sports-login]').textContent=host.signedIn?'Manage account':'Sign in with Google';
  const badge=document.querySelector('.top .local-pill');if(badge)badge.textContent='SPORTS BUDDY · BROWSER SAVES';
  window.dispatchEvent(new Event('sportsbuddy:auth-changed'));
};
getSession().then(update).catch(()=>update(null));
client?.auth.onAuthStateChange((_event,session)=>update(session));

import {startGoogleLogin} from './google-login.js';
import {createHostedOddsClient} from './sports-host-client.js';

const host=window.SPORTS_BUDDY_HOST;
let bracketDraft=null;
host.openAccount=()=>document.querySelector('.bb-account-link')?.click();
host.takeBracketDraft=()=>{
  const draft=bracketDraft;
  bracketDraft=null;
  return draft;
};
host.accountReady=startGoogleLogin(import.meta.env,{
  getBracketApp:route=>route.includes('#basketball')?document.getElementById('basketball-frame')?.contentWindow?.bracketApp:null,
  restoreDraft:(record,route)=>{
    if(route.includes('#basketball'))bracketDraft={record,editing:route.endsWith('?view=builder')};
  }
});

const getSession=async()=>{
  const {auth}=await host.accountReady;
  return auth?auth.getSession():null;
};
const transport=createHostedOddsClient({baseUrl:import.meta.env.VITE_API_BASE_URL,getSession});
host.requestOdds=transport.requestOdds;host.requestNFLAnalysis=transport.requestNFLAnalysis;
host.requestSportsAnalysis=transport.requestSportsAnalysis;host.ready=true;

let accountId;
const update=session=>{
  const nextAccount=session?.user?.id??null;
  if(nextAccount===accountId)return;
  accountId=nextAccount;
  host.signedIn=Boolean(nextAccount);
  window.dispatchEvent(new Event('sportsbuddy:auth-changed'));
};
host.accountReady.then(({auth})=>{
  auth?.onChange(update);
  return getSession();
}).then(update).catch(()=>update(null));

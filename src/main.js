import {createPrivateApi} from './private-api.js';
import {mountPrivateBrackets} from './private-brackets.js';
import {startGoogleLogin} from './google-login.js';
import {mountBracketBuilder} from './bracket-builder-ui.js';
import './bracket-builder.css';
import './private-brackets.css';
import './app-ui.css';
const embedded=document.documentElement.hasAttribute('data-sports-buddy-embed');
let shellHost;
if(embedded){
  if(window.parent===window)location.replace('/#basketball');
  else{
    try{shellHost=window.parent.SPORTS_BUDDY_HOST;}catch{/* Only the same-origin shell supplies an account. */}
  }
}
const openAccount=()=>embedded?shellHost?.openAccount():document.querySelector('.bb-account-link')?.click();
const accountReady=embedded?(shellHost?.accountReady??Promise.resolve({auth:null})):startGoogleLogin(import.meta.env);
const root=document.getElementById('savedBracketPanel');
const baseUrl=import.meta.env.VITE_API_BASE_URL;
let privateApi=null;
const builderRoot=document.getElementById('panel-builder');
const builder=builderRoot?mountBracketBuilder({root:builderRoot,bracketApp:window.bracketApp,
  probability:(first,second)=>window.bracketApp.historicalWinProbability(first,second),
  save:async(record,savedId=null)=>{
    if(!privateApi)throw Error('Sign in with Google to save your bracket.');
    const result=await privateApi.request(savedId?'/api/brackets/'+encodeURIComponent(savedId):'/api/brackets',{method:savedId?'PATCH':'POST',body:record});
    window.dispatchEvent(new Event('brackets:saved'));
    return result;
  }
}):null;
if(builder){
  window.dispatchEvent(new Event('bracket:builder-ready'));
  if(new URLSearchParams(location.search).get('view')==='builder')document.getElementById('builderTab')?.click();
}
const saveGenerated=document.getElementById('saveGeneratedBtn');
if(saveGenerated){
  const update=()=>{saveGenerated.disabled=!window.bracketApp.snapshot();};
  saveGenerated.onclick=()=>document.getElementById('savedTab')?.click();
  window.addEventListener('bracket:changed',()=>{saveGenerated.disabled=true;});
  window.addEventListener('bracket:ready',update);update();
}
window.bracketApp.workingDraft=()=>builderRoot?.classList.contains('active')?builder?.draft():null;
if(root){
  const status=root.querySelector('[data-status]');
  const login=root.querySelector('[data-login]');
  login.onsubmit=event=>event.preventDefault();
  login.hidden=true;
  root.querySelector('[data-sign-in]')?.addEventListener('click',openAccount);
  if(!baseUrl){
    status.textContent='Saved brackets will be available when the backend is configured. You can still use every simulator tool.';
  }
  accountReady.then(({auth})=>{
    const draft=shellHost?.takeBracketDraft();
    if(draft){
      window.bracketApp.restore(draft.record);
      if(draft.editing)builder?.restoreDraft(draft.record);
    }
    if(!auth){status.textContent='Google sign-in is being connected. You can still run the simulator.';return;}
    if(!baseUrl)return;
    privateApi=createPrivateApi(baseUrl,()=>auth.getSession());
    mountPrivateBrackets({root,auth,api:privateApi,bracketApp:window.bracketApp,editor:builder,openAccount});
    void auth.getSession().then(session=>{
      let previous=session?.user?.id;
      auth.onChange(next=>{const current=next?.user?.id;if(previous&&previous!==current){builder?.reset();window.bracketApp.reset();}previous=current;});
    });
  }).catch(()=>{status.textContent='Account features are unavailable. You can still run the simulator.';});
}

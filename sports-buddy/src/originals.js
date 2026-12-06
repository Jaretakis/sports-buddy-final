const originalViews={basketball:'sim',nfl:'recommendations'};
const nflDeskViews=['week','picks','my-picks','performance','today','next'];
const connectedOriginals=new WeakMap();
const originalBridges=new WeakMap();
const pendingOriginalViews={basketball:null,nfl:null};
const originalStatus={basketball:'idle',nfl:'idle'};
const originalReadinessTimers={basketball:null,nfl:null};
const ORIGINAL_READINESS_TIMEOUT=15000;
const originalText=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const originalConfig={basketball:{name:'NCAA Basketball',icon:'🏀',sport:'NCAA Basketball',context:'2026 tournament · original bracket models',exported:'Oct 13, 2026',map:{sim:'#simTab',builder:'#builderTab',matchup:'[onclick*="switchTab(\'eng\'"]',ratings:'[onclick*="switchTab(\'grades\'"]',upsets:'#upsetTab',saved:'#savedTab',styles:'[onclick*="switchTab(\'styles\'"]'}},nfl:{name:'NFL Buddy',icon:'🏈',sport:'NFL',context:'Archived forecasts · source dates shown in the playbook',exported:'Oct 25, 2026',map:{sim:'[data-tab="sim"]',builder:'[data-tab="builder"]',matchup:'[data-tab="matchup"]',ratings:'[data-tab="ratings"]',upsets:'[data-tab="upsets"]',saved:'[data-tab="saved"]',news:'[data-tab="news"]',history:'[data-tab="history"]'}}};

function frameSource(id){
  const host=window.SPORTS_BUDDY_HOST;
  return id==='basketball'&&host?.mode==='hosted'?'/basketball/':(host?.assetBase??'')+`apps/${id}/index.html`;
}
function frameFor(id){return document.getElementById(`${id}-frame`);}
function statusFor(id,create=true){
  const frame=frameFor(id);if(!frame)return null;
  let status=frame.previousElementSibling?.matches('.original-frame-status')?frame.previousElementSibling:null;
  if(!status&&!create){return null;}
  if(!status){
    status=document.createElement('div');status.className='original-frame-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    frame.parentNode?.insertBefore(status,frame);
  }
  return status;
}
function syncOriginalVisibility(){
  for(const id of Object.keys(originalConfig)){
    const status=statusFor(id,false);if(status)status.hidden=!(active===id&&originalStatus[id]!=='ready'&&originalStatus[id]!=='idle');
    if(status&&(originalViews[id]==='betting'||(id==='nfl'&&(nflDeskViews.includes(originalViews.nfl)||originalViews.nfl==='recommendations'))))status.hidden=true;
  }
}
function clearReadinessTimeout(id){
  if(originalReadinessTimers[id]!==null){clearTimeout(originalReadinessTimers[id]);originalReadinessTimers[id]=null;}
}
function armReadinessTimeout(id){
  if(originalReadinessTimers[id]!==null)return;
  originalReadinessTimers[id]=setTimeout(()=>{
    originalReadinessTimers[id]=null;
    if(originalStatus[id]==='loading')setOriginalStatus(id,'failed',`The embedded ${originalConfig[id].name} did not finish loading within 15 seconds.`);
  },ORIGINAL_READINESS_TIMEOUT);
}
function setOriginalStatus(id,state,message=''){
  originalStatus[id]=state;if(state==='ready'||state==='failed')clearReadinessTimeout(id);const status=statusFor(id);if(!status)return;
  const visible=active===id&&state!=='ready'&&state!=='idle';
  status.hidden=!visible;
  status.classList.toggle('is-error',state==='failed');
  status.innerHTML=state==='failed'?`<strong>Could not load ${originalText(originalConfig[id].name)}.</strong><span>${originalText(message||'The embedded app did not become available.')}</span><button type="button" data-original-retry="${id}">Try again</button>`:`<span class="original-loading-mark" aria-hidden="true"></span><span>${originalText(message||`Loading ${originalConfig[id].name}…`)}</span>`;
  syncOriginalVisibility();
}
function frameHeight(id){
  const frame=frameFor(id),doc=frame?.contentDocument;if(!frame||!doc?.documentElement||!doc.body)return;
  // Reset before measuring so a previously tall iframe can shrink after a shorter view.
  const scrollLeft=window.scrollX,scrollTop=window.scrollY;
  frame.style.height='0px';
  const height=Math.max(560,doc.documentElement.scrollHeight||0,doc.body.scrollHeight||0,doc.body.offsetHeight||0);
  if(Number.isFinite(height)&&height>0)frame.style.height=`${height}px`;
  if(window.scrollX!==scrollLeft||window.scrollY!==scrollTop)window.scrollTo({left:scrollLeft,top:scrollTop,behavior:'instant'});
}
function frameFailed(id){
  const doc=frameFor(id)?.contentDocument;if(!doc)return false;
  const failure=doc.querySelector('.error-state');
  if(!failure)return false;
  setOriginalStatus(id,'failed',failure.querySelector('p')?.textContent||'Check that the local data snapshot is available.');
  return true;
}
function frameIsInitialAboutBlank(id,doc){
  const frame=frameFor(id);if(!frame)return true;
  const source=frame.getAttribute('src')||'';
  if(!doc)return !source;
  let location='';try{location=doc.location?.href||'';}catch{}
  return !source||location===''||location==='about:blank';
}
function findControl(id,view=originalViews[id]){
  const doc=frameFor(id)?.contentDocument,selector=originalConfig[id]?.map?.[view];
  try{return doc&&selector?doc.querySelector(selector):null;}catch{return null;}
}
function activateOriginalView(id,view){
  const control=findControl(id,view);if(!control)return false;
  try{control.click();}catch{return false;}
  originalViews[id]=view;pendingOriginalViews[id]=null;
  if(active===id)renderOriginal(id);
  frameFor(id)?.contentWindow?.scrollTo?.({top:0});
  return true;
}
function tryReady(id){
  const frame=frameFor(id),doc=frame?.contentDocument;if(!doc?.body)return false;
  if(frameFailed(id))return false;
  const hasControl=Object.keys(originalConfig[id].map).some(view=>findControl(id,view));
  if(!hasControl){setOriginalStatus(id,'loading',`Loading ${originalConfig[id].name}…`);armReadinessTimeout(id);frameHeight(id);return false;}
  setOriginalStatus(id,'ready');frameHeight(id);
  const pending=pendingOriginalViews[id];if(pending)activateOriginalView(id,pending);
  return true;
}
function connectOriginal(id){
  const frame=frameFor(id);if(!frame)return;
  let doc;try{doc=frame.contentDocument;}catch{setOriginalStatus(id,'failed','The embedded app could not be inspected from this page.');return;}
  if(!doc?.body||!doc.querySelector('[data-sports-buddy-theme]')){
    if(frameIsInitialAboutBlank(id,doc)){setOriginalStatus(id,'loading',`Loading ${originalConfig[id].name}…`);return;}
    setOriginalStatus(id,'failed','The embedded page loaded without the Sports Buddy theme marker.');return;
  }
  window.SportTheme?.apply(id,doc);
  if(connectedOriginals.get(frame)!==doc){
    connectedOriginals.set(frame,doc);
    const sync=()=>{
      if(id==='basketball')window.SportTheme?.styleBracket(doc);
      if(originalViews[id]==='recommendations'||originalViews[id]==='betting'||(id==='nfl'&&nflDeskViews.includes(originalViews.nfl)&&document.getElementById('nfl-desk')?.hidden===false))return;
      const c=originalConfig[id];
      for(const [view,selector] of Object.entries(c.map)){
        const button=doc.querySelector(selector);
        if(button?.classList.contains('active')||button?.getAttribute('aria-current')==='page'){
          if(originalViews[id]!==view&&active===id){originalViews[id]=view;if(id==='nfl')window.NFLRecommendations?.syncChild(view);else updateSportHash(id,view,'restore');renderOriginal(id);}
          break;
        }
      }
      frameHeight(id);tryReady(id);
    };
    const observer=new MutationObserver(sync);observer.observe(doc.body,{subtree:true,attributes:true,attributeFilter:['class','aria-current'],childList:true});
    originalBridges.set(frame,{doc,observer,sync});
    if(id==='basketball'){
      const notice=doc.querySelector('.bb-season-notice');
      if(notice)notice.innerHTML=`<div><span class="bb-season-kicker">2026–27 data collection</span><p><strong>Not active in this app.</strong> November 2, 2026 was the planned start; no automatic collector is configured.</p></div>
  <div class="bb-season-current">Current predictions use the 2026 tournament data.<p>New tournament forecasts: <strong>estimated <time datetime="2027-03-15">March 15, 2027</time></strong>, after the bracket is announced on March 14. This is a provisional target, subject to importing and verifying the new season data.</p><a href="https://www.ncaa.com/news/basketball-men/article/2026-08-12/2027-selection-sunday-date-schedule-tv-times-march-madness" target="_blank" rel="noopener noreferrer">NCAA Selection Sunday schedule ↗</a></div>`;
      const heading=doc.querySelector('.sim-head h2');if(heading)heading.textContent='Tournament simulation';
      const builderHeading=doc.querySelector('#panel-builder h2');if(builderHeading)builderHeading.textContent='Build your bracket';
      const desc=doc.querySelector('.sim-head p');if(desc)desc.textContent='Generate a bracket, compare matchups, or make your own picks.';
    }
  }
  tryReady(id);
}
function ensureOriginalBridge(id){
  const frame=frameFor(id);if(!frame||frame.dataset.bridgeReady)return;
  if(!document.getElementById('original-bridge-styles')){
    const style=document.createElement('style');style.id='original-bridge-styles';style.textContent='.original-frame-status{display:flex;align-items:center;gap:10px;min-height:72px;margin:0 0 12px;padding:18px 20px;border:1px solid var(--line);border-left:2px solid var(--gold);border-radius:5px;background:#20251f;color:var(--muted);font-size:12px;line-height:1.6}.original-frame-status strong{color:var(--text)}.original-frame-status button{margin-left:auto;padding:9px 12px;border:1px solid var(--line);border-radius:4px;background:transparent;color:var(--text);font:700 11px inherit}.original-frame-status.is-error{border-left-color:#ef9a8c}.original-loading-mark{width:13px;height:13px;border:2px solid var(--line);border-top-color:var(--gold);border-radius:50%;animation:original-spin .8s linear infinite}@keyframes original-spin{to{transform:rotate(360deg)}}@media(prefers-reduced-motion:reduce){.original-loading-mark{animation:none}}';document.head.append(style);
  }
  frame.dataset.bridgeReady='true';setOriginalStatus(id,'loading',`Loading ${originalConfig[id].name}…`);
  frame.addEventListener('load',()=>{
    const doc=frame.contentDocument;
    if(frameIsInitialAboutBlank(id,doc)){setOriginalStatus(id,'loading',`Loading ${originalConfig[id].name}…`);return;}
    if(!doc?.querySelector('[data-sports-buddy-theme]')){setOriginalStatus(id,'failed','The embedded page loaded without the Sports Buddy theme marker.');return;}
    setOriginalStatus(id,'loading',`Loading ${originalConfig[id].name}…`);connectOriginal(id);
  });
  frame.addEventListener('error',()=>setOriginalStatus(id,'failed','The local embedded page could not be loaded.'));
  connectOriginal(id);
}
function renderOriginal(id){
  const c=originalConfig[id];if(!c)return;
  const nflDesk=id==='nfl'&&nflDeskViews.includes(originalViews.nfl),focused=document.activeElement?.closest?.('[data-original-view]'),focusKey=focused?.dataset.originalView;
  const shellView=originalViews[id]==='betting'||(id==='nfl'&&(nflDesk||originalViews.nfl==='recommendations'));
  if(!shellView)ensureOriginalBridge(id);
  const heading=document.getElementById('original-heading');if(!heading)return;
  const nav=document.getElementById('original-nav');
  heading.hidden=id==='nfl';if(nav)nav.hidden=id==='nfl';
  if(id==='basketball'){
    heading.innerHTML=`<div class="league-top"><div class="league-title"><span>${c.icon}</span><div><p class="eyebrow">YOUR ${c.sport.toUpperCase()} PLAYBOOK</p><h1>${c.name}</h1></div></div><span class="local-pill">BASKETBALL BRACKETS</span></div><div class="source-bar"><span class="tag">BUNDLED SNAPSHOT</span><span>${originalViews[id]==='betting'?'Public market research · separate from simulation forecasts':c.context}</span>${originalViews[id]==='betting'?'':`<span>· Exported ${c.exported}</span>`}</div>`;
    if(nav)nav.innerHTML=[...views,['styles','Style Matchups']].map(([key,label])=>`<button type="button" data-original-view="${key}" class="${originalViews[id]===key?'active':''}" ${originalViews[id]===key?'aria-current="page"':''}>${label}</button>`).join('');
  }
  if(focusKey)nav?.querySelector(`[data-original-view="${focusKey}"]`)?.focus({preventScroll:true});
  if(id==='nfl'){
    const frame=frameFor('nfl'),panel=document.getElementById('nfl-desk');if(frame)frame.hidden=shellView||active!=='nfl';
    if(panel){panel.hidden=!nflDesk;if(nflDesk){if(!window.__NFL_DESK_INSTANCE)window.__NFL_DESK_INSTANCE=window.NFLDesk?.mount(panel,{showNavigation:false});window.__NFL_DESK_INSTANCE?.setView?.(originalViews.nfl==='my-picks'?'saved':['today','next'].includes(originalViews.nfl)?'week':originalViews.nfl);if(['today','next'].includes(originalViews.nfl))window.__NFL_DESK_INSTANCE?.setFilter?.(originalViews.nfl);window.__NFL_DESK_INSTANCE?.open();}}
  }else{
    const panel=document.getElementById('nfl-desk');if(panel)panel.hidden=true;
    const frame=frameFor('basketball');if(frame)frame.hidden=active!=='basketball'||originalViews.basketball==='betting';
  }
  if(!shellView)setOriginalStatus(id,originalStatus[id],originalStatus[id]==='failed'?'The local embedded page could not be loaded.':`Loading ${c.name}…`);syncOriginalVisibility();
}
function requestOriginalView(id,view,explicit=false,routed=false){
  if(id==='nfl' && !routed && window.NFLRecommendations)return window.NFLRecommendations.navigate(view);
  if(id==='nfl')view=({'this-week':'week','top-picks':'picks'})[view]??view;
  if(id==='nfl'&&nflDeskViews.includes(view)){const betting=document.getElementById('betting-panel');if(betting)betting.hidden=true;originalViews.nfl=view;pendingOriginalViews.nfl=null;renderOriginal(id);if(['today','next'].includes(view))window.__NFL_DESK_INSTANCE?.setFilter?.(view,explicit);return true;}
  if(!originalConfig[id]?.map?.[view])return false;
  const frame=frameFor(id);
  if(frame&&!frame.dataset.loaded){frame.src=frameSource(id);frame.dataset.loaded='true';}
  if(id==='nfl'){const panel=document.getElementById('nfl-desk');if(panel)panel.hidden=true;}
  if(frame)frame.hidden=active!==id;
  originalViews[id]=view;pendingOriginalViews[id]=view;renderOriginal(id);
  if(activateOriginalView(id,view)){pendingOriginalViews[id]=null;return true;}
  return false;
}

document.addEventListener('click',e=>{
  const retry=e.target.closest('[data-original-retry]');
  if(retry){const id=retry.dataset.originalRetry,frame=frameFor(id);if(frame){clearReadinessTimeout(id);frame.dataset.bridgeReady='';frame.removeAttribute('src');setOriginalStatus(id,'loading',`Loading ${originalConfig[id].name}…`);frame.src=frameSource(id);frame.dataset.bridgeReady='true';}return;}
  const b=e.target.closest('[data-original-view]');if(!b||!originalConfig[active])return;
  const id=active,view=b.dataset.originalView;
  if(id==='nfl'&&window.NFLRecommendations){e.preventDefault();window.NFLRecommendations.navigate(view);return;}
  if(id==='basketball'){navigate(id+'?view='+view);return;}
  if(view==='betting'){showBetting(id);return;}
  if(id==='nfl'&&nflDeskViews.includes(view)){requestOriginalView(id,view,true);return;}
  document.getElementById('betting-panel').hidden=true;
  requestOriginalView(id,view);
});

window.addEventListener('resize',()=>{for(const id of Object.keys(originalConfig))frameHeight(id);});
window.addEventListener('hashchange',()=>navigate(location.hash.slice(1),'restore'));
window.SportsBuddyOriginals={frameSource,activateOriginalView,connectOriginal,frameHeight,findControl,requestOriginalView,syncOriginalVisibility,getState:id=>({status:originalStatus[id],view:originalViews[id],pending:pendingOriginalViews[id]})};
const openInitialSport=()=>navigate(location.hash.slice(1)||'nfl','restore');
if(window.SPORTS_BUDDY_HOST?.mode==='hosted'&&document.readyState==='loading'){
  document.addEventListener('DOMContentLoaded',openInitialSport,{once:true});
}else openInitialSport();

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {createShell} from './helpers.mjs';

const base=new URL('../',import.meta.url);
const read=path=>readFile(new URL(path,base),'utf8');
const real=JSON.parse(await read('apps/nfl/data/winner-data.json'));
const archive=JSON.parse(await read('apps/nfl/data/winner-history.json'));
const deskSource=await read('src/nfl-desk.js');
const clockStart=Date.parse('2026-11-17T12:00:00Z');
const history={...archive,forecasts:archive.forecasts.filter(r=>Date.parse(r.knownAt)<=clockStart)};
const flush=()=>new Promise(resolve=>setTimeout(resolve,0));
function fixture(){
 const data=structuredClone(real);
 data.meta={...data.meta,generatedAt:'2026-11-17T10:00:00Z',sourceFetchedAt:'2026-11-17T09:55:00Z',dataThrough:'2026-11-16'};
 // The synthetic November forecast cannot include December monitoring results.
 Object.assign(data.evaluation.prospectiveMonitor,{state:'insufficient',completed:0,decisive:0,ties:0,brier:null,logLoss:null,periodStart:null,dataThrough:null});
 data.games=[{id:'fixture',home:'GB',away:'CAR',kickoff:'2026-11-19T20:00:00Z',state:'pre',homeWin:.594,awayWin:.396,tie:.01,homeScore:null,awayScore:null,projectedHomeScore:26,projectedAwayScore:21,inputs:{homeGames:8,awayGames:8,homeOffense:28,awayOffense:21}}];
 return data;
}
function quotes(){return ['Green Bay Packers','Carolina Panthers'].map((selection,i)=>({id:`offer-${i}`,sport:'nfl',eventId:'event-1',book:'Fixture Book',bookKey:'draftkings',market:'h2h',marketOutcomeCount:2,tieSettlement:'push',home:'Green Bay Packers',away:'Carolina Panthers',selection,odds:i? -110:110,start:'2026-11-19T20:00:00Z',updated:'2026-11-17T11:59:00Z',retrievedAt:'2026-11-17T12:00:00Z',state:'pre',bundled:false,timestampKind:'provider',source:'The Odds API'}));}
async function desk(){
 const dom=new JSDOM('<div id="desk"></div>',{url:'https://sports-buddy.test/',runScripts:'outside-only',pretendToBeVisual:true}),{window}=dom;
 let clock=clockStart,oddsRequests=0;const timers=new Map();window.setInterval=callback=>{const id=timers.size+1;timers.set(id,callback);return id;};window.clearInterval=id=>timers.delete(id);
 class TestDate extends Date {constructor(...args){super(...(args.length?args:[clock]));}static now(){return clock;}}
 window.Date=TestDate;window.SPORTS_BUDDY_DATA={teamCatalog:[]};
 window.SPORTS_BUDDY_HOST={mode:'hosted',ready:true,signedIn:true,async requestOdds(){oddsRequests++;throw Error('No paid network calls expected.');}};
 try{window.eval(await read('src/nfl-picks.js'));}catch(error){if(error.code!=='ENOENT')throw error;}
 window.eval(deskSource);const data=fixture(),panel=window.document.querySelector('#desk');
 const instance=window.NFLDesk.mount(panel,{timeZone:'UTC',fetch:async path=>({ok:true,json:async()=>structuredClone(path.includes('winner-history')?history:data)})});
 instance.open();await flush();
 return {window,dom,data,panel,instance,get oddsRequests(){return oddsRequests;},advance(ms){clock+=ms;},tick(){for(const callback of timers.values())callback();},get clockTasks(){return timers.size;},close(){instance.dispose?.();window.close();}};
}

// Removing a destination or routing it to the old simulator breaks these user-visible contracts.
test('four desk destinations show shortlist, immutable saves and performance without loading odds',async()=>{
 const h=await desk();try{
  assert.deepEqual([...h.panel.querySelectorAll('[data-nfl-view]')].map(b=>b.textContent),['This Week','Top Picks','My Picks','Performance']);
  h.window.localStorage.setItem('nfl-buddy-local:saves:v1','keep exact bytes');
  h.panel.querySelector('[data-nfl-view="picks"]').click();
  assert.match(h.panel.textContent,/No qualifying picks/);assert.match(h.panel.textContent,/Agent explanation unavailable/);
  h.panel.querySelector('[data-nfl-view="saved"]').click();assert.match(h.panel.textContent,/Build|saved/i);
  assert.equal(h.window.localStorage.getItem('nfl-buddy-local:saves:v1'),'keep exact bytes');
  h.panel.querySelector('[data-nfl-view="performance"]').click();assert.match(h.panel.textContent,/Brier|calibration/);
  assert.equal(h.oddsRequests,0);
 }finally{h.close();}
});

test('weekly filter includes every upcoming game through Sunday while Today and Next keep their meaning',async()=>{
 const h=await desk();try{
  h.instance.state.data.games.push({...h.data.games[0],id:'sunday',kickoff:'2026-11-22T20:00:00Z'},{...h.data.games[0],id:'later',kickoff:'2026-11-25T20:00:00Z'});
  h.instance.setView('week');h.instance.setFilter('week',true);
  assert.equal(h.panel.querySelectorAll('.nfl-game-card').length,2);
  h.panel.querySelector('[data-nfl-filter="today"]').click();assert.equal(h.panel.querySelectorAll('.nfl-game-card').length,0);
  h.panel.querySelector('[data-nfl-filter="next"]').click();assert.equal(h.panel.querySelectorAll('.nfl-game-card').length,1);
 }finally{h.close();}
});

test('ranked fixture prices expose hand-calculated value and reject stale click actions without changing storage',async()=>{
 const h=await desk();try{
  h.instance.state.quotes=quotes();h.instance.setView('picks');
  assert.equal(h.panel.querySelectorAll('[data-nfl-pick]').length,1);
  assert.match(h.panel.textContent,/60\.0%/);assert.match(h.panel.textContent,/47\.6[12]%/);assert.match(h.panel.textContent,/26\.0%/);
  assert.match(h.panel.textContent,/Provider updated/);assert.match(h.panel.textContent,/Forecast generated/);assert.match(h.panel.textContent,/Injury, lineup, and weather effects are not included/);
  const stale=h.panel.querySelector('[data-nfl-track-pick]');h.advance(16*60*1000);stale.click();
  assert.equal(h.window.localStorage.getItem(h.window.NFLDesk.TRACKING_KEY),null);
  assert.match(h.panel.textContent,/expired|no longer qualifies/i);assert.equal(h.panel.querySelectorAll('[data-nfl-pick]').length,0);
 }finally{h.close();}
});

test('recommendation snapshots freeze selected side, paired quote and rule provenance in the existing tracking key',async()=>{
 const h=await desk();try{
  h.instance.state.quotes=quotes();h.instance.setView('picks');h.panel.querySelector('[data-nfl-track-pick]').click();
  const bytes=h.window.localStorage.getItem(h.window.NFLDesk.TRACKING_KEY),rows=JSON.parse(bytes);
  assert.equal(rows.length,1);assert.equal(rows[0].price.selection,'Green Bay Packers');assert.equal(rows[0].price.odds,110);
  assert.equal(rows[0].recommendation.side,'home');assert.ok(rows[0].recommendation.rulesVersion);assert.equal(rows[0].recommendation.quote.tieSettlement,'push');
  assert.equal(rows[0].recommendation.explanation.status,'unavailable');
  h.instance.state.quotes[0].odds=1000;h.instance.state.data.games[0].homeWin=.1;h.instance.render();
  assert.equal(h.window.localStorage.getItem(h.window.NFLDesk.TRACKING_KEY),bytes);
  h.instance.setView('saved');assert.match(h.panel.textContent,/pending/i);
 }finally{h.close();}
});

test('unknown tie rules cannot create live recommendations and visibility return expires an open shortlist',async()=>{
 const h=await desk();try{
  h.instance.state.quotes=quotes().map(({tieSettlement,...q})=>q);h.instance.setView('picks');
  assert.equal(h.panel.querySelectorAll('[data-nfl-pick]').length,0);assert.match(h.panel.textContent,/tie.*push|settlement/i);
  h.instance.state.quotes=quotes();h.instance.render();assert.equal(h.panel.querySelectorAll('[data-nfl-pick]').length,1);
  h.advance(16*60*1000);h.window.document.dispatchEvent(new h.window.Event('visibilitychange'));
  assert.equal(h.panel.querySelectorAll('[data-nfl-pick]').length,0);assert.equal(h.oddsRequests,0);
 }finally{h.close();}
});

test('embedded standalone inherits protected host odds only after explicit loading and keeps unknown settlement excluded',async()=>{
 const h=await desk();try{
  delete h.window.SPORTS_BUDDY_HOST;let requests=0;const host={mode:'hosted',ready:true,signedIn:false,async requestOdds(){requests++;return {fetchedAt:'2026-11-17T12:00:00Z',data:[{id:'provider-event',home_team:'Green Bay Packers',away_team:'Carolina Panthers',commence_time:'2026-11-19T20:00:00Z',bookmakers:[{key:'draftkings',title:'DraftKings',markets:[{key:'h2h',last_update:'2026-11-17T11:59:00Z',outcomes:[{name:'Green Bay Packers',price:110},{name:'Carolina Panthers',price:-110}]}]}]}]};}};
  Object.defineProperty(h.window,'parent',{configurable:true,value:{SPORTS_BUDDY_HOST:host}});h.window.eval(await read('src/market-core.js'));h.instance.setView('picks');
  assert.equal(h.panel.querySelector('[data-nfl-load-odds]').disabled,true);assert.equal(requests,0);
  host.signedIn=true;h.instance.render();await h.instance.loadOdds();assert.equal(requests,1);assert.match(h.panel.textContent,/Prices retrieved/);assert.equal(h.instance.state.quotes[0].timestampKind,'provider');assert.equal(h.instance.state.quotes[0].tieSettlement,undefined);assert.equal(h.panel.querySelectorAll('[data-nfl-pick]').length,0);
 }finally{h.close();}
});

test('keyboard tab navigation preserves focus after rerender and disposal removes clock work',async()=>{
 const h=await desk();try{
  const button=h.panel.querySelector('[data-nfl-view="week"]');button.focus();button.dispatchEvent(new h.window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
  assert.equal(h.window.document.activeElement.dataset.nflView,'picks');assert.equal(h.instance.state.view,'picks');
  h.instance.dispose();const before=h.panel.innerHTML;h.advance(3600000);h.window.document.dispatchEvent(new h.window.Event('visibilitychange'));assert.equal(h.panel.innerHTML,before);
 }finally{h.close();}
});

test('clock rechecks expiry while keeping expanded evidence and focused search intact',async()=>{
 const h=await desk();try{
  h.instance.state.quotes=quotes();h.instance.setView('picks');const details=h.panel.querySelector('.nfl-why');details.open=true;h.tick();assert.equal(h.panel.querySelector('.nfl-why').open,true);
  h.instance.setView('week');const search=h.panel.querySelector('[data-nfl-search]');search.value='Green';search.dispatchEvent(new h.window.Event('input',{bubbles:true}));const input=h.panel.querySelector('[data-nfl-search]');input.focus();input.setSelectionRange(2,4);h.tick();assert.equal(h.window.document.activeElement.dataset.nflSearch,'');assert.equal(h.window.document.activeElement.selectionStart,2);assert.equal(h.window.document.activeElement.selectionEnd,4);
  h.instance.setView('picks');h.advance(16*60000);h.tick();assert.equal(h.panel.querySelectorAll('[data-nfl-pick]').length,0);h.instance.dispose();assert.equal(h.clockTasks,0);
 }finally{h.close();}
});

test('tracked recommendations retain push outcome and expired quote status separately from pending forecasts',async()=>{
 const h=await desk();try{
  h.instance.state.quotes=quotes();h.instance.setView('picks');h.panel.querySelector('[data-nfl-track-pick]').click();h.advance(3*86400000);h.instance.state.data.games[0]={...h.instance.state.data.games[0],state:'post',homeScore:20,awayScore:20};
  h.instance.setView('saved');assert.match(h.panel.textContent,/Tie · push/);assert.match(h.panel.textContent,/Quote expired/);assert.doesNotMatch(h.panel.textContent,/Pending result/);
 }finally{h.close();}
});

test('clock preserves every action and link focus and moves focus safely when a pick expires',async()=>{
 const h=await desk();try{
  h.instance.setView('saved');h.panel.querySelector('[data-nfl-tool="builder"]').focus();h.tick();assert.equal(h.window.document.activeElement.dataset.nflTool,'builder');
  h.instance.setView('week');const details=h.panel.querySelector('.nfl-why');details.open=true;h.panel.querySelector('[data-nfl-tool="ratings"]').focus();h.tick();assert.equal(h.window.document.activeElement.dataset.nflTool,'ratings');
  h.panel.querySelector('[data-nfl-track]').focus();h.tick();assert.equal(h.window.document.activeElement.dataset.nflTrack,'fixture');
  h.panel.querySelector('a[data-original-view="betting"]').focus();h.tick();assert.equal(h.window.document.activeElement.dataset.originalView,'betting');
  h.instance.state.quotes=quotes();h.instance.setView('picks');h.panel.querySelector('[data-nfl-book-pick]').focus();h.tick();assert.equal(h.window.document.activeElement.dataset.nflBookPick,'fixture:home');
  h.advance(16*60000);h.tick();assert.equal(h.window.document.activeElement.tagName,'H2');assert.equal(h.window.document.activeElement.textContent,'Top Picks');
 }finally{h.close();}
});

test('validated cited explanation is escaped, expires, and snapshots exact source provenance',async()=>{
 const h=await desk();try{
  const explanation={gameId:'fixture',generatedAt:'2026-11-17T11:00:00Z',expiresAt:'2026-11-17T12:05:00Z',evidence:[{id:'source-1',url:'https://example.test/report',title:'Report & context',publishedAt:'2026-11-17T10:00:00Z',eventDate:'2026-11-16'}],supportingFactors:[{text:'Scoring & form favor the home team.',citations:['source-1']}],counterarguments:[{text:'Only eight games of inputs.',citations:['source-1']}],missingInputs:['Weather not included']};
  h.instance.state.options.explanations={fixture:explanation};h.instance.state.options.allowedSources=['https://example.test/report'];h.instance.state.quotes=quotes();h.instance.setView('picks');
  assert.match(h.panel.textContent,/Scoring & form favor/);assert.match(h.panel.textContent,/Only eight games/);assert.ok(h.panel.innerHTML.includes('Report &amp; context'));
  h.panel.querySelector('[data-nfl-track-pick]').click();const rows=JSON.parse(h.window.localStorage.getItem(h.window.NFLDesk.TRACKING_KEY));assert.equal(rows[0].recommendation.explanation.status,'available');assert.equal(rows[0].recommendation.explanation.evidence[0].url,'https://example.test/report');
  explanation.evidence[0].title='<img src=x onerror=alert(1)>';h.instance.render();assert.equal(h.panel.querySelector('img'),null);assert.match(h.panel.textContent,/Agent explanation unavailable/);
  explanation.evidence[0].title='Report';h.advance(6*60000);h.instance.render();assert.match(h.panel.textContent,/Agent explanation unavailable/);
 }finally{h.close();}
});

test('bookmaker navigation rechecks time and permits only trusted validated destinations',async()=>{
 const h=await desk();try{
  const opens=[];h.window.open=(...args)=>opens.push(args);h.window.eval(await read('src/market-core.js'));
  h.instance.state.quotes=quotes().map(q=>({...q,destination:{url:'https://evil.example.test/phish',kind:'event'},url:'https://evil.example.test/phish'}));h.instance.setView('picks');h.panel.querySelector('[data-nfl-book-pick]').click();assert.equal(opens.length,0);assert.match(h.panel.textContent,/verified bookmaker link.*unavailable/i);
  h.instance.state.quotes=quotes().map(q=>({...q,destination:{url:'https://sportsbook.draftkings.com/leagues/football/nfl',kind:'event'}}));h.instance.render();h.panel.querySelector('[data-nfl-book-pick]').click();assert.equal(opens.length,1);
  const stale=h.panel.querySelector('[data-nfl-book-pick]');h.advance(16*60000);stale.click();assert.equal(opens.length,1);assert.match(h.panel.textContent,/expired|no longer qualifies/i);
 }finally{h.close();}
});

async function host(){
 const {window,api}=await createShell({includeOriginals:true});
 return {window,api,close(){window.close();}};
}
test('host exposes direct NFL navigation, advanced tools, legacy aliases and basketball navigation',async()=>{
 const h=await host();try{
  const nav=h.window.document.querySelector('#original-nav'),sidebar=h.window.document.querySelector('#nfl-sidebar');
  assert.deepEqual([...sidebar.querySelectorAll(':scope > .nfl-nav-links [data-nfl-route]')].map(x=>x.textContent),['Recommendations','Games','Market Board','My Picks','Performance','News']);
  assert.ok(sidebar.querySelector('details [data-nfl-route="sim"]'));
  const frame=h.window.document.querySelector('#nfl-frame');frame.dataset.loaded='true';frame.contentWindow.scrollTo=()=>{};const child=frame.contentDocument;child.body.innerHTML='<button data-tab="sim">Simulation</button>';
  let opened=false;child.querySelector('button').onclick=()=>{opened=true;};assert.equal(h.window.SportsBuddyOriginals.requestOriginalView('nfl','sim'),true);assert.equal(opened,true);
  h.api.navigate('basketball');assert.deepEqual([...nav.querySelectorAll('[data-original-view]')].map(x=>x.textContent),['Simulation','Build My Picks','Matchup Engine','Team Ratings','Upset Alerts','Saved Picks','Betting Desk','Style Matchups']);
 }finally{h.close();}
});

async function standalone({embedded=false}={}){
 const html=await read('apps/nfl/index.html'),dom=new JSDOM(embedded?'<iframe></iframe>':html,{url:'https://sports-buddy.test/apps/nfl/index.html',runScripts:'outside-only'}),window=embedded?dom.window.document.querySelector('iframe').contentWindow:dom.window;
 if(embedded){window.document.open();window.document.write(html);window.document.close();}
 const old={window:globalThis.window,document:globalThis.document,fetch:globalThis.fetch};
 globalThis.window=window;globalThis.document=window.document;
 const fetchLocal=async path=>({ok:true,json:async()=>JSON.parse(await read(`apps/nfl/${String(path).replace(/^\.\//,'')}`))});globalThis.fetch=window.fetch=fetchLocal;
 try{
  for(const path of ['apps/nfl/styles.css','src/nfl-desk.css','apps/nfl/theme.css']){const style=window.document.createElement('style');style.textContent=await read(path);window.document.head.append(style);}
  window.eval(await read('src/nfl-picks.js'));window.eval(deskSource);await import(new URL(`../apps/nfl/src/app.js?guided=${Math.random()}`,import.meta.url));
  for(let i=0;i<100&&!window.document.querySelector('[data-nfl-primary]');i++)await flush();
  for(let i=0;i<100&&window.__NFL_STANDALONE_DESK?.state.loading;i++)await flush();
  return {window,close(){window.__NFL_STANDALONE_DESK?.dispose?.();dom.window.close();Object.assign(globalThis,old);}};
 }catch(error){dom.window.close();Object.assign(globalThis,old);throw error;}
}

test('standalone NFL exposes the same four destinations and can open preserved builder and simulator controls',async()=>{
 const h=await standalone(),{window}=h;try{
  assert.deepEqual([...window.document.querySelectorAll('[data-nfl-primary]')].map(x=>x.textContent),['This Week','Top Picks','My Picks','Performance']);
  window.document.querySelector('[data-nfl-primary="picks"]').click();assert.match(window.document.body.textContent,/No qualifying picks/);
  window.document.querySelector('[data-nfl-primary="saved"]').click();assert.match(window.document.body.textContent,/My Saved Picks|Make a week worth saving/);
  window.document.querySelector('[data-tab="builder"]').click();assert.match(window.document.body.textContent,/Choose an outcome/);
  window.document.querySelector('[data-tab="sim"]').click();assert.ok(window.document.querySelector('[data-action="simulate"]'));
 }finally{h.close();}
});

test('direct standalone primary navigation is visibly rendered while embedding suppresses its duplicate row',async()=>{
 const direct=await standalone();try{const nav=direct.window.document.querySelector('nav.nfl-primary');assert.notEqual(direct.window.getComputedStyle(nav).display,'none');assert.equal(direct.window.document.querySelectorAll('[data-nfl-view]').length,0);}finally{direct.close();}
 const embedded=await standalone({embedded:true});try{assert.equal(embedded.window.getComputedStyle(embedded.window.document.querySelector('nav.nfl-primary')).display,'none');}finally{embedded.close();}
});

test('guided destinations hide unrelated legacy controls and historical banners but advanced tools retain them',async()=>{
 const h=await standalone(),{window}=h;try{
  for(const view of ['week','picks','saved','performance']){window.document.querySelector(`[data-nfl-primary="${view}"]`).click();assert.equal(window.document.querySelector('#model'),null);assert.equal(window.document.querySelector('#season'),null);assert.equal(window.document.querySelector('#week'),null);assert.equal(window.document.querySelector('.hero-summary'),null);assert.doesNotMatch(window.document.querySelector('main').textContent,/Historical comparison ·|games have final results in this snapshot/);}
  window.document.querySelector('[data-tab="sim"]').click();assert.ok(window.document.querySelector('#model'));const season=window.document.querySelector('#season');season.value='2024';season.dispatchEvent(new window.Event('change',{bubbles:true}));assert.match(window.document.querySelector('main').textContent,/Historical comparison · 2024/);
  window.document.querySelector('[data-nfl-primary="week"]').click();assert.equal(window.document.querySelector('#model'),null);assert.doesNotMatch(window.document.querySelector('main').textContent,/Historical comparison · 2024/);
 }finally{h.close();}
});

// jsdom has no layout viewport; apply the stylesheet's matching narrow media rules before computed-style assertions.
async function narrowStyles(window,width,file="src/nfl-desk.css"){const style=window.document.createElement('style');style.textContent=await read(file);window.document.head.append(style);const matched=[...style.sheet.cssRules].filter(rule=>rule.conditionText&&/max-width:\s*(\d+)px/.test(rule.conditionText)&&width<=Number(rule.conditionText.match(/max-width:\s*(\d+)px/)[1]));const active=window.document.createElement('style');active.textContent=matched.map(rule=>[...rule.cssRules].map(child=>child.cssText).join('\n')).join('\n');window.document.head.append(active);}

test('narrow NFL host opens a drawer while standalone keeps its two-column grid',async()=>{
 const h=await host();try{
   await narrowStyles(h.window,390,'src/recommender.css');const doc=h.window.document,nav=doc.querySelector('#nfl-sidebar'),toggle=doc.querySelector('#nfl-menu-toggle');
   assert.equal(h.window.getComputedStyle(nav).display,'none');toggle.click();assert.equal(toggle.getAttribute('aria-expanded'),'true');assert.notEqual(h.window.getComputedStyle(nav).display,'none');
   doc.dispatchEvent(new h.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(toggle.getAttribute('aria-expanded'),'false');assert.equal(doc.activeElement,toggle);
   h.api.navigate('basketball');assert.equal(nav.hidden,true);assert.equal(doc.querySelector('#original-nav').hidden,false);
 }finally{h.close();}
 const h2=await standalone();try{await narrowStyles(h2.window,390);const nav=h2.window.document.querySelector('nav.nfl-primary');assert.equal(h2.window.getComputedStyle(nav).display,'grid');assert.equal(h2.window.getComputedStyle(nav).gridTemplateColumns,'repeat(2,minmax(0,1fr))');}finally{h2.close();}
});

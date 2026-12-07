import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createShell} from './helpers.mjs';

const flush=()=>new Promise(resolve=>setTimeout(resolve,0));
const read=name=>readFile(new URL('../apps/nfl/data/'+name,import.meta.url),'utf8').then(JSON.parse);
const clock=Date.parse('2026-12-08T15:00:00Z');
async function setup(t,{url='https://example.test/sports/',offline=false,configure,news={insights:[]}}={}){
  const [data,history]=await Promise.all([read('winner-data.json'),read('winner-history.json')]);
  const game={...data.games.find(g=>g.homeScore===null),id:'fixture',season:2026,week:14,home:'GB',away:'CAR',kickoff:'2026-12-09T18:00:00Z',homeWin:.60,awayWin:.38,tie:.02};
  data.games=[game];let paid=0;const analyses=[];
  const h=await createShell({includeOriginals:true,url,setup(window){
    window.Date.now=()=>clock;
    window.fetch=async path=>{if(offline)throw Error('Fixture offline');return {ok:true,json:async()=>String(path).includes('winner-data')?data:String(path).includes('history')?history:news}};
    window.SPORTS_BUDDY_HOST={mode:"hosted",ready:true,signedIn:true,async requestOdds(){paid++;throw Error('Provider offline')},async requestNFLAnalysis(payload){analyses.push(payload);throw Error('Agent offline')}};
    configure?.(window);
  }});
  t.after(()=>h.window.close());await flush();return {...h,game,analyses,paid:()=>paid};
}
function quotes(window,game){
 const home='Green Bay Packers',away='Carolina Panthers',updated='2026-12-08T14:59:00Z';
 return window.OddsCore.fromOddsApi([{id:'evt',sport_key:'americanfootball_nfl',home_team:home,away_team:away,commence_time:game.kickoff,bookmakers:[{key:'draftkings',title:'DraftKings',last_update:updated,markets:[
 {key:'h2h',last_update:updated,outcomes:[{name:home,price:100},{name:away,price:-110}]},
 {key:'spreads',last_update:updated,outcomes:[{name:home,price:-105,point:-3},{name:away,price:-115,point:3}]}]}]}],{sport:'nfl',fetchedAt:new Date(clock).toISOString(),now:clock}).rows;
}
test('default, exact game filter, ranked selection, agent fallback and expiry on focus',async t=>{
 const {window,api,paid,game,analyses}=await setup(t),doc=window.document;
 assert.equal(api.active,'nfl');
 const board=doc.querySelector('#nfl-recommendations');assert.equal(board.hidden,false);
 assert.match(board.textContent,/No qualifying selections/i);assert.equal(paid(),0);
 api.getBetting('nfl').rows=quotes(window,game);
 const select=board.querySelector('select');assert.ok(select.labels[0].textContent.includes('Game'));
 select.value='fixture';select.dispatchEvent(new window.Event('change',{bubbles:true}));
 const trigger=board.querySelector('[data-rec-analyze]');assert.ok(trigger,board.textContent);trigger.click();
 const panel=doc.querySelector('#nfl-analysis');assert.match(panel.textContent,/Potential value/);
 assert.match(panel.textContent,/20,000/);assert.match(panel.textContent,/22\.0%/);await flush();assert.match(panel.textContent,/Agent unavailable/i);
 assert.equal(analyses.length,1);assert.equal(analyses[0].bookKey,'draftkings');assert.equal(analyses[0].expectedOdds,100);
 window.Date.now=()=>clock+16*60000;window.dispatchEvent(new window.Event('focus'));
 assert.match(panel.textContent,/Unable to assess/);assert.equal(board.querySelector('[data-rec-analyze]'),null);
 doc.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(panel.hidden,true);
});
test('Market Board analyzes the clicked spread and restores focus, navigation and history never load prices',async t=>{
 const {window,api,game,paid}=await setup(t),doc=window.document;
 api.getBetting('nfl').rows=quotes(window,game);
 doc.querySelector('[data-nfl-route="markets"]').click();
 assert.equal(window.location.hash,'#nfl?view=markets');
 const row=[...doc.querySelectorAll('#market-results tr')].find(x=>x.textContent.includes('Spread')&&x.textContent.includes('Green Bay Packers')&&x.querySelector('button'));
 const trigger=row.querySelector('[data-bet-action="analyze"]');trigger.click();
 const panel=doc.querySelector('#nfl-analysis');assert.match(panel.textContent,/Unable to assess/);assert.match(panel.textContent,/Green Bay Packers/);assert.match(panel.textContent,/-3/);assert.match(panel.textContent,/-105/);assert.match(panel.textContent,/moneylines only/);
 assert.equal(panel.querySelector('input'),null);doc.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(doc.activeElement,trigger);
 trigger.click();doc.querySelector('.sports-nav [data-sport="nhl"]').click();assert.equal(panel.hidden,true);
 await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{window.removeEventListener('hashchange',changed);reject(Error('History navigation did not complete'));},2000);
   function changed(){clearTimeout(timer);resolve();}
   window.addEventListener('hashchange',changed,{once:true});window.history.back();
 });
 assert.equal(api.active,'nfl');assert.equal(doc.querySelector('#betting-panel').hidden,false);assert.equal(paid(),0);
});
test('direct NFL route and explicit home work with unavailable forecast files',async t=>{
 const {window,api,paid}=await setup(t,{url:'https://example.test/sports/#nfl?view=recommendations',offline:true});
 assert.match(window.document.querySelector('#nfl-recommendations').textContent,/offline|could not load/i);
 window.document.querySelector('[data-sport="home"]').click();assert.equal(api.active,'home');assert.equal(paid(),0);
});

test('loading and failed refresh retain prices and the selected game without a duplicate paid request',async t=>{
 let resolveForecast,releaseOdds,paid=0;
 const {window,api,game}=await setup(t,{configure(win){
   const fetch=win.fetch;
   win.fetch=async path=>{
     if(String(path).includes('winner-data')&&!resolveForecast){
       await new Promise(resolve=>{resolveForecast=resolve;});
     }
     return fetch(path);
   };
   win.SPORTS_BUDDY_HOST.requestOdds=async()=>{paid++;await new Promise(resolve=>{releaseOdds=resolve;});throw Error('Fixture quota');};
 }});
 const doc=window.document,board=doc.querySelector('#nfl-recommendations');
 assert.match(board.textContent,/Loading published forecasts/);assert.equal(paid,0);
 resolveForecast();await flush();
 const rows=quotes(window,game);api.getBetting('nfl').rows=rows;
 const select=board.querySelector('select');select.value='fixture';select.dispatchEvent(new window.Event('change',{bubbles:true}));
 const load=doc.querySelector('#rec-load');load.click();load.click();assert.equal(paid,1);assert.equal(load.disabled,true);
 releaseOdds();await flush();assert.match(board.textContent,/Fixture quota.*Previous quotes were retained/);
 assert.equal(api.getBetting('nfl').rows,rows);assert.equal(select.value,'fixture');assert.ok(board.querySelector('[data-rec-analyze]'));
});
test('server can reject an exact locally eligible quote and an old reply cannot follow the user to another sport',async t=>{
 let reply;const {window,api,game}=await setup(t,{configure(win){win.SPORTS_BUDDY_HOST.requestNFLAnalysis=()=>new Promise(resolve=>{reply=resolve;});}});
 api.getBetting('nfl').rows=quotes(window,game);
 const doc=window.document,select=doc.querySelector('#rec-game');
 select.dispatchEvent(new window.Event('change',{bubbles:true}));doc.querySelector('[data-rec-analyze]').click();
 const row=window.NFLRecommendations.state.row;
 const rejected={analysis:{verdict:'unavailable',quote:row,reasons:['The displayed quote changed on the server.']},agent:{status:'unconfigured',text:'Verified service response.',evidenceIds:[]}};
 reply(rejected);await flush();assert.match(doc.querySelector('#nfl-analysis').textContent,/Unable to assess.*displayed quote changed/s);
 doc.querySelector('#rec-close').click();doc.querySelector('[data-rec-analyze]').click();doc.querySelector('[data-sport="nhl"]').click();
 reply(rejected);await flush();assert.equal(doc.querySelector('#nfl-analysis').hidden,true);assert.equal(window.NFLRecommendations.state.row,null);
});
function selectedAnalysis(window,api,meta){
 const ui=window.NFLRecommendations,now=window.Date.now();
 const rows=window.NFLSettlement.applyPolicies(api.getBetting('nfl').rows,now);
 return window.NFLRecommender.analyzeSelection({row:rows.find(q=>q.market==='h2h'),quotes:rows,games:ui.state.data.games,meta:meta??ui.state.data.meta,now,teamName:window.NFLSettlement.teamName});
}
function serverResponse(analysis){return {analysis,agent:{status:'available',text:'Original verified explanation.',evidenceIds:[]}};}
for(const alreadyReturned of [true,false])test('changed forecast invalidates '+(alreadyReturned?'cached':'pending')+' explanation and metrics',async t=>{
 let finish,calls=0;
 const {window,api,game}=await setup(t,{configure(win){win.SPORTS_BUDDY_HOST.requestNFLAnalysis=()=>{calls++;return new Promise(resolve=>{finish=resolve});};}});
 const ui=window.NFLRecommendations,doc=window.document,panel=doc.querySelector('#nfl-analysis');
 api.getBetting('nfl').rows=quotes(window,game);ui.refresh();
 const answer=serverResponse(structuredClone(selectedAnalysis(window,api)));
 doc.querySelector('[data-rec-analyze]').click();
 if(alreadyReturned){finish(answer);await flush();assert.match(panel.textContent,/Original verified explanation/);}
 Object.assign(ui.state.data.games[0],{homeWin:.45,awayWin:.53});ui.refresh();
 if(!alreadyReturned){finish(answer);await flush();}
 assert.match(panel.textContent,/No model edge/);assert.doesNotMatch(panel.textContent,/Original verified explanation|Potential value/);assert.equal(calls,1);
});
test('the server results cutoff expires on its own scheduled boundary while browser data stays fresh',async t=>{
 let clockNow=Date.parse('2026-12-09T00:00:00Z')-250,timers=new Map(),next=0,calls=0,answer;
 const {window,api,game}=await setup(t,{configure(win){
  win.Date.now=()=>clockNow;win.setTimeout=(fn,ms)=>{timers.set(++next,{fn,ms});return next;};win.clearTimeout=id=>timers.delete(id);
  win.SPORTS_BUDDY_HOST.requestNFLAnalysis=async()=>{calls++;return answer;};
 }});
 const ui=window.NFLRecommendations,doc=window.document;
 const rows=quotes(window,game).map(q=>({...q,updated:new Date(clockNow-1000).toISOString(),retrievedAt:new Date(clockNow).toISOString()}));
 api.getBetting('nfl').rows=rows;ui.refresh();
 answer=serverResponse(selectedAnalysis(window,api,{...ui.state.data.meta,dataThrough:'2026-12-01'}));
 doc.querySelector('[data-rec-analyze]').click();await flush();assert.match(doc.querySelector('#nfl-analysis').textContent,/Original verified explanation/);
 const due=[...timers.values()].find(x=>x.ms===251);assert.ok(due,'model expiry scheduled for the first invalid millisecond');
 clockNow+=251;due.fn();const panel=doc.querySelector('#nfl-analysis');assert.match(panel.textContent,/eight days old/);assert.doesNotMatch(panel.textContent,/Original verified explanation|Potential value/);
 assert.equal(calls,1);assert.ok(doc.querySelector('[data-rec-analyze]'),'newer local forecast still qualifies');
});
for(const [description,kind,bundled] of [['bundled ESPN','retrieved',true],['live retrieval','retrieved',false],['provider with retrieval','provider',false],['missing time','unknown',false]])test(description+' analysis identifies observed times and source',async t=>{
 const {window,api,game}=await setup(t),ui=window.NFLRecommendations,doc=window.document;
 const b=api.getBetting('nfl'),[base]=quotes(window,game);
 const updated=kind==='unknown'?null:base.updated,retrievedAt=kind==='provider'?base.retrievedAt:undefined;
 const row={...base,source:kind==='provider'?'The Odds API':'ESPN',bundled,timestampKind:kind,updated,retrievedAt};
 b.rows=[row];ui.analyze(row,doc.querySelector('#rec-game'));const p=doc.querySelector('#nfl-analysis');
 const date=s=>new Date(s).toLocaleString();
 assert.ok(p.textContent.includes('Book update '+(kind==='provider'?date(updated):'unavailable')));
 assert.ok(p.textContent.includes('Retrieved '+(kind==='unknown'?'unavailable':date(retrievedAt??updated))));
 assert.ok(p.textContent.includes(row.source));if(bundled)assert.match(p.textContent,/bundled snapshot/i);
});
test('both home and away Rams aliases match the search independently of the Chargers',async t=>{
 const {window,game}=await setup(t),ui=window.NFLRecommendations,doc=window.document;
 ui.state.data.games=[{...game,id:'rams-home',home:'LA'},{...game,id:'rams-away',away:'LA'},{...game,id:'chargers-home',home:'LAC'}];
 ui.refresh();const select=doc.querySelector('#rec-game');
 assert.match(select.querySelector('[value="rams-home"]').textContent,/at Los Angeles Rams/);
 assert.match(select.querySelector('[value="rams-away"]').textContent,/Los Angeles Rams at/);
 assert.match(select.querySelector('[value="chargers-home"]').textContent,/Los Angeles Chargers/);
 const search=doc.querySelector('#rec-search');search.value='Rams';search.dispatchEvent(new window.Event('input',{bubbles:true}));
 assert.match(doc.querySelector('#rec-body').textContent,/2 upcoming games/);
});
test('cold open retains a game across a pending request, failure and retry, then clears a nonexistent game',async t=>{
 let release,fail=true;const {window}=await setup(t,{url:'https://example.test/sports/#home',configure(win){
   const fetch=win.fetch;win.fetch=async path=>{if(String(path).includes('winner-data')&&fail){await new Promise(resolve=>{release=resolve;});throw Error('Fixture offline');}return fetch(path);};
 }});
 const ui=window.NFLRecommendations,doc=window.document;ui.open({gameId:'fixture'});assert.equal(ui.state.gameId,'fixture');release();await flush();
 assert.equal(ui.state.gameId,'fixture');fail=false;doc.querySelector('#rec-retry').click();await flush();assert.equal(doc.querySelector('#rec-game').value,'fixture');
 ui.open({gameId:'absent'});assert.equal(doc.querySelector('#rec-game').value,'');
});
test('removed ranked selection falls back to the game selector instead of the next ranked team',async t=>{
 const {window,api,game}=await setup(t),doc=window.document,ui=window.NFLRecommendations;
 api.getBetting('nfl').rows=quotes(window,game);ui.refresh();doc.querySelector('[data-rec-analyze]').focus();
 Object.assign(ui.state.data.games[0],{homeWin:.30,awayWin:.68});ui.refresh();
 assert.equal(doc.activeElement,doc.querySelector('#rec-game'));assert.match(doc.querySelector('[data-rec-analyze]').textContent,/Carolina Panthers/);
});
test('closing a market panel with a removed trigger restores a visible Market Board control',async t=>{
 const {window,api,game}=await setup(t),doc=window.document,ui=window.NFLRecommendations;
 api.getBetting('nfl').rows=quotes(window,game);ui.navigate('markets');const button=doc.querySelector('[data-bet-action="analyze"]');
 button.click();button.remove();doc.querySelector('#rec-close').click();
 assert.equal(doc.activeElement,doc.querySelector('#market-search'));assert.ok(!doc.activeElement.closest('[hidden]'));
});

test('a verified explanation keeps matching dated news and expires with the evidence without another request',async t=>{
 let answer,calls=0,now=clock;const timers=new Map();let next=0;
 const {window,api,game}=await setup(t,{configure(win){
  win.Date.now=()=>now;win.setTimeout=(fn,ms)=>{timers.set(++next,{fn,ms});return next;};win.clearTimeout=id=>timers.delete(id);
  win.SPORTS_BUDDY_HOST.requestNFLAnalysis=async()=>{calls++;return answer;};
 }});
 const ui=window.NFLRecommendations,doc=window.document;
 const insight={id:'gb-context',teamCodes:['GB'],title:'Dated Packers practice context',summary:'Fixture practice report.',whyItMatters:'Availability context.',confidence:'Reported',
   expiresAt:new Date(now+2000).toISOString(),sources:[{title:'Dated team report',url:'https://example.test/packers-practice',fact:'Fixture context.',publishedAt:'2026-12-07T10:00:00Z',eventDate:'2026-12-07'}]};
 ui.state.news=[insight];api.getBetting('nfl').rows=quotes(window,game);ui.refresh();
 const rows=window.NFLSettlement.applyPolicies(api.getBetting('nfl').rows,now);
 const analysis=window.NFLRecommender.analyzeSelection({row:rows[0],quotes:rows,games:[game],meta:ui.state.data.meta,news:[insight],now,teamName:window.NFLSettlement.teamName});
 assert.equal(analysis.evidence.news.length,1);assert.equal(analysis.evidence.news[0].teamCodes,undefined);
 answer=serverResponse(analysis);doc.querySelector('[data-rec-analyze]').click();await flush();
 const panel=doc.querySelector('#nfl-analysis');assert.match(panel.textContent,/Dated Packers practice context/);
 assert.equal(panel.querySelector('a[href="https://example.test/packers-practice"]')?.textContent.includes('Dated team report'),true);
 assert.match(panel.textContent,/Original verified explanation/);
 const due=[...timers.values()].find(x=>x.ms===2000);assert.ok(due);now+=2000;due.fn();
 assert.doesNotMatch(panel.textContent,/Original verified explanation|Dated Packers practice context/);
 assert.match(panel.textContent,/No current reviewed matchup news/);assert.equal(calls,1);
});

test('the browser loader rejects invalid digests and labels the original retrieval for an undated source',async t=>{
 const news={schemaVersion:1,scope:'context-only',season:2026,week:14,reviewedAt:'2026-12-08T14:55:00Z',insights:[
  {id:'practice-data',title:'Practice data',category:'practice',summary:'Practice context.',whyItMatters:'Availability is uncertain.',
   teamCodes:['GB'],confidence:'medium',status:'supported',scoreAdjustment:null,stats:[],expiresAt:'2026-12-09T18:00:00Z',
   sources:[{title:'Undated team data',url:'https://example.test/practice-data',fact:'A player practiced.',
     eventDate:'2026-12-08',publishedAt:null,retrievedAt:'2026-12-08T14:54:00Z'}]}
 ]};
 const {window,api,game}=await setup(t,{news}),ui=window.NFLRecommendations,doc=window.document;
 assert.equal(ui.state.news[0]?.week,game.week);
 api.getBetting('nfl').rows=quotes(window,game);ui.refresh();doc.querySelector('[data-rec-analyze]').click();
 const panel=doc.querySelector('#nfl-analysis');
 assert.match(panel.querySelector('a[href="https://example.test/practice-data"]')?.textContent??'',
   /Undated team data.*Published unavailable.*Retrieved 2026-12-08T14:54:00Z/);
 assert.match(panel.textContent,/Interpretation and counterevidence Availability is uncertain/);
 assert.match(panel.textContent,/Reviewed context only. The model probabilities are unchanged/);
 const invalid=structuredClone(news);invalid.scope='score-adjustments';
 const other=await setup(t,{news:invalid});
 assert.ok(other.window.NFLRecommendations.state.data);
 assert.equal(other.window.NFLRecommendations.state.news.length,0);
});

test('signed-out visitors are told that live prices are needed and can sign in from the empty list',async t=>{
 let opened=0;
 const {window}=await setup(t,{configure(window){window.SPORTS_BUDDY_HOST.signedIn=false;window.SPORTS_BUDDY_HOST.openAccount=()=>{opened++;};}});
 const board=window.document.querySelector('#nfl-recommendations');
 assert.match(board.textContent,/Live prices needed/);
 assert.match(board.textContent,/last 15 minutes/);
 assert.doesNotMatch(board.textContent,/No qualifying selections/);
 board.querySelector('#rec-signin').click();
 assert.equal(opened,1);
});
test('signed out, the agent is labeled as needing Google sign-in and is never called',async t=>{
 let opened=0;
 const {window,api,game,analyses}=await setup(t,{configure(window){window.SPORTS_BUDDY_HOST.signedIn=false;window.SPORTS_BUDDY_HOST.openAccount=()=>{opened++;};}}),doc=window.document;
 api.getBetting('nfl').rows=quotes(window,game);
 const board=doc.querySelector('#nfl-recommendations'),select=board.querySelector('select');
 select.value='fixture';select.dispatchEvent(new window.Event('change',{bubbles:true}));
 board.querySelector('[data-rec-analyze]').click();await flush();
 const panel=doc.querySelector('#nfl-analysis'),agent=panel.querySelector('.rec-agent');
 assert.match(panel.textContent,/Potential value/,'the local assessment still works signed out');
 assert.match(agent.textContent,/Google sign-in required/);
 assert.match(agent.textContent,/You must sign in with Google to use the agent/);
 const conversation=panel.querySelector('.advisor-conversation');
 assert.match(conversation.textContent,/Google sign-in required/);
 assert.equal(conversation.querySelector('.agent-signin').hidden,false);
 assert.equal(conversation.querySelector('textarea').disabled,true);
 assert.match(conversation.querySelector('.agent-signin').textContent,/You must sign in with Google to use the agent/);
 assert.equal(conversation.querySelector('[role="status"]').textContent,'','the message is not repeated below the form');
 agent.querySelector('[data-agent-signin]').click();
 conversation.querySelector('[data-agent-signin]').click();
 assert.equal(opened,2,'each sign-in button opens the account page once');
 assert.equal(analyses.length,0,'no agent request is sent while signed out');
});
test('signed in, the agent keeps its label but shows no sign-in prompt',async t=>{
 const {window,api,game}=await setup(t),doc=window.document;
 api.getBetting('nfl').rows=quotes(window,game);
 const board=doc.querySelector('#nfl-recommendations'),select=board.querySelector('select');
 select.value='fixture';select.dispatchEvent(new window.Event('change',{bubbles:true}));
 board.querySelector('[data-rec-analyze]').click();await flush();
 const panel=doc.querySelector('#nfl-analysis');
 assert.match(panel.querySelector('.rec-agent').textContent,/Google sign-in required/);
 assert.equal(panel.querySelector('.rec-agent [data-agent-signin]'),null);
 assert.equal(panel.querySelector('.advisor-conversation .agent-signin').hidden,true);
});

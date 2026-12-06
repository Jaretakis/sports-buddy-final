import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createShell} from './helpers.mjs';

const flush=()=>new Promise(resolve=>setTimeout(resolve,0));
const read=name=>readFile(new URL('../apps/nfl/data/'+name,import.meta.url),'utf8').then(JSON.parse);
const clock=Date.parse('2026-12-08T15:00:00Z');
async function setup(t,{url='https://example.test/sports/',offline=false,configure}={}){
  const [data,history]=await Promise.all([read('winner-data.json'),read('winner-history.json')]);
  const game={...data.games.find(g=>g.homeScore===null),id:'fixture',home:'GB',away:'CAR',kickoff:'2026-12-09T18:00:00Z',homeWin:.60,awayWin:.38,tie:.02};
  data.games=[game];let paid=0;const analyses=[];
  const h=await createShell({includeOriginals:true,url,setup(window){
    window.Date.now=()=>clock;
    window.fetch=async path=>{if(offline)throw Error('Fixture offline');return {ok:true,json:async()=>String(path).includes('winner-data')?data:String(path).includes('history')?history:{insights:[]}}};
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
 window.history.back();await new Promise(resolve=>setTimeout(resolve,20));assert.equal(api.active,'nfl');assert.equal(doc.querySelector('#betting-panel').hidden,false);assert.equal(paid(),0);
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
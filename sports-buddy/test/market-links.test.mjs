import test from 'node:test';
import assert from 'node:assert/strict';
import {createShell} from './helpers.mjs';

const at=()=>new Date().toISOString();
const selectionUrl='https://sportsbook.draftkings.com/addToBetslip?selectionId=123';
const marketUrl='https://sportsbook.draftkings.com/event/game?marketId=456';
const gameUrl='https://sportsbook.draftkings.com/event/game';
function feed(){return [{id:'game-one',home_team:'Home',away_team:'Away',commence_time:new Date(Date.now()+86400000).toISOString(),bookmakers:[{key:'draftkings',title:'DraftKings',link:gameUrl,last_update:at(),markets:[{key:'h2h',link:marketUrl,outcomes:[{name:'Home',price:-110,link:selectionUrl},{name:'Away',price:100}]}]}]}];}

test('provider links retain exact selection identity and fall back to market then game',async t=>{
 const {window}=await createShell();t.after(()=>window.close());const data=feed(),core=window.OddsCore;
 let row=core.fromOddsApi(data,{sport:'nfl',fetchedAt:at()}).rows[0];
 assert.ok(row.destination,'the provider selection link must survive normalization');assert.equal(row.destination.url,selectionUrl);assert.equal(row.destination.kind,'selection');
 delete data[0].bookmakers[0].markets[0].outcomes[0].link;
 row=core.fromOddsApi(data,{sport:'nfl',fetchedAt:at()}).rows[0];assert.equal(row.destination.kind,'market');assert.equal(row.destination.url,marketUrl);
 delete data[0].bookmakers[0].markets[0].link;
 row=core.fromOddsApi(data,{sport:'nfl',fetchedAt:at()}).rows[0];assert.equal(row.destination.kind,'event');assert.equal(row.destination.url,gameUrl);
 delete data[0].bookmakers[0].link;
 assert.equal(core.fromOddsApi(data,{sport:'nfl',fetchedAt:at()}).rows[0].destination,null);
});

test('unsafe or wrong-book links never become outbound destinations',async t=>{
 const {window}=await createShell();t.after(()=>window.close());
 for(const link of ['javascript:alert(1)','http://sportsbook.draftkings.com/event','https://draftkings.com.attacker.test/event','https://sportsbook.fanduel.com/event','https://user:password@sportsbook.draftkings.com/event','https://sportsbook.draftkings.com:8443/event','https://sportsbook.draftkings.com/event?apiKey=private','https://sportsbook.draftkings.com/event?redirect=https%3A%2F%2Fevil.test','https://sportsbook.draftkings.com/event#token=private',...['return_url','return_to','url','target','dest','to','out'].map(key=>'https://sportsbook.draftkings.com/event?'+key+'=https%3A%2F%2Fevil.test')]){
  const data=feed(),book=data[0].bookmakers[0];book.link=null;book.markets[0].link=null;book.markets[0].outcomes[0].link=link;
  assert.equal(window.OddsCore.fromOddsApi(data,{sport:'nfl'}).rows[0].destination,null,link);
 }
});

test('sportsbook destinations are unavailable for stale, started and bundled quotes',async t=>{
 const {window}=await createShell();t.after(()=>window.close());const core=window.OddsCore;
 assert.equal(typeof core.quoteDestination,'function','quote eligibility must be checked before presenting a destination');
 const row=core.fromOddsApi(feed(),{sport:'nfl',fetchedAt:at()}).rows[0];
 assert.equal(core.quoteDestination(row).url,selectionUrl);
 for(const changes of [{bundled:true},{updated:new Date(Date.now()-16*60000).toISOString()},{start:new Date(Date.now()-1000).toISOString()},{state:'post'},{source:'ESPN public feed'}])assert.equal(core.quoteDestination({...row,...changes}),null);
});

test('local refresh requests links without changing market cost or saving a provider key',async t=>{
 const {window,api}=await createShell();t.after(()=>window.close());api.showBetting('mlb');
 api.getBetting('mlb').tab='props';api.showBetting('mlb');
 window.document.querySelector('#odds-api-key').value='local-test-key-123';window.document.querySelector('[data-bet-action="connect"]').click();
 const before=JSON.stringify(window.localStorage);let request;
 window.fetch=async url=>{request=new URL(url);return {ok:true,json:async()=>feed()};};
 await api.refreshBetting('api-games');
 assert.equal(request.searchParams.get('includeLinks'),'true');assert.equal(request.searchParams.get('markets'),'h2h,spreads,totals');
 assert.equal(JSON.stringify(window.localStorage),before);assert.ok(!window.document.body.innerHTML.includes('local-test-key-123'));
});

test('the market board labels link depth and blocks clicks after quote expiry',async t=>{
 const {window,api}=await createShell();t.after(()=>window.close());api.showBetting('mlb');
 const b=api.getBetting('mlb');b.rows=window.OddsCore.fromOddsApi(feed(),{sport:'nfl',fetchedAt:at()}).rows;b.events=[];api.showBetting('mlb');
 const link=window.document.querySelector('[data-book-link="selection"]');assert.ok(link);assert.match(link.textContent,/Open selection at DraftKings/);
 assert.equal(link.getAttribute('href'),selectionUrl);assert.equal(link.getAttribute('target'),'_blank');assert.equal(link.getAttribute('rel'),'noopener noreferrer');
 assert.match(window.document.querySelector('[data-book-link="market"]').textContent,/Open market at DraftKings/);
 b.rows[0].updated=new Date(Date.now()-16*60000).toISOString();
 const click=new window.MouseEvent('click',{bubbles:true,cancelable:true});link.dispatchEvent(click);
 assert.equal(click.defaultPrevented,true,'a link left open on screen cannot outlive its quote eligibility');
 api.showBetting('mlb');assert.equal(window.document.querySelector('[data-book-link="selection"]'),null);
});

test('click revalidation uses the latest quote from a book rather than its first duplicate',async t=>{
 const {window,api}=await createShell();t.after(()=>window.close());api.showBetting('mlb');
 const older=feed(),latest=feed();older[0].bookmakers[0].last_update=new Date(Date.now()-60000).toISOString();
 const nextUrl='https://sportsbook.draftkings.com/addToBetslip?selectionId=999';latest[0].bookmakers[0].markets[0].outcomes[0].link=nextUrl;
 const b=api.getBetting('mlb');b.rows=[...window.OddsCore.fromOddsApi(older,{sport:'mlb'}).rows,...window.OddsCore.fromOddsApi(latest,{sport:'mlb'}).rows];api.showBetting('mlb');
 const link=window.document.querySelector('[data-book-link="selection"]');assert.equal(link.getAttribute('href'),nextUrl);
 let allowed;
 // Observe after the app's document handler, then prevent native navigation in this test only.
 window.addEventListener('click',event=>{allowed=!event.defaultPrevented;event.preventDefault();},{once:true});
 link.dispatchEvent(new window.MouseEvent('click',{bubbles:true,cancelable:true}));
 assert.equal(allowed,true,'the latest displayed book quote remains eligible even with an older duplicate');
});

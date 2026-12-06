import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createShell} from './helpers.mjs';

test('Compare prices and This Week navigation show one NFL workspace without fetching odds', async t => {
  const {window,api}=await createShell({includeOriginals:true,url:'https://sports-buddy.test/#home'});t.after(()=>window.close());
  const data=JSON.parse(await readFile(new URL('../apps/nfl/data/winner-data.json',import.meta.url)));
  const history=JSON.parse(await readFile(new URL('../apps/nfl/data/winner-history.json',import.meta.url)));
  data.games=[{...data.games.find(g=>g.homeScore===null),kickoff:new Date(Date.now()+86400000).toISOString()}];
  const requests=[];window.fetch=async url=>{requests.push(String(url));return {ok:true,json:async()=>String(url).includes('winner-data')?data:history};};
  api.navigate('nfl?view=games');await new Promise(resolve=>setTimeout(resolve,0));
  const desk=window.document.getElementById('nfl-desk'),betting=window.document.getElementById('betting-panel');
  assert.ok(window.document.querySelector('#nfl-sidebar [data-nfl-route="games"][aria-current="page"]'));assert.equal(desk.querySelectorAll('[data-nfl-view]').length,0);
  desk.querySelector('[data-nfl-filter="next"]').click();
  const compare=desk.querySelector('[data-original-view="betting"]');assert.ok(compare);compare.click();
  assert.equal(desk.hidden,true);assert.equal(betting.hidden,false);
  window.document.querySelector('#nfl-sidebar [data-nfl-route="games"]').click();
  assert.equal(desk.hidden,false);assert.equal(betting.hidden,true);
  desk.querySelector('[data-nfl-filter="next"]').click();
  assert.equal(desk.hidden,false);assert.equal(betting.hidden,true);
  assert.ok(requests.length >= 2);assert.ok(requests.every(url=>/apps\/nfl\/data\/(winner-data|winner-history|news-insights)\.json$/.test(url)));
});

test('a completed odds refresh does not reopen Betting Desk after switching views', async t => {
  const {dom,window,api}=await createShell();t.after(()=>window.close());
  let resolve;
  window.fetch=()=>new Promise(done=>{resolve=done;});
  api.showBetting('nhl');
  const pending=api.refreshBetting('espn');
  api.getState('nhl').view='builder';api.render();
  resolve({ok:true,json:async()=>({events:[]})});
  await pending;
  assert.equal(api.getState('nhl').view,'builder');
  assert.match(dom.window.document.getElementById('league').textContent,/Build your picks/);
  assert.equal(dom.window.document.querySelector('.research-nav'),null);
});

test('a failed odds refresh retains quotes and reports the error', async t => {
  const {window,api}=await createShell();t.after(()=>window.close());
  api.showBetting('nhl');const before=JSON.stringify(api.getBetting('nhl').rows);
  window.fetch=async()=>{throw Error('Offline');};
  await api.refreshBetting('espn');
  assert.equal(JSON.stringify(api.getBetting('nhl').rows),before);
  assert.match(api.getBetting('nhl').error,/Previous quotes were retained/);
});

test('an asynchronous ledger import stays with its originating sport', async t => {
  const {window,api}=await createShell();t.after(()=>window.close());
  api.showBetting('nhl');api.getBetting('nhl').tab='backtest';api.render();
  let resolve;
  const file={size:100,text:()=>new Promise(done=>{resolve=done;})};
  const input=window.document.getElementById('ledger-upload');
  Object.defineProperty(input,'files',{value:[file]});
  input.dispatchEvent(new window.Event('change',{bubbles:true}));
  api.navigate('mlb');
  resolve(JSON.stringify([{id:'one',odds:100,stake:1,result:'win',placedAt:'2026-10-01T12:00:00Z',start:'2026-10-01T13:00:00Z'}]));
  await new Promise(done=>setImmediate(done));
  assert.equal(api.getBetting('nhl').ledger.profit,1);
  assert.equal(api.getBetting('mlb').ledger,null);
  assert.match(window.document.getElementById('league').textContent,/simulation/);
  assert.equal(window.document.querySelector('.research-nav'),null);
});

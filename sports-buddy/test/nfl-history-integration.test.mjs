import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';

// Catches an old news digest overriding a freshly updated schedule at startup.
// Fetch alone is replaced: UI, forecast grading, archive joins and storage are real.
test('fresh schedule opens its week and history grades frozen forecasts without changing saved picks',async t=>{
 const root=new URL('../apps/nfl/',import.meta.url);
 const dom=new JSDOM(await readFile(new URL('index.html',root),'utf8'),{url:'http://127.0.0.1:5190/apps/nfl/'});
 const data=JSON.parse(await readFile(new URL('data/app-data.json',root),'utf8'));
 data.meta.defaultWeek=7;
 // Fixed result fixture: Thursday was final, while Sunday's games had not begun.
 for(const game of data.games.filter(g=>g.season===2026&&g.week===7)){
   game.homeScore=game.id==='2026_07_NE_CHI'?30:null;
   game.awayScore=game.id==='2026_07_NE_CHI'?24:null;
 }
 const news=JSON.parse(await readFile(new URL('data/news-insights.json',root),'utf8'));news.week=6;
 const payloads={'data/app-data.json':data,'data/news-insights.json':news};
 for(const [name,empty] of [['forecast-history',{schemaVersion:1,archives:[]}],['odds-history',{schemaVersion:1,quotes:[]}]]){
   try{payloads[`data/${name}.json`]=JSON.parse(await readFile(new URL(`data/${name}.json`,root),'utf8'));}
   catch(error){if(error.code!=='ENOENT')throw error;payloads[`data/${name}.json`]=empty;}
 }
 const before={document:globalThis.document,window:globalThis.window,fetch:globalThis.fetch};
 t.after(()=>{Object.assign(globalThis,before);dom.window.close();});
 Object.assign(globalThis,{document:dom.window.document,window:dom.window,fetch:async path=>{
   assert(Object.hasOwn(payloads,path),`Unexpected data request: ${path}`);
   return {ok:true,json:async()=>structuredClone(payloads[path])};
 }});
 const saved='nfl-buddy-local:saves:v1';dom.window.localStorage.setItem(saved,'[]');
 await import(new URL('src/app.js',root));
 for(let i=0;i<20&&!dom.window.document.querySelector('[data-tab="sim"]');i++)await new Promise(setImmediate);
 const doc=dom.window.document;
 doc.querySelector('[data-tab="sim"]').click();
 assert.equal(doc.querySelector('#week')?.value,'7','Fresh schedule must take precedence over older news');
 const history=doc.querySelector('[data-tab="history"]');assert(history,'NFL must expose its Prediction History tab');history.click();
 assert.match(doc.querySelector('.stats-strip').textContent,/0\/1/);
 const week=doc.querySelector('#week');week.value='6';week.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
 assert.match(doc.querySelector('.stats-strip').textContent,/4\/14/);
 assert.match(doc.querySelector('.history-books').textContent,/3\/12/);
 assert.match(doc.querySelector('.history-books').textContent,/8\/12/);
 assert.equal(doc.querySelectorAll('.history-table tbody tr').length,14);
 assert.equal(dom.window.localStorage.getItem(saved),'[]');
});

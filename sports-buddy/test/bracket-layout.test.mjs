import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {createShell} from './helpers.mjs';

// Real imported styles plus the presentation adapter; JSDOM checks the cascade,
// while the browser walkthrough measures row and round geometry.
async function bracket(t){
 const {window}=await createShell();
 const html=await readFile(new URL('../apps/basketball/index.html',import.meta.url),'utf8');
 const child=new JSDOM(html,{url:'https://sports-buddy.test/apps/basketball/',runScripts:'outside-only'});
 const doc=child.window.document;
 doc.body.innerHTML='<div class="bkt-wrap"><div class="bkt-inner"><div class="bkt-half"><div class="rcol"><div class="rlabel">R64</div><div class="mu"><div class="trow win"><div class="wdot"></div><span class="tseed">1</span><span class="tn">Duke</span><span class="tprob">100%</span></div><div class="trow"><span style="width:5px;flex-shrink:0"></span><span class="tseed">12</span><span class="tn">Northern Iowa</span><span class="tprob">0%</span></div></div></div></div><div class="bkt-center"><div class="champ-box"><div class="cname">Duke</div></div></div></div></div>';
 const css=doc.createElement('style');css.textContent=await readFile(new URL('../src/light-workspace.css',import.meta.url),'utf8');doc.head.append(css);
 t.after(()=>{window.close();child.window.close();});
 return {window,doc,style:n=>child.window.getComputedStyle(n)};
}

test('bracket names keep a separate text lane beside compact logos on repeated decoration',async t=>{
 const {window,doc,style}=await bracket(t);
 window.SportTheme.styleBracket(doc);window.SportTheme.styleBracket(doc);
 for(const name of doc.querySelectorAll('.tn,.cname')){
  assert.equal(name.querySelectorAll('.bracket-team-label').length,1,'a logo must not share an anonymous wrapping text line');
  assert.equal(name.querySelectorAll('[data-team-logo]').length,1);
 }
 assert.equal(doc.querySelectorAll('.bracket-team-label')[1].textContent,'Northern Iowa');
 const row=doc.querySelector('.trow'),badge=row.querySelector('[data-team-logo]');
 assert.ok(parseFloat(style(badge).height)<=parseFloat(style(row).height)-10,'logo must fit inside the row padding');
});

test('winner and loser rows share fixed height and seed/name/probability lanes',async t=>{
 const {window,doc,style}=await bracket(t);window.SportTheme.styleBracket(doc);
 const rows=[...doc.querySelectorAll('.trow')],heights=rows.map(row=>parseFloat(style(row).height));
 assert.ok(heights.every(Number.isFinite),'text and image wrapping must not determine row height');
 assert.equal(new Set(heights).size,1);
 assert.equal(style(rows[1].firstElementChild).display,'none','legacy loser spacer must not shift the seed lane');
 assert.equal(style(doc.querySelector('.rlabel')).position,'absolute','round labels must not participate in matchup spacing');
});

test('champion logo and name are centered independently of name length',async t=>{
 const {window,doc,style}=await bracket(t);window.SportTheme.styleBracket(doc);
 const name=doc.querySelector('.cname');
 assert.equal(style(name).display,'flex');
 assert.equal(style(name).alignItems,'center');
 assert.equal(style(name).flexDirection,'column');
 const label=name.querySelector('.bracket-team-label');assert.equal(label.textContent,'Duke');
});

test('a newly generated bracket centers once without undoing manual panning',async t=>{
 const {window,doc}=await bracket(t),viewport=doc.querySelector('.bkt-wrap');
 Object.defineProperties(viewport,{scrollWidth:{value:1504},clientWidth:{value:1000}});
 window.SportTheme.styleBracket(doc);
 assert.equal(viewport.scrollLeft,252);
 viewport.scrollLeft=80;window.SportTheme.styleBracket(doc);
 assert.equal(viewport.scrollLeft,80,'later logo updates must respect the user’s scroll position');
});

test('team search keeps logo, copy and arrow aligned in one card',async t=>{
 const {window}=await createShell();t.after(()=>window.close());
 for(const file of ['src/styles.css','src/nfl-desk.css','src/light-workspace.css']){
  const style=window.document.createElement('style');style.textContent=await readFile(new URL('../'+file,import.meta.url),'utf8');window.document.head.append(style);
 }
 const input=window.document.querySelector('#team-search');input.value='Michigan State';input.dispatchEvent(new window.Event('input',{bubbles:true}));
 const card=window.document.querySelector('.team-search-list button'),badge=card.querySelector('[data-team-logo]');
 assert.equal(window.getComputedStyle(card).display,'grid');
 assert.equal(window.getComputedStyle(card).alignItems,'center');
 assert.equal(window.getComputedStyle(badge).marginTop,'0px','generic metadata margins must not move the logo');
 assert.equal(window.getComputedStyle(badge).paddingRight,'0px','generic text padding must not clip the logo');
 const fallback=badge.querySelector('[data-logo-fallback]');badge.querySelector('img').dispatchEvent(new window.Event('error'));
 assert.equal(window.getComputedStyle(fallback).marginTop,'0px','broken-image initials use the same centered logo slot');
 assert.equal(window.getComputedStyle(fallback).paddingRight,'0px');
});

test('a lone game card centers across its grid without moving cards in a multi-game slate',async t=>{
 const {window}=await createShell();t.after(()=>window.close());
 for(const file of ['src/styles.css','src/nfl-desk.css','src/light-workspace.css']){
  const style=window.document.createElement('style');style.textContent=await readFile(new URL('../'+file,import.meta.url),'utf8');window.document.head.append(style);
 }
 for(const [gridClass,cardClass] of [['game-grid','game-card'],['nfl-game-grid','nfl-game-card']]){
  const grid=window.document.createElement('div');grid.className=gridClass;grid.innerHTML=`<article class="${cardClass}">One game</article>`;window.document.body.append(grid);
  const card=grid.firstElementChild;
  assert.equal(window.getComputedStyle(card).justifySelf,'center');
  assert.equal(window.getComputedStyle(card).gridColumn,'1/-1');
  grid.append(card.cloneNode(true));
  assert.notEqual(window.getComputedStyle(card).gridColumn,'1/-1','multi-game cards keep normal grid placement');
 }
});

async function tournament(t){
 const {window,doc,style}=await bracket(t);
 doc.body.innerHTML='<div class="bkt-wrap" id="bktContainer"></div>';
 const html=await readFile(new URL('../apps/basketball/index.html',import.meta.url),'utf8');
 doc.defaultView.eval('const TM={Duke:{region:"East"}};'+html.slice(html.indexOf('function isUpset(g)'),html.indexOf('// ENGINE\n')));
 const game={team1:'Duke',team2:'UConn',winner:'Duke',winPct:.7,team1Seed:1,team2Seed:2,winnerSeed:1};
 const region=name=>({name,r64:Array.from({length:8},()=>({...game})),r32:Array.from({length:4},()=>({...game})),s16:Array.from({length:2},()=>({...game})),e8:[{...game}]});
 doc.defaultView.renderBracket({east:region('East'),west:region('West'),south:region('South'),midwest:region('Midwest'),finalFour:[{...game},{...game}],championship:game,champion:'Duke',championSeed:1});
 return {window,doc,style};
}

test('connected bracket groups each semifinal with its actual feeder regions',async t=>{
 const {window,doc}=await tournament(t),cards=[...doc.querySelectorAll('.mu')];
 window.SportTheme.styleBracket(doc);
 const halves=[...doc.querySelectorAll('.bkt-half')];
 assert.deepEqual([...halves[0].querySelectorAll('.reg-name')].map(n=>n.textContent),['EAST REGION','WEST REGION']);
 assert.deepEqual([...halves[1].querySelectorAll('.reg-name')].map(n=>n.textContent),['MIDWEST REGION','SOUTH REGION']);
 assert.equal(doc.querySelectorAll('.bkt-semifinal').length,2);
 assert.equal(doc.querySelectorAll('.bkt-center>.mu').length,0);
 assert.ok(cards.every(card=>card.isConnected),'moving presentation must preserve all existing matchup cards');
 window.SportTheme.styleBracket(doc);
 assert.equal(doc.querySelectorAll('.bkt-semifinal').length,2,'repeated decoration must not duplicate semifinal lanes');
});

test('every advancing matchup has a connector from its two feeder games',async t=>{
 const {window,doc}=await tournament(t);
 // Controlled rendered rectangles isolate the endpoint calculation from JSDOM's lack of layout.
 doc.defaultView.HTMLElement.prototype.getBoundingClientRect=function(){
  const boxes={'region-0-0-0':[0,0,100,80],'region-0-1-0':[150,44,100,80]};
  const [left,top,width,height]=boxes[this.dataset.bracketNode]??[0,0,1952,1560];
  return {left,top,width,height,right:left+width,bottom:top+height};
 };
 window.SportTheme.styleBracket(doc);
 const paths=[...doc.querySelectorAll('.bracket-connectors path')];
 assert.equal(paths.length,62,'56 regional advances, four semifinal feeders and two champion feeders');
 assert.equal(paths.filter(p=>p.dataset.to==='semifinal-0').length,2);
 assert.equal(paths.filter(p=>p.dataset.to==='semifinal-1').length,2);
 assert.equal(paths.filter(p=>p.dataset.to==='champion').length,2);
 assert.equal(doc.querySelector('.bracket-connectors').getAttribute('aria-hidden'),'true');
 assert.equal(doc.querySelectorAll('[data-bracket-node]').length,63);
 assert.equal(paths[0].getAttribute('d'),'M 100 40 H 125 V 84 H 150','connector joins the actual feeder and destination centers');
});

test('first-load connectors wait for the injected layout stylesheet',async t=>{
 const {window,doc}=await tournament(t);
 window.SportTheme.apply('basketball',doc);
 const path=doc.querySelector('.bracket-connectors path');
 assert.equal(path.getAttribute('d'),null,'unapplied CSS must not produce stale connector coordinates');
 const sheet=doc.getElementById('sport-light-theme');
 sheet.dispatchEvent(new doc.defaultView.Event('load'));
 assert.ok(path.getAttribute('d')?.startsWith('M '),'stylesheet readiness triggers the initial measurement');
 const viewport=doc.querySelector('.bkt-wrap');viewport.scrollLeft=37;
 sheet.dispatchEvent(new doc.defaultView.Event('load'));
 assert.equal(viewport.scrollLeft,37,'a subsequent event must not reset manual panning');
});

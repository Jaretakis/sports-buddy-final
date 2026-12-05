import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {createShell, matchup, savedRecord} from './helpers.mjs';

const root=new URL('..',import.meta.url);
async function logos(){
 const dom=new JSDOM('<!doctype html><body></body>',{runScripts:'outside-only',url:'https://sports-buddy.test/'});
 const {window}=dom;
 window.SPORTS_BUDDY_TEAM_LOGOS={metadata:{source:'ESPN public team directory',retrievedAt:'2026-10-28T13:30:33.903711Z'},teams:{nfl:{'22':{code:'ARI',logo:'https://a.espncdn.com/i/teamlogos/nfl/500/ari.png'},'14':{code:'LAR',logo:'https://a.espncdn.com/i/teamlogos/nfl/500/lar.png'}},mlb:{'29':{code:'ARI',logo:'https://a.espncdn.com/i/teamlogos/mlb/500/ari.png'}},cfb:{'123':{code:'LA',logo:'https://evil.test/logo.png'}}}};
 window.eval(await readFile(new URL('src/team-logos.js',root),'utf8'));
 return {window,dom,api:window.TeamLogos};
}

test('logo resolution is sport scoped and allows only known ESPN image hosts',async()=>{
 const {api,dom}=await logos();
 assert.equal(api.resolve('nfl',{id:'22',code:'ARI'}).logo,'https://a.espncdn.com/i/teamlogos/nfl/500/ari.png');
 assert.equal(api.resolve('mlb',{id:'29',code:'ARI'}).logo,'https://a.espncdn.com/i/teamlogos/mlb/500/ari.png');
 assert.equal(api.resolve('nfl',{id:'custom',code:'ARI'}),null);
 assert.equal(api.resolve('cfb',{id:'123',code:'LA'}).logo,null);
 assert.equal(api.resolve('nfl',{code:'LA'}).id,'14');
 assert.equal(api.resolve('mlb',{code:'LA'}),null);
 assert.match(api.markup('nfl',{id:'22',name:'Arizona Cardinals'}),/loading="lazy"/);
 assert.equal(api.resolve('mlb',{id:'custom',name:'Custom Club'}),null);
 assert.match(api.markup('nfl',{id:'custom',name:'Custom Club'}),/>CC</);
 dom.window.close();
});

test('broken decorative logos reveal initials and keep adjacent names readable',async()=>{
 const {api,window,dom}=await logos();
 const html=`<div class="team-row">${api.markup('nfl',{id:'22',code:'ARI',name:'Arizona Cardinals'})}<strong>Arizona Cardinals</strong></div>`;
 const standaloneCss=await readFile(new URL('apps/nfl/styles.css',root),'utf8');
 const child=new JSDOM(`<head><style>${standaloneCss}</style></head><body>${html}</body>`,{url:'https://sports-buddy.test/'});
 const doc=child.window.document;
 window.TeamLogos.install(doc);
 assert.match(standaloneCss,/\.team-logo-badge img\[hidden\]\s*\{\s*display:\s*none/i,'standalone CSS must explicitly hide the failed image');
 assert.match(doc.getElementById('team-logo-shared-style').textContent,/\.team-logo-badge img\[hidden\]\s*\{\s*display:\s*none/i,'iframe-injected CSS must explicitly hide the failed image');
 const img=doc.querySelector('img'),fallback=doc.querySelector('[data-logo-fallback]');
 assert.equal(img.getAttribute('alt'),'');
 assert.equal(doc.querySelector('[data-team-logo]').getAttribute('aria-hidden'),'true');
 assert.equal(doc.querySelector('strong').textContent,'Arizona Cardinals');
 img.dispatchEvent(new doc.defaultView.Event('error'));
 assert.equal(fallback.hidden,false);
 assert.equal(img.hidden,true);
 assert.equal(doc.defaultView.getComputedStyle(img).display,'none');
 assert.notEqual(doc.defaultView.getComputedStyle(fallback).display,'none');
 dom.window.close();doc.defaultView.close();
});

test('search and game cards include decorative logos without changing forecasts or saves',async()=>{
 const {window}=await createShell();
 const saved=JSON.stringify([savedRecord('nhl','existing-logo-picks')]);
 window.localStorage.setItem('sports-buddy-nhl-saves',saved);
 window.__shell.navigate('nhl');
 const catalog=window.SPORTS_BUDDY_DATA.teamCatalog.filter(t=>t.sport==='nhl');
 const g=matchup('logo-test');g.away={...g.away,...catalog.find(t=>t.code==='BOS')};g.home={...g.home,...catalog.find(t=>t.code==='NYR')};
 window.__shell.getState('nhl').games=[g];
 const before=JSON.stringify(window.__shell.forecast('nhl',g));
 window.__shell.render();
 const html=window.document.querySelector('#league').innerHTML;
 assert.match(html,/data-team-logo/);
 const search=window.document.querySelector('#team-search');search.value='Boston Bruins';search.dispatchEvent(new window.Event('input',{bubbles:true}));
 assert.match(window.document.querySelector('#team-search-results').innerHTML,/data-team-logo/);
 assert.equal(JSON.stringify(window.__shell.forecast('nhl',g)),before);
 assert.equal(window.localStorage.getItem('sports-buddy-nhl-saves'),saved);
 assert.equal(JSON.stringify(window.__shell.rows('nhl')),saved);
 window.close();
});

test('embedded basketball logo adapter does not alter team labels or add duplicate badges',async()=>{
 const {window}=await createShell();
 const doc=new JSDOM('<div class="trow"><span class="tn">Duke</span></div>',{url:'https://sports-buddy.test/'}).window.document;
 window.SportTheme.styleBracket(doc);
 window.SportTheme.styleBracket(doc);
 assert.equal(doc.querySelectorAll('[data-team-logo]').length,1);
 assert.ok(doc.querySelector('.tn').textContent.endsWith('Duke'));
 assert.ok(doc.querySelector('.trow').style.getPropertyValue('--team-ink'));
 window.close();doc.defaultView.close();
});

test('navigating back to basketball hides the previous NFL desk panel',async()=>{
 const {window,api}=await createShell({includeOriginals:true});
 window.NFLDesk={mount:()=>({setFilter(){},open(){}})};
 for(const sport of ['nfl','nhl','mlb','cfb','basketball'])api.navigate(sport);
 assert.equal(window.document.querySelector('#nfl-desk').hidden,true);
 window.close();
});

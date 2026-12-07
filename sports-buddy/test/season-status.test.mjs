import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import '../src/season-status.js';

const seasons = globalThis.SeasonStatus;

test('MLB in December is off-season and names the confirmed 2027 start',()=>{
  const s=seasons.status('mlb',new Date('2026-12-07T00:00:00Z'));
  assert.equal(s.inSeason,false);
  assert.equal(s.next.start,'2027-03-24');
  assert.equal(s.daysUntil,107);
  assert.match(seasons.message(s),/MLB is in its off-season/);
  assert.match(seasons.message(s),/Wednesday, March 24, 2027/);
});

test('in-season sports show no banner and the window edges are respected',()=>{
  for(const sport of ['nfl','nhl','basketball','cfb'])assert.equal(seasons.status(sport,new Date('2026-12-07T00:00:00Z')).inSeason,true,sport);
  assert.equal(seasons.status('mlb',new Date('2027-03-24T12:00:00Z')).inSeason,true);
  assert.equal(seasons.status('mlb',new Date('2026-06-01T12:00:00Z')).inSeason,true);
  assert.equal(seasons.status('home',new Date('2026-12-07T00:00:00Z')),null);
});

test('an unannounced next season says so instead of inventing a date',()=>{
  const s=seasons.status('nfl',new Date('2027-03-01T12:00:00Z'));
  assert.equal(s.inSeason,false);
  assert.equal(s.next.start,null);
  assert.match(seasons.message(s),/expected .*September 2027.*not been announced/);
});

test('the banner follows the active sport tab',()=>{
  const dom=new JSDOM('<section class="team-search-shell"></section><div id="sports-workspace"></div>',{url:'https://sports-buddy.test/#mlb?view=sim',runScripts:'outside-only'});
  const {window}=dom;window.SeasonStatus=seasons;
  seasons.install(window,()=>new Date('2026-12-07T00:00:00Z'));
  const banner=window.document.getElementById('season-banner');
  assert.equal(banner.hidden,false);assert.match(banner.textContent,/March 24, 2027/);
  window.history.pushState(null,'','#nfl?view=recommendations');
  assert.equal(banner.hidden,true);
  window.location.hash='#mlb';window.dispatchEvent(new window.HashChangeEvent('hashchange'));
  assert.equal(banner.hidden,false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {quotesFromProvider} from '../src/history-view.js';
const data={games:[{id:'2026_07_DAL_PHI',home:'PHI',away:'DAL',kickoff:'2026-10-27T00:15:00Z'}]};
const captured='2026-10-23T20:00:00Z';
function events(){return [{id:'provider-event-1',sport_key:'americanfootball_nfl',commence_time:data.games[0].kickoff,home_team:'Philadelphia Eagles',away_team:'Dallas Cowboys',bookmakers:['draftkings','fanduel'].map(key=>({key,last_update:'2026-10-23T19:59:00Z',markets:[{key:'h2h',outcomes:[{name:'Philadelphia Eagles',price:180},{name:'Dallas Cowboys',price:-218}]},{key:'spreads',outcomes:[{name:'Philadelphia Eagles',point:4.5,price:-110},{name:'Dallas Cowboys',point:-4.5,price:-110}]},{key:'totals',outcomes:[{name:'Over',point:44.5,price:-105},{name:'Under',point:44.5,price:-115}]}]}))}];}
test('current provider adapter keeps both books separate and maps exact team/kickoff identity',()=>{
 const result=quotesFromProvider(events(),data,captured);assert.equal(result.quotes.length,2);assert.equal(result.skipped,0);
 assert.deepEqual(new Set(result.quotes.map(q=>q.book)),new Set(['draftkings','fanduel']));
 assert(result.quotes.every(q=>q.gameId===data.games[0].id&&q.capturedAt===captured&&q.homeSpread===4.5&&q.total===44.5));
 assert(result.quotes.every(q=>!q.sourceUrl.includes('apiKey')));
});
test('unmatched, ambiguous and already started provider games never become pregame history',()=>{
 assert.equal(quotesFromProvider(events(),{games:[...data.games,...data.games]},captured).quotes.length,0);
 assert.equal(quotesFromProvider(events(),data,'2026-10-27T00:15:00Z').quotes.length,0);
 const e=events();e[0].home_team='Unknown Team';assert.equal(quotesFromProvider(e,data,captured).quotes.length,0);
});
test('malformed or inconsistent provider markets fail atomically',()=>{
 let e=events();e[0].bookmakers[0].markets[0].outcomes[0].price=12;assert.throws(()=>quotesFromProvider(e,data,captured),/American/);
 e=events();e[0].bookmakers[0].markets[2].outcomes[1].point=45.5;assert.throws(()=>quotesFromProvider(e,data,captured),/different lines/);
 e=events();e[0].bookmakers[0].last_update='2026-10-23T20:05:00Z';assert.throws(()=>quotesFromProvider(e,data,captured),/update time/);
 e=events();e[0].bookmakers[0].markets.push(e[0].bookmakers[0].markets[0]);assert.throws(()=>quotesFromProvider(e,data,captured),/duplicate/);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOddsService} from '../supabase/functions/bracket-api/odds-service.js';

const validEvent={
  id:'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  home_team:'Home',away_team:'Away',commence_time:'2026-10-27T20:00:00Z',
  bookmakers:[{key:'book',title:'Book',markets:[{key:'player_pass_yds',outcomes:[{name:'Over',description:'Player',price:-110,point:20.5}]}]}],
};
function service({repository={},fetcher=async()=>new Response(JSON.stringify([validEvent]),{status:200}),now=()=>Date.parse('2026-10-27T12:00:00Z')}={}){
  return createOddsService({apiKey:'test-provider-secret',repository:{
    reserve:async()=>({status:'leased',leaseId:'lease'}),
    complete:async()=>{},release:async()=>{},getCached:async()=>null,
    ...repository,
  },fetcher,now});
}

test('invalid sports and arbitrary query parameters are rejected before reservation',async()=>{
  let reservations=0;
  const odds=service({repository:{reserve:async()=>{reservations++;return {status:'leased',leaseId:'x'};}}});
  for(const params of [
    new URLSearchParams('sport=tennis'),
    new URLSearchParams('sport=nfl&host=https://attacker.example'),
    new URLSearchParams('sport=nfl&apiKey=attacker'),
    new URLSearchParams('sport=nfl&region=eu'),
  ])await assert.rejects(()=>odds.query('user',params),error=>error.status===400);
  assert.equal(reservations,0);
});

test('event props require a supported sport market and a 32-character event id',async()=>{
  let reservations=0;
  const odds=service({repository:{reserve:async()=>{reservations++;return {status:'leased',leaseId:'x'};}}});
  for(const params of [
    new URLSearchParams('sport=nfl&eventId=short&market=player_pass_yds'),
    new URLSearchParams('sport=nfl&eventId=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&market=player_points'),
    new URLSearchParams('sport=nfl&market=player_pass_yds'),
    new URLSearchParams('sport=nfl&eventId=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&market=h2h'),
  ])await assert.rejects(()=>odds.query('user',params),error=>error.status===400);
  assert.equal(reservations,0);
});

test('cached data returns its original retrieval time without contacting the provider',async()=>{
  let fetches=0;
  const fetchedAt='2026-10-27T11:45:00.000Z';
  const odds=service({
    repository:{reserve:async()=>({status:'cached',data:[validEvent],fetchedAt})},
    fetcher:async()=>{fetches++;throw new Error('must not fetch');},
  });
  const result=await odds.query('user',new URLSearchParams('sport=nfl'));
  assert.deepEqual(result,{data:[validEvent],fetchedAt,cached:true});
  assert.equal(fetches,0);
});

test('quota denial is surfaced as a sanitized 429',async()=>{
  const odds=service({repository:{reserve:async()=>({status:'rate_limited'})}});
  await assert.rejects(()=>odds.query('user',new URLSearchParams('sport=nfl')),error=>error.status===429);
});

test('provider exceptions are sanitized and the lease is released',async()=>{
  let released;
  const odds=service({
    repository:{release:async(...args)=>{released=args;}},
    fetcher:async url=>{throw new Error(`failed ${url} test-provider-secret`);},
  });
  await assert.rejects(()=>odds.query('user',new URLSearchParams('sport=nfl')),error=>{
    assert.equal(error.status,503);
    assert.doesNotMatch(error.message,/test-provider-secret|api\.the-odds-api\.com|https?:/i);
    return true;
  });
  assert.deepEqual(released,['board:nfl:all','lease']);
});

test('only the supported event market is sent in a bounded US provider request',async()=>{
  let called;
  const odds=service({fetcher:async(url,options)=>{called={url:new URL(url),options};return new Response(JSON.stringify(validEvent),{status:200});}});
  await odds.query('user',new URLSearchParams('sport=nfl&eventId=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&market=player_pass_yds'));
  assert.equal(called.url.origin,'https://api.the-odds-api.com');
  assert.equal(called.url.pathname,'/v4/sports/americanfootball_nfl/events/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/odds');
  assert.equal(called.url.searchParams.get('regions'),'us');
  assert.equal(called.url.searchParams.get('markets'),'player_pass_yds');
  assert.equal(called.url.searchParams.get('oddsFormat'),'american');
  assert.equal(called.url.searchParams.get('apiKey'),'test-provider-secret');
  assert.equal(called.options.signal instanceof AbortSignal,true);
});

test('event-specific odds responses accept and preserve the provider object shape',async()=>{
  const event={...validEvent,private_metadata:'provider-secret',bookmakers:[{key:'book',title:'Book',markets:[{key:'player_pass_yds',outcomes:[{name:'Over',description:'Player',price:-110,point:20.5}],last_update:'2026-10-27T11:59:00Z'}]}]};
  const odds=service({fetcher:async()=>new Response(JSON.stringify(event),{status:200})});
  const result=await odds.query('user',new URLSearchParams('sport=nfl&eventId=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&market=player_pass_yds'));
  assert.equal(Array.isArray(result.data),false);
  assert.equal(result.data.id,event.id);
  assert.equal('private_metadata' in result.data,false);
  assert.equal(result.data.bookmakers[0].markets[0].outcomes[0].name,'Over');
});

test('a selected game market and malformed or oversized provider responses are handled safely',async()=>{
  let market;
  const selected=service({fetcher:async url=>{market=new URL(url).searchParams.get('markets');return new Response('[]',{status:200});}});
  await selected.query('user',new URLSearchParams('sport=nfl&market=spreads'));
  assert.equal(market,'spreads');

  for(const body of ['{"unexpected":true}','[]'.padEnd(4*1024*1024+1,'x')]){
    const malformed=service({fetcher:async()=>new Response(body,{status:200})});
    await assert.rejects(()=>malformed.query('user',new URLSearchParams('sport=nfl')),error=>error.status===503);
  }
  const providerError=service({fetcher:async()=>new Response('{"message":"private upstream details"}',{status:200})});
  await assert.rejects(()=>providerError.query('user',new URLSearchParams('sport=nfl&eventId=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&market=player_pass_yds')),error=>{
    assert.equal(error.status,503);
    assert.doesNotMatch(error.message,/private upstream details/);
    return true;
  });
});

test('protected odds requests links and retains only safe same-book destinations',async()=>{
 let requested;
 const event={...validEvent,bookmakers:[{key:'draftkings',title:'DraftKings',link:'https://sportsbook.draftkings.com/event/game',markets:[{key:'player_pass_yds',link:'https://sportsbook.draftkings.com/event/game?marketId=1',outcomes:[{name:'Over',description:'Player',price:-110,point:20.5,link:'https://sportsbook.draftkings.com/addToBetslip?selectionId=1',secret:'discard'}]}]}]};
 const odds=service({fetcher:async url=>{requested=new URL(url);return new Response(JSON.stringify(event),{status:200});}});
 const result=await odds.query('user',new URLSearchParams('sport=nfl&eventId=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&market=player_pass_yds'));
 assert.equal(requested.searchParams.get('includeLinks'),'true');
 assert.equal(result.data.bookmakers[0].link,event.bookmakers[0].link);
 assert.equal(result.data.bookmakers[0].markets[0].link,event.bookmakers[0].markets[0].link);
 assert.equal(result.data.bookmakers[0].markets[0].outcomes[0].link,event.bookmakers[0].markets[0].outcomes[0].link);
 assert.equal('secret' in result.data.bookmakers[0].markets[0].outcomes[0],false);
});

test('bad outbound metadata is dropped without discarding valid quote prices',async()=>{
 for(const link of ['javascript:alert(1)','https://draftkings.com.attacker.test/event','https://sportsbook.fanduel.com/event','https://sportsbook.draftkings.com/event?apiKey=private','https://sportsbook.draftkings.com/event?redirect=https%3A%2F%2Fevil.test',...['return_url','return_to','url','target','dest','to','out'].map(key=>'https://sportsbook.draftkings.com/event?'+key+'=https%3A%2F%2Fevil.test')]){
  const event=structuredClone(validEvent);event.bookmakers[0].key='draftkings';event.bookmakers[0].link=link;event.bookmakers[0].markets[0].link=link;event.bookmakers[0].markets[0].outcomes[0].link=link;
  const result=await service({fetcher:async()=>new Response(JSON.stringify(event),{status:200})}).query('user',new URLSearchParams('sport=nfl&eventId=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&market=player_pass_yds'));
  const book=result.data.bookmakers[0];assert.equal(book.link,undefined);assert.equal(book.markets[0].link,undefined);assert.equal(book.markets[0].outcomes[0].link,undefined);assert.equal(book.markets[0].outcomes[0].price,-110);
 }
});

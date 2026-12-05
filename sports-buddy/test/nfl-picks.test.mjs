import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const source=await readFile(new URL('../src/nfl-picks.js',import.meta.url),'utf8').catch(()=> '');
const publishedWinnerData=JSON.parse(await readFile(new URL('../apps/nfl/data/winner-data.json',import.meta.url),'utf8'));
function core(){const context={window:{},Date,URL};vm.runInNewContext(source,context);assert.ok(context.window.NFLPicks,'NFLPicks API is available');return context.window.NFLPicks;}
const now=Date.parse('2026-11-17T12:00:00Z');
const teamName=code=>({GB:'Green Bay Packers',CAR:'Carolina Panthers',DET:'Detroit Lions',CHI:'Chicago Bears'}[code]??code);
const game=()=>({id:'g1',home:'GB',away:'CAR',kickoff:'2026-11-19T01:15:00Z',state:'pre',homeWin:.594,awayWin:.396,tie:.01,homeScore:null,awayScore:null,inputs:{neutralSite:false}});
const meta=()=>({version:'winner-v1-test',selectedModel:'ridge',calibrated:false,dataThrough:'2026-11-16',trainingThrough:'2026-01-04',calibrationThrough:null,generatedAt:'2026-11-17T10:00:00Z',sourceFetchedAt:'2026-11-17T09:59:00Z'});
const quote=(selection,odds)=>({eventId:'provider-1',sport:'nfl',market:'h2h',marketOutcomeCount:2,selection,home:'Green Bay Packers',away:'Carolina Panthers',start:'2026-11-19T01:15:00Z',state:'pre',book:'DraftKings',bookKey:'draftkings',odds,updated:'2026-11-17T11:55:00Z',retrievedAt:'2026-11-17T11:56:00Z',timestampKind:'provider',tieSettlement:'push',participant:'',line:null});
const fixture=()=>({games:[game()],meta:meta(),quotes:[quote('Green Bay Packers',110),quote('Carolina Panthers',-120)],now,teamName});
const rank=input=>core().rank(input??fixture());

test('conditional probability and expected return match the independent hand calculation',()=>{
 const result=rank(),pick=result.picks[0];assert.equal(result.picks.length,1);assert.equal(pick.probability,.6);assert.ok(Math.abs(pick.expectedReturn-.26)<1e-10);assert.ok(Math.abs(pick.breakEven-.47619047619047616)<1e-12);assert.ok(Math.abs(pick.edge-.12380952380952381)<1e-12);assert.equal(pick.selection,'Green Bay Packers');assert.equal(pick.gameId,'g1');assert.equal(pick.side,'home');assert.equal(pick.quote.book,'DraftKings');assert.equal(pick.meta.version,'winner-v1-test');assert.equal(pick.rulesVersion,result.rulesVersion);assert.equal(pick.expiresAt,'2026-11-17T12:10:00.000Z');
});

test('negative American prices and away-side selection use the same math',()=>{const input=fixture();Object.assign(input.games[0],{homeWin:.198,awayWin:.792});const pick=rank(input).picks[0];assert.equal(pick.side,'away');assert.equal(pick.probability,.8);assert.ok(Math.abs(pick.expectedReturn-.4666666666666667)<1e-12);});

for(const [label,modify] of [
 ['stale results cutoff',f=>f.meta.dataThrough='2026-11-09'],
 ['invalid cutoff calendar',f=>f.meta.dataThrough='2026-02-30'],
 ['future cutoff',f=>f.meta.dataThrough='2026-11-18'],
 ['stale generation',f=>{f.meta.generatedAt='2026-11-09T11:59:59.999Z';f.meta.sourceFetchedAt='2026-11-09T11:00:00Z';f.meta.dataThrough='2026-11-09';}],
 ['future generation',f=>f.meta.generatedAt='2026-11-17T12:00:00.001Z'],
 ['missing model version',f=>delete f.meta.version],
 ['source after generation',f=>f.meta.sourceFetchedAt='2026-11-17T11:00:00Z'],
 ['invalid generated calendar',f=>f.meta.generatedAt='2026-02-30T10:00:00Z'],
 ['training cutoff after results',f=>f.meta.trainingThrough='2026-11-18'],
 ['unknown calibration metadata',f=>f.meta.calibrationThrough='2026-11-15'],
 ['invalid probability',f=>f.games[0].homeWin=NaN],
 ['probabilities do not sum to one',f=>f.games[0].homeWin=.7],
 ['no decisive mass',f=>Object.assign(f.games[0],{homeWin:0,awayWin:0,tie:1})],
 ['unknown team',f=>f.games[0].home='XX'],
 ['empty game identity',f=>f.games[0].id=''],
 ['same teams',f=>f.games[0].away='GB'],
 ['invalid kickoff calendar',f=>f.games[0].kickoff='2026-11-31T01:15:00Z'],
 ['in-play game',f=>f.games[0].state='in'],
 ['final game',f=>f.games[0].state='post'],
 ['cancelled game',f=>f.games[0].state='cancelled'],
 ['scored game',f=>f.games[0].homeScore=0],
 ['kickoff reached',f=>f.now=Date.parse(f.games[0].kickoff)],
 ['quote stale by one millisecond',f=>f.quotes.forEach(q=>q.updated='2026-11-17T11:44:59.999Z')],
 ['future provider quote',f=>f.quotes.forEach(q=>q.updated='2026-11-17T12:00:00.001Z')],
 ['retrieval-only quote',f=>f.quotes.forEach(q=>q.timestampKind='retrieved')],
 ['missing provider timestamp',f=>f.quotes.forEach(q=>delete q.updated)],
 ['future retrieval',f=>f.quotes.forEach(q=>q.retrievedAt='2026-11-17T12:01:00Z')],
 ['bundled quote',f=>f.quotes.forEach(q=>q.bundled=true)],
 ['unknown settlement',f=>f.quotes.forEach(q=>delete q.tieSettlement)],
 ['three-way market',f=>f.quotes.forEach(q=>q.marketOutcomeCount=3)],
 ['wrong market',f=>f.quotes.forEach(q=>q.market='spreads')],
 ['line on moneyline',f=>f.quotes.forEach(q=>q.line=0)],
 ['participant prop',f=>f.quotes.forEach(q=>q.participant='Player')],
 ['unknown book',f=>f.quotes.forEach(q=>{q.bookKey='unknown';q.book='Unknown provider';})],
 ['missing bookmaker identity',f=>f.quotes.forEach(q=>delete q.bookKey)],
 ['missing provider event',f=>f.quotes.forEach(q=>delete q.eventId)],
 ['wrong teams',f=>f.quotes.forEach(q=>q.home='Detroit Lions')],
 ['reversed teams',f=>f.quotes.forEach(q=>{q.home='Carolina Panthers';q.away='Green Bay Packers';})],
 ['wrong kickoff',f=>f.quotes.forEach(q=>q.start='2026-11-19T02:15:00Z')],
 ['wrong sport',f=>f.quotes.forEach(q=>q.sport='nba')],
 ['in-play quote',f=>f.quotes.forEach(q=>q.state='in')],
 ['invalid odds',f=>f.quotes[0].odds=0],
 ['one side missing',f=>f.quotes.pop()],
 ['two different book sides',f=>{f.quotes[1].bookKey='fanduel';f.quotes[1].book='FanDuel';}],
 ['different provider event sides',f=>f.quotes[1].eventId='other-event'],
 ['mismatched pair timestamps',f=>f.quotes[1].updated='2026-11-17T11:54:00Z'],
 ['duplicate forecast identity',f=>f.games.push({...game()})],
 ['ambiguous provider events',f=>f.quotes.push(...f.quotes.map(q=>({...q,eventId:'second-event'})))],
]) test(`fails closed for ${label}`,()=>{const input=fixture();modify(input);const result=rank(input);assert.equal(result.picks.length,0);assert.ok(result.excluded.length>0);assert.equal(typeof result.excluded[0].reason,'string');});

test('eight-day cutoff and generation boundaries are inclusive and expire as the clock advances',()=>{
 const input=fixture();input.now=Date.parse('2026-11-17T00:00:00Z');Object.assign(input.meta,{dataThrough:'2026-11-09',generatedAt:'2026-11-09T00:00:00Z',sourceFetchedAt:'2026-11-09T00:00:00Z'});input.quotes.forEach(q=>{q.updated='2026-11-16T23:59:00Z';q.retrievedAt='2026-11-16T23:59:00Z';});assert.equal(rank(input).picks.length,1);input.now+=1;assert.equal(rank(input).picks.length,0);
});

test('15-minute quote boundary is inclusive but next millisecond expires',()=>{const input=fixture();input.quotes.forEach(q=>q.updated='2026-11-17T11:45:00Z');assert.equal(rank(input).picks.length,1);input.now+=1;assert.equal(rank(input).picks.length,0);});

test('exact 3 percent value qualifies while a lower value and high-probability bad price do not',()=>{const input=fixture();Object.assign(input.games[0],{homeWin:.50985,awayWin:.48015});input.quotes[0].odds=100;assert.equal(rank(input).picks.length,1);input.games[0].homeWin=.50984999;input.games[0].awayWin=.48015001;assert.equal(rank(input).picks.length,0);Object.assign(input.games[0],{homeWin:.891,awayWin:.099});input.quotes[0].odds=-2000;assert.equal(rank(input).picks.length,0);});

test('duplicates collapse, latest coherent prices win, and normalized bookmaker IDs deduplicate',()=>{
 const input=fixture();const old=input.quotes.map(q=>({...q,odds:q.odds===110?200:-250,updated:'2026-11-17T11:50:00Z'}));input.quotes.push(...old,...input.quotes.map(q=>({...q,bookKey:' DraftKings '})));const result=rank(input);assert.equal(result.picks.length,1);assert.equal(result.picks[0].quote.odds,110);
});

test('conflicting simultaneous prices poison their same-book pair',()=>{const input=fixture();input.quotes.push({...input.quotes[0],odds:115});assert.equal(rank(input).picks.length,0);});

test('a latest incomplete refresh cannot silently use an older coherent pair',()=>{const input=fixture();input.quotes.push({...input.quotes[0],odds:115,updated:'2026-11-17T11:57:00Z'});assert.equal(rank(input).picks.length,0);});

test('best book is selected once per side without changing any inputs',()=>{const input=fixture();input.quotes.push(...input.quotes.map(q=>({...q,book:'FanDuel',bookKey:'fanduel',odds:q.odds===110?125:-140})));const before=JSON.stringify(input);const result=rank(input);assert.equal(result.picks.length,1);assert.equal(result.picks[0].quote.bookKey,'fanduel');assert.equal(result.picks[0].quote.odds,125);assert.equal(JSON.stringify(input),before);result.picks[0].quote.book='changed';assert.equal(input.quotes[2].book,'FanDuel');});

test('ranking is by value, then kickoff and provider event ID, and caps the result at five',()=>{const input=fixture();input.games=[];input.quotes=[];for(const [id,homeOdds,kickoff] of [['z',120,'2026-11-20T01:15:00Z'],['b',110,'2026-11-19T01:15:00Z'],['a',110,'2026-11-19T01:15:00Z'],['c',110,'2026-11-20T01:15:00Z'],['d',110,'2026-11-21T01:15:00Z'],['e',110,'2026-11-22T01:15:00Z']]){const [home,away]={z:['GB','CAR'],a:['DET','CHI'],b:['GB','CHI'],c:['CAR','DET'],d:['CAR','CHI'],e:['DET','GB']}[id];input.games.push({...game(),id,kickoff,home,away});input.quotes.push(...[quote(teamName(home),homeOdds),quote(teamName(away),-120)].map(q=>({...q,home:teamName(home),away:teamName(away),eventId:id==='a'?'provider-z':id==='b'?'provider-a':'e-'+id,start:kickoff})));}const result=rank(input);assert.deepEqual(Array.from(result.picks,p=>p.gameId),['z','b','a','c','d']);});

test('empty or malformed collections produce explicit exclusions and no fallback recommendations',()=>{for(const input of [{...fixture(),quotes:[]},{...fixture(),meta:null},{...fixture(),games:null},{}]){const result=rank(input);assert.equal(result.picks.length,0);assert.ok(result.excluded.length>0);}});

test('snapshot rechecks the original pair and deep-copies nested provenance',()=>{
 const api=core(),pick=api.rank(fixture()).picks[0];assert.equal(typeof api.snapshot,'function');pick.explanation={gameId:'g1',evidence:[{id:'source-1'}]};const saved=api.snapshot(pick,now);assert.equal(saved.recordedAt,'2026-11-17T12:00:00.000Z');assert.equal(saved.quote.odds,110);pick.game.inputs.neutralSite=true;pick.quote.odds=200;pick.meta.version='different';pick.explanation.evidence[0].id='changed';assert.equal(saved.game.inputs.neutralSite,false);assert.equal(saved.quote.odds,110);assert.equal(saved.meta.version,'winner-v1-test');assert.equal(saved.explanation.evidence[0].id,'source-1');
});

test('snapshot refuses expiry, kickoff, altered metadata, math, settlement or quote identity',()=>{
 const api=core();assert.equal(typeof api.snapshot,'function');for(const change of [p=>p.quote.tieSettlement='unknown',p=>p.quote.odds=-150,p=>p.quote.eventId='other',p=>p.game.state='in',p=>p.game.homeScore=0,p=>p.meta.dataThrough='2026-10-01',p=>p.probability=.99,p=>p.rulesVersion='other',p=>p.expiresAt='2099-01-01T00:00:00Z']){const pick=api.rank(fixture()).picks[0];change(pick);assert.throws(()=>api.snapshot(pick,now));}const pick=api.rank(fixture()).picks[0];assert.doesNotThrow(()=>api.snapshot(pick,Date.parse(pick.expiresAt)));assert.throws(()=>api.snapshot(pick,Date.parse(pick.expiresAt)+1));assert.throws(()=>api.snapshot(pick,Date.parse(pick.kickoff)));assert.throws(()=>api.snapshot(null,now));
});

const explanation=()=>({gameId:'g1',generatedAt:'2026-11-17T11:57:00Z',expiresAt:'2026-11-17T12:10:00Z',evidence:[{id:'source-1',url:'https://www.nfl.com/news/example',title:'Official status report',publishedAt:'2026-11-17T11:00:00Z',eventDate:'2026-11-17'}],supportingFactors:[{text:'Published evidence supports this factor.',citations:['source-1']}],counterarguments:[{text:'The forecast does not include every possible input.',citations:['source-1']}],missingInputs:['Confirmed lineup information']});
const explanationOptions=()=>({gameId:'g1',now,allowedSources:[{id:'source-1',url:'https://www.nfl.com/news/example'}]});

test('valid sourced explanations retain provenance as a separate deep copy',()=>{const api=core(),input=explanation();assert.equal(typeof api.validateExplanation,'function');const result=api.validateExplanation(input,explanationOptions());assert.ok(result);assert.equal(result.gameId,'g1');assert.equal(result.evidence[0].url,'https://www.nfl.com/news/example');input.evidence[0].title='changed';assert.equal(result.evidence[0].title,'Official status report');assert.equal(result.probability,undefined);});

for(const [label,change] of [
 ['wrong game',e=>e.gameId='g2'],
 ['future generation',e=>e.generatedAt='2026-11-17T12:00:01Z'],
 ['expired explanation',e=>e.expiresAt='2026-11-17T12:00:00Z'],
 ['expiration before generation',e=>e.expiresAt='2026-11-17T11:56:00Z'],
 ['impossible publication calendar',e=>e.evidence[0].publishedAt='2026-02-30T12:00:00Z'],
 ['future publication',e=>e.evidence[0].publishedAt='2026-11-17T11:58:00Z'],
 ['missing event date',e=>delete e.evidence[0].eventDate],
 ['impossible event date',e=>e.evidence[0].eventDate='2026-02-30'],
 ['missing counterarguments',e=>e.counterarguments=[]],
 ['missing inputs field',e=>delete e.missingInputs],
 ['missing evidence',e=>e.evidence=[]],
 ['unknown citation',e=>e.supportingFactors[0].citations=['made-up']],
 ['uncited supporting factor',e=>e.supportingFactors[0].citations=[]],
 ['duplicate evidence identity',e=>e.evidence.push({...e.evidence[0]})],
 ['unapproved source URL',e=>e.evidence[0].url='https://evil.test/report'],
 ['unsafe URL scheme',e=>e.evidence[0].url='javascript:alert(1)'],
 ['credential URL',e=>e.evidence[0].url='https://user:pass@www.nfl.com/news/example'],
 ['HTML content',e=>e.counterarguments[0].text='<img src=x onerror=alert(1)>'],
 ['overlong text',e=>e.supportingFactors[0].text='a'.repeat(1001)],
 ['unbounded evidence',e=>e.evidence=Array.from({length:13},(_,i)=>({...e.evidence[0],id:'s'+i}))],
 ['numeric override',e=>e.probability=.99],
 ['sparse supporting citations',e=>e.supportingFactors[0].citations=Array(1)],
 ['sparse counterargument citations',e=>e.counterarguments[0].citations=Array(1)],
 ['sparse missing inputs',e=>e.missingInputs=Array(1)],
]) test(`explanation fails closed for ${label}`,()=>{const api=core();assert.equal(typeof api.validateExplanation,'function');const input=explanation();change(input);assert.equal(api.validateExplanation(input,explanationOptions()),null);});

test('explanation requires exact source allowlisting even when URLs appear safe',()=>{const api=core();assert.equal(typeof api.validateExplanation,'function');const options=explanationOptions();options.allowedSources=[];assert.equal(api.validateExplanation(explanation(),options),null);options.allowedSources=[{id:'wrong-source',url:'https://www.nfl.com/news/example'}];assert.equal(api.validateExplanation(explanation(),options),null);options.allowedSources=['https://www.nfl.com/news/example'];assert.ok(api.validateExplanation(explanation(),options));});

test('the published winner-data schema can omit state on an unscored future game',()=>{const input=fixture();delete input.games[0].state;assert.equal(rank(input).picks.length,1);});

test('other markets do not poison the complete moneyline pair',()=>{const input=fixture();input.quotes.push(...input.quotes.map(q=>({...q,market:'spreads',line:3.5})));assert.equal(rank(input).picks.length,1);});

test('an actual third outcome invalidates a book even if outcome-count metadata says two',()=>{const input=fixture();input.quotes.push({...input.quotes[0],selection:'Draw',odds:2500});assert.equal(rank(input).picks.length,0);});

test('snapshots accept quotes expressed as exact team codes as well as canonical names',()=>{const api=core(),input=fixture();input.quotes.forEach(q=>{q.home='GB';q.away='CAR';q.selection=q.selection==='Green Bay Packers'?'GB':'CAR';});const pick=api.rank(input).picks[0];assert.equal(pick.selection,'Green Bay Packers');assert.doesNotThrow(()=>api.snapshot(pick,now));});

test('below-threshold paired prices explain the value filter rather than claiming prices are missing',()=>{const input=fixture();input.quotes[0].odds=-300;assert.equal(rank(input).picks.length,0);assert.match(rank(input).excluded[0].reason,/3%|0\.03|three percent/i);});

const aliasNames=code=>({ARI:'Arizona Cardinals',LAR:'Los Angeles Rams',LV:'Las Vegas Raiders',LAC:'Los Angeles Chargers',JAX:'Jacksonville Jaguars',WAS:'Washington Commanders'}[code]??teamName(code));
function ramsFixture(){
 const published=publishedWinnerData.games.find(g=>g.id==='2026_10_LA_ARI');assert.ok(published,'real published Rams forecast exists');
 const input=fixture(),g={...structuredClone(published),kickoff:game().kickoff,state:'pre',homeScore:null,awayScore:null};
 input.games=[g];input.teamName=aliasNames;
 input.quotes=[quote(aliasNames(g.home==='LA'?'LAR':g.home),1000),quote(aliasNames(g.away==='LA'?'LAR':g.away),1000)].map(q=>({...q,home:aliasNames(g.home==='LA'?'LAR':g.home),away:aliasNames(g.away==='LA'?'LAR':g.away)}));return input;
}

test('the real published LA forecast qualifies identically to LAR and snapshots preserve raw identity',()=>{
 const api=core(),input=ramsFixture(),aliasResult=api.rank(input);assert.equal(aliasResult.picks.length,2);
 const canonical=structuredClone(input.games[0]);if(canonical.home==='LA')canonical.home='LAR';if(canonical.away==='LA')canonical.away='LAR';
 const canonicalResult=api.rank({...input,games:[canonical]});assert.deepEqual(Array.from(aliasResult.picks,p=>[p.side,p.selection,p.probability,p.expectedReturn]),Array.from(canonicalResult.picks,p=>[p.side,p.selection,p.probability,p.expectedReturn]));
 const saved=api.snapshot(aliasResult.picks[0],now);assert.equal(saved.game.id,'2026_10_LA_ARI');assert.equal(saved.game.home,input.games[0].home);assert.equal(saved.game.away,input.games[0].away);assert.ok([saved.home,saved.away].includes('LA'));assert.ok([saved.game.home,saved.game.away].includes('LA'));
});

test('alias and canonical quote identities deduplicate as one event and side',()=>{
 const input=ramsFixture(),aliasQuotes=input.quotes.map(q=>({...q,home:input.games[0].home,away:input.games[0].away,selection:q.selection==='Los Angeles Rams'?'LA':'ARI'}));
 input.quotes.push(...aliasQuotes,...aliasQuotes.map(q=>({...q,home:q.home==='LA'?'LAR':q.home,away:q.away==='LA'?'LAR':q.away,selection:q.selection==='LA'?'LAR':q.selection})));
 assert.equal(rank(input).picks.length,2);
});

test('alias-equivalent forecasts with different IDs are ambiguous',()=>{
 const input=ramsFixture(),canonical={...input.games[0],id:'canonical-copy'};if(canonical.home==='LA')canonical.home='LAR';if(canonical.away==='LA')canonical.away='LAR';input.games.push(canonical);
 const result=rank(input);assert.equal(result.picks.length,0);assert.equal(result.excluded.length,2);assert.ok(result.excluded.every(row=>row.code==='ambiguous-forecast'));
});

test('provider events expressed with alias or canonical codes remain ambiguous across event IDs',()=>{
 const input=ramsFixture();input.quotes=input.quotes.map(q=>({...q,home:input.games[0].home,away:input.games[0].away,selection:q.selection==='Los Angeles Rams'?'LA':'ARI'}));
 input.quotes.push(...input.quotes.map(q=>({...q,eventId:'second-event',home:q.home==='LA'?'LAR':q.home,away:q.away==='LA'?'LAR':q.away,selection:q.selection==='LA'?'LAR':q.selection})));
 const result=rank(input);assert.equal(result.picks.length,0);assert.equal(result.excluded[0].code,'ambiguous-event');
});

test('a matchup cannot play itself through LA and LAR aliases',()=>{const input=ramsFixture();Object.assign(input.games[0],{home:'LA',away:'LAR'});input.quotes=input.quotes.map(q=>({...q,home:'LA',away:'LAR',selection:q.selection==='Los Angeles Rams'?'LA':'LAR'}));const result=rank(input);assert.equal(result.picks.length,0);assert.equal(result.excluded[0].code,'game-unavailable');});

for(const [alias,canonical] of [['LA','LAR'],['STL','LAR'],['OAK','LV'],['SD','LAC'],['JAC','JAX'],['WSH','WAS']])test(`explicit source alias ${alias} matches canonical ${canonical} prices`,()=>{
 const input=fixture();input.teamName=aliasNames;input.games[0].home=alias;input.quotes.forEach(q=>{q.home=canonical;if(q.selection==='Green Bay Packers')q.selection=canonical;});const result=rank(input);assert.equal(result.picks.length,1);assert.equal(result.picks[0].home,alias);assert.equal(result.picks[0].selection,aliasNames(canonical));assert.doesNotThrow(()=>core().snapshot(result.picks[0],now));
});

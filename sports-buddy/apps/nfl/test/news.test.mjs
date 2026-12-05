import test from 'node:test';
import assert from 'node:assert/strict';
import {validateDigest,insightsForWeek,insightsForGame} from '../src/news.js';
import {formatDateLabel} from '../src/dates.js';
const digest=()=>({schemaVersion:1,reviewedAt:'2026-10-12T18:00:00Z',season:2026,week:6,scope:'context-only',insights:[{id:'line-change',title:'Line continuity watch',teamCodes:['LAC','KC'],category:'offensive-line',summary:'A tackle change was reported.',whyItMatters:'Pressure could matter; starters are not confirmed.',confidence:'medium',status:'watch',expiresAt:'2026-10-19T12:00:00Z',scoreAdjustment:null,stats:[{label:'Sacks allowed',value:'17',cutoff:'2026-10-11'}],sources:[{title:'Team report',url:'https://www.chargers.com/news/example',publishedAt:'2026-10-12',eventDate:'2026-10-11',fact:'A tackle change was reported.'}]}]});
test('news appears only for the relevant week, teams and unexpired review',()=>{
  const data=validateDigest(digest()),now=new Date('2026-10-13T18:00:00Z');
  assert.equal(insightsForWeek(data,2026,6,now).length,1);
  assert.equal(insightsForWeek(data,2026,5,now).length,0);
  assert.equal(insightsForWeek(data,2025,6,now).length,0);
  assert.equal(insightsForGame(data,{season:2026,week:6,home:'KC',away:'LAC'},now).length,1);
  assert.equal(insightsForGame(data,{season:2026,week:6,home:'NE',away:'BUF'},now).length,0);
  assert.equal(insightsForWeek(data,2026,6,new Date('2026-10-19T12:00:00Z')).length,0);
  assert.equal(insightsForWeek(data,2026,6,new Date('2026-10-12T17:59:59Z')).length,0);
});
test('news cannot carry hidden score adjustments or unsafe article links',()=>{
  const adjusted=digest();adjusted.insights[0].scoreAdjustment=-3;assert.throws(()=>validateDigest(adjusted));
  const unsafe=digest();unsafe.insights[0].sources[0].url='javascript:alert(1)';assert.throws(()=>validateDigest(unsafe));
  const noDate=digest();noDate.insights[0].sources[0].publishedAt='unknown';assert.throws(()=>validateDigest(noDate));
});
test('invalid digests fail visibly and a valid empty review is allowed',()=>{
  assert.throws(()=>validateDigest({}));
  const duplicates=digest();duplicates.insights.push(structuredClone(duplicates.insights[0]));assert.throws(()=>validateDigest(duplicates));
  const empty=digest();empty.insights=[];assert.deepEqual(insightsForWeek(validateDigest(empty),2026,6,new Date('2026-10-13')),[]);
});
test('an undated source needs an honest retrieval date rather than an invented publication date',()=>{
  const data=digest(),source=data.insights[0].sources[0];source.publishedAt=null;
  assert.throws(()=>validateDigest(data));
  source.retrievedAt='2026-10-12T17:00:00Z';assert.equal(validateDigest(data).insights[0].sources[0].publishedAt,null);
  source.retrievedAt='2026-10-13T17:00:00Z';assert.throws(()=>validateDigest(data));
});
test('date-only evidence keeps the stated calendar day in Detroit',()=>{
  assert.equal(formatDateLabel('2026-10-09','America/Detroit'),'Oct 9, 2026');
  assert.equal(formatDateLabel('2026-10-18','America/Detroit'),'Oct 18, 2026');
  assert.equal(formatDateLabel('2026-10-09T02:00:00Z','America/Detroit'),'Oct 8, 2026');
});
test('impossible calendar dates cannot silently normalize into a later day',()=>{
  const data=digest();data.insights[0].sources[0].eventDate='2026-02-31';assert.throws(()=>validateDigest(data));
  const later=digest();later.insights[0].expiresAt='2026-10-32T12:00:00Z';assert.throws(()=>validateDigest(later));
});

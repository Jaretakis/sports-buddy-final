import test from 'node:test';
import assert from 'node:assert/strict';
import {generateSlate, gradePicks, createRecord, validateRecord, outcomeLabel,forecastGames} from '../src/engine.js';

const prediction={homeScore:25.5,awayScore:20.5,homeWin:.79,awayWin:.2,tie:.01,homeRange:[12,39],awayRange:[7,34],marginStd:13,totalStd:14};
const first={id:'2026_06_BUF_LA',season:2026,week:6,home:'LA',away:'BUF',kickoff:'2026-10-18T17:00:00Z',homeScore:null,awayScore:null,venue:'Test Stadium',predictions:{baseline:prediction}};
const second={...first,id:'2026_06_NYJ_PIT',home:'PIT',away:'NYJ',predictions:{baseline:{...prediction,homeWin:.59,awayWin:.4,tie:.01}}};
const games=[first,second];
const recordInput=()=>({title:'My Week 6 picks',season:2026,week:6,model:'baseline',modelVersion:'test-v1',dataThrough:'2026-10-12',...generateSlate(games,'baseline',()=>.1),type:'generated'});

test('simulation samples all three outcomes and uses the chosen model',()=>{
  assert.equal(generateSlate([first],'baseline',()=>.1).picks[first.id],'home');
  assert.equal(generateSlate([first],'baseline',()=>.8).picks[first.id],'away');
  assert.equal(generateSlate([first],'baseline',()=>.999).picks[first.id],'tie');
});
test('generated snapshots cannot change when the source forecast changes',()=>{
  const source=structuredClone(first),result=generateSlate([source],'baseline',()=>.1);
  source.predictions.baseline.homeScore=99;
  assert.equal(result.games[0].prediction.homeScore,25.5);
});
test('bad probabilities and unavailable models stop generation',()=>{
  for(const homeWin of [-.1,1.5,NaN])assert.throws(()=>generateSlate([{...first,predictions:{baseline:{...prediction,homeWin}}}],'baseline'));
  assert.throws(()=>generateSlate([{...first,predictions:{baseline:{...prediction,homeWin:.5}}}],'baseline'));
  assert.throws(()=>generateSlate(games,'unknown'));
});
test('grading compares chosen outcomes to favorites with a hand-computed result',()=>{
  const slate=generateSlate(games,'baseline',()=>.1);
  const grade=gradePicks(slate.games,{[first.id]:'away',[second.id]:'home'});
  assert.equal(grade.score,57); // floor(100 * (.20+.59) / (.79+.59))
  assert.equal(grade.letter,'F');
  assert.equal(grade.risks.length,1);
  assert.equal(grade.risks[0].probability,.2);
});
test('favorites receive 100 and incomplete choices have no grade',()=>{
  const slate=generateSlate(games,'baseline',()=>.1);
  assert.equal(gradePicks(slate.games,slate.picks).score,100);
  assert.equal(gradePicks(slate.games,{[first.id]:'home'}).score,null);
  assert.equal(gradePicks(slate.games,{}).completed,0);
  assert.throws(()=>gradePicks(slate.games,{[first.id]:'GB'}));
});
test('complete generated and custom picks create independent valid saved records',()=>{
  const input=recordInput(),a=createRecord(input),b=createRecord({...input,type:'custom',title:'  My custom picks  '});
  assert.notEqual(a.id,b.id);
  assert.equal(b.title,'My custom picks');
  input.games[0].prediction.homeScore=99;
  assert.equal(a.games[0].prediction.homeScore,25.5);
  assert.deepEqual(validateRecord(JSON.parse(JSON.stringify(a))),a);
  assert.equal(outcomeLabel(a.games[0],'away'),'BUF');
  assert.equal(outcomeLabel(a.games[0],'tie'),'Tie');
});
test('saving rejects incomplete or mismatched weeks and invalid score snapshots',()=>{
  const input=recordInput();
  assert.throws(()=>createRecord({...input,picks:{}}));
  assert.throws(()=>createRecord({...input,week:7}));
  assert.throws(()=>createRecord({...input,games:[input.games[0],input.games[0]]}));
  assert.throws(()=>createRecord({...input,picks:{...input.picks,other:'home'}}));
  assert.throws(()=>createRecord({...input,title:'x'.repeat(101)}));
  assert.throws(()=>createRecord({...input,dataThrough:''}));
  input.games[0].prediction.homeScore=-1;
  assert.throws(()=>createRecord(input));
});
test('saved model dates reject impossible calendar days',()=>{
  const input=recordInput();
  assert.throws(()=>createRecord({...input,dataThrough:'2026-02-31'}));
  const saved=createRecord(input);saved.dataThrough='2026-02-31';
  assert.throws(()=>validateRecord(saved));
});
test('matchup and alert contexts preserve a reopened forecast over current data',()=>{
  const old=generateSlate(games,'baseline',()=>.1),fresh=generateSlate(games,'baseline',()=>.1);
  old.games[0].prediction.homeScore=17;
  assert.equal(forecastGames({reopened:old,generated:fresh,custom:fresh})[0].prediction.homeScore,17);
  assert.equal(forecastGames({reopened:null,generated:old,custom:fresh})[0].prediction.homeScore,17);
  assert.equal(forecastGames({reopened:null,generated:null,custom:fresh})[0].prediction.homeScore,25.5);
});

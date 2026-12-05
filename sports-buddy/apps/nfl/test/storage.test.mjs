import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore, STORAGE_KEY} from '../src/storage.js';
import {createRecord, generateSlate} from '../src/engine.js';
const fixture=()=>createRecord({title:'Bills week',season:2026,week:6,model:'baseline',modelVersion:'v1',dataThrough:'2026-10-12',type:'generated',...generateSlate([{id:'g1',season:2026,week:6,home:'BUF',away:'KC',kickoff:null,homeScore:null,awayScore:null,predictions:{baseline:{homeScore:24,awayScore:21,homeWin:.6,awayWin:.39,tie:.01,homeRange:[10,38],awayRange:[7,35],marginStd:13,totalStd:14}}}],'baseline',()=>.1)});
function memory(){const values=new Map();return {getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};}
test('saving and reopening after a new store preserves exact predictions',()=>{
  const storage=memory(),record=fixture();createStore(storage).save(record);
  const reopened=createStore(storage).list();assert.equal(reopened.length,1);assert.deepEqual(reopened[0],record);
  reopened[0].games[0].prediction.homeScore=100;
  assert.equal(createStore(storage).list()[0].games[0].prediction.homeScore,24);
});
test('rename and delete only change their target record',()=>{
  const store=createStore(memory()),a=fixture(),b=fixture();store.save(a);store.save(b);
  store.rename(a.id,'  Sunday picks  ');
  assert.equal(store.list().find(x=>x.id===a.id).title,'Sunday picks');
  assert.equal(store.list().find(x=>x.id===b.id).title,b.title);
  store.delete(a.id);assert.deepEqual(store.list(),[b]);
});
test('corrupt storage is reported without overwriting the stored content',()=>{
  const storage=memory();storage.setItem(STORAGE_KEY,'invalid JSON');
  assert.throws(()=>createStore(storage).list());
  assert.throws(()=>createStore(storage).save(fixture()));
  assert.equal(storage.getItem(STORAGE_KEY),'invalid JSON');
});
test('storage failures and invalid names are reported without claiming save success',()=>{
  const storage=memory(),store=createStore(storage),a=fixture();store.save(a);
  assert.throws(()=>store.rename(a.id,''));assert.equal(store.list()[0].title,'Bills week');
  assert.throws(()=>createStore({getItem:()=>null,setItem:()=>{throw new Error('Quota exceeded');}}).save(a));
});
test('imports an exported record while keeping existing rows and exact forecasts',()=>{
  const storage=memory(),store=createStore(storage),existing=fixture(),exported=fixture();
  exported.title='Imported forecast';exported.id=existing.id;exported.games[0].prediction.homeScore=27.25;
  store.save(existing);
  const added=store.importRecords(exported);
  assert.equal(added.length,1);assert.notEqual(added[0].id,existing.id);
  const rows=store.list();assert.equal(rows.length,2);
  assert.equal(rows.find(row=>row.title==='Bills week').id,existing.id);
  assert.equal(rows.find(row=>row.title==='Imported forecast').games[0].prediction.homeScore,27.25);
});
test('imports wrapped backups atomically through the record validator',()=>{
  const storage=memory(),store=createStore(storage),record=fixture();
  const backup={format:'nfl-buddy-picks-v1',records:[record]};
  assert.equal(store.importRecords(backup).length,1);
  const before=storage.getItem(STORAGE_KEY);
  assert.throws(()=>store.importRecords({format:'nfl-buddy-picks-v1',records:[record,{bad:true}]}));
  assert.equal(storage.getItem(STORAGE_KEY),before);
});

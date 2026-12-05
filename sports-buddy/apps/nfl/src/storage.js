import {validateRecord,normalizeTitle} from './engine.js';
export const STORAGE_KEY='nfl-buddy-local:saves:v1';
export const BACKUP_FORMAT='nfl-buddy-picks-v1';
function newId(existing){
  let id;
  do{id=typeof crypto?.randomUUID==='function'?crypto.randomUUID():`${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;}while(existing.has(id));
  return id;
}
function backupRecords(payload){
  const rows=payload&&typeof payload==='object'&&!Array.isArray(payload)&&payload.format===BACKUP_FORMAT?payload.records:payload;
  if(!Array.isArray(rows)&&rows?.schemaVersion===1)return [validateRecord(rows)];
  if(!Array.isArray(rows))throw new Error('Choose an NFL Buddy JSON backup.');
  if(!rows.length)throw new Error('This NFL Buddy backup does not contain any saved pick sets.');
  const checked=rows.map(validateRecord),ids=new Set();
  for(const row of checked){if(ids.has(row.id))throw new Error('This NFL Buddy backup contains duplicate pick-set IDs.');ids.add(row.id);}
  return checked;
}
export function createStore(storage){
  function list(){
    const raw=storage.getItem(STORAGE_KEY);if(raw===null)return [];
    try{
      const parsed=JSON.parse(raw);if(!Array.isArray(parsed))throw Error();
      const rows=parsed.map(validateRecord),ids=new Set(rows.map(x=>x.id));
      if(ids.size!==rows.length)throw Error();
      return rows.sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
    }catch{throw new Error('Your saved picks could not be read. The stored data has been left intact.');}
  }
  const write=rows=>storage.setItem(STORAGE_KEY,JSON.stringify(rows));
  return {
    list,
    save(record){const checked=validateRecord(record),rows=list();const index=rows.findIndex(row=>row.id===checked.id);if(index>=0)rows[index]=checked;else rows.push(checked);write(rows);return checked;},
    importRecords(payload){
      const incoming=backupRecords(payload),rows=list(),ids=new Set(rows.map(row=>row.id)),added=[];
      for(const record of incoming){const checked=validateRecord(record);const value=ids.has(checked.id)?{...checked,id:newId(ids)}:checked;ids.add(value.id);added.push(value);}
      write([...rows,...added]);return added;
    },
    rename(id,title){const name=normalizeTitle(title),rows=list(),row=rows.find(row=>row.id===id);if(!row)throw new Error('That saved pick set was not found.');row.title=name;write(rows);},
    delete(id){const rows=list();if(!rows.some(row=>row.id===id))throw new Error('That saved pick set was not found.');write(rows.filter(row=>row.id!==id));}
  };
}

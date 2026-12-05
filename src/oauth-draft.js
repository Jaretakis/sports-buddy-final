import {parseBracket} from '../supabase/functions/_shared/snapshot.js';
const KEY='bracket-buddy-oauth-draft-v1';
export function saveOAuthDraft(storage,record,userId=null){
  storage.removeItem(KEY);
  if(record)storage.setItem(KEY,JSON.stringify({version:1,userId,record:parseBracket(record)}));
}
export function takeOAuthDraft(storage,userId){
  const raw=storage.getItem(KEY);storage.removeItem(KEY);
  if(!raw)return null;
  try{
    const draft=JSON.parse(raw);
    if(draft.version!==1||(draft.userId!==null&&draft.userId!==userId))return null;
    return parseBracket(draft.record);
  }catch{return null;}
}

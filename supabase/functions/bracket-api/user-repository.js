const metadata='id,title,season,model,schema_version,created_at,updated_at';
export function createUserRepository(client){
  async function result(query){const {data,error}=await query;if(error)throw Error('Database request failed');return data;}
  const list=table=>result(client.from(table).select(metadata).order('created_at',{ascending:false}));
  const get=(table,id)=>result(client.from(table).select('*').eq('id',id).maybeSingle());
  const rename=(table,id,title)=>result(client.from(table).update({title,updated_at:new Date().toISOString()}).eq('id',id).select('*').maybeSingle());
  const remove=async(table,id)=>(await result(client.from(table).delete().eq('id',id).select('id'))).length===1;
  return {
    isOwner:()=>result(client.rpc('is_app_owner')),
    listOwn:()=>list('saved_brackets'),getOwn:id=>get('saved_brackets',id),
    createOwn:(record,userId)=>result(client.from('saved_brackets').insert({...record,user_id:userId}).select('*').single()),
    renameOwn:(id,title)=>rename('saved_brackets',id,title),deleteOwn:id=>remove('saved_brackets',id),
    updateOwn:(id,record)=>result(client.from('saved_brackets').update({title:record.title,season:record.season,model:record.model,schema_version:record.schema_version,snapshot:record.snapshot,updated_at:new Date().toISOString()}).eq('id',id).select('*').maybeSingle()),
    listFeatured:()=>list('featured_brackets'),getFeatured:id=>get('featured_brackets',id),
    async featureOwn(savedId,title,userId){
      const saved=await get('saved_brackets',savedId);if(!saved)return null;
      const {season,model,schema_version,snapshot}=saved;
      return result(client.from('featured_brackets').insert({title,season,model,schema_version,snapshot,published_by:userId}).select('*').single());
    },
    renameFeatured:(id,title)=>rename('featured_brackets',id,title),deleteFeatured:id=>remove('featured_brackets',id)
  };
}

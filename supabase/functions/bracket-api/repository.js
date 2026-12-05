const metadata='id,title,season,model,schema_version,created_at,updated_at';
export function createRepository(client){
  const table=()=>client.from('part_a_brackets');
  async function result(query){const {data,error}=await query;if(error)throw Error('Database request failed');return data;}
  return {
    list:()=>result(table().select(metadata).order('created_at',{ascending:false})),
    get:id=>result(table().select('*').eq('id',id).maybeSingle()),
    create:record=>result(table().insert(record).select('*').single()),
    rename:(id,title)=>result(table().update({title,updated_at:new Date().toISOString()}).eq('id',id).select('*').maybeSingle()),
    remove:async id=>(await result(table().delete().eq('id',id).select('id'))).length===1
  };
}

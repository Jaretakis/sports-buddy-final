import {parseBracket,parseTitle} from '../_shared/snapshot.js';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
async function jsonBody(request,limit=262144){
  if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))throw {status:400,message:'Use application/json.'};
  const reader=request.body?.getReader();if(!reader)throw {status:400,message:'A JSON body is required.'};
  const chunks=[];let size=0;
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw {status:413,message:limit===262144?'Bracket is too large.':'Analysis request is too large.'};}chunks.push(value);}
  const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw {status:400,message:'Invalid JSON.'};}
}
/** @typedef {{analyze:(userId:string,body:any)=>Promise<any>}} AnalysisService */
/** @param {{authenticate: (token:string)=>Promise<{id:string}|null>,repositoryFor:(token:string)=>any,commit:string,origins?:string[],logger?:(entry:any)=>void,analysisService?:AnalysisService,sportsAnalysisService?:AnalysisService,oddsService?:{query:(userId:string,params:URLSearchParams)=>Promise<any>}}} options */
export function createUserHandler({authenticate,repositoryFor,commit,origins=[],logger=()=>{},oddsService,analysisService,sportsAnalysisService}){
  return async request=>{
    const requestId=crypto.randomUUID(),origin=request.headers.get('origin');
    const headers={'Content-Type':'application/json','Cache-Control':'no-store','X-Request-ID':requestId,'Vary':'Origin'};
    if(origin&&origins.includes(origin))headers['Access-Control-Allow-Origin']=origin;
    const pathname=new URL(request.url).pathname;
    const prefix=['/functions/v1/bracket-api','/bracket-api'].find(value=>pathname.startsWith(value+'/'));
    const route=prefix?pathname.slice(prefix.length):pathname;
    const reply=(value,status=200,extra={})=>{
      logger({requestId,method:request.method,route:route.replace(/\/[0-9a-f-]{36}$/i,'/:id'),status});
      return new Response(JSON.stringify(value),{status,headers:{...headers,...extra}});
    };
    const error=(message,status)=>reply({error:{code:String(status),message}},status);
    if(request.method==='GET'&&route==='/api/version')return reply({commit});
    if(request.method==='OPTIONS')return origin&&origins.includes(origin)?reply(null,200,{'Access-Control-Allow-Methods':'GET,POST,PATCH,DELETE,OPTIONS','Access-Control-Allow-Headers':'Content-Type,Authorization','Access-Control-Max-Age':'600'}):error('Origin is not allowed.',403);
    try{
      const header=request.headers.get('authorization');
      const token=header?.startsWith('Bearer ')?header.slice(7):null;
      const user=token?await authenticate(token):null;
      if(!user)return reply({error:{code:'401',message:'Sign in with Google to access your brackets.'}},401,{'WWW-Authenticate':'Bearer'});
      if(origin&&!origins.includes(origin))return error('Origin is not allowed.',403);
      if(route==='/api/odds'){
        if(request.method!=='GET')return error('Method is not allowed.',405);
        if(!oddsService)return error('The odds service is unavailable. Try again later.',503);
        return reply(await oddsService.query(user.id,new URL(request.url).searchParams));
      }
      if(route==='/api/nfl/analysis'||route==='/api/sports/analysis'){
        if(request.method!=='POST')return error('Method is not allowed.',405);
        const label=route==='/api/nfl/analysis'?'NFL':'Sports';
        const service=label==='NFL'?analysisService:sportsAnalysisService;
        if(!service)return error(label+' analysis is unavailable.',503);
        const body=await jsonBody(request,4096);
        try{return reply(await service.analyze(user.id,body));}
        catch(e){return error(e.status===400?`The ${label} selection request is invalid.`:label+' analysis is unavailable.',e.status===400?400:503);}
      }
      const repo=repositoryFor(token);
      if(route==='/api/me')return request.method==='GET'?reply({id:user.id,is_owner:await repo.isOwner()}):error('Method is not allowed.',405);
      const match=route.match(/^\/api\/(brackets|featured)(?:\/([^/]+))?$/);
      if(!match)return error('Route not found.',404);
      const featured=match[1]==='featured',id=match[2],method=request.method;
      if(id&&!UUID.test(id))return error('Invalid bracket id.',400);
      if(!['GET','POST','PATCH','DELETE'].includes(method))return error('Method is not allowed.',405);
      if(featured&&method!=='GET'&&!await repo.isOwner())return error('Only the owner can manage featured brackets.',403);
      if(method==='GET'){
        const data=id?await (featured?repo.getFeatured(id):repo.getOwn(id)):await (featured?repo.listFeatured():repo.listOwn());
        return data===null?error('Bracket not found.',404):reply(data);
      }
      if(method==='POST'&&!id){
        const data=await jsonBody(request);let record;
        if(featured){
          let title;try{title=parseTitle(data.title);}catch{return error('Use a title between 1 and 100 characters.',400);}
          if(!UUID.test(data.saved_bracket_id??''))return error('Invalid saved bracket id.',400);
          record=await repo.featureOwn(data.saved_bracket_id,title,user.id);
        }else{
          let parsed;try{parsed=parseBracket(data);}catch{return error('Invalid bracket snapshot or title.',400);}
          record=await repo.createOwn(parsed,user.id);
        }
        return record?reply(record,201):error('Bracket not found.',404);
      }
      if(method==='PATCH'&&id){
        const data=await jsonBody(request);
        if(featured&&data&&typeof data==='object'&&!Array.isArray(data)&&Object.prototype.hasOwnProperty.call(data,'snapshot'))return error('Featured brackets support title-only edits.',400);
        if(!featured&&data&&typeof data==='object'&&!Array.isArray(data)&&Object.prototype.hasOwnProperty.call(data,'snapshot')){
          let parsed;try{parsed=parseBracket(data);}catch{return error('Invalid bracket snapshot or title.',400);}
          const record=await repo.updateOwn(id,parsed);
          return record?reply(record):error('Bracket not found.',404);
        }
        let title;try{title=parseTitle(data?.title);}catch{return error('Use a title between 1 and 100 characters.',400);}
        const record=await (featured?repo.renameFeatured(id,title):repo.renameOwn(id,title));
        return record?reply(record):error('Bracket not found.',404);
      }
      if(method==='DELETE'&&id)return await (featured?repo.deleteFeatured(id):repo.deleteOwn(id))?reply({deleted:true}):error('Bracket not found.',404);
      return error('Method is not allowed.',405);
    }catch(e){return error(e.status?e.message:'The saved-bracket service is unavailable. Try again.',e.status??503);}
  };
}

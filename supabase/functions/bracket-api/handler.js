import {parseBracket,parseTitle} from '../_shared/snapshot.js';
const MAX_BYTES=256*1024;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
async function sameSecret(a,b){
  const encode=new TextEncoder();
  const [x,y]=await Promise.all([a,b].map(v=>crypto.subtle.digest('SHA-256',encode.encode(v))));
  const p=new Uint8Array(x),q=new Uint8Array(y);let difference=0;
  for(let i=0;i<p.length;i++)difference|=p[i]^q[i];return difference===0;
}
async function authorized(header,username,password){
  if(!username||!password||!header?.startsWith('Basic '))return false;
  try{
    const raw=atob(header.slice(6)),decoded=new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(raw,c=>c.charCodeAt(0)));
    const colon=decoded.indexOf(':');if(colon<0)return false;
    const [userOK,passOK]=await Promise.all([sameSecret(decoded.slice(0,colon),username),sameSecret(decoded.slice(colon+1),password)]);
    return userOK&&passOK;
  }catch{return false;}
}
async function body(request){
  if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))throw {status:400,message:'Use application/json.'};
  const reader=request.body?.getReader();if(!reader)throw {status:400,message:'A JSON body is required.'};
  const chunks=[];let size=0;
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BYTES){await reader.cancel();throw {status:413,message:'Bracket is too large.'};}chunks.push(value);}
  const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw {status:400,message:'Invalid JSON.'};}
}
/**
 * @param {{username?: string, password?: string, repository: any, commit: string,
 * origins?: string[], logger?: (entry: {requestId: string, method: string, route: string, status: number}) => void}} options
 */
export function createHandler({username,password,repository,commit,origins=[],logger=()=>{}}){
  return async request=>{
    const requestId=crypto.randomUUID();
    const origin=request.headers.get('origin');
    const headers={'Content-Type':'application/json','Cache-Control':'no-store','X-Request-ID':requestId,'Vary':'Origin'};
    if(origin&&origins.includes(origin))headers['Access-Control-Allow-Origin']=origin;
    const respond=(value,status=200,extra={})=>{
      logger({requestId,method:request.method,route:route.replace(/\/[0-9a-f-]{36}$/i,'/:id'),status});
      return new Response(JSON.stringify(value),{status,headers:{...headers,...extra}});
    };
    const path=new URL(request.url).pathname;
    const prefix='/functions/v1/bracket-api';
    const route=path.startsWith(prefix+'/')?path.slice(prefix.length):path;
    const error=(message,status)=>respond({error:{message}},status);
    if(request.method==='OPTIONS'){
      if(!origin||!origins.includes(origin))return error('Origin is not allowed.',403);
      return respond(null,200,{'Access-Control-Allow-Methods':'GET,POST,PATCH,DELETE,OPTIONS','Access-Control-Allow-Headers':'Content-Type,Authorization','Access-Control-Max-Age':'600'});
    }
    if(request.method==='GET'&&route==='/api/version')return respond({commit});
    if(!await authorized(request.headers.get('authorization'),username,password))return respond({error:{message:'Connect with the shared username and password.'}},401,{'WWW-Authenticate':'Basic realm="Bracket Buddy", charset="UTF-8"'});
    if(origin&&!origins.includes(origin))return error('Origin is not allowed.',403);
    try{
      if(route==='/api/brackets'){
        if(request.method==='GET')return respond(await repository.list());
        if(request.method==='POST'){
          let record;const data=await body(request);
          try{record=parseBracket(data);}catch{return error('Invalid bracket snapshot or title.',400);}
          return respond(await repository.create(record),201);
        }
        return error('Method is not allowed.',405);
      }
      const match=route.match(/^\/api\/brackets\/([^/]+)$/);
      if(match){
        const id=match[1];if(!UUID.test(id))return error('Invalid bracket id.',400);
        if(request.method==='GET'){const record=await repository.get(id);return record?respond(record):error('Bracket not found.',404);}
        if(request.method==='PATCH'){
          const data=await body(request);let title;
          try{title=parseTitle(data?.title);}catch{return error('Use a title between 1 and 100 characters.',400);}
          const record=await repository.rename(id,title);return record?respond(record):error('Bracket not found.',404);
        }
        if(request.method==='DELETE')return await repository.remove(id)?respond({deleted:true}):error('Bracket not found.',404);
        return error('Method is not allowed.',405);
      }
      return error('Route not found.',404);
    }catch(e){return error(e.status?e.message:'The saved-bracket service is unavailable. Try again.',e.status??503);}
  };
}

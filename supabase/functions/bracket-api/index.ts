import {createClient} from 'npm:@supabase/supabase-js@2.117.3';
import {createUserHandler} from './user-handler.js';
import {createUserRepository} from './user-repository.js';
import {createOddsRepository} from './odds-repository.js';
import {createOddsService} from './odds-service.js';
import {commit} from './version.js';

// Bracket queries retain the caller's RLS token; service-role access is only for odds cache/quota RPCs.
const url=Deno.env.get('SUPABASE_URL')!;
const key=Deno.env.get('SUPABASE_ANON_KEY')!;
const serviceRoleKey=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const oddsApiKey=Deno.env.get('ODDS_API_KEY');
const options={auth:{persistSession:false,autoRefreshToken:false}};
const oddsService=serviceRoleKey&&oddsApiKey?createOddsService({
  apiKey:oddsApiKey,
  repository:createOddsRepository(createClient(url,serviceRoleKey,options)),
}):undefined;
Deno.serve(createUserHandler({
  async authenticate(token:string){
    const {data,error}=await createClient(url,key,options).auth.getUser(token);
    return error||!data.user?null:{id:data.user.id};
  },
  repositoryFor(token:string){
    return createUserRepository(createClient(url,key,{...options,global:{headers:{Authorization:'Bearer '+token}}}));
  },
  origins:(Deno.env.get('ALLOWED_ORIGINS')??'').split(',').map(v=>v.trim()).filter(Boolean),
  commit,
  oddsService,
  logger:entry=>console.log(JSON.stringify(entry))
}));

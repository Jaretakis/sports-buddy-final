import {createClient} from 'npm:@supabase/supabase-js@2.117.3';
import {createUserHandler} from './user-handler.js';
import {createUserRepository} from './user-repository.js';
import {createOddsRepository} from './odds-repository.js';
import {createOddsService} from './odds-service.js';
import {createNFLAnalysisRepository} from './nfl-analysis-repository.js';
import {createNFLAnalysisService} from './nfl-analysis-service.js';
import {createNFLAgent} from './nfl-agent.js';
import './nfl-assets/market-core.js';
import './nfl-assets/nfl-settlement.js';
import './nfl-assets/nfl-recommender.js';
import forecast from './nfl-assets/winner-data.json' with {type:'json'};
import news from './nfl-assets/news-insights.json' with {type:'json'};
import {commit} from './version.js';

// Private bracket queries use the caller's token. Only odds and quota operations use the service role.
const url=Deno.env.get('SUPABASE_URL')!;
const key=Deno.env.get('SUPABASE_ANON_KEY')!;
const serviceRoleKey=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const oddsApiKey=Deno.env.get('ODDS_API_KEY');
const options={auth:{persistSession:false,autoRefreshToken:false}};
const serviceClient=serviceRoleKey?createClient(url,serviceRoleKey,options):null;
const budget=serviceClient?createNFLAnalysisRepository(serviceClient):null;
const {NFLRecommender}=globalThis as typeof globalThis & {NFLRecommender:{reviewedNews(digest:unknown):unknown[]}};
const oddsService=serviceClient&&oddsApiKey?createOddsService({
  apiKey:oddsApiKey,
  repository:createOddsRepository(serviceClient),
}):undefined;
const analysisService=createNFLAnalysisService({
  loadForecasts:async()=>forecast,
  loadQuotes:async(userId:string)=>oddsService?.query(userId,new URLSearchParams({sport:'nfl'})),
  loadNews:async()=>NFLRecommender.reviewedNews(news),
  reserveBudget:budget?.reserveBudget,
  explain:createNFLAgent({apiKey:Deno.env.get('OPENAI_API_KEY'),model:Deno.env.get('OPENAI_MODEL')}),
});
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
  analysisService,
  logger:entry=>console.log(JSON.stringify(entry))
}));

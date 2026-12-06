import '../../sports-buddy/src/market-core.js';
import '../../sports-buddy/src/nfl-settlement.js';
import '../../sports-buddy/src/nfl-recommender.js';
import {createUserHandler} from '../../supabase/functions/bracket-api/user-handler.js';
import {createNFLAnalysisService} from '../../supabase/functions/bracket-api/nfl-analysis-service.js';
export const now=Date.parse('2026-12-06T15:00:00Z'), updated='2026-12-06T14:59:00Z';
export const selected={eventId:'event-1',selection:'Detroit Lions',market:'h2h',line:null,bookKey:'draftkings',question:''};
export const home='Detroit Lions',away='Green Bay Packers',start='2026-12-07T18:00:00Z';
export const outcomes=[{name:home,price:110},{name:away,price:-120}];
export function board(outcomeList=outcomes) {
  return {fetchedAt:new Date(now).toISOString(),data:[{id:selected.eventId,sport_key:'americanfootball_nfl',home_team:home,away_team:away,commence_time:start,
    bookmakers:[{key:'draftkings',title:'DraftKings',markets:[{key:'h2h',last_update:updated,outcomes:structuredClone(outcomeList)}]}]}]};
}
export const forecast={schemaVersion:1,meta:{version:'fixture-v1',selectedModel:'fixture',calibrated:false,dataThrough:'2026-12-05',
  trainingThrough:'2025-12-31',calibrationThrough:null,sourceFetchedAt:'2026-12-06T12:00:00Z',generatedAt:'2026-12-06T13:00:00Z'},
  games:[{id:'fixture-game',home:'DET',away:'GB',kickoff:start,homeWin:.58,awayWin:.41,tie:.01,inputs:{homeGames:9,awayGames:8}}]};
export function handler(overrides={},disabled=false) {
  const analysisService=disabled?undefined:createNFLAnalysisService({loadForecasts:async()=>forecast,loadNews:async()=>[],loadQuotes:async()=>board(),clock:()=>now,...overrides});
  return createUserHandler({authenticate:async t=>t==='valid'?{id:'private-account-id'}:null,repositoryFor(){throw Error('Unexpected private access');},commit:'test',analysisService});
}
export function request(data=selected,token='valid',method='POST') {
  return new Request('https://test/api/nfl/analysis',{method,headers:{'content-type':'application/json',authorization:'Bearer '+token},
    ...(method==='POST'?{body:JSON.stringify(data)}:{})});
}

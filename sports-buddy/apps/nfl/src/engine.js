import {validEvidenceDate} from './dates.js';
const OUTCOMES=['home','away','tie'];
const copy=value=>structuredClone(value);
const fail=message=>{throw new Error(message);};

export function forecastFor(game,model){
  const p=game.predictions?.[model]??fail('That model is unavailable for this game.');
  validatePrediction(p);return copy(p);
}
export function forecastGames(draft){return (draft.reopened??draft.generated??draft.custom).games;}
function validatePrediction(p){
  for(const key of ['homeScore','awayScore','homeWin','awayWin','tie','marginStd','totalStd']){
    if(!Number.isFinite(p?.[key])||p[key]<0)fail('The forecast contains invalid values.');
  }
  if([p.homeWin,p.awayWin,p.tie].some(x=>x>1)||Math.abs(p.homeWin+p.awayWin+p.tie-1)>1e-5)fail('The forecast probabilities must add up to 100%.');
  for(const key of ['homeRange','awayRange']){
    if(!Array.isArray(p[key])||p[key].length!==2||p[key].some(x=>!Number.isFinite(x)||x<0)||p[key][0]>p[key][1])fail('The forecast score range is invalid.');
  }
}
export function generateSlate(games,model,rng=Math.random){
  if(!games.length)fail('There are no games in this week.');
  const snapshots=games.map(game=>{
    const {predictions,...snapshot}=game;return {...copy(snapshot),prediction:forecastFor(game,model)};
  });
  const picks={};
  for(const game of snapshots){
    const r=rng();if(!Number.isFinite(r)||r<0||r>=1)fail('The simulation draw is invalid.');
    const p=game.prediction;
    picks[game.id]=r<p.homeWin?'home':r<p.homeWin+p.awayWin?'away':'tie';
  }
  return {games:snapshots,picks};
}
export function chance(game,outcome){
  if(!OUTCOMES.includes(outcome))fail('Choose the home team, away team or a tie.');
  return game.prediction[{home:'homeWin',away:'awayWin',tie:'tie'}[outcome]];
}
export function favorite(game){return OUTCOMES.reduce((best,next)=>chance(game,next)>chance(game,best)?next:best,'home');}
export function outcomeLabel(game,outcome){
  if(!OUTCOMES.includes(outcome))fail('Invalid game outcome.');
  return outcome==='tie'?'Tie':game[outcome];
}
export function gradePicks(games,picks){
  let completed=0,support=0,maximum=0;const risks=[];
  for(const game of games){
    validatePrediction(game.prediction);
    const selection=picks[game.id];if(selection===undefined)continue;
    const probability=chance(game,selection),best=chance(game,favorite(game));
    completed++;support+=probability;maximum+=best;
    if(probability<best)risks.push({id:game.id,home:game.home,away:game.away,outcome:selection,probability});
  }
  const score=completed===games.length&&completed>0?Math.min(100,Math.floor((100*support/maximum)+1e-10)):null;
  const letter=score===null?null:score>=90?'A':score>=80?'B':score>=70?'C':score>=60?'D':'F';
  return {completed,total:games.length,score,letter,risks:risks.sort((a,b)=>a.probability-b.probability)};
}
function validateSlate(value){
  if(!Number.isInteger(value.season)||value.season<2000||!Number.isInteger(value.week)||value.week<1||value.week>22)fail('Choose a valid NFL season and week.');
  if(!['baseline','ridge'].includes(value.model)||!['generated','custom'].includes(value.type))fail('The pick set has an unsupported model or type.');
  if(typeof value.modelVersion!=='string'||!value.modelVersion.trim()||typeof value.dataThrough!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value.dataThrough)||!validEvidenceDate(value.dataThrough))fail('The saved model information is missing.');
  if(!Array.isArray(value.games)||!value.games.length||!value.picks||Array.isArray(value.picks)||typeof value.picks!=='object')fail('Choose every game before saving.');
  const ids=new Set();
  for(const game of value.games){
    if(typeof game.id!=='string'||!game.id||ids.has(game.id))fail('Game IDs must be unique.');
    ids.add(game.id);
    if(game.season!==value.season||game.week!==value.week)fail('The games must belong to the selected week.');
    if(typeof game.home!=='string'||typeof game.away!=='string'||game.home===game.away)fail('The teams in this matchup are invalid.');
    validatePrediction(game.prediction);
    if(!OUTCOMES.includes(value.picks[game.id]))fail('Choose every game before saving.');
  }
  if(Object.keys(value.picks).some(id=>!ids.has(id)))fail('A pick does not belong to this week.');
}
export function normalizeTitle(title){
  const text=typeof title==='string'?title.trim():'';
  if(!text||text.length>100)fail('Use a pick-set name between 1 and 100 characters.');
  return text;
}
export function createRecord(input){
  validateSlate(input);
  return {schemaVersion:1,id:crypto.randomUUID(),createdAt:new Date().toISOString(),title:normalizeTitle(input.title),season:input.season,week:input.week,model:input.model,modelVersion:input.modelVersion,dataThrough:input.dataThrough,type:input.type,games:copy(input.games),picks:copy(input.picks)};
}
export function validateRecord(record){
  if(record?.schemaVersion!==1||typeof record.id!=='string'||!record.id||typeof record.createdAt!=='string'||!Number.isFinite(Date.parse(record.createdAt)))fail('This saved pick set cannot be read.');
  normalizeTitle(record.title);validateSlate(record);return copy(record);
}

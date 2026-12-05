import {validEvidenceDate} from './dates.js';
const text=(value,name)=>{if(typeof value!=='string'||!value.trim()||value.length>3000)throw Error(`The news review has an invalid ${name}.`);};
const date=(value,name)=>{text(value,name);if(!validEvidenceDate(value))throw Error(`The news review has an invalid ${name}.`);};
export function validateDigest(input){
  if(input?.schemaVersion!==1||input.scope!=='context-only'||!Number.isInteger(input.season)||!Number.isInteger(input.week)||input.week<1||input.week>22||!Array.isArray(input.insights))throw Error('The news review has an unsupported format.');
  date(input.reviewedAt,'review date');
  const ids=new Set();
  for(const item of input.insights){
    for(const name of ['id','title','category','summary','whyItMatters'])text(item[name],name);
    if(ids.has(item.id))throw Error('News insight IDs must be unique.');ids.add(item.id);
    if(!['low','medium','high'].includes(item.confidence)||!['watch','supported'].includes(item.status)||item.scoreAdjustment!==null)throw Error('News insights must be sourced context without automatic score changes.');
    if(!Array.isArray(item.teamCodes)||!item.teamCodes.length||item.teamCodes.some(code=>typeof code!=='string'||!/^[A-Z]{2,3}$/.test(code)))throw Error('The news review has invalid teams.');
    date(item.expiresAt,'expiration date');
    if(Date.parse(item.expiresAt)<=Date.parse(input.reviewedAt))throw Error('News insights must expire after the review date.');
    if(!Array.isArray(item.stats)||!Array.isArray(item.sources)||!item.sources.length)throw Error('Each insight needs source evidence.');
    for(const stat of item.stats)for(const name of ['label','value','cutoff'])text(stat[name],`stat ${name}`);
    for(const source of item.sources){
      text(source.title,'source title');text(source.fact,'source fact');date(source.eventDate,'event date');
      if(source.publishedAt===null){date(source.retrievedAt,'retrieval date');if(Date.parse(source.retrievedAt)>Date.parse(input.reviewedAt))throw Error('A source was retrieved after the review date.');}
      else date(source.publishedAt,'publication date');
      let url;try{url=new URL(source.url);}catch{throw Error('An article link is invalid.');}
      if(url.protocol!=='https:'||url.username||url.password)throw Error('Article links must use HTTPS without credentials.');
      if(source.publishedAt!==null&&Date.parse(source.publishedAt)>Date.parse(input.reviewedAt))throw Error('An article was published after the review date.');
    }
  }
  return structuredClone(input);
}
export function insightsForWeek(digest,season,week,now=new Date()){
  if(!digest||digest.season!==season||digest.week!==week||Date.parse(digest.reviewedAt)>Number(now))return [];
  return digest.insights.filter(item=>Date.parse(item.expiresAt)>Number(now));
}
export function insightsForGame(digest,game,now=new Date()){
  return insightsForWeek(digest,game.season,game.week,now).filter(item=>item.teamCodes.includes(game.home)||item.teamCodes.includes(game.away));
}

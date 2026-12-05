import {roster} from './roster.js';
export const MODELS=['original','historical_logistic','seed_only'];
const teams=new Map(roster.map(t=>[t.name,t]));
const pairs=[[1,16],[8,9],[5,12],[4,13],[6,11],[3,14],[7,10],[2,15]];
function check(condition){if(!condition)throw new Error('Invalid bracket snapshot');}
export function parseTitle(value){
  check(typeof value==='string');const title=value.trim();check(title.length>=1&&title.length<=100);return title;
}
function game(g,a,b){
  check(g&&typeof g==='object'&&!Array.isArray(g));
  check(g.team1===a&&g.team2===b&&a!==b&&teams.has(a)&&teams.has(b));
  check([a,b].includes(g.winner)&&[a,b].includes(g.loser)&&g.winner!==g.loser);
  check(g.team1Seed===teams.get(a).seed&&g.team2Seed===teams.get(b).seed&&g.winnerSeed===teams.get(g.winner).seed);
  check(typeof g.winPct==='number'&&Number.isFinite(g.winPct)&&g.winPct>=0&&g.winPct<=1);
  return Object.fromEntries(['team1','team2','winner','loser','winPct','team1Seed','team2Seed','winnerSeed'].map(k=>[k,g[k]]));
}
export function parseBracket(record){
  check(record&&typeof record==='object'&&!Array.isArray(record));
  const title=parseTitle(record.title);
  check(record.season===2026&&record.schema_version===1&&MODELS.includes(record.model));
  const s=record.snapshot;check(s&&typeof s==='object'&&!Array.isArray(s));
  const snapshot={};
  for(const key of ['east','west','midwest','south']){
    const region=key[0].toUpperCase()+key.slice(1),r=s[key];check(r&&r.name===region);
    const seedName=seed=>roster.find(t=>t.region===region&&t.seed===seed).name;
    let participants=pairs.map(([a,b])=>[seedName(a),seedName(b)]);
    const output={name:region};
    for(const round of ['r64','r32','s16','e8']){
      check(Array.isArray(r[round])&&r[round].length===participants.length);
      output[round]=participants.map(([a,b],i)=>game(r[round][i],a,b));
      const winners=output[round].map(g=>g.winner);
      participants=[];for(let i=0;i<winners.length-1;i+=2)participants.push([winners[i],winners[i+1]]);
    }
    const last=output.e8[0];check(r.winner===last.winner&&r.winnerSeed===last.winnerSeed&&r.winnerWinPct===last.winPct);
    snapshot[key]={...output,winner:last.winner,winnerSeed:last.winnerSeed,winnerWinPct:last.winPct};
  }
  check(Array.isArray(s.finalFour)&&s.finalFour.length===2);
  snapshot.finalFour=[game(s.finalFour[0],snapshot.east.winner,snapshot.west.winner),game(s.finalFour[1],snapshot.midwest.winner,snapshot.south.winner)];
  snapshot.championship=game(s.championship,snapshot.finalFour[0].winner,snapshot.finalFour[1].winner);
  check(s.champion===snapshot.championship.winner&&s.championSeed===snapshot.championship.winnerSeed);
  snapshot.champion=s.champion;snapshot.championSeed=s.championSeed;
  return {title,season:2026,model:record.model,schema_version:1,snapshot};
}

import {roster} from '../supabase/functions/_shared/roster.js';
import {parseBracket} from '../supabase/functions/_shared/snapshot.js';
export const ROUND_NAMES=['Round of 64','Round of 32','Sweet 16','Elite Eight','Final Four','Championship'];
const regions=['east','west','midwest','south'];
const rounds=['r64','r32','s16','e8'];
const pairs=[[1,16],[8,9],[5,12],[4,13],[6,11],[3,14],[7,10],[2,15]];
const teams=new Map(roster.map(team=>[team.name,team]));

export function createBracketBuilder(probability){
  let picks=new Map();
  function games(){
    const result=[],winners={};
    function game(id,region,round,team1,team2){
      const previous=picks.get(id);
      const winner=previous&&previous.team1===team1&&previous.team2===team2?previous.winner:null;
      if(!winner)picks.delete(id);
      let p=null;
      if(team1&&team2){
        p=probability(team1,team2);
        if(!Number.isFinite(p)||p<0||p>1)throw Error('Matchup probabilities are unavailable.');
      }
      const row={id,region,round,team1,team2,winner,probability:p,weight:2**round};
      result.push(row);return winner;
    }
    for(const region of regions){
      const name=region[0].toUpperCase()+region.slice(1);
      const team=seed=>roster.find(t=>t.region===name&&t.seed===seed).name;
      let participants=pairs.map(([a,b])=>[team(a),team(b)]);
      for(let round=0;round<4;round++){
        const selected=participants.map(([a,b],i)=>game(`${region}-${rounds[round]}-${i}`,name,round,a,b));
        participants=[];
        for(let i=0;i<selected.length-1;i+=2)participants.push([selected[i],selected[i+1]]);
        if(round===3)winners[region]=selected[0];
      }
    }
    const first=game('final-four-0','National',4,winners.east,winners.west);
    const second=game('final-four-1','National',4,winners.midwest,winners.south);
    game('championship','National',5,first,second);
    return result;
  }
  function pick(id,winner){
    const row=games().find(g=>g.id===id);
    if(!row?.team1||!row.team2||![row.team1,row.team2].includes(winner))throw Error('Choose a team in this matchup.');
    if(row.winner===winner)return;
    picks.set(id,{team1:row.team1,team2:row.team2,winner});games();
  }
  function grade(){
    const rows=games(),selected=rows.filter(g=>g.winner),completed=selected.length;
    if(completed!==63)return {completed,score:null,letter:null,risks:[]};
    const chance=g=>g.winner===g.team1?g.probability:1-g.probability;
    const support=selected.reduce((sum,g)=>sum+g.weight*chance(g),0);
    const favorites=selected.reduce((sum,g)=>sum+g.weight*Math.max(g.probability,1-g.probability),0);
    const score=Math.floor(100*support/favorites);
    const letter=score>=90?'A':score>=80?'B':score>=70?'C':score>=60?'D':'F';
    const risks=selected.filter(g=>chance(g)<.5).map(g=>({...g,probability:chance(g)})).sort((a,b)=>a.probability-b.probability).slice(0,5);
    return {completed,score,letter,risks};
  }
  function record(title='My custom bracket',{model='historical_logistic',matchupProbability=probability,preserveImported=false}={}){
    const rows=games();if(rows.some(g=>!g.winner))throw Error('Choose all 63 winners before saving or viewing your bracket.');
    function snapshotGame(g){
      const imported=picks.get(g.id);
      const p=preserveImported&&Number.isFinite(imported?.winPct)?null:matchupProbability(g.team1,g.team2);
      const winPct=p===null?imported.winPct:g.winner===g.team1?p:1-p;
      return {team1:g.team1,team2:g.team2,winner:g.winner,loser:g.winner===g.team1?g.team2:g.team1,
        winPct,
        team1Seed:teams.get(g.team1).seed,team2Seed:teams.get(g.team2).seed,winnerSeed:teams.get(g.winner).seed};
    }
    const snapshot={};
    for(const region of regions){
      const name=region[0].toUpperCase()+region.slice(1),output={name};
      for(let round=0;round<4;round++)output[rounds[round]]=rows.filter(g=>g.region===name&&g.round===round).map(snapshotGame);
      const last=output.e8[0];snapshot[region]={...output,winner:last.winner,winnerSeed:last.winnerSeed,winnerWinPct:last.winPct};
    }
    snapshot.finalFour=rows.filter(g=>g.round===4).map(snapshotGame);
    snapshot.championship=snapshotGame(rows.find(g=>g.round===5));
    snapshot.champion=snapshot.championship.winner;snapshot.championSeed=snapshot.championship.winnerSeed;
    return parseBracket({title:title.trim()||'My custom bracket',season:2026,schema_version:1,model,snapshot});
  }
  function importSnapshot(snapshot){
    const validated=parseBracket({title:'Import',season:2026,schema_version:1,model:'historical_logistic',snapshot}).snapshot;
    picks=new Map();
    for(const region of regions)for(const round of rounds)validated[region][round].forEach((g,i)=>picks.set(`${region}-${round}-${i}`,g));
    validated.finalFour.forEach((g,i)=>picks.set(`final-four-${i}`,g));picks.set('championship',validated.championship);games();
  }
  return {games,pick,grade,record,import:importSnapshot,clear(){picks=new Map();}};
}

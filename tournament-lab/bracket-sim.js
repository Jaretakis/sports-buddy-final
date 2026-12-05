(function(root){
const regions=['east','west','midwest','south'],rounds=['r64','r32','s16','e8'];
function flatten(s){const rows=[];for(let r=0;r<4;r++)for(const region of regions)for(const g of s[region][rounds[r]])rows.push({...g,round:r});for(const g of s.finalFour)rows.push({...g,round:4});rows.push({...s.championship,round:5});return rows;}
function validate(s){
 const expected=[8,4,2,1],seen=new Set();
 for(const region of regions){let previous=null;rounds.forEach((round,r)=>{const games=s?.[region]?.[round];if(!Array.isArray(games)||games.length!==expected[r])throw Error('Choose a complete 64-team bracket.');games.forEach((g,i)=>{if(!g||typeof g.team1!=='string'||typeof g.team2!=='string'||g.team1===g.team2||![g.team1,g.team2].includes(g.winner))throw Error('Invalid saved picks.');if(previous&&(g.team1!==previous[2*i].winner||g.team2!==previous[2*i+1].winner))throw Error('Saved picks do not form a valid bracket.');if(r===0)for(const t of [g.team1,g.team2]){if(seen.has(t))throw Error('Duplicate team.');seen.add(t);}});previous=games;});}
 const finalists=regions.map(k=>s[k].e8[0].winner);
 if(!Array.isArray(s.finalFour)||s.finalFour.length!==2)throw Error('Missing Final Four.');
 s.finalFour.forEach((g,i)=>{if(g.team1!==finalists[i*2]||g.team2!==finalists[i*2+1]||![g.team1,g.team2].includes(g.winner))throw Error('Invalid Final Four picks.');});
 const c=s.championship;if(!c||c.team1!==s.finalFour[0].winner||c.team2!==s.finalFour[1].winner||![c.team1,c.team2].includes(c.winner)||s.champion!==c.winner)throw Error('Invalid championship pick.');
}
function testBracket(snapshot,{trials=2000,seed=212}={},probability){
 validate(snapshot);if(!Number.isInteger(trials)||trials<100||trials>20000||!Number.isInteger(seed)||seed<1||seed>2147483647)throw Error('Use 100–20,000 tournaments and a valid whole-number seed.');
 let state=seed;const random=()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296;};
 const picks=flatten(snapshot),cache=new Map(),correct=[],scores=[];let titles=0;
 const chance=(a,b)=>{const key=JSON.stringify([a,b]);if(!cache.has(key)){const p=probability(a,b);if(!Number.isFinite(p)||p<0||p>1)throw Error('Team model unavailable for this bracket.');cache.set(key,p);}return cache.get(key);};
 for(let t=0;t<trials;t++){
  let participants=regions.flatMap(k=>snapshot[k].r64.flatMap(g=>[g.team1,g.team2])),index=0,hits=0,score=0;
  for(let round=0;round<6;round++){const winners=[];for(let i=0;i<participants.length;i+=2){const a=participants[i],b=participants[i+1],winner=random()<chance(a,b)?a:b;winners.push(winner);if(winner===picks[index].winner){hits++;score+=2**round;}index++;}participants=winners;}
  if(participants[0]===snapshot.champion)titles++;correct.push(hits);scores.push(score);
 }
 const summary=values=>{const mean=values.reduce((a,b)=>a+b,0)/trials;const sorted=[...values].sort((a,b)=>a-b);return {mean,sd:Math.sqrt(values.reduce((s,x)=>s+(x-mean)**2,0)/trials),middle80:[sorted[Math.ceil(.1*trials)-1],sorted[Math.ceil(.9*trials)-1]]};};
 const rate=titles/trials,z=1.959963984540054,d=1+z*z/trials,center=(rate+z*z/(2*trials))/d,half=z*Math.sqrt(rate*(1-rate)/trials+z*z/(4*trials**2))/d;
 return {trials,seed,correct:summary(correct),score:summary(scores),champion:snapshot.champion,championRate:rate,championInterval:[rate===0?0:Math.max(0,center-half),rate===1?1:Math.min(1,center+half)]};
}
const api={testBracket,validate};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.BracketLab=api;
})(globalThis);

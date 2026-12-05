(function(root){
 'use strict';
 const defaults={advantage:10,teams:64,trials:20000,seed:212};
 function validate(s){
  for(const [k,lo,hi] of [['advantage',0,50],['trials',100,100000],['seed',1,2147483647]]){
   if(!Number.isFinite(s[k])||s[k]<lo||s[k]>hi||(k!=='advantage'&&!Number.isInteger(s[k]))) throw Error(`Invalid ${k}: expected ${lo} to ${hi}${k==='advantage'?'':' (whole number)'}.`);
  }
  if(![2,4,8,16,32,64].includes(s.teams))throw Error('Teams must be 2, 4, 8, 16, 32 or 64.');
 }
 function random(seed){let state=seed;return ()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296;};}
 function simulate(settings=defaults){
  const s={...settings};validate(s);
  const rng=random(s.seed),rounds=Math.log2(s.teams),p=.5+s.advantage/100;
  const histogram=Array(rounds+1).fill(0);
  for(let t=0;t<s.trials;t++){
   let wins=0;
   // Draw every round, including after elimination, so comparisons use the same draws.
   let alive=true;
   for(let r=0;r<rounds;r++){const win=rng()<p;if(alive&&win)wins++;else alive=false;}
   histogram[wins]++;
  }
  const championshipRate=histogram[rounds]/s.trials;
  const meanWins=histogram.reduce((sum,n,w)=>sum+n*w,0)/s.trials;
  const sdWins=Math.sqrt(histogram.reduce((sum,n,w)=>sum+n*(w-meanWins)**2,0)/s.trials);
  const quantile=q=>{const rank=Math.ceil(q*s.trials);let n=0;for(let w=0;w<histogram.length;w++){n+=histogram[w];if(n>=rank)return w;}};
  const z=1.959963984540054,z2=z*z,denom=1+z2/s.trials;
  const center=(championshipRate+z2/(2*s.trials))/denom;
  const half=z*Math.sqrt(championshipRate*(1-championshipRate)/s.trials+z2/(4*s.trials**2))/denom;
  const exactTitle=p**rounds;
  const exactMean=Array.from({length:rounds},(_,i)=>p**(i+1)).reduce((a,b)=>a+b,0);
  return {settings:s,rounds,gameWinChance:p,championshipRate,interval:[championshipRate===0?0:Math.max(0,center-half),championshipRate===1?1:Math.min(1,center+half)],meanWins,sdWins,middle80:[quantile(.1),quantile(.9)],histogram,exactTitle,exactMean};
 }
 const api={defaults,validate,simulate};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.SportsSimulation=api;
})(typeof globalThis!=='undefined'?globalThis:this);

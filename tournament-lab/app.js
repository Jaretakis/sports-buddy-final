'use strict';
const form=document.querySelector('#controls');
const results=document.querySelector('#results');
const pct=x=>(100*x).toFixed(2)+'%';
form.addEventListener('input',()=>{document.querySelector('#error').textContent='';if(results.dataset.run)results.dataset.stale='true';});
form.addEventListener('submit',event=>{
 event.preventDefault();
 const settings=Object.fromEntries(Array.from(new FormData(form),([k,v])=>[k,Number(v)]));
 try{
  const r=SportsSimulation.simulate(settings);
  results.dataset.run='true';delete results.dataset.stale;
  results.innerHTML=`<h2>Simulation results</h2><p><strong>Settings for these results:</strong> advantage ${settings.advantage} points; ${settings.teams} teams; ${settings.trials.toLocaleString()} tournaments; seed ${settings.seed}. Your team needs ${r.rounds} wins and has a ${pct(r.gameWinChance)} chance per game.</p>
  <div class="scroll"><table><thead><tr><th>Output</th><th>Average</th><th>Spread / uncertainty</th></tr></thead><tbody>
  <tr><th>Championships</th><td>${pct(r.championshipRate)}</td><td>95% confidence interval: ${pct(r.interval[0])}–${pct(r.interval[1])}</td></tr>
  <tr><th>Games won per tournament</th><td>${r.meanWins.toFixed(3)}</td><td>Standard deviation ${r.sdWins.toFixed(3)}; middle 80%: ${r.middle80[0]}–${r.middle80[1]} wins</td></tr></tbody></table></div>
  <p>The championship interval describes uncertainty from a finite number of runs, not whether the model matches real sports. The wins spread describes variation between tournaments; discrete outcomes can put more than 80% inside the displayed range.</p>
  <p><strong>Mathematical check:</strong> this model predicts ${pct(r.exactTitle)} championships and ${r.exactMean.toFixed(3)} average wins. Simulated results should be close, with some random variation.</p>
  <div class="scroll"><table><caption>Distribution of games won</caption><thead><tr><th>Wins</th><th>Tournaments</th><th>Share</th></tr></thead><tbody>${r.histogram.map((n,w)=>`<tr><th>${w}${w===r.rounds?' (champion)':''}</th><td>${n.toLocaleString()}</td><td><span class="bar" style="width:${100*n/settings.trials}px"></span> ${pct(n/settings.trials)}</td></tr>`).join('')}</tbody></table></div>`;
  document.querySelector('#error').textContent='';
 }catch(error){document.querySelector('#error').textContent=error.message;}
});

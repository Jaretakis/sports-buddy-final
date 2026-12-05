'use strict';
const select=document.querySelector('#saved-bracket'),button=document.querySelector('#run'),status=document.querySelector('#status'),error=document.querySelector('#error'),frame=document.querySelector('#model');
let records=[],model=null;
function refresh(){
 select.replaceChildren();records=[];error.textContent='';
 try{const saved=JSON.parse(localStorage.getItem('bracket-buddy-html-saves-v1')||'[]');if(!Array.isArray(saved))throw Error('Saved bracket list is invalid.');
 for(const record of saved){try{BracketLab.validate(record.snapshot);if(!['original','historical_logistic','seed_only'].includes(record.model))continue;records.push(record);}catch{}}
 for(const [i,r] of records.entries()){const option=document.createElement('option');option.value=String(i);option.textContent=`${r.title||'Untitled bracket'} · ${r.model}`;select.append(option);}
 if(!records.length){const option=document.createElement('option');option.value='';option.textContent='No complete saved brackets found';select.append(option);}
 select.disabled=!records.length;button.disabled=!records.length||!model;status.textContent=!model?'Loading the basketball prediction model…':records.length?'Choose a saved bracket to test.':'Save a complete Basketball Buddy bracket first.';
 }catch(e){select.disabled=true;button.disabled=true;error.textContent='Could not read browser saves: '+e.message;}
}
frame.addEventListener('load',()=>{try{model=frame.contentWindow.bracketApp;if(typeof model?.modelWinProbability!=='function')throw Error('Prediction model unavailable.');refresh();}catch{model=null;status.textContent='Could not load the prediction model. Open this page through the Sports Buddy local server or hosted site, then reload.';}});
document.querySelector('#refresh').onclick=refresh;
window.addEventListener('storage',refresh);
document.querySelector('#bracket-form').onsubmit=event=>{
 event.preventDefault();error.textContent='';const record=records[Number(select.value)];if(!record||!model)return;
 const trials=Number(document.querySelector('#count').value),seed=Number(document.querySelector('#seed').value);
 button.disabled=true;status.textContent='Simulating tournaments…';
 setTimeout(()=>{try{const r=BracketLab.testBracket(record.snapshot,{trials,seed},(a,b)=>model.modelWinProbability(a,b,record.model));
 const output=document.querySelector('#output');output.replaceChildren();const heading=document.createElement('h2');heading.textContent=record.title||'My bracket';output.append(heading);
 const settings=document.createElement('p');settings.textContent=`${record.model}; ${trials.toLocaleString()} tournaments; seed ${seed}. Picks remain unchanged.`;output.append(settings);
 const pct=x=>(100*x).toFixed(2)+'%';const row=(label,s,max)=>`<tr><th>${label}</th><td>${s.mean.toFixed(2)} / ${max}</td><td>SD ${s.sd.toFixed(2)}; middle 80% ${s.middle80.join('–')}</td></tr>`;
 const table=document.createElement('div');table.className='scroll';table.innerHTML=`<table><thead><tr><th>Output</th><th>Average</th><th>Spread</th></tr></thead><tbody>${row('Correct picks',r.correct,63)}${row('Bracket score',r.score,192)}<tr><th>Chosen champion wins</th><td>${pct(r.championRate)}</td><td>95% confidence interval ${r.championInterval.map(pct).join('–')}</td></tr></tbody></table>`;output.append(table);
 const note=document.createElement('p');note.textContent=`Chosen champion: ${r.champion}. The confidence interval measures simulation sampling uncertainty; the middle 80% shows variation between tournaments. These results do not measure accuracy against real completed games or account for uncertainty in team ratings.`;output.append(note);status.textContent='Complete.';
 }catch(e){error.textContent=e.message;status.textContent='Run failed; saved picks were not changed.';}finally{button.disabled=!records.length||!model;}},30);
};
refresh();

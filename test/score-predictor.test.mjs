import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {loadLegacy} from './helpers/legacy.mjs';
const html=await readFile('index.html','utf8');
for(const model of ['original','historical_logistic','seed_only'])test(`game scores remain available with ${model}`,()=>{
  const app=loadLegacy(html);
  try{
    const {window}=app,doc=window.document;
    doc.getElementById('predictionModel').value=model;window.changePredictionModel();
    doc.getElementById('s1').value='Duke';doc.getElementById('s2').value='Michigan';window.runMatchup();
    const result=doc.getElementById('res');
    assert.ok(result.querySelector('.sboard'),'every model must display the score predictor');
    assert.deepEqual([...result.querySelectorAll('.sboard .sv')].map(el=>el.textContent),['99.3','90.2']);
    assert.match(result.textContent,/Game score predictor/);
    assert.match(result.textContent,/Original team grades/);
    if(model==='historical_logistic')assert.match(result.textContent,/50\.5%/);
    if(model==='seed_only')assert.match(result.textContent,/50\.0%/);
    assert.equal(window.bracketApp.model(),model);
    doc.getElementById('s1').value='Michigan';doc.getElementById('s2').value='Duke';window.runMatchup();
    assert.deepEqual([...result.querySelectorAll('.sboard .sv')].map(el=>el.textContent),['90.2','99.3']);
  }finally{app.close();}
});

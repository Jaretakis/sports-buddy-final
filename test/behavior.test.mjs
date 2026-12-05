import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadLegacy} from './helpers/legacy.mjs';
const baseline=JSON.parse(await readFile('test/fixtures/baseline.json','utf8'));
for(const model of Object.keys(baseline))test(`unchanged simulation: ${model}`,async()=>{
  const app=loadLegacy(await readFile('index.html','utf8'));
  try{assert.deepEqual(await app.run(model),baseline[model]);}finally{app.close();}
});
test('reopening restores exact picks, summary and export without new draws',async()=>{
  const app=loadLegacy(await readFile('index.html','utf8'));
  try{
    await app.run('original');
    app.window.bracketApp.restore({model:'historical_logistic',snapshot:baseline.historical_logistic});
    assert.deepEqual(JSON.parse(JSON.stringify(app.window.bracketApp.snapshot())),baseline.historical_logistic);
    assert.equal(app.window.bracketApp.model(),'historical_logistic');
    assert.equal(app.window.document.getElementById('stTotalSims').textContent,'63');
    assert.equal(app.window.document.getElementById('stTotalSims').parentElement.querySelector('.l').textContent,'Bracket games');
    assert.match(app.window.document.getElementById('stChamp').textContent,new RegExp(baseline.historical_logistic.champion));
    app.window.openESPNExport();
    assert.match(app.window.document.getElementById('espnOverlay').textContent,/Entry Guide/i);
    app.window.resetSim();assert.equal(app.window.bracketApp.snapshot(),null);
  }finally{app.close();}
});

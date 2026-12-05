import {JSDOM} from 'jsdom';
export function loadLegacy(html,seed=212){
  let state=seed;
  const dom=new JSDOM(html,{runScripts:'dangerously',url:'http://localhost:5173/',beforeParse(window){
    window.Math.random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
    window.scrollTo=()=>{};
  }});
  const {window}=dom;
  return {window,close:()=>window.close(), async run(model){
    window.document.getElementById('predictionModel').value=model;
    window.changePredictionModel();
    window.runSim();
    await new Promise(resolve=>setTimeout(resolve,650));
    return JSON.parse(window.eval('JSON.stringify(SR)'));
  }};
}

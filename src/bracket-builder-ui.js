import {createBracketBuilder,ROUND_NAMES} from './bracket-builder.js';
import {roster} from '../supabase/functions/_shared/roster.js';
import {parseBracket} from '../supabase/functions/_shared/snapshot.js';
const seeds=new Map(roster.map(t=>[t.name,t.seed]));
export function mountBracketBuilder({root,probability,bracketApp,save}){
  const document=root.ownerDocument,builder=createBracketBuilder(probability);
  let round=0,region='East',busy=false,revision=0,savedId=null,savedTitle='',savedModel=null,disposed=false;
  const record=()=>builder.record(title.value,savedModel?{model:savedModel,preserveImported:true,matchupProbability:(first,second)=>bracketApp.modelWinProbability(first,second,savedModel)}:{});
  root.innerHTML=`<div class="sim-head"><h2>BUILD MY <span>BRACKET</span></h2><p>Your picks. Your champion. See how the historical model rates your choices.</p></div>
    <div class="bb-builder-toolbar"><button class="sbtn sec" data-import>Import generated picks</button><button class="sbtn sec" data-clear>Start over</button></div>
    <details class="bb-builder-hint"><summary>Picking tips</summary><p>Choose a winner in each matchup. Later rounds unlock as you pick. Changing a winner clears affected picks in later rounds.</p></details>
    <p data-editing hidden></p>
    <nav class="bb-rounds" aria-label="Bracket rounds" data-rounds></nav>
    <nav class="bb-regions" aria-label="Bracket regions" data-regions></nav>
    <div data-games class="bb-builder-games"></div>
    <section class="bb-grade" aria-label="Your bracket grade"><h3>Your bracket grade</h3><div data-grade></div><ul data-risks></ul>
    <details><summary>How the grade works</summary><p>We compare the model probability of your pick with the favorite in each matchup you created. Later rounds carry more weight: 1, 2, 4, 8, 16 and 32. Your score is 100 × your weighted probability total ÷ the weighted favorites total, rounded down to a whole number. A: 90–100, B: 80–89, C: 70–79, D: 60–69, F: below 60.</p><p>This is model support for your choices, not a prediction of your pool score or your chance of a perfect bracket. It favors safer picks and does not measure the value of an upset in a large pool. It uses the app’s historical model and 2026 data.</p></details></section>
    <div class="bb-builder-save"><label>Bracket name <input data-custom-title maxlength="100" placeholder="My custom bracket"></label><button class="sbtn sec" data-save-copy hidden>Save a copy</button><button class="sbtn sec" data-view>View full bracket</button></div>
    <div class="bb-builder-bottom-bar" data-builder-bottom-bar><div class="bb-builder-bottom-progress"><span data-progress role="status"></span><span data-picks-remaining></span></div><div class="bb-builder-bottom-navigation"><button class="sbtn sec" data-back>Previous round</button><button class="sbtn sec" data-next>Next round</button></div><button class="sbtn pri" data-save-custom aria-describedby="builder-save-reason">Save my bracket</button><p id="builder-save-reason" data-save-reason role="status"></p></div>
    <p data-builder-status role="status" aria-live="polite"></p>`;
  const status=root.querySelector('[data-builder-status]'),title=root.querySelector('[data-custom-title]');
  function revealGames(){const games=root.querySelector('[data-games]');if(typeof games?.scrollIntoView==='function'){const view=document.defaultView,reduced=typeof view?.matchMedia==='function'&&view.matchMedia('(prefers-reduced-motion: reduce)').matches;games.scrollIntoView({block:'start',behavior:reduced?'auto':'smooth'});}}
  function focusedNavigation(){const active=document.activeElement;if(!active)return null;const rounds=root.querySelector('[data-rounds]'),regions=root.querySelector('[data-regions]');if(rounds?.contains(active))return {type:'round',value:active.dataset.roundIndex};if(regions?.contains(active))return {type:'region',value:active.dataset.region};return null;}
  function restoreNavigationFocus(target){if(!target)return;const selector=target.type==='round'?'[data-rounds] button':'[data-regions] button';const button=[...root.querySelectorAll(selector)].find(item=>(target.type==='round'?item.dataset.roundIndex:item.dataset.region)===target.value);button?.focus();}
  function setRound(value){const focus=focusedNavigation();round=value;render();revealGames();restoreNavigationFocus(focus);}
  function render(){
    if(disposed)return;
    const games=builder.games(),grade=builder.grade();
    const remaining=63-grade.completed;
    root.querySelector('[data-progress]').textContent=`${grade.completed} / 63 winners picked`;
    root.querySelector('[data-picks-remaining]').textContent=`${remaining} picks remaining`;
    const nav=root.querySelector('[data-rounds]');nav.replaceChildren();
    ROUND_NAMES.forEach((name,i)=>{
      const button=document.createElement('button');button.textContent=name;button.className='sbtn sec';button.dataset.roundIndex=String(i);button.setAttribute('aria-current',i===round?'step':'false');button.disabled=busy;button.onclick=()=>setRound(i);nav.append(button);
    });
    const regionNav=root.querySelector('[data-regions]');regionNav.replaceChildren();regionNav.hidden=round>3;
    if(round<=3)for(const name of ['East','West','Midwest','South']){
      const button=document.createElement('button');button.type='button';button.textContent=name;button.className='sbtn sec';button.dataset.region=name;button.setAttribute('aria-current',name===region?'page':'false');button.disabled=busy;button.onclick=()=>{const focus=focusedNavigation();region=name;render();revealGames();restoreNavigationFocus(focus);};regionNav.append(button);
    }
    const container=root.querySelector('[data-games]');container.replaceChildren();
    for(const currentRegion of round<=3?[region]:['National']){
      const rows=games.filter(g=>g.round===round&&g.region===currentRegion);if(!rows.length)continue;
      const section=document.createElement('section'),heading=document.createElement('h3');heading.textContent=currentRegion;section.append(heading);
      for(const game of rows){
        const card=document.createElement('div');card.className='bb-pick';card.dataset.gameId=game.id;
        if(!game.team1||!game.team2){const message=document.createElement('p');message.textContent='Pick the winners in the previous round to unlock this matchup.';card.append(message);}
        else for(const [name,p] of [[game.team1,game.probability],[game.team2,1-game.probability]]){
          const selected=game.winner===name,button=document.createElement('button');button.type='button';button.className='bb-pick-team';button.disabled=busy;button.setAttribute('aria-pressed',String(selected));
          button.innerHTML=`<span class="bb-pick-team-main"><span class="bb-pick-seed">#${seeds.get(name)}</span><span class="bb-pick-team-name"></span></span><span class="bb-pick-model">Model probability: ${(p*100).toFixed(1)}%</span>${selected?'<span class="bb-pick-badge">✓ Your pick</span>':''}`;
          button.querySelector('.bb-pick-team-name').textContent=name;
          button.onclick=()=>{builder.pick(game.id,name);revision++;status.textContent='';render();};card.append(button);
        }
        section.append(card);
      }
      container.append(section);
    }
    root.querySelector('[data-back]').disabled=busy||round===0;root.querySelector('[data-next]').disabled=busy||round===5;
    const saveDisabled=busy||grade.completed!==63,save=root.querySelector('[data-save-custom]');save.disabled=saveDisabled;save.title=grade.completed===63?'':'Complete all 63 winners to enable saving.';
    save.setAttribute('aria-describedby','builder-save-reason');root.querySelector('[data-view]').disabled=busy||grade.completed!==63;
    root.querySelector('[data-save-custom]').textContent=savedId?'Save changes':'Save my bracket';
    const copy=root.querySelector('[data-save-copy]');copy.hidden=!savedId;copy.disabled=busy||grade.completed!==63;
    root.querySelector('[data-save-reason]').textContent=grade.completed===63?'':'Complete all 63 winners to enable saving.';
    const editing=root.querySelector('[data-editing]');editing.hidden=!savedId;editing.textContent=savedId?`Editing saved bracket: ${savedTitle}. Save changes updates it; Save a copy keeps the original.`:'';
    root.querySelector('[data-import]').disabled=busy;root.querySelector('[data-clear]').disabled=busy;title.disabled=busy;
    root.querySelector('[data-grade]').textContent=grade.letter?`${grade.letter} · ${grade.score}/100 model support`:'Choose all 63 winners to see your grade.';
    const risks=root.querySelector('[data-risks]');risks.replaceChildren();
    for(const risk of grade.risks){const item=document.createElement('li');item.textContent=`Model underdog: ${risk.winner} in the ${ROUND_NAMES[risk.round]} — ${(risk.probability*100).toFixed(1)}% in that matchup.`;risks.append(item);}
    if(grade.letter&&!grade.risks.length){const item=document.createElement('li');item.textContent='You picked the model favorite in every matchup.';risks.append(item);}
  }
  root.querySelector('[data-back]').onclick=()=>setRound(round-1);
  root.querySelector('[data-next]').onclick=()=>setRound(round+1);
  root.querySelector('[data-import]').onclick=()=>{
    try{const snapshot=bracketApp.snapshot();if(!snapshot)throw Error('Generate a bracket first, or reopen one from My Brackets.');builder.import(snapshot);savedId=null;savedTitle='';savedModel=null;title.value='';round=0;region='East';revision++;status.textContent='Current picks imported into a new bracket. Choose any round to edit them.';render();}
    catch(error){status.textContent=error.message;}
  };
  function reset(){builder.clear();savedId=null;savedTitle='';savedModel=null;round=0;region='East';revision++;title.value='';status.textContent='';render();}
  function loadDraft(value,saved=null){
    const record=parseBracket(value);
    builder.import(record.snapshot);savedId=saved;savedTitle=saved?record.title:'';savedModel=record.model;
    title.value=record.title;round=0;region='East';revision++;
    status.textContent=saved?'Your saved picks are ready to edit. Complete all 63 winners before saving changes.':'Your bracket is ready to edit.';
    render();document.getElementById('builderTab')?.click();
  }
  function editSaved(value){
    if(busy)throw Error('Wait for your bracket to finish saving before editing another.');
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value?.id??''))throw Error('This saved bracket cannot be edited.');
    loadDraft(value,value.id);
  }
  root.querySelector('[data-clear]').onclick=reset;
  title.oninput=()=>{revision++;};
  root.querySelector('[data-view]').onclick=()=>{bracketApp.restore(record());document.getElementById('simTab')?.click();};
  async function saveBracket(copy=false){
    if(busy)return;busy=true;const current=revision;render();status.textContent='Saving your bracket…';
    const target=copy?null:savedId;
    try{const value=record(),result=await save(value,target);if(current===revision&&!disposed){title.value=value.title;savedId=result?.id??target;savedTitle=value.title;status.textContent=target?'Changes saved to your bracket.':copy?'A new copy was saved. Your original bracket is unchanged.':'Custom bracket saved. Find it under My Brackets.';}}
    catch(error){if(current===revision)status.textContent=error.message;}
    finally{busy=false;render();}
  }
  root.querySelector('[data-save-custom]').onclick=()=>saveBracket();
  root.querySelector('[data-save-copy]').onclick=()=>saveBracket(true);
  render();return {reset,editSaved,restoreDraft:loadDraft,version:()=>revision,draft:()=>builder.grade().completed===63?record():null,cleanup(){disposed=true;revision++;root.replaceChildren();}};
}

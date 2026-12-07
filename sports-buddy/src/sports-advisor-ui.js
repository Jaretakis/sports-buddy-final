(function(root){
  'use strict';
  const get=id=>document.getElementById(id);
  const names={basketball:'NCAA Basketball',nhl:'NHL',mlb:'MLB',cfb:'College Football'};
  const prompts=['Why this pick?','What are the risks?','How is EV calculated?'];
  const verdicts={'potential-value':'Potential model edge','no-edge':'No qualifying model edge',exploratory:'Exploratory estimate',unavailable:'Unable to assess'};
  const percent=value=>Number.isFinite(value)?(100*value).toFixed(1)+'%':'Unavailable';
  const number=value=>Number.isFinite(value)?value.toFixed(3):'—';
  const state={sport:null,view:null,game:'',market:'h2h',rows:[],row:null};
  let models=null,loading=null,modelError='',discussion=null,trigger=null,assessment=null,timer=null,selectedEvidence=null;
  const board=()=>get('sports-recommendations'),panel=()=>get('sports-analysis'),nav=()=>get('sport-workspace-nav');

  const quoteFields=row=>({sport:row.sport,eventId:row.eventId,market:row.market,selection:row.selection,line:row.line??null,
    participant:row.participant??'',bookKey:row.bookKey,expectedOdds:row.odds,expectedUpdated:row.updated});
  const sameIdentity=(a,b)=>a&&b&&a.sport===b.sport&&a.bookKey===b.bookKey&&OddsCore.identity(a)===OddsCore.identity(b);
  const sameOffer=(a,b)=>sameIdentity(a,b)&&['odds','start','away','home'].every(key=>a[key]===b[key])&&Date.parse(a.updated)===Date.parse(b.updated);
  const currentRow=row=>getBetting(row.sport).rows.find(candidate=>sameOffer(row,candidate));
  const providerOffer=row=>row.source==='The Odds API'&&row.timestampKind==='provider'&&OddsCore.freshness(row)==='Recently fetched';
  const transport=()=>hostedOdds()?.ready&&hostedOdds().signedIn?hostedOdds():null;
  // The agent runs only for signed-in accounts (the server returns 401 otherwise), so say so plainly.
  const signedOut=()=>Boolean(hostedOdds()&&!hostedOdds().signedIn);
  const signInTag='<span class="agent-signin-tag">Google sign-in required</span>';
  document.addEventListener('click',event=>{if(event.target.closest('[data-agent-signin]'))hostedOdds()?.openAccount?.();});

  function mountConversation(node,{request,enabled=()=>true,onAssessment=()=>{}}){
    node.innerHTML=`<h3>Ask the agent about this selection ${signInTag}</h3><p>Each question uses the current quote and evidence.</p>
      <div class="agent-signin" hidden><p>You must sign in with Google to use the agent.</p><button type="button" class="button primary" data-agent-signin>Sign in with Google</button></div>
      <div class="advisor-suggestions">${prompts.map(question=>`<button type="button" data-advisor-question>${esc(question)}</button>`).join('')}</div>
      <ol class="advisor-transcript" aria-live="polite" aria-label="Conversation"></ol>
      <form><label>Question<textarea name="question" maxlength="600" rows="2" required></textarea></label><button type="submit" class="button primary">Send</button></form>
      <p role="status" class="advisor-chat-status"></p>`;
    const form=node.querySelector('form'),field=form.elements.question,log=node.querySelector('ol'),status=node.querySelector('[role="status"]');
    let epoch=0,pending=false;
    function sync(){
      const canAsk=enabled();
      for(const control of node.querySelectorAll('textarea,button:not([data-agent-signin])'))control.disabled=pending||!canAsk;
      const out=signedOut();
      node.querySelector('.agent-signin').hidden=!out;
      // Signed out, the sign-in box above already says what to do.
      if(!canAsk)status.textContent=out?'':'A current provider quote is required to ask questions.';
    }
    function append(question,text){
      const item=document.createElement('li');
      if(question){const heading=document.createElement('strong');heading.textContent=question;item.append(heading);}
      const answer=document.createElement('p');answer.textContent=text;item.append(answer);log.append(item);
      if(log.children.length>4)log.firstElementChild.remove();
    }
    async function send(raw=''){
      const question=raw.trim().replace(/\s+/g,' ');
      if(pending||!enabled()||question.length>600)return;
      const activeEpoch=epoch;pending=true;status.textContent='Checking this selection…';sync();
      try{
        const result=await request(question);
        if(epoch!==activeEpoch||!node.isConnected)return;
        const response=onAssessment(result);
        if(response===false){status.textContent='The quote or model evidence changed. Reopen analysis.';return;}
        if(response!==undefined||question)append(question,response??result.agent.text);
        status.textContent=result.agent.status==='available'?'Verified explanation loaded.':'Agent explanation unavailable. Showing the sourced assessment.';
      }catch{
        if(epoch===activeEpoch)status.textContent='Unable to get an explanation. The local assessment is still available.';
      }finally{if(epoch===activeEpoch){pending=false;sync();}}
    }
    form.addEventListener('submit',event=>{event.preventDefault();if(field.value.trim()&&!pending){const question=field.value;field.value='';void send(question);}});
    node.addEventListener('click',event=>{const button=event.target.closest('[data-advisor-question]');if(button)void send(button.textContent);});
    sync();
    return {send,sync,clear(){++epoch;pending=false;log.replaceChildren();field.value='';status.textContent='';sync();}};
  }

  function slip(row){
    return [row.eventName,`${marketLabel(row.market)} · ${[row.participant,row.selection].filter(Boolean).join(' · ')}${row.line==null?'':' · Line '+(row.line>0&&row.market==='spreads'?'+':'')+row.line}`,
      `${priceLabel(row.odds)} · ${row.book}`,'Game time '+quoteDate(row.start),
      'Book update '+quoteDate(row.timestampKind==='provider'?row.updated:null),
      'Retrieved '+quoteDate(row.retrievedAt??(row.timestampKind==='retrieved'?row.updated:null))].join('\n');
  }
  function mountHandoff(node,row){
    const destination=OddsCore.quoteDestination(row);
    const label={selection:'Open selection',market:'Open market',event:'Open game'};
    node.innerHTML=`<button type="button" class="button secondary" data-copy-slip>Copy slip</button>
      ${destination?`<a data-advisor-book-link href="${esc(destination.url)}" target="_blank" rel="noopener noreferrer">${label[destination.kind]} at ${esc(row.book)} ↗</a>`:'<small>Sportsbook link unavailable for this quote.</small>'}
      <p role="status"></p><label hidden>Slip text<textarea readonly rows="6" data-slip-text></textarea></label>`;
    const status=node.querySelector('[role="status"]'),text=node.querySelector('textarea');
    text.value=slip(row);
    node.addEventListener('click',async event=>{
      if(event.target.closest('[data-advisor-book-link]')){
        const current=OddsCore.quoteDestination(currentRow(row));
        if(current?.url!==destination.url||current.kind!==destination.kind){event.preventDefault();status.textContent='This quote changed or expired. Refresh prices.';}
      }
      if(!event.target.closest('[data-copy-slip]'))return;
      try{await navigator.clipboard.writeText(text.value);status.textContent='Slip copied.';}
      catch{text.parentElement.hidden=false;text.focus();text.select();status.textContent='Slip text selected for manual copying.';}
    });
  }

  function throughDate(value){return value?String(value).replace(/T.*$/,''):'unavailable';}
  function qualityMarkup(model){
    const q=model?.quality,meta=model?.meta;
    if(!q||!meta)return '<p>Published model evaluation is unavailable.</p>';
    const test=q.test??{};
    const rows=[['Candidate',test.candidate],['Reference baseline',test.baseline],['Incumbent',test.incumbent]].filter(([,metric])=>Number.isFinite(metric?.brier));
    const comparison=q.comparison==='did-not-outperform-references'?'The candidate did not outperform the reference models.':q.comparison==='outperformed-references'?'The candidate outperformed the reference models in validation and testing.':'';
    const period=test.period??[test.startsAt?.slice(0,10),test.through?.slice(0,10)].filter(Boolean).join(' to ');
    const calibration=test.candidate?.calibration?.map(bin=>bin.games??bin.n).filter(Number.isFinite);
    return `<p>${esc(meta.selectedModel??'Model')} · ${esc(meta.version??'Version unavailable')}<br>Results through ${esc(throughDate(meta.dataThrough))} · ${(meta.sampleSize??q.training?.games)!=null?esc(meta.sampleSize??q.training?.games)+' results in model data':'sample size unavailable'}.</p>
      ${comparison?`<p>${comparison}</p>`:''}<p>${rows.length?`Held-out winner evaluation${period?' · '+esc(period):''}. Lower scores are better.`:'Held-out winner metrics unavailable.'} Staking validation is unavailable.</p>
      ${calibration?.length?`<p>Candidate calibration counts by probability bin (low to high) · ${calibration.join(' / ')}.</p>`:''}
      ${rows.length?`<table><thead><tr><th>Model</th><th>Games</th><th>Brier</th><th>Log loss</th></tr></thead><tbody>${rows.map(([label,m])=>`<tr><th scope="row">${label}</th><td>${esc(m.games??m.n??'—')}</td><td>${number(m.brier)}</td><td>${number(m.logLoss)}</td></tr>`).join('')}</tbody></table>`:''}`;
  }
  function quality(sport){return `<details class="advisor-quality"><summary>Model quality</summary>${qualityMarkup(models?.sports?.[sport])}</details>`;}
  function loadModels(retry=false){
    if(loading||models&&!retry)return loading;
    modelError='';
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
    loading=Promise.resolve().then(()=>root.fetch((root.SPORTS_BUDDY_HOST?.assetBase??'')+'data/advisor-models.json',{signal:controller.signal}))
      .then(response=>{if(!response.ok)throw Error();return response.json();})
      .then(data=>{if(data?.schemaVersion!==1||!data.sports)throw Error();models=data;})
      .catch(()=>{modelError='Published model evaluation could not be loaded.';})
      .finally(()=>{clearTimeout(timeout);loading=null;refresh();root.NFLRecommendations?.refresh();});
    return loading;
  }

  function route(sport,view){
    if(state.sport!==sport||state.view!==view)close(false);
    state.sport=names[sport]?sport:null;
    state.view=view;
    nav().hidden=!state.sport;
    board().hidden=!state.sport||view!=='recommendations';
    if(!state.sport){clearTimeout(timer);return;}
    const routes=[['recommendations','Recommendations'],['sim',sport==='basketball'?'Brackets':'Games'],['betting','Market Board'],['analysis','Analysis'],['saved','Saved Picks'],['performance','Model quality']];
    nav().innerHTML=`<strong>${names[sport]}</strong>${routes.map(([id,label])=>`<a data-advisor-route="${id}" href="#${sport}?view=${['analysis','performance'].includes(id)?'recommendations':id}" ${id===view?'aria-current="page"':''}>${label}</a>`).join('')}`;
    if(board().hidden){clearTimeout(timer);return;}
    state.game='';state.market='h2h';
    board().innerHTML=`<header><h1 id="sports-recommendations-title">${names[sport]} recommendations</h1><p>Experimental model estimates for upcoming full-game moneylines.</p></header>
      <div class="advisor-filter"><label>Game<select id="advisor-game"></select></label><label>Market<select id="advisor-market"><option value="h2h">Moneyline</option><option value="spreads">Spread</option><option value="totals">Total</option></select></label>
      <button type="button" class="button primary" id="advisor-load">Load live prices</button></div><p id="advisor-status" role="status"></p><div id="advisor-results"></div><div id="advisor-model-quality"></div>`;
    void loadModels();refresh();
  }

  function statistic(label,value){return `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`;}
  function card(a){
    const q=a.quote,i=state.rows.push(q)-1,m=a.metrics;
    const logo=TeamLogos.markup(q.sport,{name:q.selection});
    return `<article class="advisor-card"><div class="advisor-card-heading">${logo}<div><h3>${esc(q.selection)}</h3><p>${esc(q.eventName)} · ${esc(quoteDate(q.start))}</p></div><strong>${priceLabel(q.odds)}</strong></div>
      <p>${esc(q.book)} · ${esc(marketLabel(q.market))} ${esc(q.line??'')} · ${esc(OddsCore.freshness(q))}</p>
      ${m?`<p><strong>Experimental model estimate</strong>${Math.abs(a.marketEdge)>=.15?' · Large model–market disagreement':''}</p><dl class="rec-metrics">${statistic('Model win',percent(m.probability))}${statistic('Break-even',percent(m.breakEven))}${statistic('Model EV',percent(m.expectedReturn))}</dl>`:''}
      <button type="button" class="button primary" data-advisor-quote="${i}">Analyze <span class="sr-only">${esc(q.selection)} at ${esc(q.book)}</span>↗</button></article>`;
  }
  function refresh(){
    clearTimeout(timer);timer=null;
    if(state.row){
      const current=currentRow(state.row);
      if(!current){close(false);}
      else if(assessment&&!providerOffer(current)){close(false);}
      else drawAssessment();
    }
    if(board().hidden){if(state.row)timer=setTimeout(refresh,30000);return;}
    const sport=state.sport,b=getBetting(sport),now=Date.now();
    const rows=b.rows.filter(row=>row.sport===sport&&Date.parse(row.start)>now&&row.state==='pre');
    const events=new Map(rows.map(row=>[row.eventId,row]));
    if(!events.has(state.game))state.game='';
    const game=get('advisor-game');
    const options='<option value="">All upcoming games</option>'+[...events.values()].sort((a,b)=>Date.parse(a.start)-Date.parse(b.start)).map(row=>`<option value="${esc(row.eventId)}">${esc(row.eventName)}</option>`).join('');
    if(game.innerHTML!==options)game.innerHTML=options;
    game.value=state.game;
    const load=get('advisor-load');
    load.disabled=b.busy||!oddsConnected();load.textContent=b.busy?'Loading prices…':b.provider.startsWith('The Odds API')?'Refresh live prices':'Load live prices';
    get('advisor-status').textContent=[b.error,loading?'Loading model data…':modelError,b.provider+' · Retrieved '+quoteDate(b.fetched),
      !oddsConnected()?(hostedOdds()?'Sign in with Google to load live prices.':'Connect a provider in the Market Board to load live prices.'):null].filter(Boolean).join(' ');
    const ranked=SportsAdvisorCore.rank({sport,quotes:rows,models,now,gameId:state.game||null});
    const shown=rows.filter(row=>(!state.game||row.eventId===state.game)&&row.market===state.market);
    const quoted=OddsCore.groupPrices(shown).map(group=>group.best);
    const focused=document.activeElement?.dataset.advisorQuote;
    const previous=state.rows[focused];state.rows=[];
    const list=state.market==='h2h'?[...ranked.picks,...(ranked.exploratory??[])]:[];
    const reason=state.market!=='h2h'?'Model probabilities are unavailable for this market.':!shown.length?'No upcoming prices in this selection.':!models?'Published model data unavailable.':
      [...new Set(ranked.excluded.map(entry=>entry.reason))].slice(0,3).join(' ');
    get('advisor-results').innerHTML=`<h2>${list.length?'Ranked estimates':'No qualifying selections'}</h2>
      ${list.length?`<div class="advisor-cards">${list.map(card).join('')}</div>`:`<p class="advisor-empty">${esc(reason||'The model estimates do not meet the ranking requirements.')}</p>`}
      ${quoted.length?`<details class="advisor-available" ${list.length?'':'open'}><summary>Available prices (${quoted.length})</summary><div class="advisor-cards">${quoted.map(quote=>card({quote})).join('')}</div></details>`:''}`;
    const modelView=get('advisor-model-quality'),markup=quality(sport)+(modelError?'<button type="button" id="advisor-model-retry">Retry model data</button>':'');
    if(modelView.dataset.content!==markup){
      const open=modelView.querySelector('details')?.open;
      modelView.innerHTML=markup;modelView.dataset.content=markup;
      if(open)modelView.querySelector('details').open=true;
    }
    if(previous){const i=state.rows.findIndex(q=>sameOffer(q,previous));(board().querySelector(`[data-advisor-quote="${i}"]`)??game).focus({preventScroll:true});}
    const deadlines=[now+30000,...rows.flatMap(q=>[Date.parse(q.start),Date.parse(q.updated)+900001])];
    timer=setTimeout(refresh,Math.min(...deadlines.filter(deadline=>deadline>now))-now);
  }

  function drawAssessment(){
    if(!state.row)return;
    const q=state.row,b=getBetting(q.sport),now=Date.now();
    const local=SportsAdvisorCore.analyze({sport:q.sport,row:q,quotes:b.rows,models,now});
    const evidence=JSON.stringify([local.game,local.metrics,local.pairedQuote,local.reasons]);
    if(selectedEvidence!==null&&selectedEvidence!==evidence){assessment=null;discussion?.clear();}
    selectedEvidence=evidence;
    const a=assessment??local,m=a.metrics,s=a.simulation;
    const details=panel().querySelector('#advisor-assessment');
    const open=details.querySelector('details')?.open;
    const html=`<h3>${verdicts[a.verdict]??verdicts.unavailable}</h3><p>${esc(a.reasons.join(' '))}</p>
      ${m?`<dl class="rec-metrics">${statistic('Model win',percent(m.unconditionalProbability))}${statistic('Break-even',percent(m.breakEven))}${statistic('Market no-vig',percent(a.noVig))}${statistic('Model EV',percent(m.expectedReturn))}</dl><p>EV per unit = P(win) × (decimal odds − 1) − P(loss).</p>`:''}
      ${s?`<p>${esc(s.trials)} seeded trials · Monte Carlo error ${percent(s.standardError)}. Sampling error does not measure model uncertainty.</p>`:''}
      <p><strong>Recommended stake unavailable.</strong> ${esc(a.evidence?.validationReason??'')}</p>
      <details><summary>Model and evidence</summary><p>${esc(a.meta?.selectedModel??'Unavailable')} · ${esc(a.meta?.version??'Unavailable')} · Results through ${esc(throughDate(a.meta?.dataThrough))}</p>
      <p>${esc((a.limitations??[]).join(' '))}</p></details>`;
    if(details.dataset.content!==html){details.innerHTML=html;details.dataset.content=html;if(open)details.querySelector('details').open=true;}
    discussion?.sync();
  }
  function analyze(row,button){
    if(!row||row.sport!==state.sport)return;
    if(sameOffer(row,state.row)){get('advisor-close').focus();return;}
    close(false);state.row=row;trigger=button;
    const rail=panel();
    rail.hidden=false;document.body.classList.add('with-sports-analysis');
    rail.innerHTML=`<div class="rec-panel-heading"><h2 id="sports-analysis-title">Selection analysis</h2><button type="button" id="advisor-close">Close</button></div>
      <p>${esc(row.eventName)} · ${esc(quoteDate(row.start))}</p><h3>${esc([row.participant,row.selection].filter(Boolean).join(' · '))}</h3>
      <p>${esc(marketLabel(row.market))} ${esc(row.line??'')} · ${priceLabel(row.odds)} · ${esc(row.book)}</p>
      <p>${esc(row.source)} · Book update ${esc(quoteDate(row.timestampKind==='provider'?row.updated:null))}<br>Retrieved ${esc(quoteDate(row.retrievedAt??(row.timestampKind==='retrieved'?row.updated:null)))}</p>
      <div id="advisor-assessment"></div><div class="advisor-handoff"></div><section class="advisor-conversation"></section>`;
    mountHandoff(rail.querySelector('.advisor-handoff'),row);
    const enabled=()=>Boolean(transport()?.requestSportsAnalysis&&currentRow(row)&&providerOffer(row));
    discussion=mountConversation(rail.querySelector('.advisor-conversation'),{
      enabled,request:question=>transport().requestSportsAnalysis({...quoteFields(row),question}),onAssessment(result){
        const a=result.analysis;
        if(!enabled()||!sameIdentity(a.quote,row)||(a.verdict!=='unavailable'&&!sameOffer(a.quote,row)))return false;
        assessment=a;drawAssessment();return result.agent.text;
      }
    });
    drawAssessment();get('advisor-close').focus();
    void loadModels();void discussion.send();
    if(timer===null)timer=setTimeout(refresh,30000);
  }
  function close(restore=true){
    if(panel().hidden)return;
    discussion?.clear();discussion=null;assessment=null;selectedEvidence=null;
    panel().hidden=true;panel().replaceChildren();document.body.classList.remove('with-sports-analysis');
    state.row=null;
    if(restore)(trigger?.isConnected?trigger:get('advisor-game')??nav().querySelector('[aria-current]'))?.focus({preventScroll:true});
    trigger=null;
  }

  document.addEventListener('click',event=>{
    const link=event.target.closest('[data-advisor-route]');
    if(link&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){
      event.preventDefault();const [sport,query]=link.hash.slice(1).split('?');navigate(sport+'?'+query);
      if(link.dataset.advisorRoute==='analysis')get('advisor-game')?.focus();
      if(link.dataset.advisorRoute==='performance'){
        const detail=get('advisor-model-quality').querySelector('details');detail.open=true;detail.querySelector('summary').focus();
      }
      return;
    }
    if(event.target.closest('#advisor-load'))void refreshBetting('api-games');
    if(event.target.closest('#advisor-model-retry'))void loadModels(true);
    if(event.target.closest('#advisor-close'))close();
    const button=event.target.closest('[data-advisor-quote]');if(button)analyze(state.rows[button.dataset.advisorQuote],button);
  });
  document.addEventListener('change',event=>{
    if(event.target.id==='advisor-game'){state.game=event.target.value;close(false);refresh();}
    if(event.target.id==='advisor-market'){state.market=event.target.value;close(false);refresh();}
  });
  document.addEventListener('keydown',event=>{
    if(panel().hidden)return;
    if(event.key==='Escape')close();
    if(event.key==='Tab'&&root.matchMedia?.('(max-width:760px)').matches){
      const controls=[...panel().querySelectorAll('button:not(:disabled),summary,a[href],textarea:not(:disabled)')].filter(el=>!el.closest('[hidden]'));
      if(event.shiftKey&&document.activeElement===controls[0]){event.preventDefault();controls.at(-1)?.focus();}
      if(!event.shiftKey&&document.activeElement===controls.at(-1)){event.preventDefault();controls[0]?.focus();}
    }
  });
  root.addEventListener('sportsbuddy:auth-changed',()=>{close(false);refresh();});
  root.addEventListener('focus',refresh);
  root.addEventListener('pagehide',()=>clearTimeout(timer));
  root.addEventListener('pageshow',refresh);
  root.SportsAdvisorUI={route,refresh,analyze,mountConversation,mountHandoff,quoteFields,quality,loadModels,signInTag};
})(window);

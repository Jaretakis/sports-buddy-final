/* NFL shell. All probabilities and eligibility decisions come from the shared quantitative module. */
(function(root){
  'use strict';
  const primary=[['recommendations','Recommendations'],['games','Games'],['markets','Market Board'],['my-picks','My Picks'],['performance','Performance'],['news','News']];
  const advanced=[['picks','Legacy Top Picks'],['props','Player Props'],['value','Value Lab'],['backtest','Backtest Lab'],['sim','Weekly simulation'],['builder','Build picks'],['saved','Saved pick sets'],['matchup','Matchup Engine'],['ratings','Team Ratings'],['upsets','Upset Alerts'],['history','Prediction History'],['sources','Data & APIs']];
  const marketTabs=new Map([['markets','board'],['props','props'],['value','value'],['backtest','backtest'],['sources','sources']]);
  const routes=new Set([...primary,...advanced].map(([key])=>key).concat('today','next'));
  const aliases=new Map([['board','markets'],['betting','markets'],['week','games'],['this-week','games'],['top-picks','picks']]);
  const deskRoutes=new Set(['games','picks','my-picks','performance','today','next']);
  const normalize=view=>routes.has(view)?view:aliases.get(view)??'recommendations';
  const {canonicalCode}=NFLDesk;
  const named=code=>NFLSettlement.teamName(canonicalCode(code));
  const verdicts={'potential-value':'Potential value','no-edge':'No model edge',unavailable:'Unable to assess'};
  const percent=value=>Number.isFinite(value)?(100*value).toFixed(1)+'%':'Unavailable';
  const points=value=>Number.isFinite(value)?(100*value).toFixed(1)+' pp':'Unavailable';
  const get=id=>document.getElementById(id);
  const board=()=>get('nfl-recommendations'),panel=()=>get('nfl-analysis');
  const state={view:null,data:null,news:[],error:'',loading:false,gameId:'',search:'',picks:[],row:null};
  let pending=null,timer=null,trigger=null,agentStatus='',agentText='',remote=null,sourceAtRequest=null,sequence=0,activated=false,panelMarkup='',conversation=null,checking=false;
  const fields=row=>({eventId:row.eventId,selection:row.selection,market:row.market,line:row.line??null,bookKey:row.bookKey,participant:row.participant||'',expectedOdds:row.odds,expectedUpdated:row.updated});
  const same=(a,b)=>a&&b&&['sport','start','home','away'].every(k=>a[k]===b[k])&&Object.entries(fields(a)).every(([key,val])=>fields(b)[key]===val);
  function upcoming(g,now){return Date.parse(g.kickoff)>now&&g.homeScore==null&&g.awayScore==null&&(!g.state||g.state==='pre');}
  function newsEvidence(item){
    const sources=item.sources.map(s=>'<a href="'+esc(s.url)+'" target="_blank" rel="noopener noreferrer">'+
      esc(s.title)+' · Published '+esc(s.publishedAt??'unavailable')+(s.retrievedAt?' · Retrieved '+esc(s.retrievedAt):'')+' ↗</a>').join(' ');
    return '<p><strong>'+esc(item.title)+'</strong> · '+esc(item.summary)+' · Expires '+esc(quoteDate(item.expiresAt))+
      '.</p><p><strong>Interpretation and counterevidence</strong> '+esc(item.whyItMatters)+
      '</p><p>Reviewed context only. The model probabilities are unchanged. '+sources+'</p>';
  }
  function input(now=Date.now()){
    return {now,quotes:NFLSettlement.applyPolicies(getBetting('nfl').rows,now),games:state.data?.games??[],meta:state.data?.meta,news:state.news,teamName:named};
  }
  async function fetchData(force=false){
    if(pending || (state.data&&!force))return pending;
    state.loading=true;state.error='';refresh();
    pending=(async()=>{
      const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
      async function json(name){
        const response=await root.fetch((root.SPORTS_BUDDY_HOST?.assetBase??'')+'apps/nfl/data/'+name+'.json',{signal:controller.signal,cache:'no-store'});
        if(!response.ok)throw Error('Could not load the published NFL forecast files.');
        return response.json();
      }
      try{
        const [data,history,news]=await Promise.all([json('winner-data'),json('winner-history'),json('news-insights').catch(()=>null)]);
        const now=Date.now();
        NFLDesk.validateArtifacts(data,history,now);state.data=data;state.news=NFLRecommender.reviewedNews(news,now);
      }catch(error){state.error='Forecast unavailable. '+(error.name==='AbortError'?'The request timed out.':error.message);}
      finally{clearTimeout(timeout);state.loading=false;}
    })();
    await pending;pending=null;refresh();
  }
  function navigation(){
    const sidebar=get('nfl-sidebar');
    if(!sidebar.hasChildNodes()){
      const links=items=>items.map(([key,label])=>`<a href="#nfl?view=${key}" data-nfl-route="${key}">${label}</a>`).join('');
      sidebar.innerHTML=`<div class="nfl-sidebar-header"><strong class="nfl-sidebar-title">NFL workspace</strong><button id="nfl-menu-close" type="button">Close</button></div><div class="nfl-nav-links">${links(primary)}</div><details><summary>Advanced tools</summary><div class="nfl-nav-links">${links(advanced)}</div></details><details><summary>Sports directory</summary><div class="nfl-nav-links"><a href="#home">All sports</a><a href="#basketball">NCAA Basketball</a><a href="#nhl">NHL</a><a href="#mlb">MLB</a><a href="#cfb">College Football</a><a href="${root.SPORTS_BUDDY_HOST?.assetBase??''}apps/tournament-lab/index.html">Tournament Lab</a></div></details>`;
    }
    const selected=['today','next'].includes(state.view)?'games':state.view;
    sidebar.querySelectorAll('[data-nfl-route]').forEach(link=>{
      if(link.dataset.nflRoute===selected){link.setAttribute('aria-current','page');const details=link.closest('details');if(details)details.open=true;}
      else link.removeAttribute('aria-current');
    });
    sidebar.hidden=false;get('nfl-menu-toggle').hidden=false;
  }
  function drawer(open,restore=false){
    const toggle=get('nfl-menu-toggle'),sidebar=get('nfl-sidebar');if(!toggle||!sidebar)return;
    toggle.setAttribute('aria-expanded',String(open));sidebar.classList.toggle('is-open',open);
    if(open)get('nfl-menu-close')?.focus();else if(restore)toggle.focus();
  }
  function syncChild(view){
    if(active!=='nfl')return;state.view=normalize(view);navigation();
    const hash='#nfl?view='+state.view;if(location.hash!==hash)history.pushState(null,'',hash);
  }
  function show(view){
    close(false);drawer(false);activated=true;state.view=normalize(view);navigation();
    if(!deskRoutes.has(state.view))root.__NFL_DESK_INSTANCE?.pause?.();
    board().hidden=state.view!=='recommendations';
    if(state.view!=='recommendations')state.picks=[];
    if(state.view==='recommendations'||marketTabs.has(state.view)){
      pendingOriginalViews.nfl=null;
      originalViews.nfl=state.view==='recommendations'?'recommendations':'betting';
      renderOriginal('nfl');
      if(marketTabs.has(state.view)){getBetting('nfl').tab=marketTabs.get(state.view);renderBetting();}
      else renderBoard();
      if(!state.data&&!pending)void fetchData();
      if(state.view==='recommendations')void root.SportsAdvisorUI?.loadModels();
    }else{
      requestOriginalView('nfl',state.view==='games'?'week':state.view,true,true);
    }
    schedule();
  }
  function go(view){
    if(!routes.has(view)&&!aliases.has(view))return false;
    navigate('nfl?view='+normalize(view));
    return pendingOriginalViews.nfl===null;
  }
  function leave(){
    activated=false;root.__NFL_DESK_INSTANCE?.pause?.();clearTimeout(timer);timer=null;close(false);drawer(false);
    state.gameId='';state.search='';state.picks=[];state.view=null;
    for(const id of ['nfl-sidebar','nfl-menu-toggle','nfl-recommendations'])get(id).hidden=true;
  }
  function stats(items){return '<dl class="rec-metrics">'+items.map(([label,val])=>`<div><dt>${esc(label)}</dt><dd>${esc(val)}</dd></div>`).join('')+'</dl>';}
  function card(a,i){
    const q=a.quote,m=a.metrics;
    return `<article class="rec-card"><div class="rec-card-heading">${TeamLogos.markup('nfl',{code:a.game[a.side]})}<div><h3>${esc(q.selection)}</h3><p>${esc(q.eventName)} · ${esc(quoteDate(q.start))}</p></div><strong class="rec-price">${priceLabel(q.odds)}</strong></div><p>Moneyline · ${esc(q.book)} · Updated ${esc(quoteDate(q.updated))}</p><p><strong>Experimental model estimate</strong>${Math.abs(a.marketEdge)>=.15?' · Large model–market disagreement':''}</p>
      ${stats([['Model win · no tie',percent(m.probability)],['Break-even',percent(m.breakEven)],['Edge',points(m.edge)],['Expected return',percent(m.expectedReturn)]])}
      <button class="button primary" data-rec-analyze="${i}">Analyze <span class="sr-only">${esc(q.selection)} at ${esc(q.book)}</span>↗</button></article>`;
  }
  function emptyState(){
    if(state.loading)return '<div class="rec-empty"><h3>Checking forecast coverage…</h3></div>';
    if(!oddsConnected()){
      const host=hostedOdds(),snapshot=getBetting('nfl').fetched;
      return `<div class="rec-empty"><h3>Live prices needed</h3><p>Picks only use sportsbook prices fetched in the last 15 minutes${snapshot?`, so the saved prices from ${esc(quoteDate(snapshot))} can’t produce one`:''}. ${host?'Sign in to load today’s prices.':'Connect a provider in Data &amp; APIs to load today’s prices.'}</p>${host?.openAccount?'<button class="button primary" id="rec-signin">Sign in to load prices</button>':''}</div>`;
    }
    return '<div class="rec-empty"><h3>No qualifying selections</h3><p>No game clears the bar right now. A pick needs a model forecast, a current price for both sides, verified tie rules and an expected return above 2%. An empty list is a normal result.</p></div>';
  }
  function renderBoard(){
    const container=board();if(!activated||state.view!=='recommendations')return;
    if(!container.hasChildNodes())container.innerHTML=`<header class="rec-heading"><h1 id="recommendations-title">Recommendations</h1><p>Pregame NFL moneylines ranked by model-estimated return.</p></header><div class="rec-controls"><label>Game<select id="rec-game"></select></label><label>Search teams<input type="search" id="rec-search" placeholder="Team or matchup"></label><button class="button primary" id="rec-load">Load live prices</button></div><p id="rec-status" role="status"></p><div id="rec-body"></div><div id="nfl-model-quality"></div>`;
    const options=input(),b=getBetting('nfl');
    const upcomingGames=options.games.filter(g=>upcoming(g,options.now)).sort((a,c)=>Date.parse(a.kickoff)-Date.parse(c.kickoff));
    if(state.data&&state.gameId&&!upcomingGames.some(g=>g.id===state.gameId))state.gameId='';
    const selector=get('rec-game'),html='<option value="">All upcoming games</option>'+upcomingGames.map(g=>`<option value="${esc(g.id)}">${esc(named(g.away))} at ${esc(named(g.home))} · ${esc(quoteDate(g.kickoff))}</option>`).join('');
    if(selector.innerHTML!==html)selector.innerHTML=html;
    selector.value=state.gameId;get('rec-search').value=state.search;
    const search=state.search.trim().toLowerCase(),games=upcomingGames.filter(g=>(named(g.away)+' '+g.away+' '+named(g.home)+' '+g.home).toLowerCase().includes(search));
    const ranked=NFLRecommender.rankSelections({...options,games,gameId:state.gameId||null});
    const focusedButton=document.activeElement?.closest('[data-rec-analyze]');
    const focusedQuote=focusedButton&&state.picks[Number(focusedButton.dataset.recAnalyze)]?.quote;
    state.picks=ranked.picks;
    const load=get('rec-load');load.disabled=b.busy||state.loading||!oddsConnected();load.textContent=b.busy?'Loading prices…':'Refresh live prices';
    const status=[state.loading?'Loading published forecasts…':state.error,b.error,b.provider+' · Retrieved '+quoteDate(b.fetched)];
    if(!oddsConnected())status.push(hostedOdds()?'Sign in to refresh live prices.':'Connect a provider in Data & APIs to refresh prices.');
    if(state.data)status.push('Model generated '+quoteDate(state.data.meta.generatedAt)+' · Results through '+state.data.meta.dataThrough+'.');
    get('rec-status').textContent=status.filter(Boolean).join(' ');
    const reasons=new Map();for(const x of ranked.excluded)reasons.set(x.reason,(reasons.get(x.reason)||0)+1);
    get('rec-body').innerHTML=`<div class="rec-section-heading"><h2>Ranked selections</h2><span>${ranked.coverage.displayed} shown · ${ranked.coverage.games} upcoming games</span></div><div class="rec-cards">${ranked.picks.map(card).join('')||emptyState()}</div>
      ${reasons.size?`<section class="rec-coverage"><h3>Coverage details</h3><ul>${[...reasons].map(([reason,n])=>`<li>${esc(reason)} <strong>× ${n}</strong></li>`).join('')}</ul></section>`:''}
      <p class="rec-note">Experimental winner model. Probability edge compares the non-tie win chance with break-even. Expected return includes ties. Recommended stake unavailable without reviewed staking validation.</p>
      ${state.error?'<button class="button secondary" id="rec-retry">Retry forecasts</button>':''}`;
    if(focusedQuote)(rankedButton(focusedQuote)??selector).focus({preventScroll:true});
    const quality=get('nfl-model-quality'),markup=root.SportsAdvisorUI?.quality('nfl');
    if(markup&&quality.dataset.content!==markup){const open=quality.querySelector('details')?.open;quality.innerHTML=markup;quality.dataset.content=markup;if(open)quality.querySelector('details').open=true;}
  }
  function rankedButton(row){
    const index=state.picks.findIndex(p=>same(p.quote,row));
    return board().querySelector('[data-rec-analyze="'+index+'"]');
  }
  function evaluate(){
    const options=input(),current=options.quotes.find(q=>same(q,state.row))??state.row;
    return NFLRecommender.analyzeSelection({...options,row:current});
  }
  function sourceSnapshot(analysis){
    // Retain the displayed forecast, both offers and their evidence as they existed when the request began.
    return JSON.stringify([analysis.verdict,analysis.game,analysis.meta,analysis.quote,analysis.pairedQuote,analysis.evidence]);
  }
  function currentAssessment(local){
    if(sourceAtRequest!==null&&sourceSnapshot(local)!==sourceAtRequest){sourceAtRequest=null;conversation?.clear();}
    if(!remote)return {analysis:local,explanation:false};
    if(remote.verdict==='unavailable')return {analysis:{...local,eligible:false,verdict:'unavailable',
      metrics:null,simulation:null,noVig:null,marketEdge:null,reasons:remote.reasons},explanation:true};
    if(sourceAtRequest===null){
      remote=null;agentText='';agentStatus='Inputs changed. Showing the current local assessment.';
      return {analysis:local,explanation:false};
    }
    const verified=NFLRecommender.analyzeSelection({row:remote.quote,quotes:[remote.quote,remote.pairedQuote],
      games:[remote.game],meta:remote.meta,news:state.news,now:Date.now(),teamName:named});
    if(verified.verdict==='unavailable')return {analysis:verified,explanation:false};
    if(!same(verified.pairedQuote,local.pairedQuote)||verified.game?.id!==local.game?.id||
      verified.metrics?.probability!==local.metrics?.probability||verified.metrics?.tie!==local.metrics?.tie||
      verified.meta?.version!==local.meta?.version||verified.verdict!==remote.verdict){
      return {analysis:{...local,verdict:'unavailable',eligible:false,metrics:null,simulation:null,
        reasons:['The current server and browser evidence disagree. Refresh the forecasts and prices.']},explanation:false};
    }
    return {analysis:verified,explanation:JSON.stringify(verified.evidence.news)===JSON.stringify(remote.evidence?.news??[])};
  }
  function drawAnalysis(){
    if(!state.row||!activated)return;
    const q=state.row,{analysis:a,explanation:agentCurrent}=currentAssessment(evaluate());
    const m=a.metrics,simulation=a.simulation,meta=a.meta??state.data?.meta;
    const text=agentCurrent?agentText:'';
    const providerTime=q.timestampKind==='provider'?q.updated:null;
    const retrievedTime=q.retrievedAt??(q.timestampKind==='retrieved'?q.updated:null);
    const timeLabel=time=>Number.isFinite(Date.parse(time))?quoteDate(time):'unavailable';
    const details=m?stats([['Win · including ties',percent(m.unconditionalProbability)],['Win · no tie',percent(m.probability)],['Tie (push)',percent(m.tie)],['Break-even · no tie',percent(m.breakEven)],['Probability edge',points(m.edge)],['No-vig market',percent(a.noVig)],['Edge vs no-vig',points(a.marketEdge)],['EV · including ties',percent(m.expectedReturn)],['EV · no tie',percent(m.conditionalExpectedReturn)]]):'';
    const body=get('nfl-analysis-body');
    const expanded=body.querySelector('details')?.open;
    const focus=document.activeElement,focusIndex=[...body.querySelectorAll('summary,a')].indexOf(focus);
    const html=`<p class="rec-context">${esc(q.eventName)} · ${esc(quoteDate(q.start))}</p><h3>${esc([q.participant,q.selection].filter(Boolean).join(' · '))}</h3><p>${esc(marketLabel(q.market))} ${esc(q.line??'')} · ${esc(priceLabel(q.odds))} · ${esc(q.book)}</p><p class="rec-context">${esc(q.source??'Source unavailable')}${q.bundled?' · bundled snapshot':''}<br>Book update ${esc(timeLabel(providerTime))}<br>Retrieved ${esc(timeLabel(retrievedTime))}</p>
      <div class="rec-verdict" role="status"><h3>${esc(verdicts[a.verdict]??verdicts.unavailable)}</h3><p>${esc(a.reasons.join(' '))}</p></div>${details}
      ${m?`<p>EV per unit = P(win) × (decimal odds − 1) − P(loss).</p>`:''}
      ${simulation?`<p><strong>Seeded simulation</strong><br>${esc(simulation.trials.toLocaleString())} trials · mean return ${percent(simulation.meanReturn)} · Monte Carlo standard error ${points(simulation.standardError)} on mean return. This measures sampling variation in the simulation.</p>`:''}
      ${m?`<p><strong>Theoretical quarter-Kelly</strong><br>${percent(a.eligible?m.theoreticalStake:0)} of bankroll · research only. Assumes ties refund the stake and uses non-tie win probability with a 5% cap.</p>`:''}
      <p><strong>Recommended stake</strong><br>Unavailable. ${esc(a.evidence?.validationReason??'Selection-level validation is unavailable.')}</p>
      <details><summary>Model and evidence</summary><p>${esc(meta?.selectedModel??'Unavailable')} · ${esc(meta?.version??'Unavailable')} · calibration ${meta?.calibrated?'active':'inactive'}. Forecast generated ${esc(quoteDate(meta?.generatedAt))}. Results through ${esc(meta?.dataThrough??'unavailable')}.</p><p>Team sample sizes: ${esc(a.game?.away??'Away')} ${esc(a.evidence?.teamSamples?.away??'unavailable')} · ${esc(a.game?.home??'Home')} ${esc(a.evidence?.teamSamples?.home??'unavailable')}. Selection-level validation sample: ${esc(a.evidence?.sampleSize??'unavailable')}.</p><p>${esc((a.limitations??[]).join(' '))}</p>
      ${a.quote?.settlementSource?`<p><a target="_blank" rel="noopener noreferrer" href="${esc(a.quote.settlementSource)}">Tie settlement rule ↗</a></p>`:''}
      ${(a.evidence?.news??[]).map(newsEvidence).join('')||'<p>No current reviewed matchup news.</p>'}</details><section class="rec-agent" aria-live="polite"><h3>Agent explanation ${root.SportsAdvisorUI?.signInTag??''}</h3><p>${esc(agentCurrent||!remote?agentStatus:'Agent explanation unavailable for the current evidence.')}</p>${text?`<p>${esc(text)}</p>`:''}${hostedOdds()&&!hostedOdds().signedIn?'<button type="button" class="button primary" data-agent-signin>Sign in with Google</button>':''}</section>`;
    if(panelMarkup!==html){
      body.innerHTML=html;panelMarkup=html;
      if(expanded)body.querySelector('details').open=true;
      if(focusIndex>=0)body.querySelectorAll('summary,a')[focusIndex]?.focus({preventScroll:true});
    }
  }
  function analyze(row,button){
    if(!row||!activated)return;
    if(state.row&&same(row,state.row)){panel().focus();return;}
    const request=++sequence;state.row={...row};trigger=button;remote=null;agentText='';
    sourceAtRequest=sourceSnapshot(evaluate());
    const host=hostedOdds(),canAsk=host?.ready&&host.signedIn&&typeof host.requestNFLAnalysis==='function';
    agentStatus=canAsk?'Checking the selected quote…':host&&!host.signedIn?'You must sign in with Google to use the agent.':'Agent unavailable. A connected account and configured service are required.';
    checking=Boolean(canAsk);
    panel().innerHTML='<div class="rec-panel-heading"><h2 id="analysis-title">Selection analysis</h2><button type="button" id="rec-close" aria-label="Close analysis">Close</button></div><div id="nfl-analysis-body"></div><div class="advisor-handoff"></div><section class="advisor-conversation"></section>';
    panel().hidden=false;get('originals').classList.add('with-analysis');drawAnalysis();get('rec-close').focus();schedule();
    const ui=root.SportsAdvisorUI;
    ui?.mountHandoff(panel().querySelector('.advisor-handoff'),row);
    const enabled=()=>Boolean(!checking&&hostedOdds()?.signedIn&&hostedOdds()?.ready&&
      (hostedOdds()?.requestSportsAnalysis||hostedOdds()?.requestNFLAnalysis)&&
      row.timestampKind==='provider'&&OddsCore.freshness(row)==='Recently fetched'&&getBetting('nfl').rows.some(q=>same(q,row)));
    conversation=ui?.mountConversation(panel().querySelector('.advisor-conversation'),{
      enabled,request:question=>host.requestSportsAnalysis?host.requestSportsAnalysis({...ui.quoteFields(row),question}):host.requestNFLAnalysis({...fields(row),question}),
      onAssessment(result){
        const a=result.analysis,q=a.quote;
        if(!enabled()||!q||!['eventId','market','selection','line','bookKey','participant'].every(k=>(q[k]??(k==='participant'?'':null))===fields(row)[k])||
          a.verdict!=='unavailable'&&!same(q,row)||sourceSnapshot(evaluate())!==sourceAtRequest)return false;
        remote=a;agentText='';drawAnalysis();return result.agent.text;
      }
    });
    if(canAsk)void (async()=>{
      try{
        const result=await host.requestNFLAnalysis(fields(row));
        if(request!==sequence)return;
        const a=result.analysis,actual=a.quote;
        const id=fields(row);
        if(!actual||!['eventId','market','selection','line','bookKey','participant'].every(k=>(actual[k]??(k==='participant'?'':null))===id[k])||(a.verdict!=='unavailable'&&!same(actual,row)))throw Error('The selected quote could not be verified.');
        remote=a;agentStatus=result.agent.status==='available'?'Verified explanation':result.agent.status==='unconfigured'?'Agent unconfigured.':'Agent unavailable.';agentText=result.agent.text;
      }catch{if(request!==sequence)return;agentStatus='Agent unavailable. Showing the local model assessment.';}
      if(request===sequence){checking=false;refresh();conversation?.sync();}
    })();
  }
  function close(restore=true){
    const p=panel();if(!p||p.hidden)return;
    const fallback=state.view==='recommendations'?(rankedButton(state.row)??get('rec-game')):
      get(state.view==='props'?'prop-event':'market-search')??get('nfl-sidebar')?.querySelector('[aria-current="page"]');
    ++sequence;checking=false;conversation?.clear();conversation=null;p.hidden=true;p.innerHTML='';panelMarkup='';get('originals').classList.remove('with-analysis');state.row=null;remote=null;agentText='';
    if(restore){const target=trigger?.isConnected&&!trigger.closest('[hidden]')?trigger:fallback;target?.focus({preventScroll:true});}
    trigger=null;
  }
  function schedule(){
    clearTimeout(timer);timer=null;if(!activated||(!state.row&&state.view!=='recommendations'))return;
    const now=Date.now(),deadlines=[now+30000];
    for(const q of getBetting('nfl').rows)deadlines.push(Date.parse(q.updated)+900001,Date.parse(q.start),Date.parse(q.settlementExpiresAt));
    if(state.row)deadlines.push(Date.parse(state.row.settlementExpiresAt),Date.parse(remote?.quote?.settlementExpiresAt));
    for(const meta of [state.data?.meta,remote?.meta]){
      // Shared model freshness includes the eighth day and rejects the first millisecond after it.
      for(const stamp of [meta?.generatedAt,meta?.dataThrough])deadlines.push(Date.parse(stamp)+8*86400000+1);
    }
    if(remote?.pairedQuote)deadlines.push(Date.parse(remote.pairedQuote.updated)+900001,Date.parse(remote.pairedQuote.settlementExpiresAt));
    for(const pick of state.picks)deadlines.push(Date.parse(pick.quote.settlementExpiresAt));
    if(state.data)for(const game of state.data.games)deadlines.push(Date.parse(game.kickoff));
    for(const n of remote?.evidence?.news??[])deadlines.push(Date.parse(n.expiresAt));
    const next=deadlines.reduce((n,t)=>t>now?Math.min(n,t):n,now+30000);
    timer=setTimeout(refresh,Math.max(1,next-now));
  }
  function refresh(){if(!activated)return;renderBoard();drawAnalysis();conversation?.sync();schedule();}
  document.addEventListener('click',e=>{
    const route=e.target.closest('[data-nfl-route]');if(route&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey){e.preventDefault();const wasOpen=get('nfl-menu-toggle').getAttribute('aria-expanded')==='true';go(route.dataset.nflRoute);if(wasOpen)get('nfl-menu-toggle').focus();return;}
    if(e.target.closest('#nfl-menu-close'))drawer(false,true);
    if(e.target.closest('#nfl-menu-toggle'))drawer(get('nfl-menu-toggle').getAttribute('aria-expanded')!=='true');
    if(e.target.closest('#rec-close'))close();
    if(e.target.closest('#rec-retry'))void fetchData(true);
    if(e.target.closest('#rec-signin')){hostedOdds()?.openAccount?.();return;}
    if(e.target.closest('#rec-load')&&!getBetting('nfl').busy){void fetchData(true);void refreshBetting('api-games');}
    const button=e.target.closest('[data-rec-analyze]');if(button)analyze(state.picks[Number(button.dataset.recAnalyze)]?.quote,button);
  });
  document.addEventListener('change',e=>{if(e.target.id==='rec-game'){state.gameId=e.target.value;close(false);refresh();}});
  document.addEventListener('input',e=>{if(e.target.id==='rec-search'){state.search=e.target.value;close(false);refresh();}});
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&activated){if(!panel().hidden)close();else if(get('nfl-menu-toggle').getAttribute('aria-expanded')==='true')drawer(false,true);}
    if(e.key==='Tab'&&get('nfl-menu-toggle')?.getAttribute('aria-expanded')==='true'){
      const controls=[...get('nfl-sidebar').querySelectorAll('button,summary,a')].filter(el=>!el.closest('details:not([open])')||el.tagName==='SUMMARY');
      if(e.shiftKey&&document.activeElement===controls[0]){e.preventDefault();controls.at(-1)?.focus();}
      else if(!e.shiftKey&&document.activeElement===controls.at(-1)){e.preventDefault();controls[0]?.focus();}
    }
    if(e.key==='Tab'&&!panel()?.hidden&&root.matchMedia?.('(max-width:760px)').matches){
      const controls=[...panel().querySelectorAll('button:not(:disabled),summary,a[href],textarea:not(:disabled)')].filter(el=>!el.closest('[hidden]')&&(!el.closest('details:not([open])')||el.tagName==='SUMMARY'));
      if(e.shiftKey&&document.activeElement===controls[0]){e.preventDefault();controls.at(-1)?.focus();}
      else if(!e.shiftKey&&document.activeElement===controls.at(-1)){e.preventDefault();controls[0]?.focus();}
    }
  });
  root.addEventListener('focus',refresh);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
  root.addEventListener('sportsbuddy:auth-changed',()=>{if(state.row){++sequence;checking=false;conversation?.clear();remote=null;agentText='';agentStatus='Account updated. Reopen analysis to request an explanation.';}refresh();});
  root.addEventListener('pagehide',()=>{clearTimeout(timer);});root.addEventListener('pageshow',refresh);
  root.NFLRecommendations={state,normalize,navigate:go,show,syncChild,refresh,leave,analyze,close,open({gameId=''}={}){state.gameId=gameId;go('recommendations');}};
})(window);

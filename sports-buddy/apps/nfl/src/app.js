import {generateSlate,gradePicks,createRecord,chance,favorite,outcomeLabel,forecastGames} from './engine.js';
import {createStore} from './storage.js';
import {team} from './teams.js';
import {validateDigest,insightsForWeek,insightsForGame} from './news.js';
import {fetchHeadlines,fetchStory} from './headlines.js';
import {formatDateLabel} from './dates.js';
import {createHistoryView} from './history-view.js';

document.documentElement.classList.toggle('nfl-embedded',window.self!==window.top);

const root=document.querySelector('#app'),status=document.querySelector('#status'),dialogs=document.querySelector('#dialog-root');
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const number=value=>Number(value).toFixed(1),pct=value=>`${(value*100).toFixed(1)}%`;
const signed=value=>`${value>0?'+':''}${number(value)}`;
const date=value=>formatDateLabel(value);
const kickoff=value=>value?new Date(value).toLocaleString('en-US',{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}):'Kickoff time to be confirmed';
const snapshotDate=value=>date(`${value}T12:00:00Z`);
const reviewDate=value=>value?new Date(value).toLocaleString('en-US',{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/Detroit',timeZoneName:'short'}):'Date unavailable';
function sourceDateLabel(source){
  return source.publishedAt?`Published ${date(source.publishedAt)}`:source.retrievedAt?`Publication date unavailable · Checked ${date(source.retrievedAt)}`:'Publication date unavailable';
}
let data,store,state,historyView,toastTimer,dialogCleanup=()=>{};
const headlines={status:'idle',items:[],error:null,loadedAt:null,filter:'all',open:null,stories:new Map()};
const drafts=new Map();
let guidedDesk,guidedElement;
const PRIMARY_TABS=[['week','This Week'],['picks','Top Picks'],['saved','My Picks'],['performance','Performance']];
function primaryTab(){return ['builder','saved'].includes(state.tab)?'saved':state.tab==='history'?'performance':state.tab;}
function showTool(value){state.tab=value;render();}

const TABS=[['sim','Weekly Sim'],['builder','Build My Picks'],['matchup','Matchup Engine'],['ratings','Team Ratings'],['upsets','Upset Alerts'],['news','News & Insights'],['history','Prediction History'],['saved','My Saved Picks']];

// Inside Sports Buddy this page is an iframe sized to its full content height, so fixed
// overlays must be placed within the part of the frame the parent window actually shows.
function visibleBand(){
  try{
    const frame=window.frameElement;if(!frame)return null;
    const rect=frame.getBoundingClientRect(),height=frame.ownerDocument.defaultView.innerHeight;
    const top=Math.max(0,-rect.top),bottom=Math.min(rect.height,height-rect.top);
    return bottom>top?{top,bottom}:null;
  }catch{return null;}
}
function message(text,error=false){
  status.textContent=text;status.classList.toggle('is-error',error);
  const band=visibleBand();
  status.style.top=band?`${Math.max(band.top+12,band.bottom-22-status.offsetHeight)}px`:'';
  status.style.bottom=band?'auto':'';
  status.classList.add('is-visible');
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>status.classList.remove('is-visible'),7000);
}
function key(){return `${state.season}-${state.week}-${state.model}`;}
function sourceGames(){return data.games.filter(g=>g.season===state.season&&g.week===state.week);}
function model(){return data.models.find(m=>m.id===state.model);}
function currentDraft(){
  if(!drafts.has(key())){
    const prepared=generateSlate(sourceGames(),state.model,()=>0);
    drafts.set(key(),{generated:null,custom:{games:prepared.games,picks:{},modelVersion:model().version,dataThrough:data.meta.dataThrough},reopened:null});
  }
  return drafts.get(key());
}
function logo(code){const t=team(code);return window.TeamLogos?.markup?.('nfl',{code,name:t.fullName})??`<span class="team-logo" style="--team-color:${t.color}" aria-hidden="true">${esc(code)}</span>`;}
function teamRow(code,score,probability){const t=team(code);return `<div class="team-row">${logo(code)}<div class="team-name"><span class="team-code">${esc(t.city)}</span><strong>${esc(t.name)}</strong></div><div class="team-forecast"><span class="score">${number(score)}</span><span class="team-chance">${pct(probability)} win</span></div></div>`;}
function savedRows(){try{return store.list();}catch(e){return null;}}
function options(values,current,label=x=>x){return values.map(v=>`<option value="${esc(v)}" ${v===current?'selected':''}>${esc(label(v))}</option>`).join('');}
function activeSlate(){const draft=currentDraft();return draft.reopened??draft.generated??{games:draft.custom.games,picks:{}};}
function modelDetails(){
  return `<details class="model-details"><summary>How accurate are these predictions?</summary><p>Experimental forecasts trained on results through 2023 and evaluated on 544 regular-season games from 2024–2025. The held-out historical comparison has been examined during development; these metrics describe that comparison and do not guarantee future performance.</p><div class="table-wrap"><table><caption class="sr-only">Held-out score and outcome forecast errors</caption><thead><tr><th>Model</th><th>Team-score MAE</th><th>Margin MAE</th><th>Total MAE</th><th>Outcome Brier</th><th>Outcome log loss</th></tr></thead><tbody>${data.models.map(m=>`<tr><th>${esc(m.label)}</th><td>${number(m.metrics.scoreMAE)} pts</td><td>${number(m.metrics.marginMAE)} pts</td><td>${number(m.metrics.totalMAE)} pts</td><td>${number(m.metrics.brier)}</td><td>${number(m.metrics.logLoss)}</td></tr>`).join('')}</tbody></table></div><p>Lower is better for every column. Brier score and log loss are held-out probability error summaries, not a claim that the probabilities are calibrated. Score ranges are experimental training-residual ranges; interval coverage has not been verified.</p><p>The tie probability uses a training-only correction based on observed training tie frequency. It leaves the score forecasts unchanged and rescales the non-tie home/away probabilities; it is not an overtime model. We also examined opponent-adjusted ratings, rest and passing/rushing efficiency in the 2024–2025 comparison, but those features are not part of this default forecast.</p><p>Neutral-site games remove the baseline home advantage and average the ridge forecast across both team designations. Archived older models keep their original behavior.</p><p>Features: last eight completed games' points scored, points allowed and scoring margin. No injuries, betting odds or weather inputs are included. Same-date games are excluded from one another's pregame inputs.</p><p>Snapshot: results through ${snapshotDate(data.meta.dataThrough)}. <a href="https://github.com/nflverse/nfldata" target="_blank" rel="noopener noreferrer">nflverse / Lee Sharpe data</a> · <a href="model/report.md" target="_blank" rel="noopener">Full local model report</a>.</p></details>`;
}
function newsContext(game){
  const count=insightsForGame(data?.news,game).length;
  if(!count)return '';
  return `<aside class="news-callout"><div><span class="eyebrow">Context only</span><strong>News context (${count})</strong><p>Reporting and recent trends add context; they do not change this forecast.</p></div><button type="button" class="btn btn-small btn-secondary" data-action="open-news">Open News &amp; Insights <span aria-hidden="true">↗</span></button></aside>`;
}
function render(){
  const focused=document.activeElement,primaryFocus=focused?.dataset.nflPrimary,toolFocus=focused?.matches?.('[data-nfl-tools]');
  const games=sourceGames(),rows=savedRows(),weekGames=games.length,current=currentDraft();
  const guided=['week','picks','saved','performance'].includes(state.tab);
  const played=games.filter(g=>g.homeScore!==null&&g.awayScore!==null).length;
  root.innerHTML=`<header class="app-header"><div class="header-inner"><a class="brand" href="#" data-home><span class="brand-icon" aria-hidden="true">N</span><span><span class="brand-name">NFL BUDDY</span><span class="brand-sub">Your weekly football playbook</span></span></a><span class="local-badge">LOCAL PREVIEW</span></div></header>
  <main class="page">${guided?'':`<section class="hero"><div><p class="eyebrow">${state.season} season · Week ${state.week}</p><h1 class="hero-title" id="page-title">Every game.<br><em>Your call.</em></h1><p class="hero-sub">Simulate the week. Compare the matchups. Build your picks and see how they stack up.</p></div><div class="hero-side"><div class="hero-art" aria-hidden="true"><span class="football">⌁</span><span class="field-label">WEEK ${String(state.week).padStart(2,'0')}</span></div><div class="hero-summary"><div class="hero-stat"><strong>${weekGames}</strong><span>Games this week</span></div><div class="hero-stat"><strong>${rows?.length??'—'}</strong><span>Saved pick sets</span></div></div></div></section>`}
  ${guided?'':`<div class="toolbar"><div class="toolbar-controls"><div class="field"><label for="season">Season</label><select id="season">${options([...new Set(data.games.map(g=>g.season))].sort((a,b)=>b-a),state.season)}</select></div><div class="field"><label for="week">Week</label><select id="week">${options([...new Set(data.games.filter(g=>g.season===state.season).map(g=>g.week))].sort((a,b)=>a-b),state.week,x=>`Week ${x}`)}</select></div><div class="field"><label for="model">Prediction model</label><select id="model">${options(data.models.map(m=>m.id),state.model,id=>data.models.find(m=>m.id===id).label)}</select></div></div><p class="toolbar-note">Results through ${snapshotDate(data.meta.dataThrough)}<br><span>Saved on this browser only</span></p></div>`}
  <nav class="tabs nfl-primary" aria-label="NFL views">${PRIMARY_TABS.map(([id,label])=>`<button type="button" data-nfl-primary="${id}" class="${primaryTab()===id?'active':''}" ${primaryTab()===id?'aria-current="page"':''}>${label}</button>`).join('')}</nav>
  <label class="nfl-tools-label">Tools <select data-nfl-tools aria-label="NFL Tools"><option value="">Choose a tool…</option>${TABS.filter(([id])=>!['builder','saved','history'].includes(id)).map(([id,label])=>`<option value="${id}" ${state.tab===id?'selected':''}>${esc(label)}${id==='sim'?' (advanced)':''}</option>`).join('')}</select></label>
  <div hidden aria-hidden="true">${TABS.map(([id,label])=>`<button type="button" data-tab="${id}" class="${state.tab===id?'active':''}" tabindex="-1">${label}</button>`).join('')}</div>
  ${['saved','builder'].includes(state.tab)?'<div class="nfl-card-actions"><button type="button" class="btn btn-secondary" data-tab="builder">Build / edit picks</button><button type="button" class="btn btn-secondary" data-tab="saved">Saved pick sets</button></div>':''}
  ${['performance','history'].includes(state.tab)?'<button type="button" class="btn btn-secondary" data-tab="history">Prediction History and archived comparisons</button>':''}

  ${guided?'':state.season<data.meta.latestSeason?`<p class="notice">Historical comparison · ${state.season} predictions use models fitted before 2024. These seasons have been examined during development; final results are shown for comparison.</p>`:played?`<p class="notice">${played} of ${weekGames} games have final results in this snapshot. Predictions use information available before each game; picks made now are for exploration.</p>`:''}
  ${guided?'<div id="nfl-guided-slot"></div>':''}
  <section class="section" aria-label="${esc(TABS.find(t=>t[0]===state.tab)?.[1]??state.tab)}">${state.tab==='sim'?renderSim():state.tab==='builder'?renderBuilder():state.tab==='matchup'?renderMatchup():state.tab==='ratings'?renderRatings():state.tab==='upsets'?renderUpsets():state.tab==='news'?renderNews():state.tab==='history'?historyView.render(state):state.tab==='saved'?renderSaved(rows):''}</section>
  ${guided?'':modelDetails()}</main><footer class="footer"><p>NFL Buddy · Local football workspace</p><span class="footer-rule" aria-hidden="true"></span><p>Browser saves · nflverse data · Experimental predictions</p></footer>`;
  if(guided&&window.NFLDesk){
    if(!guidedElement){guidedElement=document.createElement('div');guidedDesk=window.NFLDesk.mount(guidedElement,{showNavigation:false,dataUrl:'data/winner-data.json',historyUrl:'data/winner-history.json',compareUrl:'../../index.html#nfl',onTool:showTool});window.__NFL_STANDALONE_DESK=guidedDesk;}
    document.getElementById('nfl-guided-slot').replaceWith(guidedElement);guidedDesk.setView(state.tab);guidedDesk.open();
  }
  if(primaryFocus)root.querySelector(`[data-nfl-primary="${primaryFocus}"]`)?.focus({preventScroll:true});else if(toolFocus)root.querySelector('[data-nfl-tools]')?.focus({preventScroll:true});

}
function gameCard(game,pick=null,{alert=false,trial=null}={}){
  const p=game.prediction,margin=p.homeScore-p.awayScore,underdog=p.homeWin<p.awayWin?'home':'away';
  const final=game.homeScore!==null&&game.awayScore!==null;
  return `<article class="game-card"><div class="game-top"><span class="game-date">${esc(kickoff(game.kickoff))}${game.neutralSite?' · Neutral venue':''}</span><span class="tag ${final?'tag-final':alert?'tag-risk':''}">${final?'Final':alert?'Watchlist':'Pregame'}</span></div><div class="teams">${teamRow(game.away,p.awayScore,p.awayWin)}${teamRow(game.home,p.homeScore,p.homeWin)}</div><div class="probability-bar" aria-label="${esc(team(game.home).name)} ${pct(p.homeWin)} win; ${esc(team(game.away).name)} ${pct(p.awayWin)} win; ${pct(p.tie)} tie"><span class="home-bar" style="width:${p.homeWin*100}%;--team-color:${team(game.home).color}"></span><span class="away-bar" style="width:${p.awayWin*100}%;--team-color:${team(game.away).color}"></span></div><div class="game-bottom"><span>${margin>=0?esc(game.home):esc(game.away)} by ${number(Math.abs(margin))}</span><span>Total ${number(p.homeScore+p.awayScore)}</span></div><p class="score-range">Score range · ${esc(game.away)} ${p.awayRange.join('–')} / ${esc(game.home)} ${p.homeRange.join('–')} · Tie ${pct(p.tie)}</p>${final?`<p class="actual-score">Final: ${esc(game.away)} ${game.awayScore} · ${esc(game.home)} ${game.homeScore}</p>`:''}${pick?`<div class="pick-label">${alert?'Underdog':'Your pick'} <strong>${esc(outcomeLabel(game,pick))}</strong><span>${pct(chance(game,pick))} model support</span></div>`:''}${trial?`<p class="score-range">Trial results: ${trial.home} home / ${trial.away} away / ${trial.tie} ties</p>`:''}${newsContext(game)}<button class="btn btn-small btn-secondary" data-action="matchup" data-game="${esc(game.id)}">Explore matchup <span aria-hidden="true">↗</span></button></article>`;
}
function renderSim(){
  const draft=currentDraft(),slate=activeSlate(),modelVersion=draft.reopened?.modelVersion??model().version;
  const generated=Boolean(draft.reopened??draft.generated),underdogs=slate.games.filter(g=>slate.picks[g.id]&&slate.picks[g.id]!==favorite(g)).length;
  return `<div class="section-head"><div><p class="section-kicker">The weekly slate</p><h2>${draft.reopened?'Your saved picks':`Week ${state.week} simulation`}</h2><p>${draft.reopened?`Reopened “${esc(draft.reopened.title)}” · Original predictions preserved.`:'Projected scores are model means. Generate a set of outcomes, then make it your own.'}</p></div><div class="actions"><button class="btn btn-primary" data-action="simulate">${generated?'Rerun':'Run'} simulation <span aria-hidden="true">↗</span></button><button class="btn btn-secondary" data-action="save-generated" ${generated?'':'disabled'}>Save picks</button></div></div>
  <div class="stats-strip"><div class="stat"><span class="stat-value">${slate.games.length}</span><span class="stat-label">Matchups</span></div><div class="stat"><span class="stat-value">${draft.generated&&!draft.reopened?'1,000':'—'}</span><span class="stat-label">Trials per game</span></div><div class="stat"><span class="stat-value">${generated?underdogs:'—'}</span><span class="stat-label">Underdog / tie picks</span></div><div class="stat"><span class="stat-value">${number(model().metrics.scoreMAE)}</span><span class="stat-label">Tested score error · pts</span></div></div>
  ${generated?`<div class="slate-tools"><button class="btn btn-small btn-secondary" data-action="import-current">Edit these in Build My Picks</button><button class="btn btn-small btn-secondary" data-action="reset-sim">Reset</button><span>Model ${esc(modelVersion)}</span></div>`:`<p class="notice">Ready to play? Run 1,000 outcome trials per game. Each rerun can produce different picks; forecast probabilities and score means stay fixed.</p>`}
  <div class="game-grid">${slate.games.map(g=>gameCard(g,slate.picks[g.id],{trial:draft.generated&&!draft.reopened?draft.generated.trials?.[g.id]:null})).join('')}</div>`;
}
function renderBuilder(){
  const draft=currentDraft(),custom=draft.custom,grade=gradePicks(custom.games,custom.picks);
  return `<div class="section-head"><div><p class="section-kicker">Make the calls</p><h2>Build your Week ${state.week} picks</h2><p>Choose an outcome for every game. Import a simulation, or start with a blank sheet.</p></div><div class="actions"><button class="btn btn-secondary" data-action="import-current" ${(draft.generated??draft.reopened)?'':'disabled'}>Import current simulation</button><button class="btn btn-small btn-secondary" data-action="clear-custom">Clear picks</button></div></div>
  <div class="grade-panel"><div class="grade-badge"><strong>${grade.letter??'—'}</strong><span>${grade.score===null?'Your grade':`${grade.score}/100`}</span></div><div class="grade-copy"><h3>${grade.score===null?'Make your picks to get a grade':'Your picks, graded by the model'}</h3><p>${grade.completed} of ${grade.total} outcomes picked</p><div class="progress-track" aria-label="${grade.completed} of ${grade.total} picks complete"><span class="progress-fill" style="width:${grade.completed/grade.total*100}%"></span></div><p class="grade-explainer">This grade measures model support, favoring safer choices. It does not predict your pool score or promise a winning week.</p><details><summary>How the grade works</summary><p>We divide the sum of probabilities for your choices by the sum of each game's most likely outcome probabilities, multiply by 100 and round down. Games carry equal weight. A: 90–100, B: 80–89, C: 70–79, D: 60–69, F: below 60. The original prediction snapshot is used, so imported picks retain their grading context.</p></details></div><button class="btn btn-primary" data-action="save-custom" ${grade.score===null?'disabled':''}>Save my picks</button></div>
  ${grade.risks.length?`<div class="risk-list"><strong>Picks to watch</strong><span>${grade.risks.slice(0,3).map(r=>`${esc(outcomeLabel(r,r.outcome))} · ${pct(r.probability)} support`).join(' &nbsp; / &nbsp; ')}</span></div>`:''}
  <div class="pick-grid">${custom.games.map(g=>`<article class="pick-card"><div class="game-top"><span class="game-date">${esc(kickoff(g.kickoff))}</span><span class="tag">${esc(g.away)} @ ${esc(g.home)}</span></div><div class="pick-options">${['away','home','tie'].map(outcome=>`<button type="button" class="${custom.picks[g.id]===outcome?'selected':''}" aria-pressed="${custom.picks[g.id]===outcome}" data-action="pick" data-game="${esc(g.id)}" data-outcome="${outcome}">${outcome==='tie'?'<span class="tie-icon" aria-hidden="true">=</span>':logo(g[outcome])}<strong>${outcome==='tie'?'Tie':esc(team(g[outcome]).name)}</strong><span>${pct(chance(g,outcome))}</span></button>`).join('')}</div></article>`).join('')}</div>`;
}
function renderMatchup(){
  const games=forecastGames(currentDraft()),g=games.find(x=>x.id===state.focusGame)??games[0],p=g.prediction;
  const ratings=data.ratings[`${state.season}-${state.week}`]??[],home=ratings.find(r=>r.team===g.home),away=ratings.find(r=>r.team===g.away);
  const comparison=(label,a,b)=>`<div class="comparison-row"><span>${esc(a)}</span><span class="comparison-label">${label}</span><span>${esc(b)}</span></div>`;
  return `<div class="section-head"><div><p class="section-kicker">Inside the matchup</p><h2>Matchup Engine</h2><p>Compare the score forecast and the scoring trends behind it.</p></div><div class="field"><label for="matchup">Scheduled matchup</label><select id="matchup">${options(games.map(x=>x.id),g.id,id=>{const x=games.find(x=>x.id===id);return `${x.away} at ${x.home}`;})}</select></div></div><div class="matchup-layout"><div class="matchup-scoreboard"><p class="eyebrow">Projected score · ${esc(model().label)}</p><div class="scoreboard-teams"><div class="matchup-side">${logo(g.away)}<span>${esc(team(g.away).fullName)}</span><strong class="big-score">${number(p.awayScore)}</strong><span>${pct(p.awayWin)} win</span><small>${p.awayRange.join('–')} experimental range</small></div><span class="versus">AT</span><div class="matchup-side">${logo(g.home)}<span>${esc(team(g.home).fullName)}</span><strong class="big-score">${number(p.homeScore)}</strong><span>${pct(p.homeWin)} win</span><small>${p.homeRange.join('–')} experimental range</small></div></div><div class="matchup-meta"><span>Margin: ${esc(p.homeScore>=p.awayScore?g.home:g.away)} +${number(Math.abs(p.homeScore-p.awayScore))}</span><span>Total: ${number(p.homeScore+p.awayScore)}</span><span>Tie: ${pct(p.tie)}</span></div><p>${esc(kickoff(g.kickoff))}<br>${esc(g.venue??'Venue to be confirmed')}${g.neutralSite?' · Neutral venue':''}</p>${newsContext(g)}</div><div class="matchup-context"><p class="eyebrow">Rolling scoring profile</p><h3>${esc(g.away)} <span>vs</span> ${esc(g.home)}</h3>${comparison('Points scored',away?number(away.offense):'—',home?number(home.offense):'—')}${comparison('Points allowed ↓',away?number(away.defense):'—',home?number(home.defense):'—')}${comparison('Recent margin',away?signed(away.form):'—',home?signed(home.form):'—')}${comparison('Games in window',away?.games??'—',home?.games??'—')}<p class="score-range">Profiles reflect the start of the selected week. Game forecasts can also use results from earlier days of that week. These are scoring profiles; passing and rushing comparisons need additional data.</p></div></div>`;
}
function renderRatings(){
  const rows=[...(data.ratings[`${state.season}-${state.week}`]??[])].sort((a,b)=>b.rating-a.rating);
  return `<div class="section-head"><div><p class="section-kicker">Know the field</p><h2>Team Ratings</h2><p>Scoring strength over the last eight completed games, with averages shrunk toward the league. Lower points allowed is better.</p></div><span class="tag">Before Week ${state.week}</span></div><div class="table-wrap"><table><thead><tr><th>Rank</th><th>Team</th><th>Rating</th><th>Points scored</th><th>Points allowed</th><th>Recent margin</th><th>Games</th></tr></thead><tbody>${rows.map((r,i)=>`<tr><td>${i+1}</td><th><span class="table-team">${logo(r.team)}<span>${esc(team(r.team).fullName)}</span></span></th><td>${signed(r.rating)}</td><td>${number(r.offense)}</td><td>${number(r.defense)}</td><td>${signed(r.form)}</td><td>${r.games}</td></tr>`).join('')}</tbody></table></div><p class="score-range">Rating is points scored minus points allowed after shrinkage, not a league ranking or a validated letter grade. Recent margin uses the same rolling eight-game window, including the previous season when needed.</p>`;
}
function renderUpsets(){
  const rows=forecastGames(currentDraft()).filter(g=>Math.min(g.prediction.homeWin,g.prediction.awayWin)>=.3).sort((a,b)=>Math.min(b.prediction.homeWin,b.prediction.awayWin)-Math.min(a.prediction.homeWin,a.prediction.awayWin));
  return `<div class="section-head"><div><p class="section-kicker">Keep an eye on these</p><h2>Upset Alerts</h2><p>Model underdogs with at least a 30% win estimate. An alert is a reason to compare the matchup, not a guarantee.</p></div><span class="tag tag-risk">${rows.length} games to watch</span></div>${rows.length?`<div class="game-grid">${rows.map(g=>gameCard(g,g.prediction.homeWin<g.prediction.awayWin?'home':'away',{alert:true})).join('')}</div>`:'<div class="empty-state"><h3>No close underdogs in this slate</h3><p>Try another week or compare a matchup.</p></div>'}`;
}
function teamNames(){
  const names=new Set();
  for(const g of data.games.filter(g=>g.season===state.season&&g.week===state.week))for(const code of [g.home,g.away])names.add(team(code).fullName);
  return names;
}
function headlineMatchup(item){
  const games=data.games.filter(g=>g.season===state.season&&g.week===state.week);
  return games.find(g=>[g.home,g.away].some(code=>item.teams.includes(team(code).fullName)))??null;
}
async function loadHeadlines(force=false){
  if(headlines.status==='loading'||(!force&&headlines.status==='ready'))return;
  headlines.status='loading';headlines.error=null;if(state?.tab==='news')render();
  try{headlines.items=await fetchHeadlines();headlines.status='ready';headlines.loadedAt=new Date().toISOString();}
  catch(error){headlines.status='error';headlines.error=error.name==='AbortError'?'The headline request timed out.':'Live headlines could not be loaded right now.';}
  if(state?.tab==='news')render();
}
async function openStory(id){
  const item=headlines.items.find(a=>a.id===id);if(!item)return;
  headlines.open=id;render();
  if(headlines.stories.has(id))return;
  headlines.stories.set(id,{status:'loading',paragraphs:[]});render();
  try{const paragraphs=await fetchStory(item);headlines.stories.set(id,{status:paragraphs.length?'ready':'summary',paragraphs});}
  catch{headlines.stories.set(id,{status:'summary',paragraphs:[]});}
  if(headlines.open===id)render();
}
function renderReader(item){
  const story=headlines.stories.get(item.id)??{status:'loading',paragraphs:[]},game=headlineMatchup(item);
  const body=story.status==='loading'?'<p class="toolbar-note">Loading the full story…</p>':story.paragraphs.length?story.paragraphs.map(p=>`<p>${esc(p)}</p>`).join(''):`<p>${esc(item.description||'No summary was provided for this story.')}</p><p class="toolbar-note">The full text is not available in the app for this story, so the ESPN summary is shown.</p>`;
  return `<article class="news-reader" id="news-reader" tabindex="-1" aria-labelledby="news-reader-title"><button type="button" class="btn btn-secondary btn-small" data-action="close-story">← All headlines</button>
  ${item.image?`<img class="news-reader-image" src="${esc(item.image)}" alt="${esc(item.imageCaption??'')}" loading="lazy" referrerpolicy="no-referrer">`:''}
  <div class="game-top">${item.availability?'<span class="tag tag-risk">Injury / availability</span>':''}${item.teams.map(t=>`<span class="tag">${esc(t)}</span>`).join('')}</div>
  <h3 id="news-reader-title">${esc(item.headline)}</h3><p class="score-range">${item.byline?esc(item.byline)+' · ':''}${item.published?esc(reviewDate(item.published)):'Date unavailable'} · ESPN</p>
  <div class="news-reader-body">${body}</div>
  ${game?`<div class="news-callout"><div><span class="eyebrow">Before you bet</span><strong>${esc(team(game.away).fullName)} at ${esc(team(game.home).fullName)}</strong><p>News is context only. It does not change the model forecast, so check the matchup and the current price.</p></div><button type="button" class="btn btn-primary btn-small" data-action="matchup" data-game="${esc(game.id)}">Open matchup</button></div>`:''}
  </article>`;
}
function renderHeadlines(){
  if(headlines.status==='idle')setTimeout(()=>void loadHeadlines(),0);
  const open=headlines.items.find(a=>a.id===headlines.open);
  if(open)return renderReader(open);
  const weekTeams=teamNames(),filter=headlines.filter;
  const items=headlines.items.filter(a=>filter==='availability'?a.availability:filter==='week'?a.teams.some(t=>weekTeams.has(t)):true);
  const filters=[['all','All headlines'],['week','This week’s matchups'],['availability','Injuries & availability']];
  const list=headlines.status==='loading'&&!headlines.items.length?'<p class="toolbar-note">Loading live NFL headlines…</p>':headlines.status==='error'&&!headlines.items.length?`<div class="empty-state"><h3>Headlines are unavailable</h3><p>${esc(headlines.error)}</p><button type="button" class="btn btn-primary" data-action="reload-headlines">Try again</button></div>`:!items.length?'<div class="empty-state"><h3>No headlines match this filter</h3><p>Choose another filter or refresh.</p></div>':`<div class="headline-grid">${items.map(a=>`<button type="button" class="headline-card" data-action="open-story" data-id="${esc(a.id)}">${a.image?`<img src="${esc(a.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:''}<span class="headline-meta">${a.availability?'<span class="tag tag-risk">Injury / availability</span>':''}${a.teams.slice(0,2).map(t=>`<span class="tag">${esc(t)}</span>`).join('')}</span><strong>${esc(a.headline)}</strong><span class="headline-summary">${esc(a.description)}</span><small>${a.published?esc(reviewDate(a.published)):''} · Read in app</small></button>`).join('')}</div>`;
  return `<section class="headlines" aria-labelledby="headlines-title"><div class="news-actions"><h3 id="headlines-title">Latest NFL headlines</h3><div class="actions">${filters.map(([id,label])=>`<button type="button" class="btn btn-small ${filter===id?'btn-primary':'btn-secondary'}" data-action="headline-filter" data-filter="${id}" aria-pressed="${filter===id}">${label}</button>`).join('')}<button type="button" class="btn btn-secondary btn-small" data-action="reload-headlines">Refresh</button></div></div>
  <p class="toolbar-note">Live from ESPN${headlines.loadedAt?' · Updated '+esc(reviewDate(headlines.loadedAt)):''} · Open any story to read it here.</p>${list}</section>`;
}
function renderNews(){
  const digest=data.news,items=insightsForWeek(digest,state.season,state.week);
  const latest=digest?`${digest.season} Week ${digest.week}`:'';
  const errorBanner=data.newsError?`<p class="notice notice-warning news-load-error"><strong>News reload unavailable.</strong> ${esc(data.newsError)} ${digest?`Last valid review retained · Reviewed ${esc(reviewDate(digest.reviewedAt))}.`:'No valid review is available yet.'}</p>`:'';
  return `<div class="section-head"><div><p class="section-kicker">Beyond the final score</p><h2>News & Insights</h2><p>Live headlines you can read here, plus reviewed matchup signals with their evidence.</p></div><span class="tag">Read in app · no outside links</span></div>
  ${errorBanner}
  ${renderHeadlines()}
  <h3 class="news-subhead">Reviewed matchup insights</h3>
  <div class="news-actions"><p class="toolbar-note">Hand-reviewed weekly digest with sources</p><button type="button" class="btn btn-secondary btn-small" data-action="reload-news">Reload news</button></div>
  <p class="notice">These insights provide context. They make no automatic changes to projected scores or saved picks. Evidence confidence describes the supporting facts, not certainty about a game outcome.</p>
  ${digest?`<p class="review-date">Last reviewed ${esc(reviewDate(digest.reviewedAt))} · ${latest} · ${items.length} active insights for this week</p>`:''}
  ${items.length?`<div class="insights-grid">${items.map(item=>`<article class="insight-card" id="insight-${esc(item.id)}"><div class="game-top"><span class="tag">${esc(item.category.replaceAll('-',' '))}</span><span class="tag">Evidence: ${esc(item.confidence)}</span></div><div class="insight-teams">${item.teamCodes.map(code=>logo(code)).join('')}</div><h3>${esc(item.title)}</h3><p>${esc(item.summary)}</p><div class="insight-analysis"><span class="eyebrow">What to watch · analysis</span><p>${esc(item.whyItMatters)}</p></div><details><summary>Evidence and sources (${item.sources.length})</summary><dl class="insight-stats">${item.stats.map(stat=>`<dt>${esc(stat.label)}</dt><dd>${esc(stat.value)}<small>Data cutoff: ${esc(stat.cutoff)}</small></dd>`).join('')}</dl><ul class="insight-sources">${item.sources.map(source=>`<li><strong>${esc(source.title)}</strong><small>${esc(sourceDateLabel(source))} · Event ${esc(date(source.eventDate))}</small><p>${esc(source.fact)}</p></li>`).join('')}</ul></details><p class="score-range">Watch until ${esc(kickoff(item.expiresAt))} · Context only</p></article>`).join('')}</div>`:`<div class="empty-state"><h3>${data.newsError?'The news review could not be loaded':'No active review for this week'}</h3><p>${data.newsError?esc(data.newsError):digest?`The latest digest covers ${latest}. Expired items are not shown as current news.`:'A verified review will appear here when available.'}</p>${digest&&(digest.season!==state.season||digest.week!==state.week)?`<button class="btn btn-primary" data-action="latest-news">View ${latest} insights</button>`:''}</div>`}
  <details class="model-details"><summary>Model research and what changed</summary><p>The original normal-margin conversion overstated final NFL ties. A training-only correction now scales the tie estimate using observed training frequency while preserving the home/away split for non-tie outcomes. Score forecasts are unchanged by this correction.</p><p>We also compared opponent-adjusted ratings, rest features and passing/rushing efficiency. Their score improvements were inconsistent, so they are not the default forecast model.</p></details>`;
}
function renderSaved(rows){
  return `<div class="section-head"><div><p class="section-kicker">Your playbook</p><h2>My Saved Picks</h2><p>Exact predictions and selections, saved on this browser at this localhost address. No Google account or cloud storage is connected.</p></div><div class="actions"><label class="btn btn-secondary btn-small backup-label">Import backup<input id="import-backup" type="file" accept="application/json,.json" class="sr-only"></label></div></div>${rows===null?`<div class="error-state"><h3>Saved picks could not be read</h3><p>The stored data has been preserved. Avoid clearing browser data if you need to recover it.</p></div>`:!rows.length?`<div class="empty-state"><p class="eyebrow">Your first slate is waiting</p><h3>Make a week worth saving.</h3><p>Generate picks in Weekly Sim, or choose your own in Build My Picks.</p><button class="btn btn-primary" data-tab="sim">Go to Weekly Sim</button></div>`:`<div class="saved-grid">${rows.map(r=>{const grade=gradePicks(r.games,r.picks);return `<article class="saved-card"><div class="game-top"><span class="tag">${r.season} · Week ${r.week}</span><span class="tag">${r.type==='custom'?'Custom':'Generated'}</span></div><h3>${esc(r.title)}</h3><p>${r.games.length} picks · ${grade.letter} · ${grade.score}/100 model support</p><p class="score-range">Saved ${date(r.createdAt)} · ${esc(r.modelVersion)}<br>Data through ${snapshotDate(r.dataThrough)}</p><div class="actions"><button class="btn btn-primary btn-small" data-action="reopen" data-id="${esc(r.id)}">Reopen</button><button class="btn btn-secondary btn-small" data-action="edit-saved" data-id="${esc(r.id)}">Edit picks</button><button class="btn btn-secondary btn-small" data-action="rename" data-id="${esc(r.id)}">Rename</button><button class="btn btn-secondary btn-small" data-action="export" data-id="${esc(r.id)}">Export</button><button class="btn btn-secondary btn-small" data-action="delete" data-id="${esc(r.id)}">Delete</button></div></article>`;}).join('')}</div>`}<p class="notice">Browser data clearing can remove these saves. Export a JSON copy to keep a backup. Saves at 127.0.0.1 and localhost use different browser storage.</p>`;
}
function closeDialog(){dialogCleanup();dialogs.replaceChildren();}
function openDialog({title,value='',body='',label='Pick-set name',submit='Save',onSubmit,field=true}){
  closeDialog();
  const previous=document.activeElement;
  dialogs.innerHTML=`<div class="dialog-backdrop"><section class="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title"><p class="dialog-kicker">Your playbook</p><h2 id="dialog-title">${esc(title)}</h2>${body?`<p>${esc(body)}</p>`:''}<form>${field?`<div class="field"><label for="dialog-input">${esc(label)}</label><input id="dialog-input" name="title" value="${esc(value)}" maxlength="100" required autocomplete="off"></div>`:''}<p class="dialog-error" role="alert"></p><div class="dialog-actions"><button type="button" class="btn btn-secondary" data-cancel>Cancel</button><button class="btn btn-primary" type="submit">${esc(submit)}</button></div></form></section></div>`;
  const band=visibleBand();
  if(band){
    const box=dialogs.querySelector('.dialog');
    dialogs.querySelector('.dialog-backdrop').style.placeItems='start center';
    box.style.marginTop=`${Math.max(0,band.top+Math.max(16,(band.bottom-band.top-box.offsetHeight)/2)-22)}px`;
  }
  const form=dialogs.querySelector('form');
  const cancel=()=>{closeDialog();previous?.focus({preventScroll:true});};
  dialogs.querySelector('[data-cancel]').onclick=cancel;
  form.onsubmit=e=>{e.preventDefault();try{onSubmit(form.querySelector('input')?.value);closeDialog();}catch(error){form.querySelector('.dialog-error').textContent=error.message;}};
  const onKey=e=>{if(e.key==='Escape')cancel();if(e.key==='Tab'){const items=[...dialogs.querySelectorAll('button,input')];const first=items[0],last=items.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}};
  document.addEventListener('keydown',onKey);dialogCleanup=()=>document.removeEventListener('keydown',onKey);
  (form.querySelector('input')??form.querySelector('[data-cancel]')).focus({preventScroll:Boolean(band)});form.querySelector('input')?.select();
}
function save(type){
  const draft=currentDraft(),slate=type==='custom'?draft.custom:draft.reopened??draft.generated;
  if(!slate)throw Error('Run a simulation before saving.');
  const recordBase={season:state.season,week:state.week,model:state.model,modelVersion:slate.modelVersion??model().version,dataThrough:slate.dataThrough??data.meta.dataThrough,type,games:slate.games,picks:slate.picks};
  openDialog({title:'Save your picks',value:`Week ${state.week} ${type==='custom'?'my picks':'simulation'}`,onSubmit:title=>{const record=createRecord({...recordBase,title});store.save(record);state.tab='saved';render();message('Picks saved on this browser. Reopen will preserve these exact predictions.');}});
}
function runSimulation(){
  const draft=currentDraft(),games=sourceGames(),result=generateSlate(games,state.model),trials={};
  for(const game of result.games){
    const counts={home:0,away:0,tie:0},p=game.prediction;
    for(let i=0;i<1000;i++){const r=Math.random();counts[r<p.homeWin?'home':r<p.homeWin+p.awayWin?'away':'tie']++;}
    trials[game.id]=counts;
  }
  draft.generated={...result,trials,modelVersion:model().version,dataThrough:data.meta.dataThrough};draft.reopened=null;
  render();message(`Simulated ${games.length.toLocaleString()} games with 1,000 outcome trials each. Your picks are ready.`);
}
function importCurrent(){
  const draft=currentDraft(),source=draft.reopened??draft.generated;if(!source)throw Error('Generate or reopen some picks first.');
  draft.custom={games:structuredClone(source.games),picks:{...source.picks},modelVersion:source.modelVersion??model().version,dataThrough:source.dataThrough??data.meta.dataThrough};
  state.tab='builder';render();message('Picks imported. Choose a different outcome to update your grade.');
}
function restore(record,edit=false){
  state.season=record.season;state.week=record.week;state.model=record.model;state.focusGame=null;
  const draft=currentDraft();draft.reopened=structuredClone(record);
  if(edit){draft.custom={games:structuredClone(record.games),picks:{...record.picks},modelVersion:record.modelVersion,dataThrough:record.dataThrough};state.tab='builder';}
  else state.tab='sim';
  render();message(edit?'Original picks imported for editing. Save creates a new copy.':'Saved picks reopened with their original forecasts.');
}
function exportRecord(record){
  const url=URL.createObjectURL(new Blob([JSON.stringify(record,null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download=`nfl-${record.season}-week-${record.week}-${record.id.slice(0,8)}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);message('Your saved pick set was exported as JSON.');
}
async function importBackup(file){
  if(!file)return;
  try{
    if(file.size>5e6)throw Error('Choose a backup smaller than 5 MB.');
    const added=store.importRecords(JSON.parse(await file.text()));
    state.tab='saved';render();message(`${added.length} pick set${added.length===1?'':'s'} imported. Existing saves were kept.`);
  }catch(error){message(error.message||'That backup could not be imported.',true);}
}
async function loadNews(){
  const previous=data?.news??null;
  try{
    const response=await fetch('data/news-insights.json',{cache:'no-store'});
    if(!response.ok)throw Error('A verified news review is not available yet.');
    const next=validateDigest(await response.json());
    data.news=next;data.newsError=null;return true;
  }catch(error){
    if(data){data.news=previous;data.newsError=error.message;}
    return false;
  }
}
async function reloadNews(){
  const ok=await loadNews();
  render();
  message(ok?'News review reloaded from the local snapshot.':data.news?'News reload failed. The last valid review is still shown.':'News reload failed. No valid review is available.',!ok);
}
root.addEventListener('click',e=>{void historyView?.handle(e);});
root.addEventListener('change',e=>{void historyView?.handle(e);});
root.addEventListener('click',e=>{
  const primary=e.target.closest('[data-nfl-primary]');if(primary){state.tab=primary.dataset.nflPrimary;render();return;}
  const tab=e.target.closest('[data-tab]');if(tab){state.tab=tab.dataset.tab;render();return;}
  if(e.target.closest('[data-home]')){e.preventDefault();state.tab='week';render();return;}
  const button=e.target.closest('[data-action]');if(!button||button.disabled)return;
  try{
    const action=button.dataset.action,draft=currentDraft();
    if(action==='simulate')runSimulation();
    else if(action==='reset-sim'){draft.generated=null;draft.reopened=null;render();}
    else if(action==='matchup'){state.focusGame=button.dataset.game;state.tab='matchup';render();}
    else if(action==='pick'){draft.custom.picks[button.dataset.game]=button.dataset.outcome;render();root.querySelector(`[data-game="${CSS.escape(button.dataset.game)}"][data-outcome="${button.dataset.outcome}"]`)?.focus({preventScroll:true});}
    else if(action==='clear-custom'){draft.custom.picks={};render();}
    else if(action==='save-generated')save('generated');
    else if(action==='save-custom')save('custom');
    else if(action==='import-current')importCurrent();
    else if(action==='open-news'){state.tab='news';state.focusGame=null;render();}
    else if(action==='reload-news'){reloadNews();}
    else if(action==='reload-headlines'){void loadHeadlines(true);}
    else if(action==='headline-filter'){headlines.filter=button.dataset.filter;render();root.querySelector(`[data-filter="${button.dataset.filter}"]`)?.focus({preventScroll:true});}
    else if(action==='open-story'){void openStory(button.dataset.id);const reader=root.querySelector('#news-reader');reader?.focus({preventScroll:true});reader?.scrollIntoView({block:'start'});}
    else if(action==='close-story'){const id=headlines.open;headlines.open=null;render();root.querySelector(`[data-action="open-story"][data-id="${CSS.escape(id??'')}"]`)?.focus();}
    else if(action==='latest-news'){state.season=data.news.season;state.week=data.news.week;state.focusGame=null;render();}
    else {
      const record=store.list().find(r=>r.id===button.dataset.id);if(!record)throw Error('Saved picks could not be found.');
      if(action==='reopen')restore(record);
      if(action==='edit-saved')restore(record,true);
      if(action==='rename')openDialog({title:'Rename your picks',value:record.title,onSubmit:title=>{store.rename(record.id,title);render();message('Pick-set name updated.');}});
      if(action==='delete')openDialog({title:'Delete this pick set?',body:`“${record.title}” will be removed from this browser.`,submit:'Delete picks',field:false,onSubmit:()=>{store.delete(record.id);render();message('Saved pick set deleted.');}});
      if(action==='export')exportRecord(record);
    }
  }catch(error){message(error.message,true);}
});
root.addEventListener('change',e=>{
  try{
    if(e.target.matches('[data-nfl-tools]')){if(e.target.value)showTool(e.target.value);return;}
    if(e.target.id==='import-backup'){const file=e.target.files?.[0];e.target.value='';void importBackup(file);return;}
    if(e.target.id==='season'){state.season=Number(e.target.value);const weeks=data.games.filter(g=>g.season===state.season).map(g=>g.week);if(!weeks.includes(state.week))state.week=Math.min(...weeks);state.focusGame=null;}
    else if(e.target.id==='week'){state.week=Number(e.target.value);state.focusGame=null;}
    else if(e.target.id==='model'){state.model=e.target.value;state.focusGame=null;}
    else if(e.target.id==='matchup')state.focusGame=e.target.value;
    else return;
    const focusId=e.target.id;render();document.getElementById(focusId)?.focus();
  }catch(error){message(error.message,true);}
});
root.addEventListener('keydown',e=>{const button=e.target.closest('[data-nfl-primary]');if(!button||!['ArrowRight','ArrowLeft','Home','End'].includes(e.key))return;const ids=PRIMARY_TABS.map(([id])=>id),i=ids.indexOf(button.dataset.nflPrimary),next=e.key==='Home'?0:e.key==='End'?3:(i+(e.key==='ArrowRight'?1:3))%4;e.preventDefault();state.tab=ids[next];render();root.querySelector(`[data-nfl-primary="${ids[next]}"]`)?.focus();});
window.addEventListener('pagehide',()=>guidedDesk?.dispose());
async function start(){
  try{
    const response=await fetch('data/app-data.json');if(!response.ok)throw Error('The local NFL data snapshot could not be loaded.');
    data=await response.json();
    if(!Array.isArray(data.games)||!data.games.length||!data.meta||!Array.isArray(data.models))throw Error('The local data snapshot has an unsupported format.');
    data.news=null;data.newsError=null;await loadNews();
    historyView=createHistoryView({getData:()=>data,redraw:render,notify:message});await historyView.load();
    const latestNewsWeek=data.meta.defaultWeek??(data.news?.season===data.meta.latestSeason?data.news.week:1);
    const week=data.games.some(g=>g.season===data.meta.latestSeason&&g.week===latestNewsWeek)?latestNewsWeek:data.meta.defaultWeek;
    state={season:data.meta.latestSeason,week,model:'ridge',tab:'week',focusGame:null};
    store=createStore(window.localStorage);render();
  }catch(error){root.innerHTML=`<main class="page"><div class="error-state"><h1>NFL Buddy could not start</h1><p>${esc(error.message)}</p><p>Check that the local server is running and data/app-data.json is present.</p><button class="btn btn-primary" onclick="location.reload()">Try again</button></div></main>`;}
}
start();

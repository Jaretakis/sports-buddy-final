import {historyRows,summarize,compareRow,validateArchive,validateQuoteImport,mergeQuotes} from './history.js';
import {teams} from './teams.js';

const KEY='nfl-buddy-local:odds-history:v1';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=v=>Number.isFinite(v)?v.toFixed(1):'—';
const brier=v=>Number.isFinite(v)?v.toFixed(3):'—';
const price=v=>Number.isFinite(v)?`${v>0?'+':''}${v}`:'—';
const percent=v=>Number.isFinite(v)?`${(v*100).toFixed(1)}%`:'—';
const stamp=v=>v?new Date(v).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}):'Unknown';
const download=(value,name)=>{const u=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);};

// Keys never leave this request or enter browser saves, exports or rendered HTML.
export function quotesFromProvider(events,data,capturedAt){
  if(!Array.isArray(events))throw Error('The provider response is not an event list.');
  const normalize=s=>String(s).toLowerCase().replace(/[^a-z0-9]/g,'');
  const names=new Map(Object.values(teams).flatMap(t=>[[normalize(t.fullName),t.code],[normalize(t.code),t.code]]));
  names.set('washingtonfootballteam','WAS');names.set('washingtonredskins','WAS');
  const quotes=[];let skipped=0;
  for(const event of events){
    if(event.sport_key!=='americanfootball_nfl'){skipped++;continue;}
    const home=names.get(normalize(event.home_team)),away=names.get(normalize(event.away_team));
    const matches=data.games.filter(g=>g.home===home&&g.away===away&&Date.parse(g.kickoff)===Date.parse(event.commence_time));
    if(matches.length!==1||!(Date.parse(capturedAt)<Date.parse(event.commence_time))){skipped++;continue;}
    const game=matches[0];
    for(const b of event.bookmakers??[]){
      if(!['draftkings','fanduel'].includes(b.key))continue;
      const read=key=>{const markets=(b.markets??[]).filter(m=>m.key===key);if(markets.length>1)throw Error('Ambiguous duplicate provider market.');return markets[0];};
      const ml=read('h2h'),sp=read('spreads'),tot=read('totals');
      const paired=(market,a,b)=>{if(!market)return null;const outcomes=market.outcomes??[];if(outcomes.length!==2)throw Error('A two-outcome NFL market is required.');const x=outcomes.filter(o=>o.name===a),y=outcomes.filter(o=>o.name===b);if(x.length!==1||y.length!==1)throw Error('Provider market names do not match this game.');return [x[0],y[0]];};
      const m=paired(ml,event.home_team,event.away_team),s=paired(sp,event.home_team,event.away_team),t=paired(tot,'Over','Under');
      if(t&&t[0].point!==t[1].point)throw Error('The total prices use different lines.');
      const updates=[ml,sp,tot].filter(Boolean).map(x=>x.last_update??b.last_update).filter(Boolean);
      const updated=updates.length?updates.reduce((a,b)=>Date.parse(a)>Date.parse(b)?a:b):null;
      if(!m&&!s&&!t)continue;
      quotes.push({id:`oddsapi:${event.id}:${b.key}:${capturedAt}`,gameId:game.id,home,away,kickoff:game.kickoff,book:b.key,capturedAt,providerUpdatedAt:updated,phase:'pregame',source:'The Odds API · current pregame capture',sourceUrl:'https://the-odds-api.com/liveapi/guides/v4/#get-odds',homeMoneyline:m?.[0].price??null,awayMoneyline:m?.[1].price??null,homeSpread:s?.[0].point??null,awaySpread:s?.[1].point??null,homeSpreadPrice:s?.[0].price??null,awaySpreadPrice:s?.[1].price??null,total:t?.[0].point??null,overPrice:t?.[0].price??null,underPrice:t?.[1].price??null});
    }
  }
  return {quotes:validateQuoteImport({schemaVersion:1,quotes}).quotes,skipped};
}

function hostedConnection(){
  try{return globalThis.window?.parent?.SPORTS_BUDDY_HOST?.mode==='hosted'?globalThis.window.parent.SPORTS_BUDDY_HOST:null;}catch{return null;}
}
export function createHistoryView({getData,redraw,notify,storage=window.localStorage,getHostedConnection=hostedConnection}){
  let archives=[],bundled=[],local=[],error=null,storageError=null,snapshotId='latest',timing='forecast';
  const quotes=()=>mergeQuotes(bundled,local);
  async function load(){
    try{
      const [a,q]=await Promise.all([fetch('data/forecast-history.json',{cache:'no-store'}),fetch('data/odds-history.json',{cache:'no-store'})]);
      if(!a.ok||!q.ok)throw Error('The forecast or bookmaker archive could not be loaded.');
      const value=await a.json();if(value.schemaVersion!==1||!Array.isArray(value.archives))throw Error('Unsupported forecast-history index.');
      archives=value.archives.map(validateArchive);bundled=validateQuoteImport(await q.json()).quotes;
    }catch(e){error=e.message;}
    try{const raw=storage.getItem(KEY);if(raw!==null)local=validateQuoteImport(JSON.parse(raw)).quotes;}catch{storageError='Saved odds could not be read. They have been left intact; imports are disabled until the storage issue is resolved.';}
  }
  function persist(incoming){
    if(storageError)throw Error(storageError);
    const next=mergeQuotes(local,incoming);mergeQuotes(bundled,next);
    storage.setItem(KEY,JSON.stringify({schemaVersion:1,quotes:next}));local=next;
  }
  function bookCell(row,book){
    const result=compareRow(row,quotes(),book,{timing}),q=result.quote;
    if(!q){const close=quotes().filter(q=>q.gameId===row.gameId&&q.home===row.home&&q.away===row.away&&Date.parse(q.kickoff)===Date.parse(row.kickoff)&&q.book===book&&q.phase==='reported-close').sort((a,b)=>b.capturedAt.localeCompare(a.capturedAt))[0];
      return `<span class="history-muted">No recorded odds ${timing==='forecast'?'by forecast time':'before kickoff'}</span>${close?`<details class="history-quote"><summary>Reported close · not graded</summary>${esc(row.away)} ${price(close.awayMoneyline)} / ${esc(row.home)} ${price(close.homeMoneyline)}<br>Spread ${esc(row.home)} ${price(close.homeSpread)} · Total ${num(close.total)}<br><a href="${esc(close.sourceUrl)}" target="_blank" rel="noopener noreferrer">Source</a> retrieved after kickoff: ${esc(stamp(close.capturedAt))}. No verified pregame capture.</details>`:''}`;
    }
    const implied=v=>v>0?100/(v+100):-v/(-v+100),fair=q.homeMoneyline!==null&&q.awayMoneyline!==null?implied(q.homeMoneyline)/(implied(q.homeMoneyline)+implied(q.awayMoneyline)):null;
    return `<strong>${esc(row.away)} ${price(q.awayMoneyline)} / ${esc(row.home)} ${price(q.homeMoneyline)}</strong><span>${esc(row.home)} spread ${price(q.homeSpread)} · O/U ${num(q.total)}</span><span>${esc(row.home)} fair win ${percent(fair)}</span><details class="history-quote"><summary>Captured ${esc(stamp(q.capturedAt))}</summary><a href="${esc(q.sourceUrl)}" target="_blank" rel="noopener noreferrer">${esc(q.source)}</a><br>${q.providerUpdatedAt?`Provider update ${esc(stamp(q.providerUpdatedAt))}`:'Bookmaker update time not supplied; capture time shown.'}<br>Pregame snapshot, not necessarily the closing line.</details>`;
  }
  function render({season,week,model}){
    if(error)return `<div class="notice"><h2>Prediction History</h2><p>${esc(error)} Your saved picks are unaffected.</p></div>`;
    const rows=historyRows(archives,getData(),{season,week,model,snapshotId}),summary=summarize(rows,quotes(),'draftkings',{timing});
    const metric=(value,label)=>`<div class="stat"><span class="stat-value">${value}</span><span class="stat-label">${label}</span></div>`;
    const comparison=book=>{const s=summarize(rows,quotes(),book,{timing}),m=s.matched??{};return `<article class="history-book"><p class="eyebrow">${book==='draftkings'?'DRAFTKINGS':'FANDUEL'}</p><h3>${m.games??0} matched finals</h3><p>${s.oddsAvailable?`${s.oddsAvailable} archived games have eligible pregame quotes.`:'No eligible pregame quotes for this week. Import recorded quotes or connect below.'}</p><p>Same-game winner picks · Model <strong>${m.model?.correct??0}/${m.model?.games??0}</strong> · Book <strong>${m.book?.correct??0}/${m.book?.games??0}</strong></p><p>Probability error (Brier) · Model ${brier(m.model?.brier)} · Book ${brier(m.book?.brier)}</p><p>Forecast vs recorded line · Spread ${m.spread?.correct??0}/${m.spread?.graded??0} · Total ${m.total?.correct??0}/${m.total?.graded??0} (${m.spread?.pushes??0} / ${m.total?.pushes??0} pushes)</p><small>Lower Brier is better. Two-way probabilities remove each book’s margin and condition the model on no tie. Tied final scores are excluded. Tied favorites abstain from winner grading; Brier still grades their probabilities.</small></article>`;};
    return `<div class="section-head"><div><p class="section-kicker">An honest scorecard</p><h2>Prediction History</h2><p>Frozen forecasts, final scores, and each bookmaker’s recorded line.</p></div><button class="btn btn-secondary" data-history-action="export">Export history</button></div>
      <div class="history-controls"><label class="field">Forecast snapshot<select data-history-option="snapshot"><option value="latest" ${snapshotId==='latest'?'selected':''}>Latest saved before each kickoff</option><option value="earliest" ${snapshotId==='earliest'?'selected':''}>Earliest saved before each kickoff</option></select></label><label class="field">Odds comparison time<select data-history-option="timing"><option value="forecast" ${timing==='forecast'?'selected':''}>Recorded by forecast time</option><option value="kickoff" ${timing==='kickoff'?'selected':''}>Latest recorded before kickoff</option></select></label></div>
      <div class="stats-strip">${metric(`${summary.winner?.correct??0}/${summary.winner?.games??0}`,'Winners correct · graded finals')}${metric(`${num(summary.scoreMAE)} pts`,'Average team-score error')}${metric(rows.filter(r=>!r.actual).length,'Forecasts awaiting results')}${metric(rows.length,'Archived games this week')}</div>
      <p class="notice">${timing==='forecast'?'Book quotes must have been recorded by the forecast timestamp.':'Book quotes may postdate the forecast; this is a later-market comparison, not a same-time test.'} Forecasts are preserved across model updates. Early snapshots use local Git timestamp evidence, not independently verified publication. Small weekly samples do not establish which model is better.</p>
      <div class="history-books">${comparison('draftkings')}${comparison('fanduel')}</div>
      <div class="table-wrap"><table class="history-table"><caption class="sr-only">Week ${week} archived forecasts, results and bookmaker odds</caption><thead><tr><th>Matchup / result</th><th>Saved forecast</th><th>DraftKings</th><th>FanDuel</th><th>Forecast error</th></tr></thead><tbody>${rows.map(r=>{const actual=r.actual,p=r.prediction;return `<tr><th><strong>${esc(r.away)} at ${esc(r.home)}</strong><span>${esc(stamp(r.kickoff))}</span>${r.neutralSite?'<span>Neutral venue</span>':''}<span class="${actual?'history-final':'history-muted'}">${actual?`Final: ${esc(r.away)} ${actual.awayScore} · ${esc(r.home)} ${actual.homeScore}`:'Awaiting result'}</span></th><td><strong>${esc(r.away)} ${num(p.awayScore)} · ${esc(r.home)} ${num(p.homeScore)}</strong><span>${esc(r.home)} win ${percent(p.homeWin)} · Tie ${percent(p.tie)}</span><details class="history-quote"><summary>Saved ${esc(stamp(r.forecastKnownAt))}</summary>${esc(r.modelVersion)}<br>Snapshot ${esc(r.snapshotId.slice(0,12))}<br>${esc(r.evidence?.qualification??'Forecast archived locally before kickoff.')}</details></td><td>${bookCell(r,'draftkings')}</td><td>${bookCell(r,'fanduel')}</td><td>${actual?`${num((Math.abs(p.homeScore-actual.homeScore)+Math.abs(p.awayScore-actual.awayScore))/2)} pts / team`:'—'}</td></tr>`;}).join('')||'<tr><td colspan="5">No forecast was archived before these games. Rebuilt predictions are excluded from the scorecard.</td></tr>'}</tbody></table></div>
      <details class="history-tools"><summary>Connect or import bookmaker odds</summary><p>DraftKings is available where the public source identifies it. FanDuel appears when you import a recorded quote or connect your own provider. Missing odds are never filled with consensus prices.</p><div class="history-controls"><label class="field">Import odds JSON<input type="file" accept="application/json,.json" data-history-import></label>${getHostedConnection()?'<a href="/login" target="_top">Google account · protected live odds</a>':'<label class="field">The Odds API key<input type="password" autocomplete="off" data-history-key placeholder="Kept only for this request"></label>'}<button class="btn btn-secondary" data-history-action="connect">Capture current DK + FD lines</button></div><p>Capturing uses your provider quota for moneyline, spreads and totals. Availability varies. ${getHostedConnection()?'Provider keys stay on the backend. Cached quotes keep their original retrieval time.':'The key is cleared immediately and is never saved.'} Imports and captured quotes stay in this browser; export a backup.</p><a href="docs/history-schema.md" target="_blank" rel="noopener">Import format and scoring rules</a> · <a href="https://the-odds-api.com/liveapi/guides/v4/" target="_blank" rel="noopener noreferrer">Provider documentation</a>${storageError?`<p role="alert">${esc(storageError)}</p>`:''}</details>`;
  }
  async function handle(event){
    const option=event.target.closest('[data-history-option]');
    if(option&&event.type==='change'){if(option.dataset.historyOption==='snapshot')snapshotId=option.value;else timing=option.value;redraw();return true;}
    const input=event.target.closest('[data-history-import]');
    if(input&&event.type==='change'){
      try{const file=input.files?.[0];if(!file)return true;if(file.size>3e6)throw Error('Use an odds JSON file smaller than 3 MB.');const parsed=JSON.parse(await file.text()),imported=validateQuoteImport(parsed.odds??parsed);persist(imported.quotes);redraw();notify(`${imported.quotes.length} odds snapshots imported. Existing quotes were preserved.`);}catch(e){notify(e.message,true);}return true;
    }
    const button=event.target.closest('[data-history-action]');if(!button||event.type!=='click')return false;
    try{
      if(button.dataset.historyAction==='export'){download({schemaVersion:1,exportedAt:new Date().toISOString(),archives,odds:{schemaVersion:1,quotes:quotes()}},'nfl-prediction-history.json');}
      else if(button.dataset.historyAction==='connect'){
        button.disabled=true;
        let events,capturedAt;const host=getHostedConnection();
        if(host){const result=await host.requestOdds({sport:'nfl'});events=result.data;capturedAt=result.fetchedAt;}
        else{
          const field=document.querySelector('[data-history-key]'),key=field?.value.trim();if(field)field.value='';if(!key)throw Error('Enter your provider key in the private field first.');
          const url=new URL('https://api.the-odds-api.com/v4/sports/americanfootball_nfl/odds');url.search=new URLSearchParams({apiKey:key,bookmakers:'draftkings,fanduel',markets:'h2h,spreads,totals',oddsFormat:'american'}).toString();
          let response;try{response=await fetch(url,{cache:'no-store',referrerPolicy:'no-referrer'});}catch{throw Error('The provider could not be reached. Check your connection.');}if(!response.ok)throw Error('The provider rejected the request. Check the key, plan and remaining quota.');
          events=await response.json();capturedAt=new Date().toISOString();
        }
        const result=quotesFromProvider(events,getData(),capturedAt);persist(result.quotes);redraw();notify(`${result.quotes.length} bookmaker snapshots captured.${result.skipped?' Unmatched or started games were skipped.':''}`);
      }
    }catch(e){notify(e.message,true);}finally{button.disabled=false;}return true;
  }
  return {load,render,handle};
}

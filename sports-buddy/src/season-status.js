/* Season calendar: tells a bettor when a sport is out of season and when it returns.
   Dates are calendar days (US local). A null start means the league has not announced it. */
(function(root){
  'use strict';
  const NAMES={basketball:'NCAA men’s basketball',nfl:'The NFL',nhl:'The NHL',mlb:'MLB',cfb:'College football'};
  // `end` includes the postseason. Sources: MLB 2027 schedule release (Opening Night March 24, 2027;
  // full Opening Day March 25); FBS Week Zero 2027 is tentatively Saturday, August 28, 2027.
  const SEASONS={
    mlb:[{label:'2026 season',start:'2026-03-25',end:'2026-11-05'},
      {label:'2027 season',start:'2027-03-24',end:'2027-11-10',note:'That is Opening Night; the full Opening Day slate follows on Thursday, March 25.'}],
    cfb:[{label:'2026 season',start:'2026-08-29',end:'2027-01-26'},
      {label:'2027 season',start:'2027-08-28',end:'2028-01-25',tentative:true,note:'Week Zero is tentatively Saturday, August 28; a few openers may move to August 26 or 27.'}],
    nfl:[{label:'2026 season',start:'2026-09-09',end:'2027-02-15'},
      {label:'2027 season',start:null,expected:'early September 2027'}],
    nhl:[{label:'2026–27 season',start:'2026-10-06',end:'2027-06-30'},
      {label:'2027–28 season',start:null,expected:'October 2027'}],
    basketball:[{label:'2026–27 season',start:'2026-11-02',end:'2027-04-06'},
      {label:'2027–28 season',start:null,expected:'November 2027'}]
  };
  const DAY=86400000;
  const dayOf=value=>Date.UTC(value.getFullYear(),value.getMonth(),value.getDate());
  const parse=iso=>{const [y,m,d]=iso.split('-').map(Number);return Date.UTC(y,m-1,d);};
  function status(sport,now=new Date()){
    const list=SEASONS[sport];if(!list)return null;
    const today=dayOf(now);
    const current=list.find(s=>s.start&&parse(s.start)<=today&&today<=parse(s.end??s.start));
    if(current)return {sport,inSeason:true,season:current};
    const next=list.find(s=>!s.start||parse(s.start)>today)??null;
    return {sport,inSeason:false,next,daysUntil:next?.start?Math.round((parse(next.start)-today)/DAY):null};
  }
  const longDate=iso=>new Date(parse(iso)).toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric',timeZone:'UTC'});
  function message(s){
    if(!s||s.inSeason)return '';
    const name=NAMES[s.sport]??s.sport;
    const lead=`${name} is in its off-season.`;
    if(!s.next)return `${lead} The next season has not been scheduled yet.`;
    if(!s.next.start)return `${lead} The ${s.next.label} is expected to start in ${s.next.expected}; the exact date has not been announced yet.`;
    const when=`${s.next.tentative?'tentatively ':''}${longDate(s.next.start)}`;
    const countdown=s.daysUntil>0?` That is ${s.daysUntil} day${s.daysUntil===1?'':'s'} away.`:'';
    return `${lead} The ${s.next.label} starts ${when}.${countdown}${s.next.note?' '+s.next.note:''} Until then, games, prices and picks here come from the last completed season.`;
  }
  function install(win=root,clock=()=>new Date()){
    const doc=win.document,workspace=doc.getElementById('sports-workspace');if(!workspace)return;
    let banner=doc.getElementById('season-banner');
    if(!banner){banner=doc.createElement('aside');banner.id='season-banner';banner.setAttribute('role','status');banner.hidden=true;workspace.before(banner);}
    const update=()=>{
      const sport=(win.location.hash.match(/^#([a-z]+)/)??[])[1];
      const text=message(status(sport,clock()));
      banner.hidden=!text;
      banner.innerHTML=text?`<strong>Off-season</strong><span></span>`:'';
      if(text)banner.querySelector('span').textContent=text;
    };
    for(const method of ['pushState','replaceState']){
      const original=win.history[method];
      win.history[method]=function(...args){const result=original.apply(this,args);update();return result;};
    }
    win.addEventListener('hashchange',update);win.addEventListener('popstate',update);
    update();
  }
  const api={status,message,install,SEASONS};
  root.SeasonStatus=api;
  if(root.document&&!root.__SEASON_STATUS_MANUAL)install(root);
})(globalThis);

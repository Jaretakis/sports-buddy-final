/* Presentation only: no forecasts, selections or browser storage are changed. */
(function(){
 const palettes={
  home:['#eef2ff','#c7d5ff','#304bb2'],
  basketball:['#fff4ed','#ffd6bc','#a83c19'],
  nfl:['#eff7ff','#b9e0ff','#1656a7'],
  nhl:['#edfbff','#abe9f2','#08657b'],
  mlb:['#effbf5','#b9edd3','#176746'],
  cfb:['#f6f2ff','#ddcbff','#6340a4']
 };
 const normalize=value=>String(value??'').toLowerCase().replace(/[^a-z0-9]/g,'');
 const basketballTeams=window.SPORTS_BUDDY_DATA?.teamCatalog.filter(t=>t.sport==='basketball')??[];
 const bracketAliases={calbaptist:'2856',miamifl:'2390'};
 function contrast(hex){
  const [r,g,b]=hex.match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
  return 1.05/(r*.2126+g*.7152+b*.0722+.05);
 }
 function teamColor(sport,team){
  const stored=window.SPORTS_BUDDY_TEAM_COLORS?.teams?.[sport]?.[team.id]??[];
  const valid=value=>typeof value==='string'&&/^[a-f0-9]{6}$/i.test(value);
  const choices=[team.color??stored[0],team.alternateColor??stored[1]].filter(valid);
  const readable=choices.find(color=>contrast(color)>=4.5);
  if(readable)return '#'+readable.toLowerCase();
  if(!choices.length)return '#183047';
  let color=choices[0];
  while(contrast(color)<4.5)color=color.match(/../g).map(x=>Math.floor(parseInt(x,16)*.9).toString(16).padStart(2,'0')).join('');
  return '#'+color.toLowerCase();
 }
 function connectBracket(inner,doc){
  const halves=[...inner.querySelectorAll(':scope>.bkt-half')],center=inner.querySelector(':scope>.bkt-center');
  const finals=center&&[...center.querySelectorAll(':scope>.mu')];
  if(halves.length!==2||finals.length!==2)return;
  const regions=halves.flatMap(half=>[...half.children].filter(el=>el.querySelector('.reg-name')));
  const byName=name=>regions.find(el=>el.querySelector('.reg-name').textContent.trim()===name+' REGION');
  const ordered=[byName('EAST'),byName('WEST'),byName('MIDWEST'),byName('SOUTH')];
  if(ordered.some(el=>!el))return;
  const dividers=halves.map(half=>half.querySelector('.bkt-region-divider'));
  halves[0].replaceChildren(ordered[0],dividers[0],ordered[1]);
  halves[1].replaceChildren(ordered[2],dividers[1],ordered[3]);
  const labels=[...center.querySelectorAll(':scope>.fflbl')];
  const semis=finals.map((card,i)=>{
   const lane=doc.createElement('div');lane.className='bkt-semifinal';
   lane.append(labels[i===0?0:2],card);return lane;
  });
  inner.insertBefore(semis[0],center);inner.insertBefore(semis[1],halves[1]);
  const edges=[],nodes=new Map();
  const node=(el,id)=>{el.dataset.bracketNode=id;nodes.set(id,el);return id;};
  ordered.forEach((region,ri)=>{
   region.classList.add('bracket-region');
   region.lastElementChild.style.flexDirection=ri<2?'row':'row-reverse';
   const rounds=[...region.querySelectorAll('.rcol')].map((col,ci)=>[...col.querySelectorAll('.mu')].map((card,gi)=>node(card,`region-${ri}-${ci}-${gi}`)));
   rounds.slice(1).forEach((games,ci)=>games.forEach((id,gi)=>{
    edges.push([rounds[ci][gi*2],id,ri<2?1:-1],[rounds[ci][gi*2+1],id,ri<2?1:-1]);
   }));
   edges.push([rounds[3][0],`semifinal-${ri<2?0:1}`,ri<2?1:-1]);
  });
  finals.forEach((card,i)=>{node(card,`semifinal-${i}`);edges.push([`semifinal-${i}`,'champion',i===0?1:-1]);});
  node(center.querySelector('.champ-box'),'champion');
  const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.classList.add('bracket-connectors');svg.setAttribute('aria-hidden','true');
  const paths=edges.map(([from,to,direction])=>{
   const path=doc.createElementNS(svg.namespaceURI,'path');path.dataset.from=from;path.dataset.to=to;svg.append(path);
   return {path,from: nodes.get(from),to:nodes.get(to),direction};
  });
  inner.prepend(svg);inner.classList.add('connected-bracket');
  return ()=>{
   const origin=inner.getBoundingClientRect();svg.setAttribute('viewBox',`0 0 ${origin.width} ${origin.height}`);
   for(const {path,from,to,direction} of paths){
    const a=from.getBoundingClientRect(),b=to.getBoundingClientRect();
    const x1=(direction===1?a.right:a.left)-origin.left,y1=a.top+a.height/2-origin.top;
    const x2=(direction===1?b.left:b.right)-origin.left,y2=b.top+b.height/2-origin.top,middle=(x1+x2)/2;
    path.setAttribute('d',`M ${x1} ${y1} H ${middle} V ${y2} H ${x2}`);
   }
  };
 }
 function styleBracket(doc){
  window.TeamLogos?.install(doc);
  for(const name of doc.querySelectorAll('.trow .tn,.champ-box .cname')){
   const label=[...name.childNodes].filter(node=>!node.matches?.('[data-team-logo]')).map(node=>node.textContent).join('');
   const key=normalize(label),team=basketballTeams.find(t=>t.id===bracketAliases[key])??basketballTeams.find(t=>[t.name,t.alias,t.code].some(n=>normalize(n)===key))??basketballTeams.find(t=>normalize(t.name).startsWith(key)&&key.length>2);
   const row=name.closest('.trow,.champ-box');
   row.style.setProperty('--team-ink',team?teamColor('basketball',team):'#183047');
   if(!name.querySelector('.bracket-team-label')){
    const text=doc.createElement('span');text.className='bracket-team-label';
    for(const node of [...name.childNodes])if(!node.matches?.('[data-team-logo]'))text.append(node);
    name.append(text);
   }
   name.title=team?.name??label.trim();
   if(!name.querySelector('[data-team-logo]'))name.insertAdjacentHTML('afterbegin',window.TeamLogos?.markup?.('basketball',team??{name:label.trim()})??'');
  }
  for(const inner of doc.querySelectorAll('.bkt-inner')){
   if(inner.dataset.layoutReady)continue;
   const viewport=inner.closest('.bkt-wrap');if(!viewport)continue;
   const draw=connectBracket(inner,doc);
   inner.dataset.layoutReady='true';viewport.tabIndex=0;
   viewport.setAttribute('aria-label','Tournament bracket; scroll horizontally to view every region');
   const center=()=>{draw?.();viewport.scrollLeft=Math.max(0,(viewport.scrollWidth-viewport.clientWidth)/2);};
   const ready=()=>{if(doc.defaultView?.requestAnimationFrame)doc.defaultView.requestAnimationFrame(center);else center();};
   const sheet=doc.getElementById('sport-light-theme');
   if(sheet&&!sheet.sheet){
    const loaded=()=>{sheet.removeEventListener('load',loaded);sheet.removeEventListener('error',loaded);ready();};
    sheet.addEventListener('load',loaded);sheet.addEventListener('error',loaded);
   }else ready();
  }
 }
 function apply(id,doc=document){
  const name=palettes[id]?id:'home',[base,tint,deep]=palettes[name],root=doc.documentElement;
  root.dataset.sportTheme=name;root.style.colorScheme='light';
  const vars={'--bg':base,'--bg2':'#ffffff','--bg3':tint,'--surface-tint':tint,'--deep':deep,'--accent':deep,'--gold':deep,'--gold-bright':deep,'--gold-soft':deep,'--primary':deep,'--primary-dim':deep,'--ink':base,'--ink-soft':base,'--panel':'#ffffff','--raised':tint,'--panel-raised':tint,'--line':'#c9d7e2','--line-light':'#bdcddd','--border':'#c9d7e2','--text':'#183047','--text2':'#425970','--muted':'#526779','--muted-strong':'#425970','--green':'#176746','--red':'#a52a32','--blue':'#1656a7'};
  for(const [key,value] of Object.entries(vars))root.style.setProperty(key,value,'important');
  if(doc!==document&&!doc.getElementById('sport-light-theme')){
   const css=doc.createElement('link');css.id='sport-light-theme';css.rel='stylesheet';css.href='../../src/light-workspace.css';doc.head.append(css);
  }
  if(id==='basketball')styleBracket(doc);
 }
 window.SportTheme={apply,teamColor,styleBracket};
 apply('home');
})();

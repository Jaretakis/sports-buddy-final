'use strict';
(function(root){
 const data=()=>root.SPORTS_BUDDY_TEAM_LOGOS?.teams??{};
 const catalog=()=>root.SPORTS_BUDDY_DATA?.teamCatalog??[];
 const aliases={nfl:{LA:'LAR',OAK:'LV',SD:'LAC',STL:'LAR',JAC:'JAX',WSH:'WAS'}};
 const normalize=value=>String(value??'').trim().toUpperCase().replace(/[^A-Z0-9]/g,'');
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function validLogo(value){try{const url=new URL(value);return url.protocol==='https:'&&['a.espncdn.com','a1.espncdn.com'].includes(url.hostname)&&!url.username&&!url.password?url.href:null;}catch{return null;}}
 function resolve(sport,team){
  if(typeof sport!=='string'||!team||typeof team!=='object')return null;
  const teams=data()[sport];if(!teams)return null;
  const entries=Object.entries(teams),id=String(team.id??'');
  let found=id?entries.find(([key])=>key===id)?.[1]:null;
  const code=normalize(team.code??team.abbreviation??'');
  const alias=aliases[sport]?.[code],lookup=alias??code;
  if(!id&&lookup)found=entries.find(([,item])=>normalize(item.code)===lookup)?.[1]??null;
  if(!found)return null;
  const url=validLogo(found.logo);
  return {id:String(found.id??entries.find(([,v])=>v===found)?.[0]??''),code:found.code??lookup,logo:url};
 }
 function initials(team){const text=String(team?.code??team?.abbreviation??team?.name??'').trim();if(!text)return '?';const words=text.split(/\s+/);return (words.length>1?words.slice(0,2).map(x=>x[0]).join(''):text.slice(0,3)).toUpperCase();}
 function markup(sport,team){
  const found=resolve(sport,team),label=initials(team),alt='aria-hidden="true"';
  const fallback=`<span class="team-logo-fallback" data-logo-fallback ${found?.logo?'hidden':''}>${esc(label)}</span>`;
  return `<span class="team-logo-badge" data-team-logo ${alt}>${found?.logo?`<img src="${esc(found.logo)}" width="40" height="40" loading="lazy" decoding="async" alt="">`:''}${fallback}</span>`;
 }
 function install(doc=root.document){
  if(!doc||doc.__teamLogosInstalled)return;
  Object.defineProperty(doc,'__teamLogosInstalled',{value:true});
  if(doc.head&&!doc.getElementById('team-logo-shared-style')){const style=doc.createElement('style');style.id='team-logo-shared-style';style.textContent='.team-logo-badge{display:inline-flex;position:relative;flex:0 0 40px;align-items:center;justify-content:center;width:40px;height:40px;border-radius:50%;overflow:hidden;background:#fff;color:#183047;font-size:.65rem;font-weight:800}.team-logo-badge img{display:block;width:100%;height:100%;object-fit:contain}.team-logo-badge img[hidden]{display:none!important}.team-logo-fallback:not([hidden]){display:inline-flex;align-items:center;justify-content:center}';doc.head.append(style);}
  doc.addEventListener('error',event=>{const image=event.target;if(!image?.matches?.('.team-logo-badge img'))return;const badge=image.closest('.team-logo-badge'),fallback=badge?.querySelector('[data-logo-fallback]');if(!badge||!fallback||image.dataset.failed==='true')return;image.dataset.failed='true';image.hidden=true;fallback.hidden=false;},{capture:true});
 }
 root.TeamLogos={resolve,markup,install};
 install();
})(window);

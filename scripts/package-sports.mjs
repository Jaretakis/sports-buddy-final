import {packageLab} from '../tournament-lab/package-lab.mjs';
import {cp,mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';

const reports=new Set(['report.md','experiments-report.md','efficiency-report.md']);
export function renderHostedShell(html,hostScript,hostStyles=[]){
  for(const href of hostStyles)if(!/^\/assets\/[a-zA-Z0-9_.-]+\.css$/.test(href))throw Error('Invalid hosted stylesheet path.');
  const styles=hostStyles.map(href=>`<link rel="stylesheet" href="${href}">`).join('');
  const bridge='<script>window.SPORTS_BUDDY_HOST={mode:"hosted",assetBase:"/sports/",ready:false,signedIn:false,requestOdds:async()=>{throw Error("Account connection is loading. Try again in a moment.")}};</script>';
  return html.replace(/(src|href)="((?:src|data|apps)\/[^"]+)"/g,'$1="/sports/$2"')
    .replace('</head>',bridge+`<script type="module" src="${hostScript}"></script>`+styles+'</head>');
}

export function renderHostedBasketball(html){
  return html.replace('<html lang="en">','<html lang="en" data-sports-buddy-embed>')
    .replace(/<title>[^<]*<\/title>/,'<title>NCAA Basketball · Sports Buddy</title>')
    .replace('<header class="header">','<header class="header" hidden>')
    .replace('<h2>&quot;user name&quot; <span>BRACKET BUDDY</span></h2>','<h2>Tournament simulation</h2>')
    .replaceAll('Bracket Buddy','Sports Buddy')
    .replace('</head>','<link id="sport-light-theme" data-sports-buddy-theme rel="stylesheet" href="/sports/src/light-workspace.css"><style>html[data-sports-buddy-embed] #blankHero{display:none!important}html[data-sports-buddy-embed] .sim-head h2{color:var(--text)!important}</style></head>');
}

export async function packageSports({sourceRoot,outputRoot,hostScript,hostStyles=[]}){
  if(!/^\/assets\/[a-zA-Z0-9_.-]+\.js$/.test(hostScript))throw Error('Invalid hosted script path.');
  const target=path.join(outputRoot,'sports');await mkdir(target,{recursive:true});
  const allowed=source=>{
    const relative=path.relative(sourceRoot,source),parts=relative.split(path.sep),name=parts.at(-1);
    if(parts.some(p=>p.startsWith('.')||['test','node_modules','__pycache__'].includes(p)))return false;
    if(relative.replaceAll(path.sep,'/')==='apps/nfl/docs/history-schema.md')return true;
    if(parts.includes('model'))return reports.has(name)||name==='model';
    if(name.includes('.test.'))return false;
    return !path.extname(name)||/\.(html|js|css|json|svg|png|jpg|webp|woff2)$/.test(name);
  };
  for(const entry of ['src','data','apps'])await cp(path.join(sourceRoot,entry),path.join(target,entry),{recursive:true,filter:allowed});
  await packageLab(path.join(target,'apps/tournament-lab'));
  const html=renderHostedShell(await readFile(path.join(sourceRoot,'index.html'),'utf8'),hostScript,hostStyles);
  await Promise.all([outputRoot,target].map(dir=>writeFile(path.join(dir,'index.html'),html)));
}

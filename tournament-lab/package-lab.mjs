import {mkdir,copyFile,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const source=fileURLToPath(new URL('.',import.meta.url));
export async function packageLab(target){
 await mkdir(target,{recursive:true});
 for(const name of ['sim.js','app.js','bracket-sim.js','bracket-app.js'])await copyFile(path.join(source,name),path.join(target,name));
 const bracketHtml=(await readFile(path.join(source,'test-bracket.html'),'utf8')).replace('../final-project/apps/basketball/index.html','../basketball/index.html');
 await writeFile(path.join(target,'test-bracket.html'),bracketHtml);
 const html=(await readFile(path.join(source,'index.html'),'utf8')).replace('<p><a href="README.md">Model and assignment README</a> · <a href="RUNS.md">Recorded runs for discussion</a></p>','<p><a href="../../index.html">← Back to Sports Buddy</a></p>');
 await writeFile(path.join(target,'index.html'),html);
}

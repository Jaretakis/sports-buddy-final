import {execFileSync} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {loadLegacy} from '../test/helpers/legacy.mjs';
const html=execFileSync('git',['show','9564f1e:ps3/index.html'],{encoding:'utf8'});
const fixtures={};
for(const model of ['original','historical_logistic','seed_only']){
  const app=loadLegacy(html);
  try{fixtures[model]=await app.run(model);}finally{app.close();}
}
await mkdir('test/fixtures',{recursive:true});
await writeFile('test/fixtures/baseline.json',JSON.stringify(fixtures,null,2)+'\n');

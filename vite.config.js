import {defineConfig} from 'vite';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {packageSports} from './scripts/package-sports.mjs';
const root=fileURLToPath(new URL('.',import.meta.url));
export default defineConfig({publicDir:false,build:{outDir:'dist',rollupOptions:{input:{main:resolve(root,'index.html'),'sports-host':resolve(root,'src/sports-host.js')}}},plugins:[{
  name:'hosted-sports-workspace',
  async writeBundle(options,bundle){
    const host=Object.values(bundle).find(asset=>asset.type==='chunk'&&asset.isEntry&&asset.name==='sports-host');
    if(!host)throw Error('Sports Buddy Auth entry was not built.');
    await packageSports({sourceRoot:resolve(root,'./sports-buddy'),outputRoot:resolve(root,options.dir??'dist'),hostScript:'/'+host.fileName});
  }
}]});

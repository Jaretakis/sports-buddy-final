import {defineConfig} from 'vite';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {packageSports,renderHostedBasketball,renderHostedShell} from './scripts/package-sports.mjs';

const root=fileURLToPath(new URL('.',import.meta.url));
const sports=resolve(root,'sports-buddy');
const shellRoutes=new Set(['/','/sports','/sports/','/login','/auth/callback']);
const basketballRoutes=new Set(['/basketball','/basketball/','/basketball/index.html']);

export default defineConfig({
  publicDir:false,
  build:{outDir:'dist',rollupOptions:{input:{main:resolve(root,'index.html'),'sports-host':resolve(root,'src/sports-host.js')}}},
  plugins:[{
    name:'hosted-sports-workspace',
    configureServer(server){
      server.middlewares.use(async(req,res,next)=>{
        const pathname=req.url.split('?')[0];
        if(!shellRoutes.has(pathname)&&!basketballRoutes.has(pathname)){
          if(pathname.startsWith('/sports/'))req.url='/sports-buddy/'+req.url.slice('/sports/'.length);
          return next();
        }
        try{
          const isShell=shellRoutes.has(pathname);
          const input=await readFile(isShell?resolve(sports,'index.html'):resolve(root,'index.html'),'utf8');
          const html=isShell?renderHostedShell(input,'/src/sports-host.js'):renderHostedBasketball(input);
          res.setHeader('Content-Type','text/html; charset=utf-8');
          res.end(await server.transformIndexHtml(pathname,html));
        }catch(error){next(error);}
      });
    },
    async writeBundle(options,bundle){
      const host=Object.values(bundle).find(asset=>asset.type==='chunk'&&asset.isEntry&&asset.name==='sports-host');
      if(!host)throw Error('Sports Buddy Auth entry was not built.');
      const outputRoot=resolve(root,options.dir??'dist');
      const basketball=resolve(outputRoot,'basketball');
      const builtEditor=await readFile(resolve(outputRoot,'index.html'),'utf8');
      await mkdir(basketball,{recursive:true});
      await writeFile(resolve(basketball,'index.html'),renderHostedBasketball(builtEditor));
      // A JS entry's imported CSS is emitted but not linked anywhere, so link it from the hosted shell.
      const hostStyles=new Set(),seen=new Set();
      const collect=chunk=>{
        if(!chunk||seen.has(chunk.fileName))return;seen.add(chunk.fileName);
        for(const file of chunk.viteMetadata?.importedCss??[])hostStyles.add('/'+file);
        for(const file of chunk.imports??[])collect(bundle[file]);
      };
      collect(host);
      await packageSports({sourceRoot:sports,outputRoot,hostScript:'/'+host.fileName,hostStyles:[...hostStyles]});
    }
  }]
});

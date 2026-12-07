import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,access,rm,mkdir,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

test('hosted sports package preserves relative assets while excluding private and test files',async t=>{
  const {packageSports}=await import('../scripts/package-sports.mjs');
  const directory=await mkdtemp(path.join(os.tmpdir(),'sports-package-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const source=path.join(directory,'source'),output=path.join(directory,'output');
  for(const dir of ['src','data','apps/nfl/src','apps/nfl/test','apps/nfl/model','node_modules'])await mkdir(path.join(source,dir),{recursive:true});
  for(const [file,text] of Object.entries({'index.html':'<head></head><body>Sports</body>','src/app.js':'console.log("app")','data/teams.js':'window.teams=[]','apps/nfl/index.html':'<html>NFL</html>','apps/nfl/src/app.js':'console.log("nfl")','apps/nfl/test/key.test.mjs':'fake test','apps/nfl/model/secrets.py':'private','node_modules/key.js':'private','.env':'KEY=secret'}))await writeFile(path.join(source,file),text);
  await packageSports({sourceRoot:source,outputRoot:output,hostScript:'/assets/sports-host-test.js'});
  const html=await readFile(path.join(output,'sports/index.html'),'utf8');
  assert.match(html,/SPORTS_BUDDY_HOST/);assert.match(html,/\/assets\/sports-host-test.js/);
  assert.equal(await readFile(path.join(output,'sports/apps/nfl/src/app.js'),'utf8'),'console.log("nfl")');
  for(const file of ['.env','node_modules/key.js','apps/nfl/test/key.test.mjs','apps/nfl/model/secrets.py'])await assert.rejects(()=>access(path.join(output,'sports',file)));
});

test('hosted build copies and wires the real shared team-logo assets',async t=>{
  const {packageSports}=await import('../scripts/package-sports.mjs');
  const root=path.resolve(new URL('../sports-buddy',import.meta.url).pathname),directory=await mkdtemp(path.join(os.tmpdir(),'sports-real-package-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  await packageSports({sourceRoot:root,outputRoot:directory,hostScript:'/assets/sports-host-test.js'});
  const target=path.join(directory,'sports'),home=await readFile(path.join(directory,'index.html'),'utf8'),nfl=await readFile(path.join(target,'apps/nfl/index.html'),'utf8');
  assert.match(home,/<title>Sports Buddy/);
  for(const sport of ['basketball','nfl','nhl','mlb','cfb'])assert.ok(home.includes('data-sport="'+sport+'"'));
  assert.equal(await readFile(path.join(target,'index.html'),'utf8'),home);
  assert.match(home,/src="\/sports\/data\/team-logos\.js"/);assert.match(home,/src="\/sports\/src\/team-logos\.js"/);
  assert.match(nfl,/src="\.\.\/\.\.\/data\/team-logos\.js"/);assert.match(nfl,/src="\.\.\/\.\.\/src\/team-logos\.js"/);
  const packed=await readFile(path.join(target,'data/team-logos.js'),'utf8'),helper=await readFile(path.join(target,'src/team-logos.js'),'utf8');
  assert.match(packed,/a\.espncdn\.com\/i\/teamlogos\/nfl/);assert.match(packed,/a\.espncdn\.com\/i\/teamlogos\/nhl/);assert.match(packed,/a\.espncdn\.com\/i\/teamlogos\/mlb/);
  assert.match(helper,/a1\.espncdn\.com/);assert.match(helper,/data-logo-fallback/);
  for(const file of ['test/team-logos.test.mjs','apps/nfl/model/test_winner.py'])await assert.rejects(()=>access(path.join(target,file)));
});

test('hosted shell links the stylesheets the Auth entry imports',async()=>{
  const {renderHostedShell}=await import('../scripts/package-sports.mjs');
  const html=renderHostedShell('<html><head></head><body></body></html>','/assets/sports-host-a.js',['/assets/google-login-b.css']);
  assert.match(html,/<link rel="stylesheet" href="\/assets\/google-login-b\.css"><\/head>/);
  assert.throws(()=>renderHostedShell('<head></head>','/assets/sports-host-a.js',['https://example.com/x.css']),/Invalid hosted stylesheet/);
});

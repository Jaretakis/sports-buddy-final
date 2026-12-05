import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {mountPrivateBrackets} from '../src/private-brackets.js';
const tick=()=>new Promise(r=>setTimeout(r,0));
for(const [owner,status,message] of [[false,403,'Only the owner can manage featured brackets.'],[true,400,'Use a title between 1 and 100 characters.']]){
  test(`publishing permission check uses the real action without a valid write payload (${owner?'owner':'regular user'})`,async()=>{
    const dom=new JSDOM('<details open></details>');const root=dom.window.document.querySelector('details');let tested=false;
    const api={request:async(path,options)=>{
      if(options){assert.equal(path,'/api/featured');assert.equal(options.method,'POST');assert.deepEqual(options.body,{});tested=true;throw Object.assign(Error(message),{status});}
      return path==='/api/me'?{is_owner:owner}:[];
    }};
    const auth={getSession:async()=>({user:{id:'a'}}),onChange:()=>({unsubscribe(){}})};
    const cleanup=mountPrivateBrackets({root,auth,api,bracketApp:{}});
    try{await tick();const button=root.querySelector('[data-owner-test]');assert.ok(button);button.click();await tick();assert.equal(tested,true);assert.match(root.querySelector('[data-account-status]').textContent,owner?/Owner publishing access confirmed/:/403/);}
    finally{cleanup();dom.window.close();}
  });
}

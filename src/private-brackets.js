import {parseBracket} from '../supabase/functions/_shared/snapshot.js';

const MODEL_LABELS={
  original:'Original team grades',
  historical_logistic:'Historical game data',
  seed_only:'Seed-only baseline'
};

function updatedValue(row){
  return row.updated_at??row.updatedAt??row.updated_date??row.updatedDate??row.updated;
}

function updatedLabel(value){
  if(value===undefined||value===null||value==='')return '';
  const date=new Date(value);
  if(Number.isNaN(date.getTime()))return `Updated ${String(value)}`;
  return `Updated ${date.toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'})}`;
}

export function mountPrivateBrackets({root,auth,api,bracketApp,editor,document=root.ownerDocument,
  openAccount=()=>document.querySelector('.bb-account-link')?.click()}){
  if('open' in root)root.open=true;
  root.innerHTML=`<div class="bb-saved-header"><p data-account-status role="status" aria-live="polite">Sign in with Google to save your brackets.</p><button type="button" class="sbtn sec bb-saved-login" data-account-login hidden>Sign in with Google</button></div>
    <div data-private-controls hidden>
      <p class="bb-save-hint" role="status"><span data-save-hint>Generate a bracket to save it here.</span> <button type="button" class="bb-generate-link" data-generate>Generate bracket</button></p>
      <form class="bb-saved-form" data-save-form hidden><label>Bracket name <input data-title maxlength="100" placeholder="My tournament picks"></label><button type="submit" class="sbtn pri" data-save>Save bracket</button></form>
      <div class="bb-saved-utilities"><button type="button" class="sbtn sec" data-refresh>Refresh</button><details class="bb-account-tools" data-account-tools><summary>Account tools</summary><div class="bb-account-menu"><button type="button" class="sbtn sec" data-account>Account details</button><button type="button" class="sbtn sec" data-owner-test>Check publishing access</button></div></details></div>
      <section class="bb-saved-group" aria-labelledby="saved-private-heading"><h3 id="saved-private-heading">My brackets</h3><ul data-private-list class="bb-saved-list"></ul></section>
      <section class="bb-saved-group" aria-labelledby="saved-featured-heading"><h3 id="saved-featured-heading">Featured brackets</h3><ul data-featured-list class="bb-saved-list"></ul></section>
    </div>`;
  const status=root.querySelector('[data-account-status]'),controls=root.querySelector('[data-private-controls]'),guestAction=root.querySelector('[data-account-login]'),saveForm=root.querySelector('[data-save-form]'),saveButton=root.querySelector('[data-save]'),saveHint=root.querySelector('[data-save-hint]'),generateButton=root.querySelector('[data-generate]');
  let generation=0,session=null,owner=false,busy=false,privateShown=false,disposed=false;
  function message(text){status.textContent=text;}
  const title=()=>root.querySelector('[data-title]').value;
  function currentSnapshot(){
    try{return typeof bracketApp?.snapshot==='function'?bracketApp.snapshot():null;}
    catch{return null;}
  }
  function renderSaveState(){
    const snapshot=currentSnapshot();
    saveHint.textContent=snapshot?`Ready to save: ${snapshot.champion??'current bracket'}`:'Generate a bracket to save it here.';
    saveForm.hidden=!snapshot;generateButton.hidden=!!snapshot;
    saveButton.disabled=busy||!session||!snapshot;
  }
  async function action(fn){
    if(busy||!session)return;busy=true;const current=generation;
    root.querySelectorAll('button').forEach(button=>button.disabled=true);
    try{await fn(current);}catch(error){if(current===generation)message(error.message);}
    finally{if(current===generation){busy=false;root.querySelectorAll('button').forEach(button=>button.disabled=false);renderSaveState();}}
  }
  function actionButton(parent,label,fn,{primary=false,dataset}={}){
    const element=document.createElement('button');element.type='button';element.className=primary?'sbtn pri':'sbtn sec';element.textContent=label;
    if(dataset)Object.assign(element.dataset,dataset);
    element.onclick=()=>action(fn);parent.append(element);return element;
  }
  function cardMetadata(row){
    const values=[];
    if(row.season!==undefined&&row.season!==null)values.push(String(row.season));
    if(row.model)values.push(MODEL_LABELS[row.model]??String(row.model));
    const updated=updatedLabel(updatedValue(row));if(updated)values.push(updated);
    return values.join(' · ');
  }
  function addMoreMenu(item,row,path,shared,current){
    const canManage=!shared||owner;
    const canFeature=!shared&&owner;
    if(!canManage&&!canFeature)return;
    const more=document.createElement('details');more.className='bb-saved-more';more.dataset.more='';
    const summary=document.createElement('summary');summary.textContent='More';summary.setAttribute('aria-label',`More actions for ${String(row.title??'bracket')}`);more.append(summary);
    const menu=document.createElement('div');menu.className='bb-saved-menu';
    if(canManage){
      const renameForm=document.createElement('form');renameForm.hidden=true;renameForm.className='bb-rename';renameForm.dataset.renameForm='';
      const label=document.createElement('label');label.textContent='New bracket name';
      const input=document.createElement('input');input.dataset.renameTitle='';input.maxLength=100;input.value=String(row.title??'');label.append(input);renameForm.append(label);
      const submit=document.createElement('button');submit.type='submit';submit.className='sbtn sec';submit.textContent='Save name';renameForm.append(submit);
      const cancel=document.createElement('button');cancel.type='button';cancel.className='sbtn sec';cancel.textContent='Cancel';cancel.onclick=()=>{renameForm.hidden=true;};renameForm.append(cancel);
      renameForm.onsubmit=event=>{event.preventDefault();void action(async()=>{
        const value=input.value.trim();if(!value)throw Error('Enter a bracket name.');
        await api.request(path,{method:'PATCH',body:{title:value}});await refresh(current);if(current===generation)message('Bracket renamed.');
      });};
      actionButton(menu,'Rename',async()=>{renameForm.hidden=false;more.open=true;input.focus();},{dataset:{menuAction:'rename'}});
      menu.append(renameForm);
      actionButton(menu,'Delete',async()=>{if(!document.defaultView.confirm('Delete this saved bracket?'))return;await api.request(path,{method:'DELETE'});await refresh(current);if(current===generation)message('Saved bracket deleted.');},{dataset:{menuAction:'delete'}});
    }
    if(canFeature)actionButton(menu,'Feature',async()=>{if(!document.defaultView.confirm('Publish a copy for signed-in users to view?'))return;await api.request('/api/featured',{method:'POST',body:{saved_bracket_id:row.id,title:row.title}});await refresh(current);if(current===generation)message('Featured copy published.');},{dataset:{menuAction:'feature'}});
    more.append(menu);item.append(more);
  }
  async function refresh(current=generation){
    const [me,own,featured]=await Promise.all([api.request('/api/me'),api.request('/api/brackets'),api.request('/api/featured')]);
    if(current!==generation||disposed)return;
    owner=me.is_owner===true;
    for(const [rows,selector,shared] of [[own,'[data-private-list]',false],[featured,'[data-featured-list]',true]]){
      const list=root.querySelector(selector);list.replaceChildren();
      if(!rows.length){list.textContent=shared?'No featured brackets yet.':'No saved brackets yet.';continue;}
      for(const row of rows){
        const item=document.createElement('li');item.className='bb-saved-card';item.dataset.bracketCard='';item.dataset.bracketId=String(row.id??'');item.dataset.shared=String(shared);
        const heading=document.createElement('div');heading.className='bb-saved-card-heading';
        const name=document.createElement('strong');name.className='bb-saved-card-title';name.dataset.cardTitle='';name.textContent=String(row.title??'Untitled bracket');heading.append(name);
        const metadata=document.createElement('span');metadata.className='bb-saved-card-meta';metadata.dataset.cardMeta='';metadata.textContent=cardMetadata(row);heading.append(metadata);item.append(heading);
        const actions=document.createElement('div');actions.className='bb-saved-actions';
        const path='/api/'+(shared?'featured':'brackets')+'/'+row.id;
        if(!shared&&editor)actionButton(actions,'Edit',async()=>{
          const revision=editor.version();
          const record=parseBracket(await api.request(path));if(current!==generation||disposed)return;
          if(editor.version()!==revision){message('Your current builder picks changed while loading. Choose Edit again when you are ready to replace them.');return;}
          editor.editSaved({...record,id:row.id});message('Editing '+String(row.title??'')+' in Build My Bracket.');
        },{primary:true,dataset:{edit:''}});
        actionButton(actions,'Reopen',async()=>{const record=parseBracket(await api.request(path));if(current!==generation)return;bracketApp.restore(record);renderSaveState();document.getElementById('simTab')?.click();privateShown=!shared;message('Reopened '+String(row.title??'')+'.');},{dataset:{reopen:''}});
        item.append(actions);
        addMoreMenu(item,row,path,shared,current);
        list.append(item);
      }
    }
  }
  async function changed(next){
    const oldId=session?.user?.id,newId=next?.user?.id;
    if(oldId===newId&&session){session=next;return;}
    generation++;session=next;busy=false;owner=false;
    bracketApp.setDisplayName?.(next?.user?.user_metadata?.full_name??next?.user?.user_metadata?.name);
    controls.hidden=!next;guestAction.hidden=!!next;
    root.querySelector('[data-private-list]').replaceChildren();root.querySelector('[data-featured-list]').replaceChildren();root.querySelector('[data-title]').value='';
    if(oldId!==newId&&privateShown){bracketApp.reset?.();privateShown=false;}
    if(oldId&&oldId!==newId)editor?.reset();
    root.querySelectorAll('button').forEach(button=>button.disabled=false);renderSaveState();
    if(!next){message('Sign in with Google to save your brackets.');return;}
    message('Loading your saved brackets…');const current=generation;
    try{await refresh(current);if(current===generation)message('Your saved brackets are private to your Google account.');}
    catch(error){if(current===generation)message(error.message);}
  }
  guestAction.onclick=openAccount;
  generateButton.onclick=()=>document.getElementById('simTab')?.click();
  root.querySelector('[data-save-form]').onsubmit=event=>{event.preventDefault();void action(async current=>{
    const snapshot=bracketApp.snapshot();if(!snapshot)throw Error('Run a simulation first.');
    const saveTitle=title().trim()||snapshot.champion+' championship picks';
    const record=parseBracket({title:saveTitle,season:2026,schema_version:1,model:bracketApp.model(),snapshot});
    await api.request('/api/brackets',{method:'POST',body:record});if(current!==generation)return;
    root.querySelector('[data-title]').value=record.title;privateShown=true;
    try{await refresh(current);if(current===generation)message('Bracket saved. You can reopen these exact picks later.');}
    catch{if(current===generation)message('Bracket saved. The list could not refresh; use Refresh to see it.');}
  });};
  root.querySelector('[data-refresh]').onclick=()=>action(async current=>{
    await refresh(current);if(current===generation)message('Saved brackets refreshed.');
  });
  root.querySelector('[data-account]').onclick=()=>action(async current=>{
    const me=await api.request('/api/me');
    if(current===generation)message('Account ID: '+me.id+' · '+(me.is_owner?'Owner':'Regular user'));
  });
  root.querySelector('[data-owner-test]').onclick=()=>action(async current=>{
    // An invalid body cannot publish a copy. The server checks the owner's
    // permission before validating the title, so this exercises the real action.
    try{await api.request('/api/featured',{method:'POST',body:{}});if(current===generation)message('Unexpected permission-check response.');}
    catch(error){
      if(current!==generation)return;
      if(error.status===403)message('Publishing blocked (403): only the owner can feature brackets. Your private saves are still available.');
      else if(error.status===400&&error.message==='Use a title between 1 and 100 characters.')message('Owner publishing access confirmed. The check made no changes to saved or featured brackets.');
      else throw error;
    }
  });
  const onBracketChanged=()=>{privateShown=false;saveForm.hidden=true;generateButton.hidden=false;saveButton.disabled=true;saveHint.textContent='Generate a bracket to save it here.';};
  const onBracketReady=()=>renderSaveState();
  const onSaved=()=>{if(session)void action(async current=>{await refresh(current);if(current===generation)message('Your bracket is saved. Use Reopen to view it or Edit to change its picks in Build My Bracket.');});};
  document.defaultView.addEventListener('bracket:changed',onBracketChanged);
  document.defaultView.addEventListener('bracket:ready',onBracketReady);
  document.defaultView.addEventListener('brackets:saved',onSaved);
  const subscription=auth.onChange(next=>{void changed(next);});
  void auth.getSession().then(changed).catch(()=>message('Your account could not be loaded. Please sign in again.'));
  return ()=>{disposed=true;generation++;subscription.unsubscribe();document.defaultView.removeEventListener('bracket:changed',onBracketChanged);document.defaultView.removeEventListener('bracket:ready',onBracketReady);document.defaultView.removeEventListener('brackets:saved',onSaved);root.replaceChildren();};
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createShell} from './helpers.mjs';

const luminance=hex=>{
  const rgb=hex.match(/[a-f\d]{2}/gi).map(x=>parseInt(x,16)/255);
  const linear=rgb.map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
  return linear[0]*.2126+linear[1]*.7152+linear[2]*.0722;
};
// Team text sits on the dark #212123 surface shared by every workspace.
const surfaceContrast=hex=>(luminance(hex)+.05)/(luminance('212123')+.05);

test('search results use dark cards and readable team colors across sports',async t=>{
  const {window}=await createShell();t.after(()=>window.close());
  const style=window.document.createElement('style');
  style.textContent=await readFile(new URL('../src/light-workspace.css',import.meta.url),'utf8');
  window.document.head.append(style);
  const input=window.document.getElementById('team-search');
  input.value='Michigan State';input.dispatchEvent(new window.Event('input',{bubbles:true}));
  const cards=[...window.document.querySelectorAll('[data-search-team]')];
  assert.equal(cards.length,2);
  assert.match(style.textContent,/\.team-search-list button\{background:var\(--bg\)!important;/);
  assert.equal(window.document.documentElement.style.getPropertyValue('--bg'),'#151516');
  for(const card of cards){
    assert.equal(card.style.getPropertyValue('--team-ink'),'#ffffff');
  }
});

test('dark or missing team colors still produce readable text on the dark surface',async t=>{
  const {window}=await createShell();t.after(()=>window.close());
  assert.equal(typeof window.SportTheme.teamColor,'function');
  for(const color of ['ffffff','ffcb05','000000','173f35','bad-color',null]){
    const ink=window.SportTheme.teamColor('test',{id:'fixture',color});
    assert.match(ink,/^#[a-f\d]{6}$/i);
    assert(surfaceContrast(ink)>=4.5,`${color} must be readable on the dark surface`);
  }
  assert.equal(window.SportTheme.teamColor('basketball',{id:'130'}),'#ffcb05');
});

test('generated bracket names receive team colors without changing winners or probabilities',async t=>{
  const {window}=await createShell();t.after(()=>window.close());
  const row=window.document.createElement('div');
  row.className='trow win';row.innerHTML='<span class="tseed">3</span><span class="tn">Michigan State</span><span class="tprob">64%</span>';
  window.document.body.append(row);
  assert.equal(typeof window.SportTheme.styleBracket,'function');
  window.SportTheme.styleBracket(window.document);
  assert.equal(row.style.getPropertyValue('--team-ink'),'#ffffff');
  assert.equal(row.className,'trow win');
  assert.equal(row.querySelector('.tprob').textContent,'64%');
});

test('bracket short names resolve to their team rather than another school',async t=>{
  const {window}=await createShell();t.after(()=>window.close());
  for(const [name,color] of [['Cal Baptist','#8a8ac6'],['Miami (FL)','#f47423']]){
    const row=window.document.createElement('div');row.className='trow';
    const label=window.document.createElement('span');label.className='tn';label.textContent=name;
    row.append(label);window.document.body.append(row);
    window.SportTheme.styleBracket(window.document);
    assert.equal(row.style.getPropertyValue('--team-ink'),color);
  }
});

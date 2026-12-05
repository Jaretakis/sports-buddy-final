import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createShell} from './helpers.mjs';

function whiteContrast(hex) {
  const rgb=hex.match(/[a-f\d]{2}/gi).map(x=>parseInt(x,16)/255);
  const linear=rgb.map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
  return 1.05/(linear[0]*.2126+linear[1]*.7152+linear[2]*.0722+.05);
}

test('search results use white cards and readable team colors across sports',async t=>{
  const {window}=await createShell();t.after(()=>window.close());
  const style=window.document.createElement('style');
  style.textContent=await readFile(new URL('../src/light-workspace.css',import.meta.url),'utf8');
  window.document.head.append(style);
  const input=window.document.getElementById('team-search');
  input.value='Michigan State';input.dispatchEvent(new window.Event('input',{bubbles:true}));
  const cards=[...window.document.querySelectorAll('[data-search-team]')];
  assert.equal(cards.length,2);
  for(const card of cards){
    assert.equal(window.getComputedStyle(card).backgroundColor,'rgb(255, 255, 255)');
    assert.equal(card.style.getPropertyValue('--team-ink'),'#173f35');
  }
});

test('light or missing team colors still produce readable text on white',async t=>{
  const {window}=await createShell();t.after(()=>window.close());
  assert.equal(typeof window.SportTheme.teamColor,'function');
  for(const color of ['ffffff','ffcb05','000000','173f35','bad-color',null]){
    const ink=window.SportTheme.teamColor('test',{id:'fixture',color});
    assert.match(ink,/^#[a-f\d]{6}$/i);
    assert(whiteContrast(ink)>=4.5,`${color} must be readable on white`);
  }
  assert.equal(window.SportTheme.teamColor('basketball',{id:'130'}),'#00274c');
});

test('generated bracket names receive team colors without changing winners or probabilities',async t=>{
  const {window}=await createShell();t.after(()=>window.close());
  const row=window.document.createElement('div');
  row.className='trow win';row.innerHTML='<span class="tseed">3</span><span class="tn">Michigan State</span><span class="tprob">64%</span>';
  window.document.body.append(row);
  assert.equal(typeof window.SportTheme.styleBracket,'function');
  window.SportTheme.styleBracket(window.document);
  assert.equal(row.style.getPropertyValue('--team-ink'),'#173f35');
  assert.equal(row.className,'trow win');
  assert.equal(row.querySelector('.tprob').textContent,'64%');
});

test('bracket short names resolve to their team rather than another school',async t=>{
  const {window}=await createShell();t.after(()=>window.close());
  for(const [name,color] of [['Cal Baptist','#000080'],['Miami (FL)','#035131']]){
    const row=window.document.createElement('div');row.className='trow';
    const label=window.document.createElement('span');label.className='tn';label.textContent=name;
    row.append(label);window.document.body.append(row);
    window.SportTheme.styleBracket(window.document);
    assert.equal(row.style.getPropertyValue('--team-ink'),color);
  }
});

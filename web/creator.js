// The character creator: change an animal's look and choose who else gets it.
import { ANIMALS, HATS, EXTRAS, COLORS, COLOR_NAMES, cleanLook } from './layout.js';
import { FUR } from './world.js';
import { $, el, button, chips, swatches, refill } from './ui.js';
const NAMES = { tophat:'Top hat', bowtie:'Bow tie', wizard:'Wizard hat', party:'Party hat' }, title = s => NAMES[s] || s[0].toUpperCase()+s.slice(1);
const FURS = [['#f58a35','Orange'],['#d9a066','Tan'],['#a8703f','Brown'],['#5a4032','Dark brown'],['#34495e','Navy'],['#aab4c2','Grey'],['#f7f7f5','White'],['#69c741','Green'],['#7cc6ff','Sky blue'],['#f28ab2','Pink'],['#b79cf2','Lilac'],['#ffd84a','Yellow']];

export function createCreator({ office, store, save, onclose }) {
  const box=$('creator'), cr={ active:false }; let id, look, scope;
  const agent = () => office.get(id), scopes = a => a.kind==='sub' ? [['type:'+a.info.name,`Every ${a.info.name} subagent`]] : [['project:'+a.info.project,`Everyone in ${a.info.project||'this project'}`],['session:'+a.id,'Only this session']];
  const set = p => { look={...look,...p}; agent().preview=look; office.dress(); draw(); };
  function draw() {
    const a=agent(); if (!a) return cr.close(); const sub=a.kind==='sub';
    refill(box, el('div',{className:'head'},el('h2',{textContent:'Change look'})), el('p',{textContent:a.info.name}),
      el('h3',{textContent:'Animal'}), chips(ANIMALS.map(k => [k,title(k)]),look.animal,k => set({animal:k}),'Animal'),
      el('h3',{textContent:'Fur'}), swatches([['',FUR[look.animal],'Natural'],...FURS.map(([c,n]) => [c,c,n])],look.fur||'',c => set({fur:c||undefined}),'Fur colour'),
      el('h3',{textContent:sub?'Shirt (team colour if unset)':'Shirt and team colour'}), swatches([['',office.get(a.parent)?.color||a.team,'Automatic'],...COLORS.map((c,i) => [c,c,COLOR_NAMES[i]])],look.shirt||'',c => set({shirt:c||undefined}),'Shirt colour'),
      el('h3',{textContent:'Hat'}), chips(HATS.map(k => [k,title(k)]),look.hat,k => set({hat:k}),'Hat'), el('h3',{textContent:'Extra'}), chips(EXTRAS.map(k => [k,title(k)]),look.extra,k => set({extra:k}),'Extra'),
      el('h3',{textContent:'Use it for'}), chips(scopes(a),scope,s => { scope=s; draw(); },'Who gets this look'),
      el('div',{className:'act foot'},button('Save',() => finish(true),{className:'go'}),button('Reset',() => finish(false)),button('Cancel',cr.close)));
  }
  async function finish(keepIt) {
    const data=structuredClone(store().data), a=agent(); if (!a) return cr.close();
    if (keepIt) { delete data.looks[scope]; data.looks[scope]=cleanLook(look); if (scope.startsWith('project:')) delete data.looks['session:'+a.id]; } else for (const [k] of scopes(a)) delete data.looks[k];
    if (await save(data)) cr.close();
  }
  cr.open = i => { id=i; const a=agent(); if (!a) return; const saved=scopes(a).map(s => s[0]).reverse().find(k => store().data.looks[k]), {shirt,...worn}=a.look; look={...worn,shirt:store().data.looks[saved]?.shirt}; scope=saved||scopes(a).at(-1)[0]; cr.active=true; cr.id=i; box.hidden=false; set({}); };
  cr.close = () => { const a=agent(); if (a) delete a.preview; cr.active=false; box.hidden=true; office.dress(); onclose(); };
  cr.check = () => { if (cr.active && (!agent() || agent().leaving)) cr.close(); };
  return cr;
}

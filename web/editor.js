// The layout editor. Works on a draft; the office shows the draft live, and nothing is saved until Save.
import { ITEMS, FLOORS, COLORS, COLOR_NAMES, PETS, line, LIMITS, cellsOf, fits, canWall, itemAt, cleanLayout, cleanStore, defaultLayout, text, key } from './layout.js';
import { $, el, button, chips, swatches, refill, say } from './ui.js';

export function createEditor({ office, show, ghost, store, save, projects, onclose }) {
  const ed = { active:false }; let draft, saved, name, hist, fut, tab, tool, kind, rot, floor, sel, drag, cursor, from, project='', areaColor=0, sure='';
  const snap = () => JSON.stringify(draft), box = $('editor'), dirty = () => snap()!==saved;
  const redraw = () => { office.setLayout(draft); mark(); panel(); };
  const change = fn => { const before=snap(); if (fn()===false || snap()===before) return false; hist.push(before); if (hist.length>100) hist.shift(); fut=[]; redraw(); return true; };
  const jump = (a,b) => { if (!a.length) return; b.push(snap()); draft=JSON.parse(a.pop()); sel=null; redraw(); };
  const undo = () => jump(hist,fut), redo = () => jump(fut,hist);

  /** Show what the next click would do. */
  function mark() {
    if (!ed.active) return ghost([]); const c=cursor, out=[]; let model=null;
    const cells = (it,colour) => { const k=cellsOf(it); for (const p of [...k.own,...k.flat]) out.push([...p,colour]); for (const s of k.spots) if (!s[3]) out.push([s[0],s[1],'#7fd0ee']); };
    if (sel && !drag) cells(sel,'#ffd23e');
    if (drag?.it) { const it={...drag.it,x:drag.it.x+drag.dx,z:drag.it.z+drag.dz}; cells(it,fits(draft,it,drag.it)?'#39c26d':'#e8543f'); model=it; }
    else if (c && tool==='place') { const it={type:kind,x:c[0],z:c[1],rot}; cells(it,fits(draft,it)?'#39c26d':'#e8543f'); model=it; }
    else if (c && tool==='wall') out.push([...c,canWall(draft,...c)?'#ffffff':'#e8543f']);
    else if (c && tool==='floor') out.push([...c,FLOORS[floor][1]]);
    else if (c && tool==='area') { const r=rect(from||c,c); for (let x=r.x;x<r.x+r.w;x++) for (let z=r.z;z<r.z+r.d;z++) out.push([x,z,COLORS[areaColor]]); }
    else if (c && !sel) out.push([...c,'#ffd23e']);
    ghost(out,model);
  }
  const rect = (a,b) => ({x:Math.min(a[0],b[0]),z:Math.min(a[1],b[1]),w:Math.abs(a[0]-b[0])+1,d:Math.abs(a[1]-b[1])+1});
  const within = c => c && c[0]>=0 && c[1]>=0 && c[0]<draft.w && c[1]<draft.d;

  // ---- actions ----
  function place(c) {
    const it={type:kind,x:c[0],z:c[1],rot}; if (draft.items.length>=LIMITS.items) return say('This office is full.');
    if (!change(() => { if (!fits(draft,it)) return false; draft.items.push(it); })) say('It does not fit there.');
  }
  function paint(c) {
    if (tool==='floor') { const s=draft.floor[c[1]]; if (s[c[0]]===floor) return; draft.floor[c[1]]=s.slice(0,c[0])+floor+s.slice(c[0]+1); }
    else { const k=key(...c), has=draft.walls.includes(k); if (drag.add===has || (drag.add && !canWall(draft,...c))) return; draft.walls=drag.add?[...draft.walls,k]:draft.walls.filter(w => w!==k); }
    drag.painted=true;
  }
  function addArea(a,b) {
    const p=text(project,60); if (!p) return say('Choose or type a project first.'); if (draft.areas.length>=LIMITS.areas) return say('That is the most areas an office can have.');
    change(() => { draft.areas.push({project:p,color:COLORS[areaColor],...rect(a,b)}); areaColor=(areaColor+1)%COLORS.length; });
  }
  const rotate = () => {
    if (tool==='place') { rot=(rot+1)%4; mark(); panel(); }
    else if (sel) { const old=sel; let ok=false; for (let i=1;i<4&&!ok;i++) { const t={...old,rot:(old.rot+i)%4}; if (fits(draft,t,old)) { ok=true; change(() => { draft.items[draft.items.indexOf(old)]=sel=t; }); } } if (!ok) say('There is no room to turn it.'); }
  };
  const erase = () => { if (sel) { const old=sel; sel=null; change(() => { draft.items=draft.items.filter(i => i!==old); }); } };
  function resize(dw,dd) {
    const w=draft.w+dw, d=draft.d+dd; if (w<LIMITS.w[0]||w>LIMITS.w[1]||d<LIMITS.d[0]||d>LIMITS.d[1]) return say('That is as far as it goes.');
    const next={...draft,w,d,floor:Array.from({length:d},(_,z) => { const s=draft.floor[Math.min(z,draft.d-1)]; return s.slice(0,w).padEnd(w,s.at(-1)); })};
    const inside=c => c[0]<w&&c[1]<d; if (!draft.items.every(i => { const k=cellsOf(i); return [...k.own,...k.flat].every(inside); })) return say('Move the furniture off that edge first.');
    next.walls=draft.walls.filter(k => inside(k.split(',').map(Number))); next.areas=draft.areas.filter(a => inside([a.x,a.z])).map(a => ({...a,w:Math.min(a.w,w-a.x),d:Math.min(a.d,d-a.z)})); const n=draft.items.length, clean=cleanLayout(next);
    if (clean.items.length!==n) return say('Something would block the door. Move it first.'); sel=null; change(() => { draft=clean; });
  }

  // ---- pointer: returns true when the editor used the event, false to let the camera have it ----
  ed.down = c => {
    cursor=within(c)?c:null; if (!cursor) return false;
    if (tool==='place') { drag={put:true}; mark(); return true; }          // on release, so a pinch never places anything
    if (tool==='floor'||tool==='wall') { drag={before:snap(),add:!draft.walls.includes(key(...c)),last:c}; paint(c); office.setLayout(draft); mark(); return true; }
    if (tool==='area') { from=c; mark(); return true; }
    const hit=itemAt(draft,...c); sel=hit||null; panel(); if (hit) drag={it:hit,start:c,dx:0,dz:0}; mark(); return !!hit;
  };
  ed.move = c => {
    cursor=within(c)?c:null; if (drag?.it && c) { drag.dx=c[0]-drag.start[0]; drag.dz=c[1]-drag.start[1]; } else if (drag && !drag.put && c && key(...c)!==key(...drag.last)) { for (const p of line(drag.last,c)) if (within(p)) paint(p); drag.last=c; office.setLayout(draft); } mark(); return !!(drag||from);
  };
  ed.up = () => {
    if (from) { const a=from; from=null; if (cursor) addArea(a,cursor); }
    else if (drag?.put) { drag=null; if (cursor) place(cursor); }
    else if (drag?.it) { const {it,dx,dz}=drag, to={...it,x:it.x+dx,z:it.z+dz}; drag=null; if (dx||dz) { if (fits(draft,to,it)) change(() => { draft.items[draft.items.indexOf(it)]=sel=to; }); else say('It does not fit there.'); } }
    else if (drag) { const d=drag; drag=null; if (d.painted) { hist.push(d.before); fut=[]; } panel(); }
    mark();
  };
  ed.leave = () => { if (!drag&&!from) { cursor=null; mark(); } };
  ed.cancelDrag = () => { if (drag?.painted) { draft=JSON.parse(drag.before); office.setLayout(draft); } drag=from=null; mark(); };
  ed.key = e => {
    const k=e.key.toLowerCase(), mod=e.ctrlKey||e.metaKey;
    if (mod && k==='z') e.shiftKey?redo():undo(); else if (mod && k==='y') redo(); else if (mod||e.altKey) return false;
    else if (k==='r') rotate(); else if (k==='delete'||k==='backspace') erase();
    else if (k==='escape') { if (sel||from||tool!=='move') { sel=from=null; tool='move'; mark(); panel(); } else return false; }
    else if (k.startsWith('arrow')) {
      const step={arrowleft:[-1,0],arrowright:[1,0],arrowup:[0,-1],arrowdown:[0,1]}[k];
      if (sel && tool==='move') { const old=sel, to={...sel,x:sel.x+step[0],z:sel.z+step[1]}; if (fits(draft,to,old)) change(() => { draft.items[draft.items.indexOf(old)]=sel=to; }); else say('Something is in the way.'); }
      else { const c=cursor||[draft.w>>1,draft.d>>1]; cursor=[Math.max(0,Math.min(draft.w-1,c[0]+step[0])),Math.max(0,Math.min(draft.d-1,c[1]+step[1]))]; mark(); }
    }
    else if (k==='enter' && cursor) { if (tool==='area') { if (from) { const a=from; from=null; addArea(a,cursor); mark(); } else { from=cursor; mark(); } } else { ed.down(cursor); ed.up(); } }
    else return false;
    return true;
  };

  // ---- offices ----
  const current = () => store().data.offices.find(o => o.name===name);
  const confirmed = (id, ask) => { if (sure===id) { sure=''; return true; } sure=id; panel(); say(ask); setTimeout(() => { if (sure===id) { sure=''; if (ed.active) panel(); } },5000); return false; };
  async function commit(edit, done) {
    const data=structuredClone(store().data); try { edit(data); cleanStore(data); } catch (e) { say(e.message); return false; }
    if (!await save(data)) return false; if (done) say(done); return true;
  }
  const freeName = n => { const used=new Set(store().data.offices.map(o => o.name)); n=text(n)||'Office'; let out=n; for (let i=2;used.has(out);i++) out=`${n.slice(0,35)} ${i}`; return out; };
  const saveDraft = async () => { if (await commit(d => { const o=d.offices.find(o => o.name===name); if (!o) throw new Error('This office was removed in another window. Use New copy to keep it.'); o.layout=draft; d.current=name; },'Office saved')) { saved=snap(); panel(); return true; } return false; };
  const openOffice = async n => { if (dirty() && !confirmed('switch','Your changes are not saved. Choose again to drop them.')) return; if (await commit(d => { d.current=n; })) load(n); };
  const addOffice = async (n,layout) => { n=freeName(n); if (store().data.offices.length>=LIMITS.offices) return say('You have the most offices you can save.'); if (await commit(d => { d.offices.push({name:n,layout}); d.current=n; },`Created ${n}`)) load(n); };
  function exportFile() {
    const a=el('a',{href:URL.createObjectURL(new Blob([JSON.stringify({voxelOffice:1,name,layout:draft},null,1)],{type:'application/json'})),download:`${name.replace(/[^\w -]+/g,'').trim()||'office'}.json`}); a.click(); setTimeout(() => URL.revokeObjectURL(a.href),5000);
  }
  async function importFile(f) {
    if (!f) return; if (f.size>500_000) return say('That file is too big to be an office.');
    try { const o=JSON.parse(await f.text()), layout=cleanLayout(o.layout||o), dropped=(o.layout||o).items.length-layout.items.length; if (dirty() && !confirmed('import','Your changes are not saved. Import again to drop them.')) return; await addOffice(o.name||f.name.replace(/\.json$/i,''),layout); if (dropped) say(`Imported. ${dropped} pieces did not fit and were left out.`); }
    catch (e) { say(e instanceof SyntaxError?'That file is not an office.':e.message); }
  }

  // ---- panel ----
  const TABS = {
    Furniture: () => [ chips([['move','Select and move'],...Object.entries(ITEMS).map(([k,v]) => [k,v.name])],tool==='place'?kind:'move',k => { sel=null; tool=k==='move'?'move':'place'; if (k!=='move') kind=k; mark(); panel(); },'Furniture'),
      el('div',{className:'act'},button('Turn (R)',rotate,{disabled:!sel&&tool!=='place'}),button('Delete',erase,{disabled:!sel})), el('p',{className:'hint',textContent:sel?`${ITEMS[sel.type].name} selected. Drag it, or use the arrow keys.`:tool==='place'?'Click the floor to place it. Blue cells are where agents stand.':'Click a piece to select it.'}) ],
    Floor: () => [ swatches(Object.entries(FLOORS).map(([k,v]) => [k,v[1],v[0]]),floor,k => { floor=k; panel(); },'Floor colour'), el('p',{className:'hint',textContent:`${FLOORS[floor][0]}. Drag across the floor to paint.`}) ],
    Walls: () => [ el('p',{className:'hint',textContent:'Drag across the floor to build walls. Start on a wall to remove it. Leave gaps for doorways.'}) ],
    Areas: () => { const known=[...new Set([...projects(),...draft.areas.map(a => a.project)])].filter(Boolean); if (!project && known.length) project=known[0];
      return [ el('p',{className:'hint',textContent:'Agents from a project prefer desks in its area. Choose a project, then drag across the floor.'}), known.length>0 && chips(known.map(p => [p,p]),project,p => { project=p; panel(); },'Projects'),
      el('label',{},'Project folder name',el('input',{id:'areaProject',value:project,maxLength:60,oninput:e => { project=e.target.value; }})), swatches(COLORS.map((c,i) => [i,c,COLOR_NAMES[i]]),areaColor,i => { areaColor=i; panel(); },'Area colour'),
      el('ul',{},...draft.areas.map((a,i) => { const s=el('i'); s.style.background=a.color; return el('li',{},s,el('span',{textContent:a.project}),button('Remove',() => change(() => { draft.areas.splice(i,1); }),{label:`Remove area ${a.project}`})); })) ]; },
    Pets: () => [ el('div',{className:'chips'},...PETS.map(k => button(`Add ${k}`,() => change(() => { draft.pets.push({kind:k,name:{puppy:'Biscuit',kitten:'Mochi',duck:'Waddles',tortoise:'Turbo'}[k]}); }),{disabled:draft.pets.length>=LIMITS.pets}))),
      el('ul',{},...draft.pets.map((p,i) => el('li',{},el('input',{id:`pet${i}`,value:p.name,maxLength:20,label:`Name of the ${p.kind}`,onchange:e => change(() => { draft.pets[i].name=text(e.target.value,20)||'Pet'; })}),el('span',{textContent:p.kind}),button('Remove',() => change(() => { draft.pets.splice(i,1); }),{label:`Remove ${p.name}`})))), el('p',{className:'hint',textContent:'Click a pet in the office to say hello. Pet beds are under Furniture.'}) ],
    Offices: () => { const all=store().data.offices, pick=el('select',{id:'pickOffice',onchange:e => { const n=e.target.value; e.target.value=name; openOffice(n); }},...all.map(o => el('option',{value:o.name,textContent:o.name,selected:o.name===name}))), file=el('input',{id:'importOffice',type:'file',accept:'.json,application/json',hidden:true,onchange:e => { importFile(e.target.files[0]); e.target.value=''; }});
      return [ el('label',{},'Office',pick), el('label',{},'Name',el('input',{id:'officeName',value:name,maxLength:40,onchange:async e => { const n=text(e.target.value); if (!n||n===name) return panel(); if (all.some(o => o.name===n)) { say('That name is taken.'); return panel(); } const old=name; if (await commit(d => { d.offices.find(o => o.name===old).name=n; if (d.current===old) d.current=n; },'Renamed')) name=n; panel(); }})),
      el('div',{className:'act'},button('New copy',() => addOffice(`${name.slice(0,33)} copy`,structuredClone(draft))),button('New default',() => { if (!dirty()||confirmed('new','Your changes are not saved. Choose again to drop them.')) addOffice('Office',defaultLayout()); })),
      el('div',{className:'act'},button('Export',exportFile),button('Import',() => file.click()),file), el('div',{className:'act'},button(sure==='delete'?'Really delete?':'Delete office',async () => { if (!confirmed('delete','This cannot be undone. Choose again to delete it.')) return; const gone=name; if (await commit(d => { d.offices=d.offices.filter(o => o.name!==gone); d.current=d.offices[0].name; },`Deleted ${gone}`)) load(store().data.current); },{disabled:all.length<2})),
      el('p',{className:'hint',textContent:`Size: ${draft.w} by ${draft.d}`}), el('div',{className:'act'},button('Narrower',() => resize(-1,0)),button('Wider',() => resize(1,0))), el('div',{className:'act'},button('Shallower',() => resize(0,-1)),button('Deeper',() => resize(0,1))) ]; },
  };
  function panel() {
    if (!ed.active) return; const lost=office.plan.lost, desks=office.plan.spots.desk.length-office.plan.extra.length;
    refill(box, el('div',{className:'head'},el('h2',{textContent:'Edit office'}),button('Undo',undo,{disabled:!hist.length}),button('Redo',redo,{disabled:!fut.length})),
      chips(Object.keys(TABS).map(t => [t,t]),tab,t => { tab=t; sel=from=null; tool={Floor:'floor',Walls:'wall',Areas:'area'}[t]||'move'; mark(); panel(); },'Editor sections'), ...TABS[tab](),
      lost>0 && el('p',{className:'now ask',textContent:`${lost} seat${lost>1?'s':''} cannot be reached from the door.`}), !desks && el('p',{className:'now ask',textContent:'There are no desks, so agents will work standing up.'}),
      el('div',{className:'act foot'},button('Save',saveDraft,{className:'go',disabled:!dirty()}),button(sure==='close'?'Drop changes?':'Close',() => { if (!dirty()||confirmed('close','Your changes are not saved. Choose again to drop them.')) ed.close(); })));
  }
  function load(n) { name=n; draft=structuredClone(current().layout); saved=snap(); hist=[]; fut=[]; sel=null; redraw(); }
  ed.open = () => { ed.active=true; tab='Furniture'; tool='move'; kind='desk'; rot=0; floor='g'; drag=from=cursor=null; sure=''; box.hidden=false; load(store().data.current); show(); };
  ed.close = () => { ed.active=false; box.hidden=true; ghost([]); office.setLayout(structuredClone(store().data.offices.find(o => o.name===store().data.current).layout)); onclose(); };
  ed.unsaved = () => ed.active && dirty();
  return ed;
}

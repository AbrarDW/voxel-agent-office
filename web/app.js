import { Office } from './office.js';
import { newStore, cleanStore, ITEMS } from './layout.js';
import { buildWorld, buildCars, stepWorld, drawItem, buildAnimal, animate, buildPet, animatePet } from './world.js';
import { $, el, keep, say } from './ui.js';
import { wake, chime, setVolume } from './audio.js';
import { createEditor } from './editor.js';
import { createCreator } from './creator.js';
import { createHistory } from './history.js';
import { createAgents } from './agents.js';
import { drawQr } from './qr.js';
import { demo, demoHistory } from './demo.js';
const { THREE } = window, isDemo = new URLSearchParams(location.search).has('demo');
let saved = {rev:0,data:newStore()};
const layoutNow = () => structuredClone(saved.data.offices.find(o => o.name===saved.data.current).layout);
const office = new Office(layoutNow(),saved.data.looks), rigs = new Map(), petRigs = new Map(), calm = matchMedia('(prefers-reduced-motion:reduce)');
let selected = null, online = false, received = false, follow = false, zoom = 1, yaw, pitch, base = 12, baseNow = 0, clock = 0;

// ---- scene ----
const renderer = new THREE.WebGLRenderer({antialias:true}), cv = renderer.domElement; $('stage').append(cv);
renderer.setPixelRatio(Math.min(devicePixelRatio,2)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1,1,1,-1,-100,300), middle = new THREE.Vector3(9.5,0,7.4), target = middle.clone(), v = new THREE.Vector3();
const cars = buildCars(scene), sky = new THREE.HemisphereLight(), sun = new THREE.DirectionalLight(), lamps = [0,1,2,3].map(() => { const p=new THREE.PointLight('#ffc27a',0,11,1.6); scene.add(p); return p; });
sun.castShadow = true; sun.shadow.mapSize.set(2048,2048); sun.shadow.normalBias = .04; scene.add(sky,sun,sun.target);
let world, stale = true, places = []; const corners = [];
office.onplan = () => stale = true;                              // rebuilt at most once per frame
function rebuild() {
  stale = false; world?.dispose(); const P=office.plan; world = buildWorld(scene,P); middle.set((P.w-1)/2,0,P.d/2+.4);
  const r=Math.max(20,P.w*.62+6); sun.position.set(middle.x+10.5,30,middle.z-3.4); sun.target.position.copy(middle); Object.assign(sun.shadow.camera,{left:-r,right:r,top:r,bottom:-r,near:1,far:90}); sun.shadow.camera.updateProjectionMatrix();
  lamps.forEach((l,i) => l.position.set(P.w*(i%2?.78:.24),3.6,P.d*(i<2?.25:.72)));
  corners.length=0; for (const x of [-1,P.w]) for (const z of [-1,P.d+1.2]) for (const y of [0,2]) corners.push(new THREE.Vector3(x,y,z));
  // one name for each kind of place, on the piece nearest to the middle of its group
  places = [['library','Library',1.8],['servers','Servers',1.9],['lounge','Lounge',1.3],['web','Web',2],['board','Plans',2]].flatMap(([k,name,y]) => {
    const all=P.items.filter(i => ITEMS[i.type].place===k); if (!all.length) return []; const x=all.reduce((s,i) => s+i.x,0)/all.length, z=all.reduce((s,i) => s+i.z,0)/all.length, n=all.sort((a,b) => Math.hypot(a.x-x,a.z-z)-Math.hypot(b.x-x,b.z-z))[0]; return [[name,n.x,y,n.z]]; });
  for (const a of P.layout.areas) places.push([a.project,a.x+(a.w-1)/2,.1,a.z+a.d-.6]);
  size();
}
const ghosts = new THREE.Group(), tile = new THREE.PlaneGeometry(.94,.94).rotateX(-Math.PI/2), tints = {}; scene.add(ghosts);
/** Colour cells for the editor, with the piece that is about to be placed. */
function ghost(cells, model) {
  ghosts.clear(); for (const [x,z,c] of cells) { const m=new THREE.Mesh(tile,tints[c] ||= new THREE.MeshBasicMaterial({color:c,transparent:true,opacity:.6,depthWrite:false})); m.position.set(x,.07,z); ghosts.add(m); }
  if (model) drawItem(ghosts,model,0);
}

// ---- day and night ----
let lightMode = ['day','night','clock'].includes(keep.get('light')) ? keep.get('light') : 'day', day = null; const mix=(a,b,t) => new THREE.Color(a).lerp(new THREE.Color(b),t);
/** 1 in the daytime, 0 at night, in between at dawn (6 to 8) and dusk (17:30 to 19:30). */
const daylight = (d=new Date()) => { const h=d.getHours()+d.getMinutes()/60; return Math.max(0,Math.min(1,h<12?(h-6)/2:(19.5-h)/2)); };
function light(dt) {
  const goal=lightMode==='day'?1:lightMode==='night'?0:daylight(); if (day===goal) return; day = day===null||calm.matches||Math.abs(goal-day)<.004 ? goal : day+(goal-day)*Math.min(1,dt*3);
  document.body.classList.toggle('night',day<.5); scene.background=mix('#24505a','#98d450',day); sky.color=mix('#7f92d8','#ffffff',day); sky.groundColor=mix('#4a3f66','#dfe8c8',day); sky.intensity=.62+.06*day; sun.color=mix('#a9b8ff','#fff8e8',day); sun.intensity=.25+.2*day; for (const l of lamps) l.intensity=.75*(1-day);
}
const home = () => { yaw = .42; pitch = .8; zoom = 1; };
function aim(s, at=target) {
  const a = innerWidth/innerHeight; cam.position.set(at.x+Math.sin(yaw)*Math.cos(pitch)*60, Math.sin(pitch)*60, at.z+Math.cos(yaw)*Math.cos(pitch)*60); cam.lookAt(at);
  cam.left = -s*a; cam.right = s*a; cam.top = s; cam.bottom = -s; cam.updateProjectionMatrix(); cam.updateMatrixWorld();
}
function size() {
  const w=innerWidth, h=innerHeight, wide=w>820, tall=ed.active||cr.active||aside(), dk=hist.height(), at=middle; document.documentElement.style.setProperty('--dock',dk+'px'); renderer.setSize(w,h,false); cam.clearViewOffset(); aim(1,at);
  let mx=0,my=0; for (const c of corners) { v.copy(c).project(cam); mx=Math.max(mx,Math.abs(v.x)); my=Math.max(my,Math.abs(v.y)); }
  const side=ed.active||aside()?350:cr.active?600:270, low=Math.min(h*.75,(tall?h*.5+90:330)+dk); base = Math.max(mx/((w-(wide?side:20))/w), my/((h-(wide?90+dk:low))/h))*.97; baseNow ||= base;
  cam.setViewOffset(w,h,wide?(ed.active||aside()?165:cr.active?40:-110):0,wide?dk/2-22:tall?h*.2+dk/2:dk/2,w,h); hist.resized();
}
addEventListener('resize',size);

// ---- labels over the scene ----
const labels = new Map(), short = (s,n) => s.length>n ? s.slice(0,n-1)+'…' : s;
function tag(key, cls, name, text, x, y, z) {
  let l = labels.get(key); if (!l) { l = {e:el('div'),b:el('b'),s:el('span')}; l.e.append(l.b,l.s); $('tags').append(l.e); labels.set(key,l); }
  const sig = cls+name+'|'+text; if (l.sig!==sig) { l.sig=sig; l.e.className=cls; l.b.textContent=name; l.s.textContent=text; l.w=l.e.offsetWidth; } l.seen = true;
  v.set(x,y,z).project(cam); let px=(v.x+1)/2*innerWidth; const py=(1-v.y)/2*innerHeight; if (cls.startsWith('say')) px=Math.max(l.w/2+8,Math.min(innerWidth-l.w/2-8,px));
  l.e.style.transform = `translate(${px.toFixed(1)}px,${py.toFixed(1)}px) translate(-50%,-100%)`;
}
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame); const gap=now-last, dt=Math.min(.05,gap/1000); last=now;
  if (gap>2000) office.settle();                               // the window was covered or asleep, so catch up
  const pace=hist.tick(dt); if (!calm.matches) { clock+=dt; for (let i=0;i<pace;i++) office.step(dt); }
  if (stale) rebuild(); stepWorld(world,office.cars,cars,clock); light(dt);
  const live = new Set(office.agents.map(a => a.id)); for (const [id,r] of rigs) if (!live.has(id)) { scene.remove(r.g); rigs.delete(id); }
  for (const a of office.agents) {
    const sig=JSON.stringify(a.look); let r=rigs.get(a.id); if (r?.sig!==sig) { if (r) scene.remove(r.g); rigs.set(a.id,r=buildAnimal(scene,a)); r.sig=sig; } if (cr.active && a.id===cr.id && !a.path.length) a.face=yaw; animate(r,a,clock,calm.matches?1:dt);
  }
  for (const [p,r] of petRigs) if (!office.pets.includes(p)) { scene.remove(r.g); petRigs.delete(p); }
  for (const p of office.pets) { if (!petRigs.has(p)) petRigs.set(p,buildPet(scene,p,p)); animatePet(petRigs.get(p),p,clock,calm.matches?1:dt); }
  const f = ed.active ? null : cr.active ? office.get(cr.id) : follow && office.get(selected); v.copy(middle); if (f) v.set(f.x,0,f.z); baseNow += (base-baseNow)*(calm.matches?1:Math.min(1,dt*4)); target.lerp(v,calm.matches?1:Math.min(1,dt*3)); aim((cr.active?4:baseNow*(f?.5:1))*zoom); renderer.render(scene,cam);
  for (const l of labels.values()) l.seen = false;
  if (innerWidth>820) places.forEach(([t,x,y,z],i) => tag('p'+i,'place','',short(t,24),x,y,z));
  for (const p of office.pets) if (p.joy>0) tag('pet'+office.pets.indexOf(p),'name',p.name,'',p.x,1.1,p.z);
  const few = !ed.active && office.agents.length<5 && innerWidth>820;
  for (const a of office.agents) {
    const i=a.info, asks=i.needs&&!a.leaving, big=asks||a.id===selected||(few&&i.mode!=='rest'), text=a.leaving?(a.kind==='sub'?'Done, reporting back':'Session closed'):i.text;
    tag(a.id, big?'say'+(asks?' ask':''):'name', short(i.name,24), big?short(text,42):'', a.x, 1.8*(a.kind==='sub'?.84:1)+(a.path.length?0:.1), a.z);
  }
  for (const [k,l] of labels) if (!l.seen) { l.e.remove(); labels.delete(k); }
}

// ---- alerts ----
let notify = keep.get('notify')==='on' && window.Notification?.permission==='granted', key = '';
addEventListener('pointerdown',wake); addEventListener('keydown',wake);         // browsers allow sound only after a click
function popup(title, body, id) { if (!notify) return; const n=new Notification(title,{body,tag:id}); n.onclick=()=>{ window.focus(); if (hist.replaying) hist.stop(); selected=id; ui(); n.close(); }; }
/** Compare the new state with the old, and speak up about what changed. */
let before = new Map(), latest = [];                            // the live state, also while a replay is on screen
function announce(list) {
  for (const n of list) {
    const o=before.get(n.id); if (!received) continue;
    if (n.needs && (!o?.needs || (n.ask && n.ask.id!==o.ask?.id))) { chime([660,880,660]); popup(`${n.name} needs you`, n.ask?'Waiting for permission':n.text, n.id); }
    else if (n.kind==='main' && o && o.mode!=='rest' && n.mode==='rest') { chime([523,659,784]); popup(`${n.name} finished`,'',n.id); }
    else if (o && n.log[0]?.failed && n.log[0].at!==o.log.find(l => l.failed)?.at) chime([220,165]);
  }
}
const post = (url,body={}) => fetch(url,{method:'POST',headers:{'x-office-key':key,'content-type':'application/json'},body:JSON.stringify(body)}).catch(()=>({ok:false,status:0}));

// The request box is rebuilt only when the request itself changes, so an Allow can never land on a different one.
let shown = '';
function askBox(i) {
  const q=i?.ask, sig=q?q.id+q.held+!!key:''; $('ask').hidden=!q; if (sig===shown) return; shown=sig; if (!q) return $('ask').replaceChildren();
  const app=q.app||'Claude Code', box=[el('pre',{textContent:q.long?`This request cannot be shown in full here.${q.detail?`\n\n${q.detail}`:''}`:q.detail,tabIndex:0})];
  if (q.held && key) {
    const no=el('button',{textContent:'Deny'}), yes=el('button',{textContent:'Allow once',className:'yes',disabled:true}), send=async allow=>{ no.disabled=yes.disabled=true; const r=await post('/decide',{id:q.id,allow}); say(r.ok?(allow?'Allowed':'Denied'):r.status===409?'Already answered':`That did not work. Answer in ${app}.`); };
    no.onclick=()=>send(false); yes.onclick=()=>send(true); if (!q.long) setTimeout(()=>{ if (shown===sig) yes.disabled=false; },700); box.push(el('div',{},yes,no));
    if (q.long) box.push(el('p',{textContent:`To allow it, read it in ${app} first.`}));
  } else box.push(el('p',{textContent:q.held?`To answer here, open the full link that npm start printed. Or answer in ${app}.`:`Answer this one in ${app}.`}));
  $('ask').replaceChildren(...box);
}

// ---- panels ----
const ago = at => { const s=Math.max(0,((hist.replaying?hist.now():Date.now())-at)/1000|0); return s<5?'now':s<60?s+'s':s<3600?(s/60|0)+'m':(s/3600|0)+'h'; };
function ui() {
  const list=office.agents.filter(a => !a.leaving), order=[], put=(p,d)=>{ for (const a of list.filter(x => x.kind==='main'?!p:x.parent===p)) { order.push([a,d]); if (d<4) put(a.id,d+1); } }; put(undefined,0);
  if (!office.get(selected) || office.get(selected).leaving) selected = order[0]?.[0].id ?? null;
  const focus = document.activeElement?.id, needs = list.filter(a => a.info.needs).length, busy = list.filter(a => a.info.mode!=='rest'&&!a.info.needs).length;
  $('roster').hidden = !order.length||ed.active||aside(); $('bNew').disabled=ed.active||cr.active; $('bEdit').disabled=cr.active; $('bHistory').disabled=ed.active||cr.active; $('roster').replaceChildren(...order.map(([a,d]) => {
    const b=el('button',{id:'r-'+a.id,className:d?'sub':'',onclick:()=>{ selected=a.id; ui(); }}, el('i'), el('span',{textContent:a.info.name}), el('small',{textContent:a.info.text}));
    b.firstChild.style.background=a.info.needs?'#ffd23e':a.color; b.setAttribute('aria-pressed',a.id===selected); return b; }));
  const waiting=latest.filter(a => a.needs).length; hist.alert(waiting); $('count').textContent = hist.replaying ? `Replay: ${short(hist.title(),40)}` : !received ? '' : !online ? 'Lost connection, retrying' : [needs&&`${needs} need${needs>1?'':'s'} you`, busy&&`${busy} working`, !needs&&!busy&&order.length&&'Everyone is resting'].filter(Boolean).join(', ');
  document.title = (waiting?`(${waiting}) `:'')+'Agent office'; if (received) $('empty').hidden = order.length>0 || hist.replaying || aside();
  const a=office.get(selected); $('info').hidden = !a||ed.active||cr.active||aside(); nu.card(hist.replaying?null:a); if (a) {
    const i=a.info, kids=list.filter(s => s.parent===a.id).length, boss=office.get(a.parent);
    askBox(i);
    $('about').replaceChildren(el('h2',{textContent:i.name}), el('p',{textContent:a.kind==='sub'?`Subagent of ${boss?.info.name??'a closed session'}${i.task?': '+i.task:''}`:`${i.project}${i.app?` · ${i.app}`:''}${kids?`, ${kids} subagent${kids>1?'s':''}`:''}`}),
      el('p',{className:i.needs?'now ask':'now',textContent:i.text}));
    $('recent').replaceChildren(
      el('dl',{}, el('dt',{textContent:'Context'}),el('dd',{textContent:i.tokens?`${Math.round(i.tokens/1000)}k tokens`:'Not known yet'}), el('dt',{textContent:'Model'}),el('dd',{textContent:i.model||'Not known yet'})),
      el('ul',{},...i.log.map(l => el('li',{className:l.failed?'bad':''}, el('span',{textContent:l.text,title:l.text}), el('time',{textContent:l.at?ago(l.at):''})))));
  }
  if (focus?.startsWith('r-')) $(focus)?.focus({preventScroll:true});
}
function receive(data) {
  announce(data.agents); $('hooksRow').hidden=!data.hooks||!key; phoneRow(data.phone); online = received = true; before = new Map(data.agents.map(a => [a.id,a])); latest = data.agents;
  if (!hist.replaying) { office.sync(latest); if (calm.matches || document.hidden) office.settle(); cr.check(); } nu.receive(data); ui();
  if (data.rev && data.rev!==saved.rev) loadStore();             // saved from another window
}

// ---- saved offices and looks ----
function useStore(next) { const was=JSON.stringify(layoutNow()); saved=next; office.looks=next.data.looks; if (!ed.active && JSON.stringify(layoutNow())!==was) office.setLayout(layoutNow()); office.dress(); }
async function loadStore() {
  try { const r=await fetch('/office'); if (!r.ok) throw 0; const o=await r.json(); useStore({rev:o.rev,data:cleanStore(o.data)}); } catch { saved.rev=0; say('Saved offices are not available. Restart npm start to update it.'); }
}
async function saveStore(data) {
  data=cleanStore(data); if (isDemo) { useStore({rev:0,data}); say('Demo changes last until you reload.'); return true; }
  const r=await fetch('/office',{method:'POST',headers:{'x-office-key':key,'content-type':'application/json'},body:JSON.stringify({rev:saved.rev,data})}).catch(() => null), o=r?await r.json().catch(() => ({})):{};
  if (r?.ok) { useStore({rev:o.rev,data}); return true; }
  if (r?.status===409) { await loadStore(); say('This was changed in another window. Save again to keep yours.'); } else say(o.error || 'That could not be saved. Is npm start still running?');
  return false;
}
const store = () => saved, panels = () => { document.body.classList.toggle('editing',ed.active||cr.active||aside()); document.body.classList.toggle('docked',hist.height()>0); size(); ui(); };
const ed = createEditor({office,ghost,store,save:saveStore,show:panels,onclose:panels,projects:() => office.agents.filter(a => a.kind==='main').map(a => a.info.project)});
const cr = createCreator({office,store,save:saveStore,onclose:panels});
/** Put a list of agents on screen at once, for jumping in a replay and for coming back to the present. */
function view(list, jump) { if (jump) { office.agents=[]; office.started=false; } office.sync(list); if (calm.matches) office.settle(); cr.check(); ui(); }
const hist = createHistory({more:s => (s.app&&!['Claude Code','OpenCode'].includes(s.app))||isDemo ? [] : [el('button',{textContent:'Continue here',onclick:() => { hist.stop(); hist.hide(); nu.show({id:s.id,title:s.title,app:s.app}); }}),!remote&&s.app!=='OpenCode'&&el('button',{textContent:'Continue in terminal',onclick:() => nu.terminal(s.id,true)})].filter(Boolean),post:isDemo?demoHistory:post,hasKey:() => isDemo||!!key,show:panels,view,onchange:() => { if (!hist.replaying) view(latest,true); panels(); }});
const remote = !['localhost','127.0.0.1'].includes(location.hostname), aside = () => hist.open||nu.open;
const nu = createAgents({post,hasKey:() => !!key,remote,isDemo,show:panels,select:id => { selected=id; ui(); }});
addEventListener('beforeunload',e => { if (ed.unsaved()) e.preventDefault(); });
addEventListener('keydown',e => { const t=e.target; if (!ed.active || t.closest?.('input,select') || (e.key==='Enter' && t.closest?.('button'))) return; if (ed.key(e)) e.preventDefault(); });

const press=(id,on)=>$(id).setAttribute('aria-pressed',on);
$('bFollow').onclick = () => press('bFollow',follow=!follow); $('bReset').onclick = () => { home(); press('bFollow',follow=false); size(); };
$('bEdit').onclick = () => { if (ed.active) return $('editor').querySelector('.foot button:last-child').click(); settings(false); if (hist.open) hist.hide(); if (nu.open) nu.hide(); ed.open(); };
$('bNew').onclick = () => { settings(false); if (nu.open) return nu.hide(); if (hist.replaying) hist.stop(); if (hist.open) hist.hide(); nu.show(); };
$('bTerm').onclick = () => nu.terminal(selected);
$('bHistory').onclick = () => { settings(false); if (nu.open) nu.hide(); hist.open?hist.hide():hist.show(); };
$('bLook').onclick = () => { settings(false); cr.open(selected); panels(); };
const settings = on => { $('settings').hidden=!on; $('bSettings').setAttribute('aria-expanded',on); }; $('bSettings').onclick = () => settings($('settings').hidden);
addEventListener('keydown',e => { if (e.key==='Escape' && !$('settings').hidden) { settings(false); $('bSettings').focus(); } else if (e.key==='Escape' && hist.open) hist.hide(); else if (e.key==='Escape' && nu.open) nu.hide(); });
const lights = m => { lightMode=m; keep.set('light',m); for (const k of ['day','night','clock']) press('l-'+k,k===m); }; for (const k of ['day','night','clock']) $('l-'+k).onclick=() => lights(k); lights(lightMode);
for (const [id,kind,first] of [['vAlerts','alerts',keep.get('sound')==='on'?60:0],['vMusic','music',0]]) {
  const r=$(id), stored=Number(keep.get(id)??first); r.value=Number.isFinite(stored)?stored:0; setVolume(kind,r.value/100);
  r.oninput=() => { setVolume(kind,r.value/100); keep.set(id,r.value); wake(); }; r.onchange=() => { if (kind==='alerts') setTimeout(() => chime([523,784]),80); };
}
$('bNotify').onclick = async () => { if (!notify && window.Notification && await Notification.requestPermission()!=='granted') return say('Your browser is blocking notifications for this page.'); notify=!notify&&!!window.Notification; press('bNotify',notify); keep.set('notify',notify?'on':'off'); };
press('bNotify',notify);
$('bHooks').onclick = async e => { const b=e.currentTarget; if (b.textContent==='Remove hooks') { b.textContent='Really remove?'; return setTimeout(()=>b.textContent='Remove hooks',4000); } const r=await post('/remove-hooks'); say(r.ok?'Hooks removed. Alerts are off.':'Could not remove them. Run npm run hooks:remove'); };
function phoneRow(on) { $('phoneRow').hidden=!key||remote||isDemo; $('phoneHint').hidden=!!on; $('bPhone').hidden=!on; if (!on) $('phoneCode').hidden=true; }
$('bPhone').onclick = async () => {
  if (!$('phoneCode').hidden) { $('phoneCode').hidden=true; $('bPhone').textContent='Show phone link'; return; } const r=await post('/phone'), {host}=r.ok?await r.json():{}; if (!host) return say('Phone access is off. Run npm run phone first.');
  const link=`https://${host}/#key=${key}`; drawQr($('phoneQr'),link); $('phoneCode').hidden=false; $('bPhone').textContent='Hide phone link'; $('bCopy').onclick=() => navigator.clipboard.writeText(link).then(() => say('Copied. Keep this link to yourself.'),() => say('Your browser did not allow copying.'));
};
if (innerWidth<=820) press('bFollow',follow=true);

const ptr=new Map(); let moved=0; const gap=()=>{ const [a,b]=[...ptr.values()]; return Math.hypot(a[0]-b[0],a[1]-b[1]); }, setZoom=z=>zoom=Math.max(.3,Math.min(1.6,z));
const ray = new THREE.Raycaster(), ground = new THREE.Plane(new THREE.Vector3(0,1,0),0), aimRay = e => ray.setFromCamera({x:e.clientX/innerWidth*2-1,y:1-e.clientY/innerHeight*2},cam);
const cellAt = e => { aimRay(e); return ray.ray.intersectPlane(ground,v) ? [Math.round(v.x),Math.round(v.z)] : null; }; let using = false;
cv.onpointerleave = () => { if (ed.active) ed.leave(); };
cv.onpointerdown = e => { document.activeElement?.blur?.(); cv.setPointerCapture(e.pointerId); if (!ptr.size) moved=0; ptr.set(e.pointerId,[e.clientX,e.clientY]); if (!ed.active) return; if (ptr.size>1) { ed.cancelDrag(); using=false; } else using = e.button===0 && ed.down(cellAt(e)); };
cv.onpointermove = e => { if (ed.active && ptr.size<2) { ed.move(cellAt(e)); if (using) return; } const p=ptr.get(e.pointerId); if (!p) return; const n=[e.clientX,e.clientY], dx=n[0]-p[0], dy=n[1]-p[1];
  if (ptr.size===2) { const g=gap(); ptr.set(e.pointerId,n); setZoom(zoom*g/Math.max(1,gap())); moved=99; return; }
  moved+=Math.abs(dx)+Math.abs(dy); ptr.set(e.pointerId,n); yaw=Math.max(.05,Math.min(1.45,yaw-dx*.005)); pitch=Math.max(.45,Math.min(1.35,pitch+dy*.004)); };
cv.onpointercancel = e => { ptr.delete(e.pointerId); if (using) ed.cancelDrag(); using=false; };
cv.onpointerup = e => {
  ptr.delete(e.pointerId); if (ed.active) { if (using) ed.up(); using=false; return; } if (moved>6) return; aimRay(e);
  const h=ray.intersectObjects([...rigs.values(),...petRigs.values()].map(q => q.g),true)[0]?.object.userData; if (!h) return;
  if (h.pet) { h.pet.joy=2.5; chime([880,1175]); } else if (!cr.active) { selected=h.id; ui(); }
};
cv.addEventListener('wheel',e => { e.preventDefault(); setZoom(zoom*Math.exp(e.deltaY*.001)); },{passive:false});
document.addEventListener('visibilitychange',() => { if (!document.hidden) office.settle(); });

// The private key arrives in the link, then leaves the address bar.
const tabKey = { get: () => { try { return sessionStorage.getItem('office-key')||''; } catch { return ''; } }, set: k => { try { k?sessionStorage.setItem('office-key',k):sessionStorage.removeItem('office-key'); } catch {} } };
function takeKey() {
  const m=/^#key=([\w-]+)$/.exec(location.hash); if (m) { tabKey.set(m[1]); history.replaceState(null,'',location.pathname+location.search); }
  key = m?.[1] || tabKey.get(); if (!key) return Promise.resolve();
  return post('/check').then(r => { if (r.status===403) { key=''; tabKey.set(''); say('This link is out of date. Use the newest one from npm start.'); } ui(); });
}
const checked = takeKey(); addEventListener('hashchange',() => takeKey().then(() => { if (remote) location.reload(); }));               // also when the link is opened in a tab that is already here
home(); rebuild(); light(0); requestAnimationFrame(frame); setInterval(ui,10000);
if (isDemo) { $('note').textContent='Demo with made-up agents'; demo(receive); }
else if (remote && (await checked, !key)) { const e=$('empty'); e.hidden=false; e.replaceChildren(el('h2',{textContent:'Scan the phone link again'}),el('p',{textContent:'The link changes each time the office starts. On your computer, open the office, then Settings, then Show phone link.'})); $('tools').hidden=true; }
else { await loadStore(); const es=new EventSource('/events'); es.onmessage=e => receive(JSON.parse(e.data)); es.onerror=()=>{ online=false; ui(); }; }
window.office = office; window.drawOnce = () => { renderer.render(scene,cam); const g=renderer.getContext(); g.readPixels(0,0,1,1,g.RGBA,g.UNSIGNED_BYTE,new Uint8Array(4)); return renderer.info.render; };   // for checking speed from the console
window.rebuildOnce = () => { const t=performance.now(); rebuild(); return performance.now()-t; };

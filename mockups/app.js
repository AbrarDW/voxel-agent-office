{
const $=id=>document.getElementById(id), pick=l=>l[Math.random()*l.length|0];
const LOOKS=[{kind:'fox',fur:'#f58a35',belly:'#fff3e0',feet:'#6b3a1e',skin:'#8d5a3b',hair:'#2a1c18',pants:'#35507a',style:0},
{kind:'penguin',fur:'#34495e',belly:'#ffffff',feet:'#ff9d2e',skin:'#f3c6a2',hair:'#b5502c',pants:'#4a4458',style:1},
{kind:'bear',fur:'#a8703f',belly:'#f3d9b1',feet:'#6d4524',skin:'#dba077',hair:'#3a2a22',pants:'#5c6b4a',style:2},
{kind:'frog',fur:'#69c741',belly:'#e4f7b8',feet:'#418a2a',skin:'#5f3b28',hair:'#17131a',pants:'#6a5a86',style:1},
{kind:'cat',fur:'#aab4c2',belly:'#ffffff',feet:'#717d8e',skin:'#f0bd95',hair:'#e0b04c',pants:'#3f5f78',style:0}];
const TEAM=['#ff6b4a','#2f9be8','#8a5cf0'];
const WORK=[['cart.ts','checkout.tsx','npm test cart'],['schema.sql','sessions.ts','npm run migrate'],['Hero.tsx','tokens.css','npm run build']];
const agents=[]; let selected, uid=0, playing=!matchMedia('(prefers-reduced-motion:reduce)').matches, clock=0;

function make(name,kind,team,desk,parent) {
  const a={id:uid++,name,kind,team,desk,parent,color:TEAM[team],look:LOOKS[kind==='main'?team:(uid+1)%5],x:DOOR[0],z:DOOR[1],face:Math.PI,path:[],step:0,pose:'walk',text:'Arriving',then:null,left:0,spot:null,ctx:kind==='main'?34+team*13:8,log:[],seed:uid*1.7,jobs:3};
  agents.push(a); if (rigs) rigs.set(a,buildCharacter(scene,K,a)); return a;
}
const note=(a,s)=>{ a.text=s; a.log.unshift(s); a.log.length=Math.min(a.log.length,4); dirty=true; };
function go(a,cell,face,pose,text,secs,done) {
  a.path=findPath([a.x,a.z],cell); a.from=[a.x,a.z]; a.step=0; a.then={face,pose,secs,done}; note(a,text); a.pose=a.path.length?'walk':pose; if (!a.path.length) arrive(a);
}
function arrive(a) { const n=a.then; a.pose=n.pose; a.face=n.face; a.left=n.secs; }
const free=list=>list.find(s=>!agents.some(o=>o.spot===s));
function work(a,type) {
  const [f1,f2,cmd]=WORK[a.team], desk=DESKS[a.desk], secs=5+Math.random()*6; a.spot=null;
  const at=(list,pose,text)=>{ const s=free(list); if (!s) return work(a,'edit'); a.spot=s; go(a,[s[0],s[1]],s[2],pose,text,secs); };
  if (type==='read') at(SPOTS.library,'read','Reading '+pick([f1,f2]));
  else if (type==='run') at(SPOTS.servers,'run','Running '+cmd);
  else if (type==='plan') at(SPOTS.board,'run','Planning next steps');
  else if (type==='rest') at(SPOTS.lounge,'sit','Finished, waiting for you');
  else if (type==='ask') go(a,desk,0,'ask','Allow '+cmd+'?',1e9);
  else go(a,desk,0,'type','Editing '+pick([f1,f2]),secs);
}
function next(a) {
  a.ctx=Math.min(96,a.ctx+2+Math.random()*4);
  if (a.then?.done) return a.then.done();
  if (a.kind==='sub') { if (a.jobs-->0) return work(a,pick(['read','read','edit','run'])); return report(a); }
  const r=Math.random();
  if (r<.14 && !agents.some(o=>o.pose==='ask')) return work(a,'ask');
  if (r<.3) spawn(a);
  work(a,pick(['edit','edit','edit','read','run','plan','rest']));
}
function beside(p) { const [x,z]=DESKS[p.desk]; return [x,z-1]; }
function spawn(p) {
  const d=[3,4,5].find(i=>!agents.some(a=>a.desk===i)); if (d==null) return;
  const s=make(pick(['Explore','Plan','Test runner','Reviewer']),'sub',p.team,d,p);
  go(s,beside(p),0,'give','Taking a brief from '+p.name,2); dirty=true; return s;
}
function report(a) { a.spot=null; a.carry=true; go(a,beside(a.parent),0,'give','Reporting to '+a.parent.name,2.5,()=>{ a.carry=false; a.desk=-1; go(a,DOOR,0,'idle','Done, heading out',.1,()=>remove(a)); }); }
function remove(a) { agents.splice(agents.indexOf(a),1); const r=rigs.get(a); scene.remove(r.g); rigs.delete(a); if (selected===a) selected=a.parent; dirty=true; }

function tick(dt) {
  clock+=dt;
  for (const a of [...agents]) {
    if (a.path.length) {
      const n=a.path[0], v=a.kind==='sub'?3.4:3; a.step+=dt*v; const s=Math.min(1,a.step);
      a.face=Math.atan2(n[0]-a.from[0],n[1]-a.from[1]); a.x=a.from[0]+(n[0]-a.from[0])*s; a.z=a.from[1]+(n[1]-a.from[1])*s;
      if (s===1) { a.from=n; a.path.shift(); a.step=0; if (!a.path.length) arrive(a); }
    } else if ((a.left-=dt)<0) next(a);
  }
  for (const c of world.cars) { const stop=agents.some(a=>{ const dx=(a.x-c.g.position.x)*c.d; return a.z>14.6&&a.z<18.6&&dx>0&&dx<2.4; }); if (!stop) c.g.position.x+=c.d*c.v*dt; if (Math.abs(c.g.position.x-9.5)>30) c.g.position.x=9.5-c.d*30; }
  world.leds.forEach((l,i)=>l.visible=Math.sin(clock*5+i*2.3)>-.6);
}

// ---- rendering ----
const stage=$('stage'), tags=$('tags'), renderer=new THREE.WebGLRenderer({antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,2)); renderer.shadowMap.enabled=true; renderer.shadowMap.type=THREE.PCFSoftShadowMap; stage.append(renderer.domElement);
let skin,scene,K,world,rigs,cam,sun,sky,yaw,pitch,zoom=1,night=false,follow=innerWidth<=820,dirty=true; const target=new THREE.Vector3(), labels=new Map();
const home=()=>{ yaw=skin==='house'?.62:.42; pitch=skin==='house'?.66:.8; zoom=1; };
function setSkin(s) {
  skin=s; const house=s==='house'; document.body.classList.toggle('house',house); $('sVoxel').setAttribute('aria-pressed',!house); $('sHouse').setAttribute('aria-pressed',house);
  scene=new THREE.Scene(); K=makeKit(s); world=buildWorld(scene,K); rigs=new Map(agents.map(a=>[a,buildCharacter(scene,K,a)]));
  sky=new THREE.HemisphereLight(); scene.add(sky); sun=new THREE.DirectionalLight(); sun.position.set(house?22:20,30,house?20:4); sun.target.position.set(9.5,0,8); sun.castShadow=true; sun.shadow.mapSize.set(2048,2048); sun.shadow.normalBias=.04; sun.shadow.radius=house?5:1;
  Object.assign(sun.shadow.camera,{left:-20,right:20,top:20,bottom:-20,near:1,far:80}); scene.add(sun,sun.target);
  cam=house?new THREE.PerspectiveCamera(24,1,1,300):new THREE.OrthographicCamera(-1,1,1,-1,-100,300);
  home(); light(); size(); try { localStorage.officeSkin=s; } catch {}
}
function light() {
  const h=skin==='house'; document.body.classList.toggle('night',night); $('bNight').setAttribute('aria-pressed',night);
  const bg=night?(h?'#28304f':'#24505a'):(h?'#a5cf7d':'#98d450'); scene.background=new THREE.Color(bg);
  sky.color.set(night?'#7f92d8':'#ffffff'); sky.groundColor.set(night?'#4a3f66':h?'#f1d9c4':'#dfe8c8'); sky.intensity=night?.62:h?.66:.68; sun.color.set(night?'#a9b8ff':h?'#ffe9cc':'#fff8e8'); sun.intensity=night?.25:h?.55:.45;
  scene.children.filter(o=>o.isPointLight).forEach(o=>scene.remove(o));
  if (night) for (const [x,z] of [[4,6],[9,7],[16,3],[16,10]]) { const p=new THREE.PointLight('#ffc27a',.75,11,1.6); p.position.set(x,3.6,z); scene.add(p); }
}
const corners=[]; for (const x of [-1,20]) for (const z of [-1,15.2]) for (const y of [0,2]) corners.push(new THREE.Vector3(x,y,z));
let base=20; const v=new THREE.Vector3();
function aim(s) { const d=skin==='house'?s:60; cam.position.set(target.x+Math.sin(yaw)*Math.cos(pitch)*d,target.y+Math.sin(pitch)*d,target.z+Math.cos(yaw)*Math.cos(pitch)*d); cam.lookAt(target);
  if (skin!=='house') { const a=innerWidth/innerHeight; cam.left=-s*a; cam.right=s*a; cam.top=s; cam.bottom=-s; } cam.updateProjectionMatrix(); cam.updateMatrixWorld(); }
function fit() { const wide=innerWidth>820, w=innerWidth, h=innerHeight, ox=wide?110:0; cam.clearViewOffset(); cam.aspect=w/h; const keep=target.clone(); target.set(9.5,0,7.4);
  const lx=(w-(wide?270:20))/w, ly=(h-(wide?90:330))/h; let lo=2,hi=300; for (let i=0;i<22;i++) { const m=(lo+hi)/2; aim(m); const ok=corners.every(c=>{ v.copy(c).project(cam); return Math.abs(v.x)<lx&&Math.abs(v.y)<ly; }); ok?hi=m:lo=m; } base=hi*(wide?.97:1); if (keep.lengthSq()) target.copy(keep); cam.setViewOffset(w,h,-ox,wide?-22:0,w,h); }
function size() { renderer.setSize(innerWidth,innerHeight); fit(); }
addEventListener('resize',size);

function tag(key,cls,text,x,y,z) {
  let e=labels.get(key); if (!e) { e=document.createElement('div'); tags.append(e); labels.set(key,e); }
  if (e.className!==cls) e.className=cls; if (e.textContent!==text) { e.textContent=text; e.w=0; } e.seen=true; e.w||=e.offsetWidth;
  v.set(x,y,z).project(cam); let px=(v.x+1)/2*innerWidth; const py=(1-v.y)/2*innerHeight; if (cls.startsWith('say')) px=Math.max(e.w/2+8,Math.min(innerWidth-e.w/2-8,px));
  e.style.transform=`translate(${px.toFixed(1)}px,${py.toFixed(1)}px) translate(-50%,-100%)`;
}
const PLACES=[['Studio: editing',.9,0,12.6],['Library: reading files',16,0,5.2],['Servers: running commands',9.6,skin==='house'?2:1.9,-.2],['Lounge: finished',16.2,0,12.6]];
let last=performance.now();
function frame(now) {
  requestAnimationFrame(frame); const dt=Math.min(.05,(now-last)/1000); last=now;
  if (playing) tick(dt); for (const a of agents) animate(rigs.get(a),a,clock,playing?dt:.0001,skin==='house');
  const near=follow&&selected; v.set(near?selected.x:9.5,0,near?selected.z:7.4); target.lerp(v,target.lengthSq()?Math.min(1,dt*3):1); aim(base*zoom*(near?.48:1));
  renderer.render(scene,cam);
  for (const e of labels.values()) e.seen=false;
  if (innerWidth>820) PLACES.forEach(([t,x,y,z],i)=>tag('p'+i,'place',t,x,i===2?(skin==='house'?3.1:2.4):y,z));
  const top=skin==='house'?2.55:1.75;
  for (const a of agents) { const h=top*(a.kind==='sub'?.82:1)+(a.pose==='ask'||a.pose==='type'||a.pose==='sit'?.05:0); const say=a.pose==='ask'||a===selected; tag(a.id,say?(a.pose==='ask'?'say ask':'say'):'name',say?a.text:a.name,a.x,h,a.z); }
  for (const [k,e] of labels) if (!e.seen) { e.remove(); labels.delete(k); }
  if (dirty) { dirty=false; ui(); }
}

// ---- interface ----
function ui() {
  const order=agents.filter(a=>a.kind==='main').flatMap(m=>[m,...agents.filter(s=>s.parent===m)]), focus=document.activeElement?.id;
  $('roster').innerHTML=order.map(a=>`<button id="a${a.id}" class="${a.kind}" aria-pressed="${a===selected}"><i style="background:${a.pose==='ask'?'#ffd23e':a.color}"></i><span>${a.name}</span><small>${a.text}</small></button>`).join('');
  order.forEach(a=>$('a'+a.id).onclick=()=>choose(a));
  const a=selected, ask=a.then?.pose==='ask', c=Math.round(a.ctx);
  $('info').innerHTML=`<h2>${a.name}</h2><p>${a.kind==='sub'?'Subagent of '+a.parent.name:(n=>`Main agent, ${n||'no'} subagent${n===1?'':'s'}`)(agents.filter(s=>s.parent===a).length)}</p><div class="bar"><span>Context</span><b><i style="width:${c}%"></i></b><span>${c}%</span></div><div class="act">${ask?'<button id="yes" class="go">Allow</button><button id="no">Deny</button>':a.kind==='main'?'<button id="more" class="go">Send in a subagent</button>':'<button id="boss">Show parent agent</button>'}</div><ul>${a.log.map(l=>`<li>${l}</li>`).join('')}</ul>`;
  const on=(id,f)=>{ if ($(id)) $(id).onclick=f; };
  on('yes',()=>{ note(a,'You allowed it'); work(a,'run'); }); on('no',()=>{ note(a,'You denied it'); work(a,'plan'); });
  on('more',()=>{ const s=spawn(a); if (s) choose(s); else { $('more').textContent='All desks are taken'; } }); on('boss',()=>choose(a.parent));
  if (focus&&$(focus)) $(focus).focus({preventScroll:true});
}
function choose(a) { selected=a; dirty=true; }
$('sVoxel').onclick=()=>setSkin('voxel'); $('sHouse').onclick=()=>setSkin('house');
const playText=()=>$('bPlay').textContent=playing?'Pause':'Play'; $('bPlay').onclick=()=>{ playing=!playing; playText(); }; playText();
$('bNight').onclick=()=>{ night=!night; light(); };
const setFollow=f=>{ follow=f; $('bFollow').setAttribute('aria-pressed',f); }; $('bFollow').onclick=()=>setFollow(!follow); setFollow(follow);
$('bReset').onclick=()=>{ home(); setFollow(false); fit(); };
let drag=null; const cv=renderer.domElement, ptr=new Map();
cv.onpointerdown=e=>{ cv.setPointerCapture(e.pointerId); ptr.set(e.pointerId,[e.clientX,e.clientY]); drag={x:e.clientX,y:e.clientY,moved:0}; };
cv.onpointermove=e=>{ const p=ptr.get(e.pointerId); if (!p) return; const gap=()=>{ const [a,b]=[...ptr.values()]; return Math.hypot(a[0]-b[0],a[1]-b[1]); };
  if (ptr.size===2) { const g=gap(); ptr.set(e.pointerId,[e.clientX,e.clientY]); zoom=Math.max(.3,Math.min(1.6,zoom*g/gap())); drag.moved=99; return; }
  const dx=e.clientX-p[0], dy=e.clientY-p[1]; drag.moved+=Math.abs(dx)+Math.abs(dy); ptr.set(e.pointerId,[e.clientX,e.clientY]); yaw=Math.max(.05,Math.min(1.45,yaw-dx*.005)); pitch=Math.max(.4,Math.min(1.35,pitch+dy*.004)); };
cv.onpointercancel=e=>ptr.delete(e.pointerId);
cv.onpointerup=e=>{ ptr.delete(e.pointerId); if (!drag||drag.moved>6) return; const r=new THREE.Raycaster(); r.setFromCamera({x:e.clientX/innerWidth*2-1,y:1-e.clientY/innerHeight*2},cam); const h=r.intersectObjects([...rigs.values()].map(q=>q.g),true)[0]; if (h) choose(h.object.userData.agent); };
cv.addEventListener('wheel',e=>{ e.preventDefault(); zoom=Math.max(.3,Math.min(1.6,zoom*Math.exp(e.deltaY*.001))); },{passive:false});

// open mid-shift
const put=(a,type)=>{ work(a,type); const end=a.path.at(-1); if (end) { [a.x,a.z]=end; a.path=[]; arrive(a); } };
const juno=make('Juno','main',0,0), milo=make('Milo','main',1,1), wren=make('Wren','main',2,2);
const ex=make('Explore','sub',0,3,juno), tr=make('Test runner','sub',0,4,juno), rv=make('Reviewer','sub',1,5,milo);
selected=juno; put(juno,'edit'); put(milo,'ask'); put(wren,'edit'); put(ex,'read'); put(tr,'run'); put(rv,'edit');
let first='voxel'; try { first=localStorage.officeSkin||first; } catch {}
if (location.hash==='#house'||location.hash==='#voxel') first=location.hash.slice(1);
setSkin(first==='house'?'house':'voxel'); requestAnimationFrame(frame);
}

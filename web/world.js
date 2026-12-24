// Voxel models: the office, the street, the animals and the pets. Uses the global THREE.
import { ITEMS, FLOORS, cellsOf, key, DOOR_X } from './layout.js';
const { THREE } = window;
export const FUR = { fox:'#f58a35', penguin:'#34495e', bear:'#a8703f', frog:'#69c741', cat:'#aab4c2', dog:'#d9a066', rabbit:'#e9dfd3', panda:'#f7f7f5' };
const BELLY = { fox:'#fff3e0', penguin:'#ffffff', bear:'#f3d9b1', frog:'#e4f7b8', cat:'#ffffff', dog:'#fff1dc', rabbit:'#ffffff', panda:'#ffffff' };
const dark = (c,k) => '#'+new THREE.Color(c).multiplyScalar(k).getHexString();
const mats = {}, geos = {};
const mat = (c,glow) => mats[c+glow] ||= new THREE.MeshLambertMaterial({color:c, emissive:glow||'#000'});
const group = (p,x=0,y=0,z=0) => { const g=new THREE.Group(); g.position.set(x,y,z); p.add(g); return g; };
/** Box whose y is its underside. */
function box(p,w,h,d,c,x=0,y=0,z=0,glow) {
  const o = new THREE.Mesh(geos[[w,h,d]] ||= new THREE.BoxGeometry(w,h,d), mat(c,glow)); o.position.set(x,y+h/2,z); o.castShadow=o.receiveShadow=true; p.add(o); return o;
}
const baked = new THREE.MeshLambertMaterial({vertexColors:true});
/** Bake still scenery into one mesh per kind of glow, so the whole office costs a handful of draw calls. */
const glows = {};
function bake(root) {
  root.updateMatrixWorld(true); const sets={};
  root.traverse(o => { if (o.isMesh && !o.userData.live) (sets[o.material.emissive.getHex()] ||= []).push(o); });
  for (const [e,kids] of Object.entries(sets)) root.add(merge(kids, +e ? glows[e] ||= new THREE.MeshLambertMaterial({vertexColors:true,emissive:+e}) : baked));
}
function merge(kids, material) {
  const pos=[],nor=[],col=[],v=new THREE.Vector3(),n3=new THREE.Matrix3();
  for (const o of kids) {
    const g=o.geometry, P=g.attributes.position, N=g.attributes.normal, c=o.material.color; n3.getNormalMatrix(o.matrixWorld);
    for (const i of g.index.array) { v.fromBufferAttribute(P,i).applyMatrix4(o.matrixWorld); pos.push(v.x,v.y,v.z); v.fromBufferAttribute(N,i).applyMatrix3(n3).normalize(); nor.push(v.x,v.y,v.z); col.push(c.r,c.g,c.b); }
    o.parent.remove(o);
  }
  const g=new THREE.BufferGeometry(); for (const [k,a] of [['position',pos],['normal',nor],['color',col]]) g.setAttribute(k,new THREE.Float32BufferAttribute(a,3));
  const m=new THREE.Mesh(g,material); m.userData.baked=true; m.castShadow=m.receiveShadow=true; return m;
}


const BOOKS=['#e8543f','#f2b134','#3d8bd4','#4cae6c','#8a5cf0','#f28ab2','#f7f1e3'], TEAL='#23b5a8', WOOD='#c98748', WOOD2='#a86a34';
/* Furniture, drawn facing forward around its anchor cell. `n` varies details, `w` collects parts that move. */
const DRAW = {
  desk(g,n) { const c=['#ff6b4a','#2f9be8','#8a5cf0'][n%3], t=group(g,0,0,1);
    box(t,2.1,.14,.95,WOOD,0,.55); box(t,.2,.55,.8,WOOD2,-.9); box(t,.2,.55,.8,WOOD2,.9); box(t,1.6,.36,.1,c,0,.19,.38);
    box(t,.62,.04,.4,'#cfd6dd',0,.69,-.12); box(t,.62,.4,.04,'#cfd6dd',0,.69,.1).rotation.x=.25; box(t,.52,.3,.01,'#9fe3ff',0,.75,.07,'#4aa8d8');
    box(t,.12,.13,.12,'#fff',.6,.69,-.1); box(t,.32,.08,.25,'#ffcf4a',-.68,.69); box(t,.28,.06,.22,'#f2f2f2',-.68,.77); box(g,.55,.34,.5,c,0,0,-.05); box(g,.55,.45,.12,c,0,.34,-.3); },
  rack(g,n,w) { box(g,.9,1.5,.8,'#2f3a4c',0,0,-.05); for (let r=0;r<4;r++) { box(g,.7,.18,.03,'#46546b',0,.25+r*.33,.36); const k=(n+r)%3; w.leds.push(box(g,.09,.07,.03,['#5cf08a','#ffd23e','#5cd0ff'][k],-.24,.3+r*.33,.39,['#2a9a4c','#a07a10','#2080a8'][k])); } },
  shelf(g,n) { const t=group(g,.5,0,-.1); box(t,1.9,1.5,.4,WOOD2,0,0,-.12); for (let r=0;r<3;r++) { box(t,1.7,.4,.05,'#5d3820',0,.1+r*.47,.08); let x=-.78,k=r*3+n; while (x<.72) { const b=.12+(k*7%4)*.03; box(t,b,.26+(k*5%4)*.04,.2,BOOKS[k%7],x+b/2,.1+r*.47,.15); x+=b+.015; k++; } } },
  globe(g,n,w) { box(g,2.9,.5,.7,WOOD); const b=group(g,0,1.05); for (const [x,y,z] of [[.62,.62,.42],[.42,.62,.62],[.62,.42,.62]]) box(b,x,y,z,'#3aa0ea',0,-y/2,0,'#0b2f4a'); for (const [x,y,z,a,c,d] of [[.2,.05,.2,.28,.22,.28],[-.22,-.2,.1,.24,.26,.3],[.08,.1,-.24,.3,.2,.2]]) box(b,a,c,d,'#6fd36a',x,y,z,'#143a12'); box(g,.2,.25,.2,'#5d3820',0,.5); w.globes.push(b);
    for (const x of [-1,1]) { box(g,.8,.6,.1,'#2f3a4c',x,.55,-.1); box(g,.68,.48,.02,'#8fe0ff',x,.61,-.03,'#2f7fa8'); } },
  whiteboard(g) { for (const x of [-1.2,1.2]) box(g,.1,.5,.3,'#8d99a3',x,0,-.3); box(g,2.95,1.1,.08,'#8d99a3',0,.45,-.35); box(g,2.75,.95,.05,'#fff',0,.52,-.3,'#222'); for (const [c,x,s,y] of [['#ff6b4a',-.9,.6,1.1],['#2f9be8',0,.6,1.1],['#8a5cf0',.9,.5,1.1],['#30b47a',-.4,.35,.65]]) box(g,s,.22,.03,c,x,y,-.26); },
  sofa(g) { box(g,3.3,.42,.9,TEAL); box(g,3.3,.95,.25,TEAL,0,0,-.4); for (const x of [-1.6,1.6]) box(g,.22,.65,.92,TEAL,x); for (const x of [-1,0,1]) box(g,.94,.12,.72,'#3fd0c2',x,.38,.06); },
  beanbag(g,n) { const c=['#ffb52e','#ff7f9d','#7cc6ff'][n%3]; box(g,.8,.3,.8,c); box(g,.7,.5,.25,c,0,.1,-.3); },
  counter(g) { box(g,4,.85,.85,'#fff',1.5); box(g,4.1,.08,.95,'#ff8fa6',1.5,.85); box(g,.45,.55,.45,'#e8543f',.4,.93); box(g,.14,.14,.14,'#fff',1.2,.93,.2); box(g,.6,.35,.5,'#dfe5ea',2.6,.93); },
  arcade(g) { box(g,.8,.75,.7,'#5b3fc4'); box(g,.8,.75,.4,'#5b3fc4',0,.75,-.15); box(g,.6,.45,.03,'#ffe36e',0,.88,.06,'#a87b10'); box(g,.8,.2,.55,'#ff5a8a',0,1.5,-.08); box(g,.5,.08,.18,'#2b2f38',0,.75,.22); box(g,.08,.12,.08,'#ff5a3c',-.14,.8,.22); },
  coffee(g) { box(g,2.4,.12,.8,WOOD,0,.35); for (const x of [-.9,.9]) box(g,.12,.36,.6,'#8a5a3a',x); box(g,.13,.14,.13,'#fff',.4,.47); box(g,.36,.12,.36,'#ffcf4a',-.4,.47); },
  table(g) { box(g,1.7,.5,.9,WOOD,.5); box(g,.4,.09,.3,'#e8543f',.2,.5); box(g,.4,.09,.3,'#3d8bd4',.2,.59); },
  plant(g) { box(g,.45,.35,.45,'#e2603c'); box(g,.55,.5,.55,'#4caf3e',0,.35); box(g,.3,.3,.3,'#7ed957',0,.85); },
  lamp(g) { box(g,.4,.08,.4,'#2f3a4c'); box(g,.08,1.2,.08,'#2f3a4c',0,.08); box(g,.5,.4,.5,'#ffe9a8',0,1.2,0,'#a8803a'); },
  petbed(g) { box(g,.86,.12,.86,'#e8549a',0,.02); for (const [x,z,a,b] of [[0,-.38,.9,.14],[-.38,0,.14,.9],[.38,0,.14,.9]]) box(g,a,.24,b,'#c93f80',x,.02,z); box(g,.6,.05,.6,'#ffd3e6',0,.12); },
  rug(g) { box(g,3.9,.03,2.9,'#fff0a8',.5,.02); box(g,3.4,.01,2.4,'#ffe27a',.5,.05); },
};
export function drawItem(parent, it, n, w={leds:[],globes:[]}) { const g=group(parent,it.x,0,it.z); g.rotation.y=it.rot*Math.PI/2; DRAW[it.type](g,n,w); return g; }

/** Build the whole office for a plan. Call dispose() before building the next one. */
export function buildWorld(scene, plan) {
  const l=plan.layout, W=plan.w, D=plan.d, w=group(scene), parts={leds:[],globes:[]};
  const tree=(x,z,s)=>{ const g=group(w,x,0,z); g.scale.setScalar(s); box(g,.35,.5,.35,'#7a4b2a'); box(g,1.05,.75,1.05,'#3f9b3a',0,.5); box(g,.85,.65,.85,'#58b545',0,1.25); };
  for (let z=-50;z<70;z++) box(w,200,.4,1,z%2?'#a4de5c':'#98d450',9.5,-.52,z);
  for (let x=0;x<W;x++) for (let z=0;z<D;z++) box(w,1,.12,1,FLOORS[x<l.w?l.floor[z][x]:'g'][1+(x+z)%2],x,-.1,z);
  // outside walls: tall at the back; the front stays open so nobody is hidden
  const we='#3c4146'; box(w,W+.6,1.7,.2,'#fff',W/2-.4,0,-.65,we); box(w,.2,1.7,D+.4,'#eef3f5',-.65,0,D/2-.5,we);
  // inside walls join up with the walls next to them
  const wall=new Set(l.walls), joins=(x,z)=>wall.has(key(x,z))||x<0||z<0;
  for (const k of l.walls) { const [x,z]=k.split(',').map(Number); box(w,.2,.6,.2,'#fff',x,0,z); for (const [a,b] of [[-1,0],[1,0],[0,-1],[0,1]]) if (joins(x+a,z+b)) box(w,a?.4:.2,.6,b?.4:.2,'#fff',x+a*.3,0,z+b*.3); }
  for (const [a,b] of [[-.5,DOOR_X-1.6],[DOOR_X+1.6,l.w-.5]]) box(w,b-a,.5,.5,'#4fae3d',(a+b)/2,0,D+.1);
  for (const a of l.areas) { const x=a.x+(a.w-1)/2, z=a.z+(a.d-1)/2; for (const s of [-1,1]) { box(w,a.w,.03,.1,a.color,x,.02,z+s*(a.d/2-.05)); box(w,.1,.03,a.d,a.color,x+s*(a.w/2-.05),.02,z); } }
  plan.items.forEach((it,n) => drawItem(w,it,n,parts)); for (const p of [...parts.leds,...parts.globes]) p.traverse(o => o.userData.live=true);
  // street and trees
  const st=D+3; box(w,200,.06,3,'#55606e',9.5,-.11,st); for (let x=-61;x<80;x+=2) box(w,.9,.02,.1,'#fff',x,-.05,st); for (let i=0;i<5;i++) box(w,.28,.02,2.8,'#fff',DOOR_X-.9+i*.45,-.05,st);
  [[-3,1],[-2,5],[-4,9],[-2,12],[-9,4],[-9,12],[W+2,2],[W+3,7],[W+1.5,11],[W+8,D],[W+7,4],[4,-3],[12,-3],[W-2,-4],[0,D+6],[10,D+6],[15,D+7],[20,D+6],[-5,D+7],[W+6,D+6]].forEach(([x,z],i)=>tree(x,z,.9+i%3*.15));
  bake(w);
  return {...parts, root:w, dispose() { w.traverse(o => { if (o.userData.baked) o.geometry.dispose(); }); scene.remove(w); }};
}
export function buildCars(scene) {
  return ['#ff5a3c','#2f9be8','#ffcf3e'].map((c,i)=>{ const g=new THREE.Group(), d=i===1?-1:1; box(g,1.9,.45,.85,c,0,.12); box(g,1.05,.42,.75,'#fff',-.1*d,.57); box(g,1.08,.25,.6,'#7fd0ee',-.1*d,.66); for (const x of [-.6,.6]) box(g,.36,.36,.95,'#2b2f38',x,-.05); box(g,.06,.14,.6,'#fff6b0',.95*d,.3); bake(g); scene.add(g); return g; });
}
export function stepWorld(world, cars, models, t) {
  cars.forEach((c,i) => models[i].position.set(c.x,0,c.z));
  world.leds.forEach((l,i) => l.visible=Math.sin(t*5+i*2.3)>-.6); for (const g of world.globes) g.rotation.y=t*.4;
}

// ---- animals ----
const HAT = {
  cap(h,c) { box(h,.5,.12,.44,c,0,.52); box(h,.5,.05,.2,c,0,.52,.3); },
  beanie(h,c) { box(h,.74,.14,.62,dark(c,.8),0,.42); box(h,.62,.18,.5,c,0,.54); box(h,.16,.14,.16,'#fff',0,.72); },
  party(h,c) { box(h,.4,.14,.4,c,0,.52); box(h,.28,.14,.28,'#ffd23e',0,.66); box(h,.16,.14,.16,c,0,.8); box(h,.1,.1,.1,'#fff',0,.94); },
  crown(h) { box(h,.5,.12,.5,'#ffc933',0,.52); for (const x of [-.2,0,.2]) for (const z of [-.2,.2]) box(h,.1,.14,.1,'#ffc933',x,.64,z); box(h,.1,.08,.03,'#e8543f',0,.54,.26); },
  tophat(h,c) { box(h,.72,.06,.66,'#2b2f38',0,.52); box(h,.44,.38,.42,'#2b2f38',0,.58); box(h,.46,.09,.44,c,0,.6); },
  wizard(h) { box(h,.8,.05,.74,'#5b3fc4',0,.52); box(h,.46,.2,.44,'#5b3fc4',0,.57); box(h,.3,.2,.28,'#5b3fc4',.03,.77); box(h,.14,.18,.14,'#5b3fc4',.08,.97); box(h,.1,.1,.03,'#ffd23e',0,.62,.23); },
  headphones(h,c) { box(h,.8,.07,.12,'#2b2f38',0,.53); for (const x of [-.39,.39]) { box(h,.07,.3,.1,'#2b2f38',x,.28); box(h,.1,.24,.24,c,x,.14); } },
};
const EXTRA = {
  glasses(h) { for (const x of [-.19,.19]) { box(h,.24,.04,.03,'#2b2f38',x,.4,.31); box(h,.24,.04,.03,'#2b2f38',x,.2,.31); for (const s of [-.11,.11]) box(h,.04,.2,.03,'#2b2f38',x+s,.22,.31); } box(h,.14,.04,.03,'#2b2f38',0,.32,.31); },
  scarf(h,b) { box(b,.74,.14,.62,'#e8543f',0,.6); box(b,.16,.32,.08,'#e8543f',.16,.32,.3); },
  bowtie(h,b) { box(b,.12,.1,.06,'#2b2f38',0,.52,.3); for (const x of [-.13,.13]) box(b,.14,.16,.05,'#e8543f',x,.49,.3); },
  backpack(h,b,c) { box(b,.46,.42,.22,dark(c,.7),0,.22,-.36); box(b,.3,.18,.08,dark(c,.55),0,.26,-.5); },
};
/** A blocky animal facing +z. `look` says what it wears. Returns the parts that move. */
export function buildAnimal(scene, {look:L, kind, id, face=0}) {
  const g=group(scene), body=group(g), k=L.animal, fur=L.fur||FUR[k], belly=BELLY[k], ink='#1f2430', limb=k==='panda'?'#33363d':fur, feet=k==='penguin'?'#ff9d2e':k==='panda'?'#33363d':dark(fur,.62);
  const legs=[-.15,.15].map(x=>{ const h=group(body,x,.2); box(h,.17,.2,.24,feet,0,-.2,.03); return h; });
  box(body,.62,.46,.5,fur,0,.2); box(body,.42,.32,.03,belly,0,.24,.26); box(body,.66,.14,.54,L.shirt,0,.54);
  const arms=[-.37,.37].map(x=>{ const h=group(body,x,.58); box(h,.13,.34,.2,limb,0,-.34); return h; });
  const head=group(body,0,.67); box(head,.7,.52,.58,fur);
  if (k==='panda') for (const x of [-.19,.19]) box(head,.2,.22,.02,'#33363d',x,.19,.285);
  for (const x of [-.19,.19]) { box(head,.1,.13,.03,k==='panda'?'#fff':ink,x,.24,.295); box(head,.04,.05,.035,k==='panda'?ink:'#fff',x+.02,.29,.3); }
  if (k==='fox'||k==='cat') for (const x of [-.23,.23]) { box(head,.18,.2,.12,fur,x,.52); box(head,.09,.11,.03,belly,x,.53,.06); }
  if (k==='bear'||k==='panda') for (const x of [-.29,.29]) box(head,.2,.16,.14,limb,x,.47);
  if (k==='dog') for (const x of [-.38,.38]) box(head,.1,.34,.24,dark(fur,.7),x,.16);
  if (k==='rabbit') for (const x of [-.2,.2]) { box(head,.15,.46,.1,fur,x,.52,-.12); box(head,.07,.34,.03,'#ffb8c8',x,.56,-.06); }
  if (k==='frog') { for (const x of [-.2,.2]) { box(head,.2,.17,.2,fur,x,.5,.12); box(head,.12,.12,.03,ink,x,.53,.23); } box(head,.4,.05,.03,dark(fur,.5),0,.12,.29); }
  else if (k==='penguin') { box(head,.54,.34,.03,belly,0,.03,.285); for (const x of [-.15,.15]) box(head,.09,.12,.03,ink,x,.23,.31); box(head,.2,.1,.18,'#ff9d2e',0,.1,.36); }
  else { box(head,.28,.17,.12,belly,0,.05,.32); box(head,.12,.07,.04,k==='rabbit'?'#ff8fa6':ink,0,.16,.38); }
  if (k==='fox') { box(body,.2,.2,.45,fur,0,.25,-.42); box(body,.16,.16,.14,belly,0,.27,-.68); }
  if (k==='cat'||k==='dog') box(body,.12,k==='cat'?.42:.26,.12,fur,0,.3,-.32); if (k==='rabbit') box(body,.2,.2,.14,'#fff',0,.24,-.3);
  HAT[L.hat]?.(head,L.shirt); EXTRA[L.extra]?.(head,body,L.shirt);
  const book=group(body,0,.42,.48); for (const s of [-1,1]) { box(book,.2,.03,.28,'#fffdf5',s*.1).rotation.z=s*.25; box(book,.22,.02,.3,'#e8543f',s*.11,-.03).rotation.z=s*.25; } book.rotation.x=.7;
  const slip=box(body,.26,.32,.03,'#fff7c9',0,.4,.5), lap=group(body,0,.34,.5); box(lap,.5,.04,.32,'#cfd6dd'); box(lap,.5,.32,.04,'#cfd6dd',0,.02,.18);
  g.scale.setScalar(kind==='sub'?.78:1); g.rotation.y=face; g.traverse(o => o.userData.id=id);
  return {g,body,head,arms,legs,book,slip,lap};
}

// ---- pets ----
export function buildPet(scene, p, n) {
  const g=group(scene), b=group(g), ink='#1f2430', eyes=(h,y,z,s=.1)=>{ for (const x of [-s,s]) box(h,.05,.07,.02,ink,x,y,z); }; let c,head;
  const legs=(col,z=.16)=>{ for (const x of [-.11,.11]) for (const y of [-z,z]) box(b,.08,.14,.08,col,x,0,y); };
  if (p.kind==='puppy') { c='#c98748'; legs(c); box(b,.32,.24,.5,c,0,.12); head=group(b,0,.3,.28); box(head,.32,.28,.26,c); box(head,.16,.12,.1,'#fff1dc',0,.02,.16); box(head,.07,.05,.02,ink,0,.1,.22); for (const x of [-.18,.18]) box(head,.06,.2,.14,'#8a5a3a',x,.08); eyes(head,.16,.135,.09); box(b,.07,.2,.07,c,0,.3,-.25); }
  if (p.kind==='kitten') { c='#5b6b80'; legs(c); box(b,.26,.2,.46,c,0,.13); head=group(b,0,.28,.26); box(head,.3,.25,.24,c); for (const x of [-.1,.1]) box(head,.09,.1,.06,c,x,.25); box(head,.12,.07,.03,'#fff',0,.04,.12); eyes(head,.13,.125,.08); box(b,.06,.32,.06,c,0,.26,-.24); }
  if (p.kind==='duck') { c='#ffd84a'; for (const x of [-.08,.08]) box(b,.06,.1,.1,'#ff9d2e',x); box(b,.28,.22,.36,c,0,.1); for (const x of [-.16,.16]) box(b,.04,.14,.22,'#f2c22e',x,.14); head=group(b,0,.3,.12); box(head,.22,.22,.22,c); box(head,.14,.06,.12,'#ff9d2e',0,.06,.16); eyes(head,.13,.115,.07); }
  if (p.kind==='tortoise') { c='#8fbf5a'; legs(c,.15); box(b,.42,.12,.46,'#8a5a3a',0,.1); box(b,.32,.12,.36,'#a8703f',0,.22); box(b,.18,.06,.2,'#c98748',0,.34); head=group(b,0,.12,.3); box(head,.16,.16,.16,c); eyes(head,.08,.085,.05); }
  g.scale.setScalar(1.15); g.traverse(o => o.userData.pet=n); return {g,b,head,kind:p.kind};
}
export function animatePet(r, p, t, dt) {
  const {g,b,head}=r, m=Math.min(1,dt*10); g.position.set(p.x,0,p.z); const d=p.face-g.rotation.y; g.rotation.y+=Math.atan2(Math.sin(d),Math.cos(d))*m;
  const hop=p.kind==='tortoise'?.02:.14; let y=0,sq=1,hz=0; if (p.pose==='walk') y=Math.sin(Math.PI*p.step)*hop; if (p.pose==='joy') { y=Math.abs(Math.sin(t*9))*.3; hz=Math.sin(t*14)*.2; } if (p.pose==='sleep') { sq=.72+Math.sin(t*1.6)*.03; y=.1; } if (p.pose==='idle') hz=Math.sin(t*1.2+p.seed)*.12;
  b.position.y+=(y-b.position.y)*(p.pose==='walk'?1:m); b.scale.y+=(sq-b.scale.y)*m; head.rotation.z+=(hz-head.rotation.z)*m;
}

export function animate(r, a, t, dt) {
  const {g,body,head,arms,legs}=r, p=a.pose, q=a.seed;
  g.position.set(a.x,0,a.z); let d=a.face-g.rotation.y; g.rotation.y+=Math.atan2(Math.sin(d),Math.cos(d))*Math.min(1,dt*12);
  let y=0,sq=1,al=0,ar=0,leg=0,hx=0,hz=0; const m=Math.min(1,dt*14);
  if (p==='walk') { const h=Math.sin(Math.PI*a.step); y=h*.42; sq=.86+h*.2; al=ar=-h*.9; }
  if (p==='type'||p==='sit'||p==='ask') { y=.33; leg=-.9; }
  if (p==='type'||p==='lap') { al=-1.15+Math.sin(t*17+q)*.12; ar=-1.15+Math.cos(t*19+q)*.12; hx=.14+Math.sin(t*2)*.03; }
  if (p==='sit') { al=ar=-.5; hz=Math.sin(t*1.3+q)*.1; }
  if (p==='idle') { hz=Math.sin(t*1.1+q)*.08; sq=1+Math.sin(t*2.2+q)*.015; }
  if (p==='ask'||p==='wave') { ar=-2.9+Math.sin(t*7)*.2; hz=Math.sin(t*3)*.08; y+=Math.abs(Math.sin(t*4))*.08; }
  if (p==='read') { al=ar=-1.05; hx=.28; hz=Math.sin(t*.8+q)*.05; }
  if (p==='run') { al=-1.5+Math.sin(t*13+q)*.18; ar=-1.5+Math.cos(t*11+q)*.18; }
  if (p==='oops') { al=ar=-2.5; hz=Math.sin(t*16)*.16; hx=.2; if (a.spot?.[3]) { y=.33; leg=-.9; } }
  if (p==='give') al=ar=-1.25;
  r.book.visible=p==='read'; r.slip.visible=p==='give'||(p==='walk'&&a.carry); r.lap.visible=p==='lap';
  const to=(o,v)=>o.rotation.x+=(v-o.rotation.x)*m;
  body.position.y+=(y-body.position.y)*(p==='walk'?1:m); body.scale.y+=(sq-body.scale.y)*m; to(arms[0],al); to(arms[1],ar); for (const l of legs) to(l,leg); to(head,hx); head.rotation.z+=(hz-head.rotation.z)*m;
}

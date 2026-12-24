// World and character building. One floor plan, two skins: 'voxel' and 'house'.
const W = 20, D = 21;               // grid cells: office is z 0-13, front yard z 14-20
const DESKS = [[2,4],[6,4],[10,4],[2,9],[6,9],[10,9]];          // chair cell; desk sits at z+1
const SPOTS = {
  library: [[14,1,0],[16,1,0],[18,1,0]],                         // x, z, facing
  servers: [[8,1,Math.PI],[10,1,Math.PI]],
  board:   [[3,1,Math.PI],[5,1,Math.PI]],
  lounge:  [[14,8,0],[15,8,0],[16,8,0]],
};
const DOOR = [5,20];
const blocked = new Set();
const block = (x,z) => blocked.add(x+','+z);
for (const [x,z] of DESKS) for (const i of [-1,0,1]) block(x+i,z+1);
for (let x=13;x<20;x++) { block(x,0); block(x,6); }
for (let z=0;z<14;z++) if (z!==3 && z!==10) block(12,z);
for (let x=8;x<12;x++) block(x,0);
for (let x=0;x<20;x++) if (x<4||x>6) block(x,14);
for (let z=8;z<12;z++) block(19,z);
for (const p of [[15,3],[16,3],[14,10],[15,10],[16,10],[0,0],[0,12],[18,13]]) block(...p);

function findPath(from, to) {
  const key = (x,z) => x+','+z, s=[Math.round(from[0]),Math.round(from[1])], prev={[key(...s)]:null}, q=[s];
  while (q.length) {
    const [x,z] = q.shift();
    if (x===to[0] && z===to[1]) { const out=[]; let c=[x,z]; while (c) { out.unshift(c); c=prev[key(...c)]; } return out.slice(1); }
    for (const [i,j] of [[0,1],[1,0],[0,-1],[-1,0]]) {
      const n=[x+i,z+j], k=key(...n);
      if (n[0]<0||n[1]<0||n[0]>=W||n[1]>=D||k in prev||blocked.has(k)) continue;
      prev[k]=[x,z]; q.push(n);
    }
  }
  return [];
}

function makeKit(skin) {
  const house = skin==='house', mats={}, geos={};
  const mat = (c,o={}) => mats[c+JSON.stringify(o)] ||= house
    ? new THREE.MeshStandardMaterial({color:c,roughness:.72,...o}) : new THREE.MeshLambertMaterial({color:c,...o});
  const add = (p,g,m,x,y,z) => { const o=new THREE.Mesh(g,m); o.position.set(x,y,z); o.castShadow=o.receiveShadow=true; p.add(o); return o; };
  const cube = (w,h,d) => geos[[w,h,d]] ||= new THREE.BoxGeometry(w,h,d);
  const round = (w,h,d) => geos['r'+[w,h,d]] ||= (() => {
    const b=Math.min(.07,w*.3,h*.3,d*.3), a=w/2-b, c=h/2-b, r=b*.8, s=new THREE.Shape();
    s.moveTo(-a+r,-c); s.lineTo(a-r,-c); s.quadraticCurveTo(a,-c,a,-c+r); s.lineTo(a,c-r); s.quadraticCurveTo(a,c,a-r,c);
    s.lineTo(-a+r,c); s.quadraticCurveTo(-a,c,-a,c-r); s.lineTo(-a,-c+r); s.quadraticCurveTo(-a,-c,-a+r,-c);
    const g=new THREE.ExtrudeGeometry(s,{depth:d-2*b,bevelEnabled:true,bevelSize:b,bevelThickness:b,bevelSegments:3,curveSegments:3});
    g.translate(0,0,-(d-2*b)/2); return g;
  })();
  // box with y at its base; rounded in the dollhouse
  const box = (p,w,h,d,c,x=0,y=0,z=0,o) => add(p,house?round(w,h,d):cube(w,h,d),mat(c,o),x,y+h/2,z);
  const flat = (p,w,h,d,c,x=0,y=0,z=0,o) => add(p,cube(w,h,d),mat(c,o),x,y+h/2,z);
  const cyl = (p,r1,r2,h,c,x=0,y=0,z=0) => add(p,geos['c'+[r1,r2,h]] ||= new THREE.CylinderGeometry(r1,r2,h,18),mat(c),x,y+h/2,z);
  const ball = (p,r,c,x=0,y=0,z=0) => add(p,geos['s'+r] ||= new THREE.SphereGeometry(r,22,16),mat(c),x,y,z);
  const group = (p,x=0,y=0,z=0) => { const g=new THREE.Group(); g.position.set(x,y,z); p.add(g); return g; };
  return {house,mat,add,box,flat,cyl,ball,group};
}

function woodTexture() {
  const c=document.createElement('canvas'); c.width=c.height=512; const g=c.getContext('2d');
  const tones=['#c88f58','#d19a63','#c2874f','#d6a26c'];
  for (let r=0;r<8;r++) for (let i=-1;i<3;i++) {
    const x=i*220+(r%2)*110; g.fillStyle=tones[(r*3+i+8)%4]; g.fillRect(x,r*64,218,62);
    g.strokeStyle='rgba(110,60,25,.16)'; for (let k=0;k<4;k++) { g.beginPath(); g.moveTo(x,r*64+10+k*14); g.bezierCurveTo(x+70,r*64+4+k*14,x+140,r*64+18+k*14,x+218,r*64+10+k*14); g.stroke(); }
  }
  const t=new THREE.CanvasTexture(c); t.wrapS=t.wrapT=THREE.RepeatWrapping; t.repeat.set(3,3.4); t.anisotropy=8; return t;
}

function buildWorld(scene, K) {
  const {house,box,flat,cyl,ball,group,mat,add}=K, w=group(scene), cars=[], glow=[], spin=[];
  const floor=(x0,z0,x1,z1,c,y=-.1)=>flat(w,x1-x0,.12,z1-z0,c,(x0+x1)/2-.5,y,(z0+z1)/2-.5);
  const tree=(x,z,s=1)=>{ const g=group(w,x,0,z); g.scale.setScalar(s);
    if (house) { cyl(g,.1,.14,1,'#8a5a3a'); ball(g,.75,'#5fa75a',0,1.6,0); ball(g,.5,'#74b968',.45,1.25,.25); ball(g,.45,'#4f964f',-.4,1.3,.2); }
    else { box(g,.35,.5,.35,'#7a4b2a'); box(g,1.05,.75,1.05,'#3f9b3a',0,.5); box(g,.85,.65,.85,'#58b545',0,1.25); } };
  const plant=(x,z)=>{ const g=group(w,x,0,z);
    if (house) { cyl(g,.24,.17,.4,'#f3ece2'); for (let i=0;i<7;i++) { const l=ball(g,.2,i%2?'#3d8f57':'#57ab69',Math.cos(i*.9)*.2,.62+i*.07,Math.sin(i*.9)*.2); l.scale.set(.7,1.5,.7); } }
    else { box(g,.45,.35,.45,'#e2603c'); box(g,.55,.5,.55,'#4caf3e',0,.35); box(g,.3,.3,.3,'#7ed957',0,.85); } };
  // ground
  if (house) { flat(w,160,.2,160,'#a5cf7d',9.5,-.42,9); flat(w,20.6,.3,14.6,'#efe6da',9.5,-.36,6.5); }
  else { for (let z=-50;z<60;z++) flat(w,160,.4,1,z%2?'#a4de5c':'#98d450',9.5,-.52,z); }
  // rooms
  if (house) {
    const wood=new THREE.MeshStandardMaterial({map:woodTexture(),roughness:.6}); add(w,new THREE.BoxGeometry(12.5,.12,14),wood,5.75,-.04,6.5);
    floor(12.5,0,20,6.5,'#7f9fb5'); floor(12.5,6.5,20,14,'#f0dfc8');
    for (let x=13;x<20;x++) for (let z=7;z<14;z++) if ((x+z)%2) flat(w,1,.01,1,'#dcc0a0',x,.021,z);
  } else {
    for (let x=0;x<20;x++) for (let z=0;z<14;z++) { const o=(x+z)%2, c=x<12?(o?'#f4e3bd':'#ead5a6'):z<6?(o?'#b9a2ee':'#ab92e6'):(o?'#ffc2cf':'#ffb2c3'); flat(w,1,.12,1,c,x,-.1,z); }
  }
  // walls: tall at the back, low where they would hide people
  const H=house?3:1.7, wc=house?['#f6d9c4','#8fb8c6','#f3c45f']:['#ffffff','#ffffff','#ffffff'];
  const we={emissive:house?'#3a2c26':'#3c4146'}; flat(w,12.7,H,.2,wc[0],5.7,0,-.65,we); flat(w,7.8,H,.2,wc[1],15.9,0,-.65,we); flat(w,.2,H,14.4,house?'#efc9b0':'#eef3f5',-.65,0,6.5,we);
  const low=house?1.05:.6, lc=house?'#fffaf3':'#ffffff';
  for (const [a,b] of [[-.5,2.4],[3.6,9.4],[10.6,13.5]]) flat(w,.2,low,b-a,lc,12,0,(a+b)/2);
  flat(w,7.4,low,.2,lc,15.8,0,6);
  for (const [a,b] of [[-.5,3.4],[6.6,19.5]]) house ? box(w,b-a,.6,.55,'#5b9e58',(a+b)/2,0,14.1) : flat(w,b-a,.5,.5,'#4fae3d',(a+b)/2,0,14.1);
  if (house) {
    flat(w,19.8,.16,.24,'#fff',9.5,0,-.62); flat(w,.24,.16,14,'#fff',-.62,0,6.5);
    for (const z of [3,7,11]) { flat(w,.06,1.6,1.9,'#fff',-.53,1,z); glow.push(flat(w,.06,1.4,1.7,'#bfe9f7',-.5,1.1,z,{emissive:'#000000'})); flat(w,.08,1.4,.07,'#fff',-.48,1.1,z); }
  }
  // desks
  DESKS.forEach(([x,z],i)=>{ const g=group(w,x,0,z+1), c=['#ff6b4a','#2f9be8','#8a5cf0'][i%3];
    if (house) { box(g,2.1,.09,.95,'#f7f1e8',0,.68); for (const s of [-.92,.92]) for (const t of [-.36,.36]) cyl(g,.04,.03,.68,'#b57b48',s,0,t); box(g,1.7,.34,.05,c,0,.33,.4); }
    else { box(g,2.1,.14,.95,'#c98748',0,.55); box(g,.2,.55,.8,'#a86a34',-.9); box(g,.2,.55,.8,'#a86a34',.9); box(g,1.6,.36,.1,c,0,.19,.38); }
    const y=house?.77:.69; box(g,.62,.04,.4,'#cfd6dd',0,y,-.12); const s=box(g,.62,.4,.04,'#cfd6dd',0,y,.1); s.rotation.x=.25;
    glow.push(flat(g,.52,.3,.01,'#9fe3ff',0,y+.06,.07,{emissive:'#4aa8d8'})); cyl(g,.06,.05,.13,'#fff',.6,y,-.1); box(g,.32,.08,.25,'#ffcf4a',-.68,y,0); box(g,.28,.06,.22,'#f2f2f2',-.68,y+.08,0);
    if (house) { cyl(w,.26,.26,.08,c,x,.4,z-.05); cyl(w,.04,.04,.4,'#777',x,0,z-.05); box(w,.5,.5,.08,c,x,.55,z-.36); cyl(w,.26,.28,.05,'#555',x,0,z-.05); }
    else { box(w,.55,.34,.5,c,x,0,z-.05); box(w,.55,.45,.12,c,x,.34,z-.3); } });
  // whiteboard
  flat(w,3.4,house?1.5:1.1,.08,'#8d99a3',3.8,house?1:.45,-.5); flat(w,3.2,house?1.35:.95,.05,'#fff',3.8,house?1.07:.52,-.45);
  [['#ff6b4a',2.7,.7],['#2f9be8',3.8,.7],['#8a5cf0',4.8,.5],['#30b47a',3.3,.35]].forEach(([c,x,s],i)=>flat(w,s,.22,.03,c,x,(house?1.3:.65)+(i===3?0:.45),-.41));
  // server racks
  for (let i=0;i<4;i++) { const x=8+i; box(w,.9,house?1.9:1.5,.8,'#2f3a4c',x,0,-.05); for (let r=0;r<4;r++) { flat(w,.7,.18,.03,'#46546b',x,.25+r*.33,.36); const l=flat(w,.09,.07,.03,['#5cf08a','#ffd23e','#5cd0ff'][(i+r)%3],x-.24,.3+r*.33,.39,{emissive:['#2a9a4c','#a07a10','#2080a8'][(i+r)%3]}); spin.push(l); } }
  // library
  const bc=['#e8543f','#f2b134','#3d8bd4','#4cae6c','#8a5cf0','#f28ab2','#f7f1e3'];
  for (let s=0;s<3;s++) { const g=group(w,14+s*2,0,-.1), h=house?2.3:1.5, rows=house?4:3; box(g,1.9,h,.4,house?'#a56c40':'#a86a34',0,0,-.12); for (let r=0;r<rows;r++) { flat(g,1.7,.4,.05,'#5d3820',0,.15+r*.52,.08); let x=-.78,k=r*3+s; while (x<.72) { const t=.12+(k*7%4)*.03; flat(g,t,.26+(k*5%4)*.04,.2,bc[k%7],x+t/2,.15+r*.52,.15); x+=t+.015; k++; } } }
  if (house) { const r=cyl(w,1.9,1.9,.03,'#e9d9b8',15.5,.02,3); r.scale.z=.75; cyl(w,.75,.75,.07,'#b57b48',15.5,.58,3); cyl(w,.08,.2,.58,'#8a5a3a',15.5,0,3); } else { floor(14,2,18,5,'#fff0a8',-.08); box(w,1.7,.5,.9,'#c98748',15.5,0,3); }
  box(w,.4,.09,.3,'#e8543f',15.2,house?.65:.5,3); box(w,.4,.09,.3,'#3d8bd4',15.2,house?.74:.59,3); 
  // lounge
  const sc=house?'#2f8f8a':'#23b5a8'; box(w,3.3,.42,.9,sc,15,0,8); box(w,3.3,.95,.3,sc,15,0,7.5); box(w,.3,.65,.95,sc,13.4,0,8); box(w,.3,.65,.95,sc,16.6,0,8);
  for (const x of [14,15,16]) box(w,.94,.12,.75,house?'#48aaa3':'#3fd0c2',x,.38,8.05);
  if (house) { const r=cyl(w,1.9,1.9,.03,'#e8795f',15,.025,10); r.scale.z=.7; } else floor(13.5,9.2,17.5,12,'#fff0a8',-.08);
  box(w,2.4,.12,.8,'#c98748',15,.35,10); for (const x of [14.1,15.9]) box(w,.12,.36,.6,'#8a5a3a',x,0,10); cyl(w,.07,.06,.14,'#fff',15.4,.47,10); cyl(w,.2,.14,.12,'#ffcf4a',14.6,.47,10);
  box(w,.85,.85,4,house?'#f7f1e8':'#fff',19,0,9.5); box(w,.95,.08,4.1,house?'#5a6470':'#ff8fa6',19,.85,9.5); box(w,.45,.55,.45,'#e8543f',19,.93,8.4); cyl(w,.08,.07,.14,'#fff',18.8,.93,9.2); box(w,.5,.35,.6,'#dfe5ea',19,.93,10.6);
  plant(0,0); plant(0,12); plant(18,13);
  // outside
  if (house) {
    for (let z=14;z<22;z++) box(w,2.2,.08,.86,'#e4dacb',5,-.22,z+.1);
    [[-3,2],[-3.5,9],[23,4],[22.5,12],[0,18],[12,18.5],[18,17]].forEach(([x,z],i)=>tree(x,z,.9+i%3*.2));
    for (let i=0;i<14;i++) ball(w,.13,['#ff8fb0','#ffd45e','#fff'][i%3],8+i*.8,.62+(i%2)*.04,14.15);
    cyl(w,.05,.05,.9,'#8a5a3a',7.4,-.2,17); box(w,.4,.32,.55,'#e8543f',7.4,.65,17);
  } else {
    flat(w,160,.06,3,'#55606e',9.5,-.11,17); for (let x=-41;x<60;x+=2) flat(w,.9,.02,.1,'#fff',x,-.05,17);
    for (let i=0;i<5;i++) flat(w,.28,.02,2.8,'#fff',4.1+i*.45,-.05,17);
    [[-3,1],[-2,5],[-4,9],[-2,12],[22,2],[23,7],[21.5,11],[0,20],[10,20],[15,21],[20,20],[-5,21],[12,-3],[4,-3]].forEach(([x,z],i)=>tree(x,z,.9+i%3*.15));
    [['#ff5a3c',16.4,1,2.6],['#2f9be8',17.6,-1,2.1],['#ffcf3e',16.4,1,2.6]].forEach(([c,z,d,v],i)=>{ const g=group(w,i*12-6,0,z); box(g,1.9,.45,.85,c,0,.12); box(g,1.05,.42,.75,'#fff',-.1*d,.57); flat(g,1.08,.25,.6,'#7fd0ee',-.1*d,.66); for (const x of [-.6,.6]) box(g,.36,.36,.95,'#2b2f38',x,-.05); box(g,.06,.14,.6,'#fff6b0',.95*d,.3); cars.push({g,d,v,z}); });
  }
  return {root:w,cars,glow,leds:spin};
}

// Characters face +z. Returns movable parts so both skins share one animator.
function buildCharacter(scene, K, a) {
  const {house,box,ball,cyl,group,add,mat}=K, g=group(scene), body=group(g), L=a.look; let head,arms,legs,knees=[];
  if (house) {
    legs=[-.11,.11].map(x=>{ const h=group(body,x,.5,0); cyl(h,.09,.08,.26,L.pants,0,-.26); ball(h,.09,L.pants); const k=group(h,0,-.26); cyl(k,.08,.065,.2,L.pants,0,-.2); ball(k,.08,L.pants); box(k,.15,.1,.27,'#fff',0,-.26,.05); knees.push(k); return h; });
    const t=cyl(body,.17,.21,.4,a.color,0,.5); t.scale.z=.8; const s=ball(body,.185,a.color,0,.88,0); s.scale.set(1.05,.6,.8); cyl(body,.07,.08,.12,L.skin,0,.94);
    arms=[-.23,.23].map(x=>{ const h=group(body,x,.88,0); ball(h,.075,a.color); cyl(h,.07,.06,.2,a.color,0,-.2); cyl(h,.05,.045,.19,L.skin,0,-.37); ball(h,.06,L.skin,0,-.4); return h; });
    head=group(body,0,1.2,0); ball(head,.24,L.skin); const hair=ball(head,.262,L.hair,0,.05,-.045); hair.scale.set(1,.95,.92);
    if (L.style===0) ball(head,.12,L.hair,0,.3,-.08); if (L.style===1) { const b=box(head,.44,.42,.18,L.hair,0,-.3,-.17); } if (L.style===2) { const f=ball(head,.17,L.hair,.07,.19,.09); f.scale.set(1.1,.55,.8); }
    for (const x of [-.085,.085]) { ball(head,.034,'#2a2230',x,.0,.222); const c=ball(head,.035,'#f08f80',x*1.6,-.07,.196); c.scale.z=.3; }
    ball(head,.03,L.skin,0,-.04,.24); const m=box(head,.08,.018,.02,'#a8453d',0,-.12,.216);
    const ring=new THREE.Mesh(new THREE.TorusGeometry(.11,.035,10,24),new THREE.MeshStandardMaterial({color:'#36c98f',emissive:'#1b7a55',roughness:.3})); ring.position.y=1.72; body.add(ring); g.userData.ring=ring;
  } else {
    legs=[-.15,.15].map(x=>{ const h=group(body,x,.2,0); box(h,.17,.2,.24,L.feet,0,-.2,.03); return h; });
    box(body,.62,.46,.5,L.fur,0,.2); box(body,.42,.32,.03,L.belly,0,.24,.26); box(body,.66,.12,.54,a.color,0,.56);
    arms=[-.37,.37].map(x=>{ const h=group(body,x,.58,0); box(h,.13,.34,.2,L.fur,0,-.34); return h; });
    head=group(body,0,.67,0); box(head,.7,.52,.58,L.fur);
    for (const x of [-.19,.19]) { box(head,.1,.13,.03,'#1f2430',x,.24,.29); box(head,.04,.05,.035,'#fff',x+.02,.31,.293); }
    if (L.kind==='fox'||L.kind==='cat') for (const x of [-.23,.23]) { box(head,.18,.2,.12,L.fur,x,.52); box(head,.09,.11,.03,L.belly,x,.53,.06); }
    if (L.kind==='bear') for (const x of [-.27,.27]) box(head,.2,.16,.14,L.fur,x,.47);
    if (L.kind==='frog') for (const x of [-.2,.2]) { box(head,.2,.17,.2,L.fur,x,.5,.12); box(head,.12,.12,.03,'#1f2430',x,.53,.23); }
    if (L.kind==='penguin') { box(head,.54,.34,.03,L.belly,0,.03,.285); for (const x of [-.15,.15]) box(head,.09,.12,.03,'#1f2430',x,.23,.31); box(head,.2,.1,.18,'#ff9d2e',0,.1,.36); }
    else if (L.kind!=='frog') { box(head,.28,.17,.12,L.belly,0,.05,.32); box(head,.12,.07,.04,'#1f2430',0,.16,.38); }
    else box(head,.4,.05,.03,'#2d6b2b',0,.12,.29);
    if (L.kind==='fox') { const t=box(body,.2,.2,.45,L.fur,0,.25,-.42); box(body,.16,.16,.14,L.belly,0,.27,-.68); }
  }
  const book=group(body,0,house?.86:.42,house?.36:.48); for (const s of [-1,1]) { const p=box(book,.2,.03,.28,'#fffdf5',s*.1,0,0); p.rotation.z=s*.25; const c=box(book,.22,.02,.3,'#e8543f',s*.11,-.03,0); c.rotation.z=s*.25; } book.rotation.x=.7; book.visible=false;
  const slip=box(body,.26,.32,.03,'#fff7c9',0,house?.75:.4,house?.38:.5); slip.visible=false;
  g.scale.setScalar((house?1.18:1)*(a.kind==='sub'?.8:1)); g.traverse(o=>o.userData.agent=a);
  return {g,body,head,arms,legs,knees,book,slip};
}

function animate(r, a, t, dt, house) {
  const {g,body,head,arms,legs,knees}=r, p=a.pose, walk=p==='walk', sit=p==='type'||p==='sit'||(p==='ask'), ph=t*(house?9:0)+a.seed;
  g.position.x=a.x; g.position.z=a.z;
  let d=a.face-g.rotation.y; d=Math.atan2(Math.sin(d),Math.cos(d)); g.rotation.y+=d*Math.min(1,dt*12);
  let y=0,sq=1,al=0,ar=0,ll=0,lr=0,k=0,hx=0,hz=0;
  if (walk) { if (house) { ll=Math.sin(ph)*.6; lr=-ll; al=-ll*.8; ar=ll*.8; k=.3; y=Math.abs(Math.cos(ph))*.03; } else { const h=Math.sin(Math.PI*a.step); y=h*.42; sq=.86+h*.2; al=ar=-h*.9; } }
  if (sit) { y=house?-.02:.33; if (house) { ll=lr=-Math.PI/2; k=Math.PI/2; } else ll=lr=-.9; }
  if (p==='type') { al=-1.15+Math.sin(t*17+a.seed)*.12; ar=-1.15+Math.cos(t*19+a.seed)*.12; hx=.14+Math.sin(t*2)*.03; }
  if (p==='sit') { al=ar=-.5; hz=Math.sin(t*1.3+a.seed)*.1; }
  if (p==='ask') { ar=-2.9+Math.sin(t*7)*.2; hz=Math.sin(t*3)*.08; if (!house) y+=Math.abs(Math.sin(t*4))*.08; }
  if (p==='read') { al=ar=-1.05; hx=.28; hz=Math.sin(t*.8+a.seed)*.05; }
  if (p==='run') { al=-1.5+Math.sin(t*13)*.18; ar=-1.5+Math.cos(t*11)*.18; }
  if (p==='give') { al=ar=-1.25; }
  if (!walk&&!sit) y+=0; r.book.visible=p==='read'; r.slip.visible=p==='give'||(walk&&a.carry);
  const m=Math.min(1,dt*14), to=(o,v)=>o.rotation.x+=(v-o.rotation.x)*m;
  body.position.y+=(y-body.position.y)*(walk&&!house?1:m); body.scale.y+=(sq-body.scale.y)*m;
  to(arms[0],al); to(arms[1],ar); to(legs[0],ll); to(legs[1],lr); for (const n of knees) to(n,k); to(head,hx); head.rotation.z+=(hz-head.rotation.z)*m;
  const ring=g.userData.ring; if (ring) { ring.rotation.y=t*2; ring.position.y=1.72+Math.sin(t*2.4+a.seed)*.04; const c=p==='ask'?'#ffc21a':p==='sit'?'#9aa6b5':'#36c98f'; ring.material.color.set(c); ring.material.emissive.set(c).multiplyScalar(.45); }
}

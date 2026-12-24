// The office as data: furniture, floors, walls, areas, pets and looks. Shared by the page and the server.
const S = Math.PI, row = (a,b,z) => Array.from({length:b-a+1},(_,i) => [a+i,z]);
const stand = (a,b,face=S) => row(a,b,1).map(p => [...p,face]);

/* Each piece is described facing forward (+z) around its anchor cell.
   block: cells nobody can enter. spots: [x, z, facing, seat]; a seat belongs to the piece, a standing spot is only borrowed. */
export const ITEMS = {
  desk:       {name:'Desk',          place:'desk',    block:row(-1,1,1), spots:[[0,0,0,1]]},
  shelf:      {name:'Bookshelf',     place:'library', block:row(0,1,0),  spots:stand(0,1,0)},
  rack:       {name:'Server',        place:'servers', block:[[0,0]],     spots:stand(0,0)},
  globe:      {name:'Web station',   place:'web',     block:row(-1,1,0), spots:stand(-1,1)},
  whiteboard: {name:'Whiteboard',    place:'board',   block:row(-1,1,0), spots:stand(-1,1)},
  sofa:       {name:'Sofa',          place:'lounge',  block:[],          spots:row(-1,1,0).map(p => [...p,0,1])},
  beanbag:    {name:'Beanbag',       place:'lounge',  block:[],          spots:[[0,0,0,1]]},
  counter:    {name:'Coffee bar',    place:'lounge',  block:row(0,3,0),  spots:stand(0,3)},
  arcade:     {name:'Arcade game',   place:'lounge',  block:[[0,0]],     spots:stand(0,0)},
  coffee:     {name:'Coffee table',  block:row(-1,1,0), spots:[]},
  table:      {name:'Reading table', block:row(0,1,0),  spots:[]},
  plant:      {name:'Plant',         block:[[0,0]],     spots:[]},
  lamp:       {name:'Lamp',          block:[[0,0]],     spots:[]},
  petbed:     {name:'Pet bed',       block:[], spots:[], flat:[[0,0]]},
  rug:        {name:'Rug',           block:[], spots:[], flat:[-1,0,1].flatMap(z => row(-1,2,z))},
};
export const FLOORS = { a:['Sand','#f4e3bd','#ead5a6'], b:['Lilac','#b9a2ee','#ab92e6'], c:['Pink','#ffc2cf','#ffb2c3'], d:['Mint','#aee6cf','#9edcc2'], e:['Sky','#a9d8f5','#98ccec'], f:['Stone','#d5dade','#c8ced3'], g:['Wood','#d89b62','#cf9058'], h:['Grass','#a4de5c','#98d450'] };
export const COLORS = ['#ff6b4a','#2f9be8','#8a5cf0','#f2b11c','#1fae8c','#e8549a','#5b6b80','#a3703c'];
export const COLOR_NAMES = ['Coral','Blue','Purple','Yellow','Green','Pink','Slate','Brown'];
export const ANIMALS = ['fox','penguin','bear','frog','cat','dog','rabbit','panda'];
export const HATS = ['none','cap','beanie','party','crown','tophat','wizard','headphones'];
export const EXTRAS = ['none','glasses','scarf','bowtie','backpack'];
export const PETS = ['puppy','kitten','duck','tortoise'];
export const LIMITS = { w:[12,32], d:[10,20], items:300, areas:12, pets:6, offices:20, looks:200 };
export const DOOR_X = 5;

/** Every cell on the way from one to another, so a quick drag leaves no gaps. Steps sideways, never diagonally. */
export function line([x,z],[X,Z]) {
  const out=[[x,z]], n=Math.abs(X-x), m=Math.abs(Z-z), sx=Math.sign(X-x), sz=Math.sign(Z-z);
  for (let i=0,j=0;i<n||j<m;) { if ((.5+i)*m<(.5+j)*n) { x+=sx; i++; } else { z+=sz; j++; } out.push([x,z]); } return out;
}
/** Quarter turns: 0 faces front, 1 right, 2 back, 3 left. */
const turn = ([x,z],r) => { for (let i=0;i<r;i++) [x,z]=[z,-x]; return [x,z]; };
export function cellsOf(it) {
  const T = ITEMS[it.type], r = it.rot||0, at = c => { const [x,z]=turn(c,r); return [it.x+x,it.z+z]; };
  const spots = T.spots.map(s => [...at(s), s[2]+r*Math.PI/2, s[3]||0]), block = T.block.map(at);
  return { block, spots, flat:(T.flat||[]).map(at), own:[...block,...spots.filter(s => s[3]).map(s => [s[0],s[1]])] };
}
export const key = (x,z) => x+','+z;
const inside = (l,x,z) => x>=0 && z>=0 && x<l.w && z<l.d;
/** Can this piece stand here? `skip` is a piece to ignore, for moving one that is already placed. */
export function fits(l, it, skip) {
  const c = cellsOf(it); if (![...c.own,...c.flat].every(([x,z]) => inside(l,x,z))) return false;
  if (c.flat.length) return !l.items.some(o => o!==skip && o.type===it.type && cellsOf(o).flat.some(a => c.flat.some(b => a[0]===b[0]&&a[1]===b[1])));
  const taken = new Set(l.walls); for (const o of l.items) if (o!==skip) for (const [x,z] of cellsOf(o).own) taken.add(key(x,z));
  return c.own.every(([x,z]) => !taken.has(key(x,z)) && !(x===DOOR_X && z===l.d-1));
}
export const canWall = (l,x,z) => inside(l,x,z) && !(z===l.d-1 && Math.abs(x-DOOR_X)<2) && !l.items.some(o => cellsOf(o).own.some(c => c[0]===x&&c[1]===z));
export function itemAt(l,x,z) {
  const hit = k => l.items.findLast(o => cellsOf(o)[k].some(c => c[0]===x&&c[1]===z)); return hit('own') || hit('flat');
}
export const areaAt = (l,x,z) => l.areas.findLast(a => x>=a.x && z>=a.z && x<a.x+a.w && z<a.z+a.d);

const it = (type,x,z,rot=0) => ({type,x,z,rot});
export function defaultLayout() {
  const w=20, d=14, walls=[]; for (let z=0;z<d;z++) if (z!==3&&z!==12) walls.push(key(12,z)); for (let x=13;x<w;x++) walls.push(key(x,6));
  return { w, d, walls, floor:Array.from({length:d},(_,z) => Array.from({length:w},(_,x) => x<12?'a':z<6?'b':'c').join('')), areas:[], pets:[{kind:'puppy',name:'Biscuit'}],
    items:[ ...[[2,4],[6,4],[10,4],[2,9],[6,9],[10,9]].map(p => it('desk',...p)), it('rug',15,3), it('rug',14,10), it('whiteboard',4,0), ...[8,9,10,11].map(x => it('rack',x,0)), it('globe',0,7,1),
      it('shelf',13,0), it('shelf',15,0), it('shelf',17,0), it('table',15,3), it('sofa',15,8), it('coffee',15,10), it('counter',19,8,3), it('plant',0,0), it('plant',0,12), it('plant',18,13), it('petbed',18,5) ] };
}

// ---- checking data that comes from a file or another page ----
const int = (v,a,b) => { const n=Math.round(Number(v)); return Number.isFinite(n) ? Math.max(a,Math.min(b,n)) : a; };
export const text = (s,n=40) => String(s??'').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g,'').trim().slice(0,n);
const arr = (v,n) => Array.isArray(v) ? v.slice(0,n) : [];
/** Rebuild a layout from untrusted data, keeping only what is valid. Throws if it is not a layout at all. */
export function cleanLayout(o) {
  if (!o || typeof o!=='object' || !Array.isArray(o.items) || !Array.isArray(o.floor)) throw new Error('This file is not an office.');
  const w=int(o.w,...LIMITS.w), d=int(o.d,...LIMITS.d), l={w,d,items:[],walls:[],areas:[],pets:[]};
  l.floor = Array.from({length:d},(_,z) => Array.from({length:w},(_,x) => { const c=typeof o.floor[z]==='string'?o.floor[z][x]:''; return Object.hasOwn(FLOORS,c||'')?c:'a'; }).join(''));
  for (const s of new Set(arr(o.walls,w*d))) { const m=/^(\d+),(\d+)$/.exec(s); if (m && canWall(l,+m[1],+m[2])) l.walls.push(key(+m[1],+m[2])); }
  for (const i of arr(o.items,LIMITS.items)) if (i && typeof i.type==='string' && Object.hasOwn(ITEMS,i.type)) { const n=it(i.type,int(i.x,0,w-1),int(i.z,0,d-1),int(i.rot,0,3)); if (n.x===i.x && n.z===i.z && fits(l,n)) l.items.push(n); }
  for (const a of arr(o.areas,LIMITS.areas)) if (a && text(a.project)) { const x=int(a.x,0,w-1), z=int(a.z,0,d-1); l.areas.push({project:text(a.project,60),color:COLORS.includes(a.color)?a.color:COLORS[l.areas.length%8],x,z,w:int(a.w,1,w-x),d:int(a.d,1,d-z)}); }
  for (const p of arr(o.pets,LIMITS.pets)) if (p && PETS.includes(p.kind)) l.pets.push({kind:p.kind,name:text(p.name,20)||'Pet'});
  return l;
}
export function cleanLook(o) {
  if (!o || typeof o!=='object') return null; const pick=(v,list,d) => list.includes(v)?v:d, hex=v => /^#[0-9a-f]{6}$/i.test(v)?v:undefined;
  return { animal:pick(o.animal,ANIMALS,'fox'), hat:pick(o.hat,HATS,'none'), extra:pick(o.extra,EXTRAS,'none'), ...(hex(o.fur)&&{fur:o.fur}), ...(hex(o.shirt)&&{shirt:o.shirt}) };
}
export const newStore = () => ({ version:1, current:'Main office', offices:[{name:'Main office',layout:defaultLayout()}], looks:{} });
export function cleanStore(o) {
  if (!o || typeof o!=='object' || !Array.isArray(o.offices)) throw new Error('This is not a saved set of offices.');
  const offices=[], names=new Set(), looks={};
  for (const f of arr(o.offices,LIMITS.offices)) { const name=text(f?.name); if (name && !names.has(name)) { names.add(name); offices.push({name,layout:cleanLayout(f.layout)}); } }
  if (!offices.length) throw new Error('There has to be at least one office.');
  for (const [k,v] of Object.entries(o.looks||{}).slice(-LIMITS.looks)) if (/^(session|project|type):.{1,80}$/.test(k)) { const c=cleanLook(v); if (c) looks[k]=c; }
  return { version:1, current:names.has(o.current)?o.current:offices[0].name, offices, looks };
}

// ---- the walkable plan ----
const SIDES = [[0,-1],[1,0],[-1,0],[0,1]];
export const DESKS_PER_STRIP = 3, MAX_STRIPS = 4;
/** Extra desks on the right that appear while the office is crowded. They are never saved. */
const annex = (l,strips) => Array.from({length:strips},(_,k) => [2,6,10,14,18].filter(z => z+2<l.d).slice(0,DESKS_PER_STRIP).map(z => it('desk',l.w+k*4+2,z))).flat();
export class Plan {
  constructor(layout, strips=0) {
    this.layout=layout; this.strips=strips; this.w=layout.w+strips*4; this.d=layout.d; this.rows=layout.d+7; this.door=[DOOR_X,layout.d+6]; this.extra=annex(layout,strips);
    this.blocked=new Set(layout.walls); this.seats=new Set(); this.items=[...layout.items,...this.extra];
    for (let x=0;x<layout.w;x++) if (Math.abs(x-DOOR_X)>1) this.blocked.add(key(x,layout.d));      // hedge with a gap for the door
    const all={desk:[],library:[],servers:[],board:[],web:[],lounge:[]}; this.beds=[];
    for (const i of this.items) { const c=cellsOf(i); for (const [x,z] of c.block) this.blocked.add(key(x,z)); for (const s of c.spots) if (s[3]) this.seats.add(key(s[0],s[1])); if (ITEMS[i.type].place) all[ITEMS[i.type].place].push(...c.spots); if (i.type==='petbed') this.beds.push([i.x,i.z]); }
    const reach=this.reach=this.flood(this.door); this.spots={}; this.lost=0;
    for (const [k,list] of Object.entries(all)) { const seen=new Set(); this.spots[k]=list.filter(s => { const c=key(s[0],s[1]), ok=reach.has(c); if (!ok && s[3]) this.lost++; if (!ok||seen.has(c)||(!s[3]&&this.seats.has(c))) return false; seen.add(c); return true; }); }
    this.floor=[]; for (let z=1;z<this.d;z++) for (let x=0;x<this.w;x++) if ((x+z)%2 && reach.has(key(x,z)) && !this.seats.has(key(x,z))) this.floor.push([x,z,0,0]);
  }
  open(x,z) { return x>=0 && z>=0 && x<this.w && z<this.rows && !this.blocked.has(key(x,z)); }
  flood(from) {
    const seen=new Set([key(...from)]), q=[from];
    for (let i=0;i<q.length;i++) { if (this.seats.has(key(...q[i]))) continue; for (const [a,b] of SIDES) { const x=q[i][0]+a, z=q[i][1]+b, k=key(x,z); if (!seen.has(k) && this.open(x,z)) { seen.add(k); q.push([x,z]); } } }
    return seen;                                                 // a seat can be reached, but nobody walks through it
  }
  path(from, to) {
    const s=[Math.round(from[0]),Math.round(from[1])], goal=key(to[0],to[1]), prev={[key(...s)]:null}, q=[s];
    for (let i=0;i<q.length;i++) {
      const [x,z]=q[i], k=key(x,z);
      if (k===goal) { const out=[]; let c=q[i]; while (c) { out.unshift(c); c=prev[key(...c)]; } return out.slice(1); }
      if (i && this.seats.has(k)) continue;
      for (const [a,b] of SIDES) { const n=key(x+a,z+b); if (!(n in prev) && this.open(x+a,z+b)) { prev[n]=[x,z]; q.push([x+a,z+b]); } }
    }
    return [];
  }
}
export { SIDES };

import test from 'node:test';
import assert from 'node:assert/strict';
import { Office } from '../web/office.js';
import { Plan, defaultLayout, cleanLayout, cleanStore, newStore, cellsOf, fits, canWall, line, ITEMS, key } from '../web/layout.js';
const main = (id, o={}) => ({id,kind:'main',name:id,place:'desk',mode:'work',text:'',needs:false,log:[],...o}), sub = (id,parent,o={}) => ({...main(id,o),kind:'sub',parent});
const run = (o,s,each) => { for (let i=0;i<s*30;i++) { o.step(1/30); each?.(); } };
const legal = o => { for (const a of [...o.agents,...o.pets]) assert.ok(Number.isFinite(a.x+a.z+a.face) && !o.plan.blocked.has(key(Math.round(a.x),Math.round(a.z))),`${a.id||a.kind} at ${a.x},${a.z}`); };

test('the default office is valid and every spot can be reached', () => {
  const l = defaultLayout(), p = new Plan(l); assert.deepEqual(cleanLayout(l),l); assert.equal(p.lost,0);
  assert.deepEqual(Object.fromEntries(Object.entries(p.spots).map(([k,v]) => [k,v.length])),{desk:6,library:6,servers:4,board:3,web:3,lounge:7});
  for (const s of Object.values(p.spots).flat()) assert.ok(p.path(p.door,s).length,`spot ${s}`);
});
test('furniture turns, collides and stays inside', () => {
  assert.deepEqual(cellsOf({type:'desk',x:5,z:5,rot:1}).block,[[6,6],[6,5],[6,4]]); const l = {...defaultLayout(),items:[],walls:[]};
  assert.ok(fits(l,{type:'desk',x:1,z:0,rot:0})); assert.ok(!fits(l,{type:'desk',x:0,z:0,rot:0})); l.items.push({type:'desk',x:3,z:3,rot:0});
  assert.ok(!fits(l,{type:'plant',x:2,z:4,rot:0})); assert.ok(fits(l,{type:'rug',x:3,z:4,rot:0})); assert.ok(!fits(l,{type:'plant',x:5,z:13,rot:0})); assert.ok(!canWall(l,3,3)); assert.ok(!canWall(l,5,13));
});
test('quick drags leave no gaps', () => {
  for (const to of [[9,2],[0,0],[5,5],[3,9],[-4,7]]) { const l=line([3,4],to); assert.deepEqual(l.at(-1),to); for (let i=1;i<l.length;i++) assert.equal(Math.abs(l[i][0]-l[i-1][0])+Math.abs(l[i][1]-l[i-1][1]),1); }
});
test('bad files are refused or cleaned', () => {
  assert.throws(() => cleanLayout({}),/not an office/); assert.throws(() => cleanStore({offices:[]}),/at least one/);
  const l = cleanLayout({w:9999,d:-4,floor:['zz'],items:[{type:'__proto__',x:1,z:1},{type:'desk',x:3,z:3},{type:'desk',x:3,z:3},{type:'plant',x:1e9,z:0},null],walls:['3,3','x','99,99'],areas:[{project:'a\u202eb',x:5,z:5,w:900,d:1,color:'red'}],pets:[{kind:'dragon'},{kind:'duck',name:'<b>'.repeat(20)}]});
  assert.equal(l.w,32); assert.equal(l.d,10); assert.deepEqual(l.walls,['3,3']); assert.equal(l.items.length,0); assert.equal(l.areas[0].project,'ab'); assert.equal(l.areas[0].w,27); assert.equal(l.pets.length,1); assert.equal(l.pets[0].name.length,20);
  const s = cleanStore({...newStore(),looks:{'project:x':{animal:'cat',fur:'url(x)'},'bad':{},['__proto__']:{}}}); assert.deepEqual(s.looks,{'project:x':{animal:'cat',hat:'none',extra:'none'}});
});
test('a subagent arrives, takes a brief, works, reports and leaves', () => {
  const o = new Office(); o.sync([main('m')]); o.sync([main('m'),sub('s','m',{place:'library'})]);
  const seen = []; const watch = () => { const s=o.get('s'); if (s && seen.at(-1)!==s.at) seen.push(s.at); };
  run(o,30,watch); assert.equal(o.get('s').pose,'read'); assert.equal(o.get('s').color,o.get('m').color);
  o.sync([main('m')]); run(o,40,watch); assert.deepEqual(seen.filter(x => x!=='door'),['brief','library','report','door-out']); assert.equal(o.get('s'),undefined);
});
test('quick tool changes do not cause running back and forth', () => {
  const o = new Office(); o.sync([main('m')]); let trips=0, at='desk';
  for (let i=0;i<60;i++) { o.sync([main('m',{place:i%2?'library':'servers'})]); run(o,.5,() => { const a=o.get('m'); if (a.at!==at) { trips++; at=a.at; } }); }
  assert.ok(trips<=6, `${trips} trips in 30 seconds`);
});
test('a question brings the agent to its desk with a raised hand', () => {
  const o = new Office(); o.sync([main('m',{place:'servers'})]); o.sync([main('m',{needs:true})]); run(o,8); assert.equal(o.get('m').pose,'ask');
});
test('the office grows for a crowd and shrinks when it is quiet', () => {
  const o = new Office(), n = k => Array.from({length:k},(_,i) => main('m'+i)); let plans=0; o.onplan=() => plans++; o.sync(n(2)); assert.equal(o.plan.strips,0);
  o.sync(n(11)); assert.equal(o.plan.strips,2); run(o,40,() => legal(o)); const desks=o.agents.map(a => a.home.join()); assert.equal(new Set(desks).size,11); assert.ok(o.agents.every(a => a.pose==='type'));
  o.sync(n(3)); run(o,90); assert.equal(o.plan.strips,0); assert.equal(plans,2);
});
test('agents sit in the area of their project', () => {
  const l = defaultLayout(); l.areas=[{project:'shop',color:'#ff6b4a',x:4,z:8,w:8,d:4}]; const o = new Office(l);
  o.sync([main('a',{project:'blog'}),main('b',{project:'shop'}),main('c',{project:'shop'})]); assert.deepEqual(['a','b','c'].map(i => o.get(i).home.slice(0,2).join()),['2,4','6,9','10,9']);
});
test('looks: session beats project, subagents follow their type and their boss', () => {
  const o = new Office(defaultLayout(),{'project:p':{animal:'cat',hat:'crown',extra:'none',shirt:'#112233'},'session:b':{animal:'dog',hat:'none',extra:'none'},'type:Explore':{animal:'frog',hat:'wizard',extra:'none'}});
  o.sync([main('a',{project:'p'}),main('b',{project:'p'}),{...sub('s','a'),name:'Explore'},{...sub('t','a'),name:'Plan'}]); const L=i => o.get(i).look;
  assert.equal(L('a').hat,'crown'); assert.equal(L('b').animal,'dog'); assert.equal(L('s').hat,'wizard'); assert.equal(L('s').shirt,'#112233'); assert.equal(L('t').hat,'cap');
});
test('any layout works: random furniture, crowds, pets and edits while people walk', () => {
  let r=7; const rnd = n => (r=(r*48271)%2147483647)%n, types=Object.keys(ITEMS), places=['desk','library','servers','web','board','lounge','unknown'];
  for (let k=0;k<25;k++) {
    const make = () => { const l={...defaultLayout(),w:12+rnd(21),d:10+rnd(11),items:[],walls:[],pets:[{kind:'puppy',name:'a'},{kind:'tortoise',name:'b'}]}; const f=cleanLayout(l); for (let i=0;i<rnd(60);i++) { const it={type:types[rnd(types.length)],x:rnd(f.w),z:rnd(f.d),rot:rnd(4)}; if (fits(f,it)) f.items.push(it); } for (let i=0;i<rnd(40);i++) { const x=rnd(f.w),z=rnd(f.d); if (canWall(f,x,z)&&!f.walls.includes(key(x,z))) f.walls.push(key(x,z)); } return f; };
    const o = new Office(make()); for (let t=0;t<12;t++) { if (t===6) o.setLayout(make()); const n=rnd(22); o.sync(Array.from({length:n},(_,i) => i%3 ? sub('s'+i,'m'+(i-i%3),{place:places[rnd(7)]}) : main('m'+i,{place:places[rnd(7)]}))); run(o,2,() => legal(o)); }
    o.sync([]); run(o,60); assert.equal(o.agents.length,0);
  }
});
test('agents and cars never touch, and nobody waits forever', () => {
  const o = new Office(); o.sync([main('m')]); let hits=0, arrivals=0;
  for (let i=0;i<120;i++) { const id='s'+i; o.sync([main('m'),sub(id,'m')]); run(o,14,() => { for (const a of o.agents) for (const c of o.cars) if (Math.abs(a.x-c.x)<1.2 && Math.abs(a.z-c.z)<.6) hits++; }); if (o.get(id).briefed) arrivals++; }
  o.sync([main('m')]); run(o,60); assert.equal(hits,0); assert.equal(arrivals,120); assert.equal(o.agents.length,1);
});

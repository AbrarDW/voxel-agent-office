// How agents, pets and cars move through the office. No drawing code, so it can be tested on its own.
import { Plan, SIDES, COLORS, ANIMALS, MAX_STRIPS, DESKS_PER_STRIP, defaultLayout, areaAt, key } from './layout.js';
const hash = s => [...String(s)].reduce((h,c) => (h*31+c.charCodeAt(0))>>>0, 7);
const same = (a,b) => !!a && !!b && a[0]===b[0] && a[1]===b[1];
const far = (a,b) => Math.abs(a[0]-b[0])+Math.abs(a[1]-b[1]);

// Cars stop for anyone at the crossing; an agent waits only for a car already on its cell. `d` is the office depth.
export const makeCars = d => [{x:-6,z:d+2.4,d:1,v:2.6},{x:6,z:d+3.6,d:-1,v:2.1},{x:18,z:d+2.4,d:1,v:2.6}];
const carOn = (cars,[x,z]) => cars.some(c => Math.abs(c.x-x)<1.5 && Math.abs(c.z-z)<1);
export function stepCars(cars, agents, dt, d) {
  for (const c of cars) {
    const near = (x,a,b) => { const dx=(x-c.x)*c.d; return dx>=a && dx<b; };
    if (!agents.some(a => a.z>d+.6 && a.z<d+5.4 && near(a.x,1.5,3)) && !cars.some(o => o!==c && o.d===c.d && near(o.x,0,2.6))) c.x += c.d*c.v*dt;
    if ((c.x-9.5)*c.d>34) c.x = 9.5-c.d*34;
  }
}
const DWELL = 4, SHRINK = 30;                                    // seconds to stay put, and to wait before removing extra desks

export class Office {
  constructor(layout=defaultLayout(), looks={}) { this.agents=[]; this.started=false; this.looks=looks; this.calm=0; this.setLayout(layout); }
  get(id) { return this.agents.find(a => a.id===id); }

  // ---- floor plan ----
  setLayout(layout) {
    const old=this.layout; this.layout=layout; this.usePlan(this.strips(this.agents.filter(a => !a.leaving).length));
    if (!old || old.d!==layout.d) this.cars=makeCars(layout.d);
    this.pets=layout.pets.map((p,i) => { const o=this.pets?.[i]; return o && o.kind===p.kind && this.plan.reach.has(key(Math.round(o.x),Math.round(o.z))) ? Object.assign(o,{name:p.name,path:[],step:0,x:Math.round(o.x),z:Math.round(o.z)}) : this.newPet(p,i); });
    for (const a of this.agents) a.home=null; for (const a of this.agents) a.home=this.findHome(a);
    this.settle();
  }
  strips(people) { const desks=new Plan(this.layout).spots.desk.length; return Math.max(0,Math.min(MAX_STRIPS,Math.ceil((people-desks)/DESKS_PER_STRIP))); }
  usePlan(strips) { this.plan=new Plan(this.layout,strips); this.onplan?.(this.plan); }
  /** Add desks the moment they are needed; take them away only when they have been empty for a while. */
  resize() {
    const want=this.strips(this.agents.filter(a => !a.leaving).length);
    if (want>this.plan.strips) { this.usePlan(want); for (const a of this.agents) if (!this.plan.spots.desk.some(s => same(s,a.home))) a.home=null; for (const a of this.agents) a.home ||= this.findHome(a); }
    this.want=want;
  }
  findHome(a) {
    const free=list => list.filter(s => !this.agents.some(o => o!==a && same(o.home,s))), desks=free(this.plan.spots.desk), area=s => areaAt(this.layout,s[0],s[1])?.project, mine=a.info.project;
    return desks.find(s => area(s)===mine && mine) || desks.find(s => !area(s)) || desks[0] || free(this.plan.floor)[hash(a.id)%Math.max(1,free(this.plan.floor).length)] || [...this.plan.door,0,0];
  }

  // ---- who is here ----
  /** Take the latest list of agents from the server. */
  sync(list) {
    const seen=new Set();
    for (const d of list) {
      seen.add(d.id); let a=this.get(d.id); const bad=d.log?.find(l => l.failed)?.at;
      if (!a) this.agents.push(a=this.create(d)); else if (bad && bad!==a.bad) a.oops=2.5;
      a.bad=bad??a.bad; a.info=d; a.leaving=false;
    }
    for (const a of this.agents) if (!seen.has(a.id)) a.leaving=true;
    this.resize(); for (const a of this.agents) a.home ||= this.findHome(a); this.dress();
    if (!this.started) { this.started=true; this.settle(); }
  }
  create(d) {
    const boss=this.get(d.parent), taken=k => new Set(this.agents.filter(a => a.kind==='main').map(a => a[k])), pick=(list,k) => { const used=taken(k); return list.find(v => !used.has(v)) ?? list[hash(d.id)%list.length]; }, main=d.kind==='main', [x,z]=this.plan.door;
    return { id:d.id, kind:d.kind, parent:d.parent, info:d, team:boss?boss.team:pick(COLORS,'team'), kin:main?pick(ANIMALS,'kin'):ANIMALS[hash(d.id)%ANIMALS.length], home:null,
      x, z, face:Math.PI, path:[], step:0, pose:'idle', spot:null, at:'door', stay:0, hold:0, briefed:main, reported:main, carry:false, seed:hash(d.id)%100 };
  }
  /** Which saved looks apply to an agent, most specific first. */
  static lookKeys(a) { return a.kind==='sub' ? ['type:'+a.info.name] : ['session:'+a.id,'project:'+a.info.project]; }
  dress() {
    for (const a of [...this.agents].sort((p,q) => (p.kind==='sub')-(q.kind==='sub'))) {
      const own=a.preview || Office.lookKeys(a).map(k => Object.hasOwn(this.looks,k)?this.looks[k]:null).find(Boolean), boss=this.get(a.parent);
      a.look={ animal:a.kin, hat:a.kind==='sub'?'cap':'none', extra:'none', ...own, shirt:own?.shirt||boss?.color||a.team }; a.color=a.look.shirt;
    }
  }

  // ---- movement ----
  spotFor(a, place) {
    const list=place==='desk'?null:this.plan.spots[place]; if (!list) return a.home;
    return list.filter(s => !this.agents.some(o => o!==a && same(o.spot,s))).sort((p,q) => far(p,a.home)-far(q,a.home))[0] || a.home;
  }
  send(a, place, spot) {
    a.at=place; a.spot=spot; a.stay=0; a.from=[Math.round(a.x),Math.round(a.z)]; a.step=0; a.path=this.plan.path(a.from,spot);
    if (!a.path.length) [a.x,a.z]=spot;
  }
  /** A free cell next to another agent, for handing things over. */
  beside(p, a) {
    const c=p.path.length ? p.path.at(-1) : [Math.round(p.x),Math.round(p.z)];
    const n=SIDES.map(([i,j]) => [c[0]+i,c[1]+j]).find(n => this.plan.reach.has(key(...n)) && !this.agents.some(o => o!==a && !o.path.length && Math.round(o.x)===n[0] && Math.round(o.z)===n[1])) || c;
    return [n[0], n[1], Math.atan2(c[0]-n[0], c[1]-n[1])];
  }
  target(a) { return a.info.needs ? 'desk' : a.info.place || 'desk'; }

  decide(a) {
    if (a.hold>0) return;
    const boss=this.get(a.parent);
    if (a.leaving) {
      if (a.at==='door-out') { a.gone=true; return; }
      if (!a.reported && a.briefed && boss && !boss.leaving) { if (a.at!=='report') { a.carry=true; return this.send(a,'report',this.beside(boss,a)); } a.reported=true; a.hold=2; return; }
      a.carry=false; return this.send(a,'door-out',[...this.plan.door,0]);
    }
    a.reported=a.kind==='main'; a.carry=false;                   // came back to work before it left
    if (!a.briefed) { if (boss && a.at!=='brief') return this.send(a,'brief',this.beside(boss,a)); a.briefed=true; if (boss) { a.hold=1.5; return; } }
    if (a.kind==='sub' && a.info.mode==='rest' && a.at!=='brief') return;     // about to report back; the lounge is for main agents
    const want=this.target(a);
    if (want!==a.at && (a.stay>=DWELL || a.info.needs || a.info.mode==='rest' || ['door','brief','report','door-out'].includes(a.at))) this.send(a,want,this.spotFor(a,want));
  }
  poseOf(a) {
    if (a.path.length) return 'walk';
    if (a.at==='report' || a.at==='brief') return 'give';
    const {mode,needs}=a.info, seat=!!a.spot?.[3], busy=mode==='work', where=same(a.spot,a.home) ? 'desk' : a.at;
    if (needs) return seat ? 'ask' : 'wave';
    if (a.oops>0) return 'oops';
    if (where==='desk') return busy ? (seat ? 'type' : 'lap') : seat ? 'sit' : 'idle';
    if (where==='library') return 'read';
    if (where==='lounge') return seat ? 'sit' : 'idle';
    return busy ? 'run' : 'idle';
  }
  /** Move along a path. Returns false once there. */
  walk(a, dt, speed) {
    if (!a.path.length) return false;
    const n=a.path[0]; a.step+=dt*speed; const s=Math.min(1,a.step);
    a.face=Math.atan2(n[0]-a.from[0], n[1]-a.from[1]); a.x=a.from[0]+(n[0]-a.from[0])*s; a.z=a.from[1]+(n[1]-a.from[1])*s;
    if (s===1) { a.from=n; a.path.shift(); a.step=0; }
    return true;
  }
  step(dt) {
    stepCars(this.cars,this.agents,dt,this.layout.d);
    for (const a of this.agents) {
      if (a.oops>0 && !a.path.length) a.oops-=dt;
      if (a.path.length && a.step===0 && carOn(this.cars,a.path[0])) { a.pose='idle'; continue; }
      if (!this.walk(a,dt,a.kind==='sub'?3.8:3.2)) { a.stay+=dt; a.hold-=dt; this.decide(a); if (!a.path.length && a.spot) a.face=a.spot[2]; }
      a.pose=this.poseOf(a);
    }
    if (this.agents.some(a => a.gone)) this.agents=this.agents.filter(a => !a.gone);
    for (const p of this.pets) this.stepPet(p,dt);
    // take unused extra desks away again, once nobody lives or walks there
    const edge=this.layout.w+(this.want??0)*4; this.calm = this.plan.strips>(this.want??0) && !this.agents.some(a => a.x>=edge || a.home?.[0]>=edge || a.path.some(c => c[0]>=edge)) ? this.calm+dt : 0;
    if (this.calm>SHRINK) { this.calm=0; this.usePlan(this.want); }
  }
  /** Put everyone where they belong right away: first load, a returning window, a new layout or reduced motion. */
  settle() {
    this.agents=this.agents.filter(a => !a.leaving);
    for (const a of this.agents) a.spot=null;
    for (const a of this.agents) {
      a.home ||= this.findHome(a); a.briefed=true; a.carry=false; a.hold=0; const want=this.target(a);
      a.at=want; a.spot=this.spotFor(a,want); a.path=[]; a.step=0; [a.x,a.z,a.face]=a.spot; a.stay=DWELL; a.pose=this.poseOf(a);
    }
  }

  // ---- pets ----
  newPet(p,i) { const c=this.plan.floor[(i*37+11)%Math.max(1,this.plan.floor.length)]||[...this.plan.door]; return {kind:p.kind,name:p.name,x:c[0],z:c[1],face:0,path:[],step:0,rest:i+1,pose:'idle',joy:0,seed:i*7}; }
  stepPet(p, dt) {
    if (p.joy>0) { p.joy-=dt; if (!p.path.length) { p.pose='joy'; return; } }
    if (this.walk(p,dt,{puppy:3,kitten:2.6,duck:1.8,tortoise:.7}[p.kind])) { p.pose='walk'; return; }
    p.rest-=dt; if (p.pose!=='sleep') p.pose='idle'; if (p.rest>0) return;
    const beds=this.plan.beds.filter(b => this.plan.reach.has(key(...b)) && !this.pets.some(o => o!==p && same([Math.round(o.x),Math.round(o.z)],b))), here=[Math.round(p.x),Math.round(p.z)];
    if (beds.some(b => same(b,here)) && p.pose!=='sleep' && Math.random()<.8) { p.pose='sleep'; p.rest=12+Math.random()*15; return; }
    const cells=this.plan.floor.filter(c => far(c,here)<9), to=beds.length && Math.random()<.25 ? beds[Math.random()*beds.length|0] : cells[Math.random()*cells.length|0];
    p.pose='idle'; p.rest=2+Math.random()*7; if (to) { p.from=here; p.step=0; p.path=this.plan.path(here,to); }
  }
}

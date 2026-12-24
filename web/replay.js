// Turns a recorded session into something that can be drawn and played. No page code, so it can be tested on its own.
// A change is [time, place, text, mode, needs you, context tokens, failed step].
const IDLE = 20_000, LONG = 15*60_000, SHORT = 15_000, LEAVES = 3000, LOST = 60_000;
export const KINDS = { desk:['Desk work','#257de0'], library:['Reading','#f47230'], servers:['Commands','#00b894'], web:['Web','#f2a600'], board:['Planning','#ee7fac'], think:['Thinking, writing','#c3cdd2'], ask:['Waiting for you','#ffffff'] };
const kindOf = c => c[4] ? 'ask' : c[3]==='work' ? (KINDS[c[1]]?c[1]:'desk') : c[3]==='rest' ? null : 'think';
/** Index of the last entry at or before t, or -1. */
const lastBefore = (list,t,get) => { let a=0,b=list.length; while (a<b) { const m=(a+b)>>1; if (get(list[m])<=t) a=m+1; else b=m; } return a-1; };

export class Recording {
  constructor(session) {
    this.session=session; this.agents=session.agents.map(a => ({...a,changes:[...a.changes].sort((p,q) => p[0]-q[0])})).filter(a => a.changes.length); this.main=this.agents.find(a => a.kind==='main');
    // One clock for everyone. Long pauses are shortened, so that nights and lunch breaks do not fill the timeline.
    const all=this.agents.flatMap((a,i) => a.changes.map((c,n) => [c[0],i,!c[4]&&c[3]!=='rest'&&n<a.changes.length-1])).sort((p,q) => p[0]-q[0]), busy=new Set(); this.marks=[]; this.pauses=[]; let v=0;
    all.forEach(([t,i,on],n) => {
      if (n) { const gap=t-all[n-1][0], skip=gap>LONG||(gap>IDLE&&!busy.size); if (skip) this.pauses.push({v,gap}); v+=skip?SHORT:gap; }
      if (this.marks.at(-1)?.t!==t) this.marks.push({t,v}); on?busy.add(i):busy.delete(i);
    });
    this.length=v+2000; this.end=(all.at(-1)?.[0]??0)+2000; this.worked=v-this.pauses.length*SHORT;
  }
  /** Position on the timeline for a real time, and back. */
  position(t) { const i=lastBefore(this.marks,t,m => m.t); if (i<0) return 0; const a=this.marks[i], b=this.marks[i+1]; return b ? a.v+(b.v-a.v)*(t-a.t)/(b.t-a.t) : Math.min(this.length,a.v+t-a.t); }
  time(v) { const i=Math.max(0,lastBefore(this.marks,v,m => m.v)), a=this.marks[i], b=this.marks[i+1]; return b&&b.v>a.v ? a.t+(b.t-a.t)*(v-a.v)/(b.v-a.v) : a.t+Math.max(0,v-a.v); }
  /** Coloured stretches for one agent, resting left out. */
  bars(a) {
    const out=[]; a.changes.forEach((c,i) => { const kind=kindOf(c); if (!kind) return; const to=a.changes[i+1]?.[0] ?? c[0]+1000, last=out.at(-1); if (last && last.kind===kind && last.text===c[2] && last.to===c[0]) last.to=to; else out.push({from:c[0],to,kind,text:c[2]}); }); return out;
  }
  fails(a) { return a.changes.filter(c => c[6]).map(c => ({at:c[0],text:c[6]})); }
  /** The list a person reads: every step once, oldest first. */
  steps(a) {
    const out=[]; for (const c of a.changes) { if (c[6]) out.push({at:c[0],text:c[6],failed:true}); if ((c[3]==='work' || c[3]==='rest' || c[2]==='Reading a new message') && !(out.at(-1)?.text===c[2])) out.push({at:c[0],text:c[2]==='Reading a new message'?'Got a new message':c[2],failed:false}); } return out;
  }
  /** Who was in the office at a real time, in the same form as the live view. */
  at(t) {
    const here=[]; for (const a of this.agents) {
      const i=lastBefore(a.changes,t,c => c[0]); if (i<0 && a.kind==='sub') continue; const c=a.changes[Math.max(0,i)];
      if (a.kind==='sub' && ((c[3]==='rest' && t-c[0]>LEAVES) || (i===a.changes.length-1 && t-c[0]>LOST))) continue;
      const log=[]; for (let n=i;n>=0&&log.length<6;n--) { const p=a.changes[n]; if (p[6]) log.push({text:p[6],at:p[0],failed:true}); if (p[3]!=='think' && log.at(-1)?.text!==p[2]) log.push({text:p[2],at:p[0],failed:false}); }
      here.push({id:a.id,kind:a.kind,parent:a.parent,name:a.name,task:a.task,project:a.project,model:a.model,place:c[1],text:c[2],mode:c[3],needs:!!c[4],tokens:c[5],log:log.slice(0,6)});
    }
    const ids=new Set(here.map(a => a.id)); for (const a of here) if (a.parent && !ids.has(a.parent)) a.parent=this.main?.id; return here;
  }
}

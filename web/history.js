// The history panel: past sessions, search, tokens, and the timeline with its replay controls.
import { Recording, KINDS } from './replay.js';
import { $, el, button, chips, refill, say } from './ui.js';
const PAGE = 40, SPEEDS = [1,5,20,60], LANE = 22, PAD = 8;
export const count = n => n>=1e6 ? `${(n/1e6).toFixed(n<1e7?1:0)}M` : n>=1000 ? `${Math.round(n/1000)}k` : String(n);
const clock = (t,o={hour:'2-digit',minute:'2-digit'}) => new Date(t).toLocaleTimeString([],o), date = t => new Date(t).toLocaleDateString([],{day:'numeric',month:'short',...(new Date(t).getFullYear()!==new Date().getFullYear()&&{year:'numeric'})});
export const span = ms => { const m=Math.round(ms/60_000); return ms<60_000 ? `${Math.max(1,Math.round(ms/1000))}s` : m<60 ? `${m}m` : m<2880 ? `${m/60|0}h ${m%60}m` : `${Math.round(m/1440)} days`; };

const other = s => s.app && s.app!=='Claude Code';
export function createHistory({ post, hasKey, show, view, onchange, more=() => [] }) {
  const box=$('history'), dock=$('replay'), h={ open:false, replaying:false }; let query='', found=null, list=null, shown=PAGE, rec=null, who='', v=0, playing=false, speed=20, sig='', asked=0, hover=null, stepAt=-1;
  const ask = async (what,body) => { const r=await post('/history/'+what,body); if (r.ok) return r.json(); say(r.status===403?'Open the full link from npm start to see past sessions.':r.status===404?'That is not available. Restart npm start to update it.':'Past sessions could not be read. Is npm start still running?'); return null; };

  // ---- list and search ----
  const row = s => el('li',{},button('',() => openSession(s.id),{className:'past'}));
  function rows(items) {
    return el('ul',{className:'sessions'},...items.map(s => { const li=row(s); li.firstChild.append(el('b',{textContent:s.title}),el('small',{textContent:`${s.project}${other(s)?` · ${s.app}`:''} · ${date(s.to)} ${clock(s.to)} · ${count(s.tokens.written)} written${s.subagents?` · ${s.subagents} subagent${s.subagents>1?'s':''}`:''}`}));
      for (const f of s.found||[]) { const b=button('',() => openSession(s.id,f),{className:'match'}); b.append(el('small',{textContent:`${f.who}, ${date(f.at)} ${clock(f.at)}`}),el('span',{textContent:f.text})); li.append(b); }
      if (s.count>s.found?.length) li.append(el('p',{className:'hint',textContent:`${s.count-s.found.length} more in this session`})); return li; }));
  }
  const tokens = t => el('dl',{},...[['Written by agents',t.written],['New text read',t.fresh],['Read again from cache',t.reused]].flatMap(([k,n]) => [el('dt',{textContent:k}),el('dd',{textContent:count(n)})]));
  function results() {
    const to=$('results'); if (!to) return; if (!list) return to.replaceChildren(el('p',{textContent:'Reading past sessions…'}));
    if (found) return to.replaceChildren(el('p',{className:'hint',role:'status',textContent:found.hits.length?`${found.hits.length}${found.more?'+':''} session${found.hits.length===1?'':'s'} found`:'Nothing found. Every word has to appear in the same message or step.'}),rows(found.hits));
    to.replaceChildren(el('h3',{textContent:'Tokens, all sessions'}),tokens(list.tokens),el('h3',{textContent:`${list.sessions.length} sessions`}),rows(list.sessions.slice(0,shown)),...(list.sessions.length>shown?[button('Show more',() => { shown+=PAGE; results(); },{className:'wide'})]:[]));
  }
  async function search() {
    const n=++asked, q=query.trim(); if (!q) { found=null; return results(); } const r=await ask('search',{q}); if (n===asked && r) { found=r; results(); }
  }
  function home() {
    const top=el('div',{className:'head'},el('h2',{textContent:'History'}),button('Close',h.hide));
    if (!hasKey()) return refill(box,top,el('p',{textContent:'Past conversations are private. To see them, open the full link that npm start printed.'}));
    refill(box,top,el('input',{id:'findText',type:'search',placeholder:'Search messages and steps',label:'Search past sessions',maxLength:200,value:query,oninput:e => { query=e.target.value; clearTimeout(search.t); search.t=setTimeout(search,250); }}),el('div',{id:'results'})); results();
  }
  async function load() { const r=await ask('list'); if (r) { list=r; if (h.open && $('results')) results(); } else if ($('results')) $('results').replaceChildren(el('p',{textContent:'Past sessions could not be read.'})); }

  // ---- one session ----
  async function openSession(id, hit) {
    const r=await ask('session',{id}); if (!r) return; const next=new Recording(r); if (!next.main) return say('There is nothing to show in this session.');
    rec=next; who=hit?.agent && rec.agents.some(a => a.id===hit.agent) ? hit.agent : rec.main.id; playing=false; v=0; sig=''; dock.hidden=false; detail(); drawDock(); show();
    if (hit) seek(rec.position(hit.at)); else if (h.replaying) seek(0);
  }
  function detail() {
    const s=rec.session, most=Math.max(1,...rec.agents.map(a => a.tokens.written)), a=rec.agents.find(x => x.id===who); stepAt=-1;
    const table=el('table',{},el('caption',{textContent:'Tokens by agent'}),el('thead',{},el('tr',{},...['Agent','Written','New','Cache'].map(t => el('th',{textContent:t,scope:'col'})))),
      el('tbody',{},...rec.agents.map(x => { const bar=el('i'); bar.style.width=`${Math.max(1,x.tokens.written/most*100)}%`; return el('tr',{},el('th',{scope:'row'},el('span',{textContent:x.kind==='main'?'Main agent':x.name}),x.task&&el('small',{textContent:x.task}),el('small',{textContent:x.model||'Model not known'}),bar),...[x.tokens.written,x.tokens.fresh,x.tokens.reused].map(n => el('td',{textContent:count(n)}))); })));
    const pick=rec.agents.length>1 && el('label',{},'Agent',el('select',{id:'whoSteps',onchange:e => { who=e.target.value; detail(); }},...rec.agents.map(x => el('option',{value:x.id,textContent:x.kind==='main'?'Main agent':`${x.name}${x.task?`: ${x.task}`:''}`,selected:x.id===who}))));
    let day=''; const steps=el('ol',{id:'steps'},...rec.steps(a).flatMap(p => { const d=date(p.at), b=button('',() => seek(rec.position(p.at)),{className:p.failed?'bad':''}); b.dataset.at=p.at; b.append(el('time',{textContent:clock(p.at)}),el('span',{textContent:p.text})); const li=el('li',{},b); if (d===day) return [li]; day=d; return [el('li',{className:'day',textContent:d}),li]; }));
    refill(box,el('div',{className:'head'},button('All sessions',() => { home(); if (query) search(); }),el('span',{className:'grow'}),button('Close',h.hide)),el('h2',{textContent:s.title}),el('p',{textContent:`${s.project}${other(s)?` (${s.app})`:''}, ${date(s.from)} ${clock(s.from)} to ${date(s.to)===date(s.from)?'':date(s.to)+' '}${clock(s.to)}. Active for ${span(rec.worked)}.`}),
      h.replaying?null:button('Replay in the office',() => { seek(v); toggle(true); },{className:'wide go'}),h.replaying?null:el('div',{className:'act'},...more(s)),tokens(s.tokens),table,el('h3',{textContent:'Steps'}),pick,steps); mark();
  }
  /** Show which step the replay has reached. */
  function mark() {
    const all=box.querySelectorAll('#steps button'); if (!h.replaying || !all.length) return; const t=rec.time(v); let i=-1; while (i+1<all.length && +all[i+1].dataset.at<=t) i++;
    if (i===stepAt) return; all[stepAt]?.removeAttribute('aria-current'); all[i]?.setAttribute('aria-current','true'); stepAt=i; const o=$('steps'), b=all[i]; if (b && (b.offsetTop<o.scrollTop || b.offsetTop+b.offsetHeight>o.scrollTop+o.clientHeight)) o.scrollTop=b.offsetTop-o.clientHeight/3;   // moves the list only, not the whole panel
  }

  // ---- timeline ----
  let canvas, line, range, stamp, play, tip, live, bars=[];
  const X = p => PAD+p/rec.length*(canvas.clientWidth-PAD*2), P = x => Math.max(0,Math.min(rec.length,(x-PAD)/(canvas.clientWidth-PAD*2)*rec.length));
  function drawDock() {
    canvas=el('canvas'); line=el('div',{className:'needle'}); tip=el('div',{className:'tip',hidden:true}); stamp=el('b',{className:'stamp'}); play=button('Play',() => { if (!h.replaying || v>=rec.length) seek(v>=rec.length?0:v); toggle(!playing); },{className:'go'}); live=button('Close',h.stop);
    range=el('input',{type:'range',min:0,max:1000,step:1,value:0,label:'Position in the session',oninput:() => seek(range.value/1000*rec.length)});
    const speeds=chips(SPEEDS.map(s => [s,`${s}×`]),speed,s => { speed=s; [...speeds.children].forEach((b,i) => b.setAttribute('aria-pressed',SPEEDS[i]===s)); },'Speed');
    const names=el('div',{className:'lanes'},...rec.agents.map(a => el('span',{textContent:a.kind==='main'?'Main agent':a.name,title:a.task||a.name}))), plot=el('div',{className:'plot'},canvas,line);
    const key=el('div',{className:'legend'},...Object.entries(KINDS).map(([k,[n,c]]) => { const i=el('i',{className:k==='ask'?'ask':''}); i.style.background=c; return el('span',{},i,n); }),el('span',{},el('i',{className:'fail'}),'Failed'));
    dock.replaceChildren(el('div',{className:'bar'},play,speeds,stamp,el('span',{className:'grow'}),button('Details',() => { h.open=true; box.hidden=false; detail(); show(); }),live),el('div',{className:'tracks'},names,plot),el('div',{className:'under'},range),key,tip);
    plot.onpointerdown=e => { plot.setPointerCapture(e.pointerId); seek(P(e.offsetX)); }; plot.onpointermove=e => { hint(e); if (e.buttons) seek(P(e.offsetX)); }; plot.onpointerleave=() => { hover=null; tip.hidden=true; };
    paint(); place();
  }
  function paint() {
    if (!rec || dock.hidden) return; const w=canvas.clientWidth, H=rec.agents.length*LANE, r=Math.min(devicePixelRatio,2), g=canvas.getContext('2d'); canvas.width=w*r; canvas.height=H*r; canvas.style.height=H+'px'; g.scale(r,r); bars=[];
    for (const p of rec.pauses) { const x=X(p.v), e=X(p.v+15_000); g.fillStyle='#eef2f0'; g.fillRect(x,0,Math.max(1,e-x),H); }
    rec.agents.forEach((a,n) => {
      const y=n*LANE+4, h=LANE-8; g.fillStyle='#dfe6e3'; g.fillRect(PAD,y+h/2,w-PAD*2,1);
      for (const b of rec.bars(a)) { const x=X(rec.position(b.from)), e=Math.max(x+1.5,X(rec.position(b.to))), gap=e-x>4?1:0; g.fillStyle=KINDS[b.kind][1]; g.fillRect(x,y,e-x-gap,h); if (b.kind==='ask') { g.strokeStyle='#20303a'; g.lineWidth=1.5; g.strokeRect(x+.75,y+.75,Math.max(1,e-x-1.5-gap),h-1.5); } bars.push({...b,x,e,n}); }
      for (const f of rec.fails(a)) { const x=X(rec.position(f.at)); g.fillStyle='#c93418'; g.strokeStyle='#fff'; g.lineWidth=2; g.beginPath(); g.moveTo(x-5,y-3); g.lineTo(x+5,y-3); g.lineTo(x,y+5); g.closePath(); g.stroke(); g.fill(); bars.push({kind:'fail',text:f.text,from:f.at,to:f.at,x:x-5,e:x+5,n}); }
    });
  }
  function hint(e) {
    const x=e.offsetX, n=Math.floor(e.offsetY/LANE), near=bars.filter(b => b.n===n && x>=b.x-3 && x<=b.e+3), b=near.find(k => k.kind==='fail') || near.sort((p,q) => Math.abs((p.x+p.e)/2-x)-Math.abs((q.x+q.e)/2-x))[0], p=rec.pauses.find(q => P(x)>=q.v && P(x)<=q.v+15_000);
    if (!b && !p) { tip.hidden=true; return; } tip.hidden=false; tip.replaceChildren(el('b',{textContent:b?b.text:`Pause of ${span(p.gap)}`}),el('small',{textContent:b?`${clock(b.from,{hour:'2-digit',minute:'2-digit',second:'2-digit'})}${b.kind==='fail'?'':`, ${span(b.to-b.from)}`}`:'Shortened on this timeline'}));
    const r=dock.getBoundingClientRect(); tip.style.left=`${Math.max(4,Math.min(r.width-tip.offsetWidth-4,e.clientX-r.left-tip.offsetWidth/2))}px`; tip.style.top=`${canvas.getBoundingClientRect().top-r.top+n*LANE-tip.offsetHeight-6}px`;
  }
  function place() {
    if (!rec) return; line.style.transform=`translateX(${X(v)}px)`; if (document.activeElement!==range || playing) range.value=v/rec.length*1000; const t=rec.time(v), s=`${date(t)} ${clock(t,{hour:'2-digit',minute:'2-digit',second:'2-digit'})}`; if (stamp.textContent!==s) { stamp.textContent=s; range.setAttribute('aria-valuetext',s); } mark();
  }
  const toggle = on => { playing=on; play.textContent=on?'Pause':'Play'; };
  const push = jump => { const l=rec.at(rec.time(v)), s=JSON.stringify(l); if (jump || s!==sig) { sig=s; view(l,jump); } };
  function seek(p) { const first=!h.replaying; h.replaying=true; v=Math.max(0,Math.min(rec.length,p)); if (first) { live.textContent='Back to live'; if (h.open && $('steps')) detail(); onchange(); } push(true); place(); }

  /** Called on every frame. Returns how many times faster than usual animals should move. */
  h.tick = dt => { if (!h.replaying || !playing) return 1; v=Math.min(rec.length,v+dt*1000*speed); push(false); place(); if (v>=rec.length) toggle(false); return speed>=20?3:speed>=5?2:1; };
  h.now = () => rec.time(v); h.title = () => rec.session.title; h.height = () => dock.hidden?0:dock.offsetHeight+12;
  h.alert = n => { if (live && h.replaying) { live.textContent=n?`Back to live, ${n} need${n>1?'':'s'} you`:'Back to live'; live.classList.toggle('ask',n>0); } };
  h.show = () => { h.open=true; box.hidden=false; home(); show(); $('findText')?.focus({preventScroll:true}); if (hasKey()) load(); };
  h.hide = () => { h.open=false; box.hidden=true; show(); $('bHistory').focus({preventScroll:true}); };
  h.stop = () => { const was=h.replaying; h.replaying=playing=false; dock.hidden=true; rec=null; if (h.open) h.show(); else show(); if (was) onchange(); };
  let tall=0; new ResizeObserver(() => { const n=h.height(); if (rec && n!==tall) { tall=n; show(); } }).observe(dock);   // its buttons can wrap onto a new row
  h.resized = () => { if (rec) { paint(); place(); } };
  return h;
}

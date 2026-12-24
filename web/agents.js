// Starting agents from the office, chatting with them, and opening terminals.
import { $, el, button, refill, say } from './ui.js';
const STATE = { working:'Working', ready:'Waiting for your next message', ended:'Stopped', failed:'Something went wrong' };

export function createAgents({ post, hasKey, remote, isDemo, show, select }) {
  const box=$('starter'), talk=$('talk'), h={open:false}; let runs=new Map(), old=null, waiting='', shown='', drafts=new Map(), busy=false, lastApp='';
  const ask = async (what,body) => { const r=await post('/agents/'+what,body), o=r.json ? await r.json().catch(() => ({})) : {}; if (!r.ok && r.status!==404) say(o.error || (r.status===403?'Open the full link from npm start first.':'That did not work. Is npm start still running?')); return r.ok ? o : null; };

  // ---- the New agent panel ----
  async function panel() {
    const top=el('div',{className:'head'},el('h2',{textContent:old?'Continue session':'New agent'}),button('Close',h.hide));
    if (isDemo||!hasKey()) return refill(box,top,el('p',{textContent:isDemo?'The demo cannot start real agents. Open the office without the demo first.':'To start agents, open the full link that npm start printed.'}));
    let folders=[], openCode=[]; if (!old) { refill(box,top,el('p',{textContent:'Looking up your projects…'})); const o=await ask('folders'); if (!h.open||old) return; folders=o?.folders||[]; openCode=o?.openCode||[]; if (!folders.length&&!openCode.length) return refill(box,top,el('p',{textContent:'No project folders yet. Use Claude Code or OpenCode in a project once, and it will be listed here.'})); }
    const apps=[folders.length&&'Claude Code',openCode.length&&'OpenCode'].filter(Boolean); let app=old?old.app||'Claude Code':apps.includes(lastApp)?lastApp:apps[0];
    const where=!old && el('select',{id:'newFolder'}), hint=el('p',{className:'hint'}), pick=apps.length>1 && el('select',{id:'newApp',onchange:e => { lastApp=app=e.target.value; fill(); }},...apps.map(a => el('option',{value:a,textContent:a,selected:a===app}))), name=!old && el('input',{id:'newName',maxLength:60,placeholder:'Optional'}), text=el('textarea',{id:'newText',rows:6,maxLength:50000}), note=el('p',{className:'now ask',id:'newNote',hidden:true,role:'alert'});
    const fill=() => { const was=where&&where.value, list=app==='OpenCode'?openCode:folders; if (where) { where.replaceChildren(...list.map(f => el('option',{value:f.folder,textContent:`${f.name} (${f.folder})`}))); if (list.some(f => f.folder===was)) where.value=was; } hint.textContent=(app==='OpenCode'?'It uses the model and account set in OpenCode. The first start can take a minute.':'It uses your Claude plan.')+' It asks here before risky steps, and stops when the office closes.'; };
    const go=button('Start',async () => {
      if (busy) return; busy=go.disabled=true; go.textContent='Starting…'; note.hidden=true; const o=await ask(old?'resume':'start',old?{id:old.id,text:text.value}:{app,folder:where.value,name:name.value,text:text.value}); busy=false; if (o) { waiting=o.id; check(); } else { go.disabled=false; go.textContent='Start'; }
    },{className:'go'});
    fill(); refill(box,top,pick&&el('label',{},'Agent',pick),old?el('p',{textContent:old.title}):el('label',{},'Project folder',where),name&&el('label',{},'Name',name),el('label',{},old?'Next message':'What should it do?',text),note,el('div',{className:'act'},go),hint); text.focus({preventScroll:true});
  }
  /** Move on once a new agent has walked in, or say why it did not. */
  function check(list=[]) {
    if (!waiting) return; const r=runs.get(waiting); if (r?.status==='failed'||r?.status==='ended') { waiting=''; const n=$('newNote'), go=box.querySelector('.go'); if (n) { n.hidden=false; n.textContent=r.error||'It stopped before it could start.'; } if (go) { go.disabled=false; go.textContent='Start'; } if (r.open) post('/agents/stop',{id:r.id}); }
    else if (list.some(a => a.id===waiting)) { const id=waiting; waiting=''; if (h.open) h.hide(); select(id); }
  }

  // ---- chat on an agent's card ----
  const lines=el('div',{className:'lines',tabIndex:0,label:'Conversation',role:'log'}), state=el('p',{className:'hint',role:'status'}), input=el('textarea',{id:'sayText',rows:2,maxLength:50000,label:'Message',placeholder:'Message this agent'});
  const send=button('Send',async () => { const id=h.id, text=input.value; if (!text.trim()||send.disabled) return; send.disabled=true; const o=await ask('say',{id,text}); send.disabled=false; if (o) { drafts.delete(id); if (h.id===id) input.value=''; } },{className:'go'});
  const stop=button('Stop',async () => { if (stop.textContent==='Stop') { stop.textContent='Really stop?'; clearTimeout(stop.t); stop.t=setTimeout(() => stop.textContent='Stop',4000); return; } stop.textContent='Stop'; if (await ask('stop',{id:h.id})) say('Stopped'); });
  input.oninput=() => drafts.set(h.id,input.value); input.onkeydown=e => { if (e.key==='Enter'&&!e.shiftKey&&!e.isComposing) { e.preventDefault(); send.click(); } }; talk.append(lines,state,input,el('div',{className:'act'},send,stop));
  h.card = a => {
    const r=a && hasKey() && runs.get(a.id), on=!!r?.open; talk.hidden=!on; $('bTerm').hidden=!(a && a.kind==='main' && !a.info.app && hasKey() && !remote && !isDemo); if (!on) { shown=''; return; }
    if (h.id!==a.id) { h.id=a.id; input.value=drafts.get(a.id)||''; stop.textContent='Stop'; } state.textContent=r.error||STATE[r.status]; const sig=`${r.id} ${r.seq}`; if (sig===shown) return; shown=sig;
    post('/agents/talk',{id:a.id}).then(async x => { if (!x.ok||shown!==sig) return; const {talk:t}=await x.json(); lines.replaceChildren(...t.map(m => el('div',{className:m.who==='You'?'you':''},el('b',{textContent:m.who}),el('span',{textContent:m.text})))); lines.scrollTop=lines.scrollHeight; });
  };
  h.terminal = async (id,resume=false) => { if (await ask('terminal',{id,resume})) say('Opened in Windows Terminal'); };
  h.receive = data => { runs=new Map((data.runs||[]).map(r => [r.id,r])); check(data.agents); };
  h.show = session => { old=session||null; waiting=''; h.open=true; box.hidden=false; show(); panel(); };
  h.hide = () => { h.open=false; box.hidden=true; show(); };
  return h;
}

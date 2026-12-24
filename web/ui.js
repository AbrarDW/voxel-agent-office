// Small helpers for building the page. Text always goes in as text, never as HTML.
export const $ = id => document.getElementById(id);
export const el = (tag, props={}, ...kids) => { const {label,pressed,...p}=props, e=Object.assign(document.createElement(tag),p); if (label) e.setAttribute('aria-label',label); if (pressed!==undefined) e.setAttribute('aria-pressed',pressed); e.append(...kids.filter(k => k!=null && k!==false)); return e; };
export const button = (textContent, onclick, props={}) => el('button',{type:'button',textContent,onclick,...props});
export const keep = { get: k => { try { return localStorage[k]; } catch {} }, set: (k,v) => { try { localStorage[k]=v; } catch {} } };
export const say = t => { $('msg').textContent=t; clearTimeout(say.t); say.t=setTimeout(() => $('msg').textContent='',6000); };
/** A row of colour choices. */
export const swatches = (list, now, pick, label) => el('div',{className:'swatches',role:'group',label},...list.map(([value,colour,name]) => { const b=button('',() => pick(value),{label:name,title:name,pressed:value===now}); b.style.background=colour; return b; }));
export const chips = (list, now, pick, label) => el('div',{className:'chips',role:'group',label},...list.map(([value,name]) => button(name,() => pick(value),{pressed:value===now})));
/** Rebuild a panel without losing keyboard focus or scroll position. */
export function refill(box, ...kids) {
  const f=document.activeElement, path=box.contains(f) ? [...box.querySelectorAll('button,input,select')].indexOf(f) : -1, top=box.scrollTop;
  box.replaceChildren(...kids.filter(k => k!=null && k!==false)); box.scrollTop=top; if (path>=0) box.querySelectorAll('button,input,select')[path]?.focus({preventScroll:true});
}

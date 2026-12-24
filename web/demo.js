// Made-up agents for trying the office without a session: open /?demo
const A=(id,name,rest)=>({id,kind:'main',name,project:'demo-shop',mode:'work',needs:false,place:'desk',model:'demo',tokens:64000,log:[],...rest});
const does=[['desk','Editing cart.ts'],['library','Reading checkout.tsx'],['servers','Running the tests'],['web','Searching the web: css grid'],['board','Updating the plan']];
export function demo(send) {
  let n=0; const act=i=>{ const [place,text]=does[i%does.length]; return {place,text,log:[{text,at:Date.now()}]}; };
  const go=()=>{ const c=n%60, list=[A('m1','Checkout redesign',{...act(n/9|0)}), A('m2','Database cleanup',c<25?{text:'Has a question for you',needs:true}:{...act((n/11|0)+2)}), A('m3','Docs refresh',{place:'lounge',mode:'rest',text:'Finished'})];
    if (c>3&&c<40) list.push({...A('s1','Explore',act((n/8|0)+1)),kind:'sub',parent:'m1',task:'Find where totals are calculated'}); if (c>8&&c<48) list.push({...A('s2','Test runner',act((n/10|0)+2)),kind:'sub',parent:'m1',task:'Run the cart tests'});
    send({agents:list}); n++; };
  go(); setInterval(go,1000);
}
/** Two made-up past sessions, answering like the real server does. */
function past() {
  const steps=[['library','Reading checkout.tsx',40],['library','Searching for “total”',15],['desk','Editing cart.ts',70],['servers','Running the tests',90],['board','Updating the plan',10],['web','Searching the web: css grid',35],['desk','Writing cart.test.ts',80],['servers','Running the tests',60]];
  const make=(id,title,start,loops,subs) => {
    const work=(t,n,shift) => { const out=[[t,'desk','Reading a new message','think',0,20000,'']]; for (let i=0;i<n;i++) { const [p,x,s]=steps[(i+shift)%steps.length]; t+=8000; out.push([t,p,x,'work',0,20000+i*3000,'']); t+=s*1000; out.push([t,p,'Thinking','think',0,20000+i*3000,i%7===3?`Failed: ${x}`:'']); } out.push([t+4000,'lounge','Finished','rest',0,20000+n*3000,'']); return out; };
    const first=work(start,8*loops,0), again=work(first.at(-1)[0]+7_200_000,6,3), T=k => ({fresh:210000*k,written:38000*k,reused:4100000*k}), agents=[{id,kind:'main',name:title,project:'demo-shop',model:'demo',tokens:T(3),changes:[...first,...again]}];
    for (let i=0;i<subs;i++) agents.push({id:id+'-s'+i,kind:'sub',parent:id,name:['Explore','Test runner'][i%2],task:['Find where totals are calculated','Run the cart tests'][i%2],project:'demo-shop',model:'demo',tokens:T(1),changes:work(start+60000+i*50000,5,i*3)});
    return {id,title,project:'demo-shop',from:start,to:again.at(-1)[0],prompts:2,subagents:subs,tokens:T(3+subs),agents};
  };
  return [make('p1','Fix the cart total',Date.now()-26*3_600_000,1,2),make('p2','Add a wish list',Date.now()-75*3_600_000,3,0)];
}
let made;
export async function demoHistory(url, body={}) {
  made ||= past(); const brief=({agents,...s}) => s, reply=o => ({ok:true,status:200,json:async () => o});
  if (url.endsWith('list')) return reply({sessions:made.map(brief),tokens:made.reduce((t,s) => ({fresh:t.fresh+s.tokens.fresh,written:t.written+s.tokens.written,reused:t.reused+s.tokens.reused}),{fresh:0,written:0,reused:0})});
  if (url.endsWith('session')) return reply(made.find(s => s.id===body.id));
  const words=body.q.toLowerCase().split(/\s+/), has=t => words.every(w => t.toLowerCase().includes(w));
  return reply({more:false,hits:made.map(s => { const f=s.agents.flatMap(a => a.changes.filter(c => c[3]==='work'&&has(c[2])).map(c => ({agent:a.id,at:c[0],who:'Step',text:c[2]}))); return {...brief(s),count:f.length,found:f.slice(0,3)}; }).filter(s => s.count||has(s.title))});
}

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Watcher } from '../server/watch.js';
import { History } from '../server/history.js';
import { createServer } from '../server/index.js';
import { Recording } from '../web/replay.js';
import { Office } from '../web/office.js';
const T0=Date.parse('2026-12-01T10:00:00Z'), iso=s => new Date(T0+s*1000).toISOString();
const user=(s,text,x={}) => ({type:'user',timestamp:iso(s),cwd:'/w/shop',message:{content:text},...x}), use=(s,id,name,input,mid='m'+id) => ({type:'assistant',timestamp:iso(s),message:{id:mid,model:'claude-x',usage:{input_tokens:10,output_tokens:5,cache_read_input_tokens:100,cache_creation_input_tokens:20},content:[{type:'tool_use',id,name,input}]}});
const done=(s,id,bad) => ({type:'user',timestamp:iso(s),message:{content:[{type:'tool_result',tool_use_id:id,is_error:bad,content:'secretoutput'}]}}), reply=(s,mid,text) => ({type:'assistant',timestamp:iso(s),message:{id:mid,model:'claude-x',stop_reason:'end_turn',usage:{input_tokens:1,output_tokens:7},content:[{type:'text',text}]}});
const lines=a => a.map(o => JSON.stringify(o)).join('\n')+'\n';
function setup(t) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'office-hist-')), dir=path.join(root,'projects','p'); t.after(() => fs.rmSync(root,{recursive:true,force:true})); fs.mkdirSync(path.join(dir,'a','subagents'),{recursive:true});
  fs.writeFileSync(path.join(dir,'a.jsonl'),lines([user(0,'Fix the Cart total <system-reminder>hiddenword</system-reminder>'),use(5,'t1','Read',{file_path:'/w/cart.ts'}),use(5,'t2','Agent',{subagent_type:'Explore'},'mt1'),done(65,'t1'),done(66,'t2',true),reply(70,'r1','All fixed now'),user(7270,'Thanks'),reply(7275,'r2','Welcome')]));
  fs.writeFileSync(path.join(dir,'a','subagents','agent-s1.jsonl'),lines([user(10,'Look for totals'),use(12,'u1','Grep',{pattern:'total'}),done(20,'u1'),reply(30,'q1','Found it')])); fs.writeFileSync(path.join(dir,'a','subagents','agent-s1.meta.json'),JSON.stringify({agentType:'Explore',description:'Find totals',toolUseId:'t2'}));
  fs.writeFileSync(path.join(dir,'b.jsonl'),lines([user(0,'Fix the Cart total'),use(5,'t1','Read',{file_path:'/w/cart.ts'}),{type:'custom-title',customTitle:'A fork'},user(9000,'Something else')]));
  return {root,dir,h:new History(new Watcher(root))};
}
test('tokens count each reply once, and copied messages once in the total', async t => {
  const {h}=setup(t), l=await h.list(); assert.deepEqual(l.sessions.map(s => [s.id,s.title]),[['b','A fork'],['a','Fix the Cart total']]);
  assert.deepEqual(l.sessions[1].tokens,{fresh:30+1+1+30+1,written:5+7+7+5+7,reused:200}); assert.deepEqual(l.sessions[0].tokens,{fresh:30,written:5,reused:100}); assert.deepEqual(l.tokens,l.sessions[1].tokens);
});
test('search finds messages, steps and titles, but not tool output or added text', async t => {
  const {h}=setup(t), ids=async q => (await h.search(q)).hits.map(s => s.id);
  assert.deepEqual(await ids('CART total'),['b','a']); assert.deepEqual(await ids('all fixed'),['a']); assert.deepEqual(await ids('look totals'),['a']); assert.deepEqual(await ids('fork'),['b']); assert.deepEqual(await ids('reading cart.ts'),['b','a']);
  for (const q of ['secretoutput','hiddenword','',' ']) assert.deepEqual(await ids(q),[]); assert.equal((await h.search('look totals')).hits[0].found[0].who,'Brief for Explore');
});
test('grown, rewritten and deleted logs are picked up', async t => {
  const {h,dir}=setup(t); await h.list(); fs.appendFileSync(path.join(dir,'b.jsonl'),lines([reply(9010,'z','Purple')])); assert.equal((await h.search('purple')).hits.length,1);
  fs.writeFileSync(path.join(dir,'b.jsonl'),lines([user(1,'Short')])); assert.equal((await h.search('purple')).hits.length,0); assert.equal((await h.session('b')).tokens.written,0); fs.rmSync(path.join(dir,'b.jsonl')); assert.equal((await h.list()).sessions.length,1); assert.equal(await h.session('../a'),null);
});
test('a recording shortens pauses, and time maps both ways', async t => {
  const {h}=setup(t), r=new Recording(await h.session('a')); assert.equal(r.pauses.length,1); assert.equal(r.pauses[0].gap,7200_000); assert.ok(r.length<120_000);
  for (const s of [0,5,33,70,7272]) assert.ok(Math.abs(r.time(r.position(T0+s*1000))-T0-s*1000)<2); let last=-1; for (let p=0;p<=r.length;p+=500) { assert.ok(r.time(p)>=last); last=r.time(p); }
  assert.deepEqual(r.fails(r.main).map(f => f.text),['Failed: Briefing Explore']); assert.ok(r.steps(r.main).some(s => s.text==='Reading cart.ts'));
});
test('a replay looks like the live office', async t => {
  const {h}=setup(t), r=new Recording(await h.session('a')), at=s => r.at(T0+s*1000).map(a => `${a.kind} ${a.place} ${a.text}`);
  assert.deepEqual(at(15),['main desk Briefing Explore','sub library Searching for “total”']); assert.equal(at(40).length,1); assert.deepEqual(at(100),['main lounge Finished']); assert.equal(r.at(T0+15000)[1].parent,'a');
  const o=new Office(); for (let p=0;p<=r.length;p+=100) { o.sync(r.at(r.time(p))); o.step(.1); } assert.equal(o.agents.filter(a => !a.leaving).length,1);
});
test('past sessions need the private key and our own page', async t => {
  const {root}=setup(t), places={office:root,config:path.join(root,'hook.json'),settings:path.join(root,'settings.json'),script:path.join(root,'x.mjs')}, server=createServer(new Watcher(root),{key:'k',places}); await new Promise(r => server.listen(0,'127.0.0.1',r)); t.after(() => { server.closeAllConnections(); server.close(); });
  const url=`http://localhost:${server.address().port}`, go=(what,headers,body={}) => fetch(`${url}/history/${what}`,{method:'POST',headers,body:JSON.stringify(body)}), mine={origin:url,'x-office-key':'k'};
  for (const w of ['list','search','session']) { assert.equal((await go(w,{origin:url})).status,403); assert.equal((await go(w,{origin:'https://evil.example','x-office-key':'k'})).status,403); }
  assert.equal((await (await go('list',mine)).json()).sessions.length,2); assert.equal((await go('session',mine,{id:'nope'})).status,404); assert.equal((await (await go('session',mine,{id:'a'})).json()).agents.length,2);
});

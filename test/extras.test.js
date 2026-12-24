import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { qr, errorCodes, formatBits, versionBits, MASKS } from '../web/qr.js';
import { Runs, terminalCommand } from '../server/runs.js';
import { CodexWatcher, describeCodex } from '../server/codex.js';
import { savePhone, phoneHost } from '../server/phone.js';
import { Watcher } from '../server/watch.js';
import { History } from '../server/history.js';
import { createServer } from '../server/index.js';
const temp = t => { const d=fs.mkdtempSync(path.join(os.tmpdir(),'office-x-')); t.stops=[]; t.after(async () => { for (const f of t.stops) f(); await until(() => { try { fs.rmSync(d,{recursive:true,force:true}); return true; } catch { return false; } }); }); return d; }, until = async f => { for (let i=0;i<400;i++) { const v=await f(); if (v) return v; await new Promise(r => setTimeout(r,20)); } throw new Error('Timed out'); };

test('QR parts match the published reference values', () => {
  assert.deepEqual(errorCodes([32,91,11,120,209,114,220,77,67,64,236,17,236,17,236,17],10),[196,35,39,119,235,215,231,226,93,23]);
  assert.equal(formatBits(0,1).toString(2).padStart(15,'0'),'111011111000100'); assert.equal(formatBits(0,0).toString(2).padStart(15,'0'),'101010000010010'); assert.equal(versionBits(7).toString(2).padStart(18,'0'),'000111110010010100');
});
test('a QR code can be read back at every size', () => {
  const blocks=[0,1,1,1,1,1,2,2,2,2], ec=[0,7,10,15,20,26,18,20,24,30], total=[0,26,44,70,100,134,172,196,242,292], al=[0,0,18,22,26,30,34,38,42,46]; const seen=new Set();
  for (let len=1;len<=230;len+=7) {
    const text='https://x.ts.net/#key='.padEnd(len,'aZ9_-').slice(0,len), g=qr(text), N=g.length, v=(N-17)/4; seen.add(v);
    let f=''; for (let i=14;i>=0;i--) f+=+(i<8 ? g[8][N-1-i] : g[8][i<9?7:14-i]); const mask=[0,1,2,3,4,5,6,7].find(m => formatBits(m).toString(2).padStart(15,'0')===f); assert.notEqual(mask,undefined);
    const mids=v<2?[]:v<7?[6,al[v]]:[6,(6+al[v])/2,al[v]], fixed=(r,c) => r===6||c===6||(r<9&&c<9)||(r<9&&c>=N-8)||(r>=N-8&&c<9)||(v>6&&((r<6&&c>=N-11)||(c<6&&r>=N-11)))||mids.some(a => mids.some(b => !((a===6&&b===6)||(a===6&&b===al[v])||(a===al[v]&&b===6))&&Math.abs(r-a)<3&&Math.abs(c-b)<3));
    let bits='', up=true; for (let c=N-1;c>0;c-=2) { if (c===6) c--; for (let i=0;i<N;i++) { const r=up?N-1-i:i; for (const x of [c,c-1]) if (!fixed(r,x)) bits+=+(g[r][x]!==(MASKS[mask](r,x)===0)); } up=!up; }
    const all=bits.match(/.{8}/g).slice(0,total[v]).map(b => parseInt(b,2)), B=blocks[v], per=(total[v]-B*ec[v])/B, data=[]; for (let b=0;b<B;b++) { const d=Array.from({length:per},(_,i) => all[i*B+b]), e=Array.from({length:ec[v]},(_,i) => all[per*B+i*B+b]); assert.deepEqual(errorCodes(d,ec[v]),e); data.push(...d); }
    const s=data.map(b => b.toString(2).padStart(8,'0')).join(''), n=parseInt(s.slice(4,12),2); assert.equal(s.slice(0,4),'0100'); assert.equal(Buffer.from(Array.from({length:n},(_,i) => parseInt(s.slice(12+i*8,20+i*8),2))).toString(),text);
  }
  assert.equal(seen.size,9); assert.throws(() => qr('x'.repeat(231)));
});

const FAKE=`let b='';process.stdin.on('data',d=>{b+=d;const l=b.split('\\n');b=l.pop();for(const x of l){const t=JSON.parse(x).message.content[0].text;if(t==='crash'){console.error('boom');process.exit(3)}if(t==='login'){console.log(JSON.stringify({type:'result',is_error:true,result:'Not logged in · Please run /login'}));continue}if(t==='hang')continue;console.log(JSON.stringify({type:'assistant',message:{content:[{type:'text',text:'You said '+t+' '+process.argv.slice(2).filter(a=>/name|resume|manual/.test(a)).join(' ')}]}}));console.log(JSON.stringify({type:'result',result:'ok'}))}});process.stdin.on('end',()=>process.exit(0))`;
const fakeRuns = d => { const f=path.join(d,'fake.cjs'); fs.writeFileSync(f,FAKE); return new Runs({bin:process.execPath,args:[f]}); };
test('agents start, chat, fail clearly, stop, and always ask first', async t => {
  const d=temp(t), r=fakeRuns(d), get=id => r.list().find(x => x.id===id); t.stops.push(() => r.stopAll());
  const id=r.start({folder:d,text:' hi ',name:'--evil "x"'}); await until(() => get(id).status==='ready'); assert.deepEqual(r.talk(id),[{who:'You',text:'hi'},{who:'Claude',text:'You said hi manual --name=evil "x"'}]);
  r.message(id,'more'); assert.equal(get(id).status,'working'); await until(() => get(id).status==='ready'); assert.throws(() => r.message(id,'  ')); assert.throws(() => r.start({folder:d,text:'x',resume:id}),/already/);
  r.message(id,'login'); await until(() => get(id).status==='failed'); assert.match(get(id).error,/signed out/); r.stop(id); await until(() => !get(id).open); assert.throws(() => r.message(id,'x'),/no longer/);
  const c=r.start({folder:d,text:'crash'}); await until(() => !get(c).open); assert.equal(get(c).error,'boom'); const h=r.start({folder:d,text:'hang'}); r.stop(h); await until(() => !get(h).open); assert.equal(get(h).status,'ended');
  const n=new Runs({bin:path.join(d,'missing')}); const m=n.start({folder:d,text:'x'}); await until(() => n.list()[0].status==='failed'); assert.ok(m);
});
test('terminal commands cannot be split or hijacked', () => {
  const find=n => `C:\\bin\\${n}.exe`; assert.deepEqual(terminalCommand('C:\\a;calc',null,{platform:'win32',find}),['C:\\bin\\wt.exe',['-d','C:\\a\\;calc']]); assert.deepEqual(terminalCommand('C:\\a','ID',{platform:'win32',find})[1],['-d','C:\\a','C:\\bin\\claude.exe','--resume','ID']); assert.equal(terminalCommand('/a',null,{platform:'win32',find:() => null}),null);
});

const serve = async (t,opt={}) => { const d=temp(t), places={claude:d,office:path.join(d,'o'),config:path.join(d,'o','hook.json'),settings:path.join(d,'settings.json'),script:path.join(d,'o','x.mjs')}, s=createServer(new Watcher(d),{key:'secret',places,runs:fakeRuns(d),...opt}); await new Promise(r => s.listen(0,'127.0.0.1',r)); t.stops.push(() => { s.closeAllConnections(); s.close(); }); return {d,places,port:s.address().port}; };
const call = (port,method,url,headers={},body) => new Promise((ok,no) => { const q=http.request({host:'127.0.0.1',port,method,path:url,headers},r => { if (r.headers['content-type']==='text/event-stream') { r.destroy(); return ok({status:r.statusCode,headers:r.headers}); } let b=''; r.on('data',x => b+=x).on('end',() => ok({status:r.statusCode,headers:r.headers,body:b})); }).on('error',no); q.end(body); });
test('the phone gets in only through its own address and with the key', async t => {
  const {places,port}=await serve(t), H='pc.tail1.ts.net', far={host:H,'x-forwarded-for':'100.1.1.1'}, st=async (...a) => (await call(port,...a)).status;
  assert.equal(await st('GET','/',far),403); assert.equal(await st('GET','/',{host:H}),403); savePhone(H,places); assert.equal(phoneHost(places),H);
  assert.equal(await st('GET','/',far),200); assert.equal(await st('GET','/',{host:H}),403); assert.equal(await st('GET','/',{...far,host:'localhost'}),403); assert.equal(await st('GET','/',{...far,host:'evil.ts.net'}),403);
  for (const u of ['/events','/office']) assert.equal(await st('GET',u,far),403); assert.equal(await st('POST','/hook',far,'{}'),403); assert.equal(await st('POST','/office',{...far,origin:`https://${H}`},'{}'),403); assert.equal(await st('POST','/check',{...far,origin:`https://${H}`,'x-office-key':'no'}),403); assert.equal(await st('POST','/check',{...far,origin:`http://${H}`,'x-office-key':'secret'}),403);
  const r=await call(port,'POST','/check',{...far,origin:`https://${H}`,'x-office-key':'secret'}), c=r.headers['set-cookie'][0]; assert.equal(r.status,200); assert.match(c,/HttpOnly; Secure; SameSite=Strict/); for (const u of ['/events','/office']) assert.equal(await st('GET',u,{...far,cookie:c.split(';')[0]}),200);
});
test('starting agents needs the key and a known folder', async t => {
  const opened=[], {d,port}=await serve(t,{terminal:async (...a) => { opened.push(a); }}), id='11111111-2222-3333-4444-555555555555', work=path.join(d,'work'), h={host:'localhost',origin:'http://localhost','x-office-key':'secret'}, go=async (u,b,x=h) => { const r=await call(port,'POST','/agents/'+u,x,JSON.stringify(b)); return [r.status,r.body&&JSON.parse(r.body)]; };
  fs.mkdirSync(work); fs.mkdirSync(path.join(d,'sessions')); fs.mkdirSync(path.join(d,'projects','p'),{recursive:true}); fs.writeFileSync(path.join(d,'projects','p',id+'.jsonl'),JSON.stringify({type:'user',timestamp:new Date().toISOString(),cwd:work,message:{content:'old'}})+'\n');
  for (const u of ['folders','start','say','stop','talk','resume','terminal']) assert.equal((await go(u,{},{host:'localhost',origin:'http://localhost'}))[0],403); assert.equal((await go('start',{},{...h,origin:'https://evil.example'}))[0],403);
  assert.deepEqual((await go('folders',{}))[1].folders,[{folder:work,name:'work'}]); assert.equal((await go('start',{folder:d,text:'x'}))[0],400); assert.equal((await go('terminal',{id:'../x'}))[0],404);
  assert.equal((await go('terminal',{id}))[0],200); assert.equal((await go('terminal',{id,resume:true}))[0],200); assert.deepEqual(opened,[[work,''],[work,id]]);
  const [s,o]=await go('start',{folder:work,text:'hello'}); assert.equal(s,200); await until(async () => (await go('talk',{id:o.id}))[1].talk.length===2); assert.equal((await go('resume',{id,text:'on'}))[0],200); assert.equal((await go('resume',{id,text:'on'}))[0],400);
});

test('Codex sessions show up, with subagents, history and tokens', async t => {
  const d=temp(t), now=Date.now(), a='aaaaaaaa-0000-4000-8000-000000000001', b='aaaaaaaa-0000-4000-8000-000000000002', dir=path.join(d,'sessions','2026','12','24'); fs.mkdirSync(dir,{recursive:true}); let n=0; const L=(type,payload) => JSON.stringify({timestamp:new Date(now-60000+1000*n++).toISOString(),type,payload})+'\n', file=(id,...l) => fs.writeFileSync(path.join(dir,`rollout-2026-12-24T10-00-00-${id}.jsonl`),l.join(''));
  const start=[L('session_meta',{id:a,cwd:'/w/shop'}),L('turn_context',{model:'gpt-x',cwd:'/w/shop'}),L('event_msg',{type:'user_message',message:'Fix the basket'}),L('response_item',{type:'function_call',name:'exec_command',arguments:'{"cmd":"npm test"}',call_id:'1'})];
  file(a,...start); file(b,L('session_meta',{id:b,cwd:'/w/shop',parent_thread_id:a,agent_nickname:'Ada'}),L('response_item',{type:'custom_tool_call',name:'apply_patch',input:'*** Begin Patch\n*** Update File: src/a.js\n',call_id:'9'}));
  const w=new CodexWatcher(d), [x,y]=w.poll().sort((p,q) => p.kind<q.kind?-1:1); assert.deepEqual([x.name,x.place,x.text,x.project,x.model,x.app],['Fix the basket','servers','Running npm test','shop','gpt-x','Codex']); assert.deepEqual([y.kind,y.parent,y.name,y.text],['sub',a,'Ada','Editing a.js']);
  fs.appendFileSync(path.join(dir,`rollout-2026-12-24T10-00-00-${a}.jsonl`),L('response_item',{type:'function_call_output',call_id:'1',output:'Process exited with code 2\n'})+L('event_msg',{type:'token_count',info:{total_token_usage:{input_tokens:100,cached_input_tokens:60,output_tokens:9},last_token_usage:{input_tokens:50}}})+L('event_msg',{type:'agent_message',message:'All sorted'})+L('event_msg',{type:'task_complete'})+L('future_thing',{a:1})+'null\n');
  const z=w.poll().find(q => q.id===a); assert.equal(z.mode,'rest'); assert.equal(z.tokens,50); assert.ok(z.log.some(l => l.failed));
  const h=new History(new Watcher(path.join(d,'none')),[w]), l=await h.list(); assert.equal(l.sessions.length,1); assert.deepEqual([l.sessions[0].app,l.sessions[0].title,l.sessions[0].subagents],['Codex','Fix the basket',1]); assert.deepEqual(l.tokens,{fresh:40,written:9,reused:60}); assert.equal((await h.search('sorted')).hits[0].found[0].who,'Codex'); assert.deepEqual(await h.folders(),[]); assert.equal((await h.session(a)).agents.length,2);
  assert.equal(describeCodex('shell',{command:['bash','-lc','ls -la']}).text,'Running ls -la'); assert.equal(new CodexWatcher(d,{now:() => now+3_600_000}).poll().length,0);
});

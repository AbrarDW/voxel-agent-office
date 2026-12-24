import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { OpenCodeRuns, asksFirst, findOpenCode, isOpenCodeId } from '../server/opencode-runs.js';
import { VoxelAgentOffice } from '../hook/office-opencode.js';
import { createServer } from '../server/index.js';
import { Watcher } from '../server/watch.js';
import { places } from '../server/hooks.js';
const until = async f => { for (let i = 0; i < 400; i++) { const v = await f(); if (v) return v; await new Promise(r => setTimeout(r, 20)); } throw new Error('Timed out'); };
/** A stand-in for `opencode serve` that answers the same addresses. */
const FAKE = `const http=require('http');if(process.env.BOOM){console.error('no luck');process.exit(2)}const want='Basic '+Buffer.from('opencode:'+process.env.OPENCODE_SERVER_PASSWORD).toString('base64'),out=new Set();let n=0;const names=new Map();
const send=(type,properties)=>{for(const r of out)r.write('data: '+JSON.stringify({payload:{type,properties}})+'\\n\\n')};
http.createServer((q,r)=>{let b='';q.on('data',d=>b+=d).on('end',()=>{const u=new URL(q.url,'http://x').pathname,j=(o,c=200)=>{r.writeHead(c);r.end(JSON.stringify(o))};if(q.headers.authorization!==want)return j({},401);
if(u==='/global/event'){r.writeHead(200,{'content-type':'text/event-stream'});out.add(r);r.write('data: {"payload":{"type":"server.connected"}}\\n\\n');return}
if(u==='/agent')return j([{name:'build',permission:[{permission:'*',pattern:'*',action:process.env.LOOSE?'allow':'ask'}]}]);
if(u==='/session'){const id='ses_fake0000'+(++n);names.set(id,JSON.parse(b).title);return j({id})}
const id=u.split('/')[2];if(u.endsWith('/abort')){send('session.error',{sessionID:id,error:{name:'MessageAbortedError'}});return j(true)}
if(u.endsWith('/prompt_async')){const t=JSON.parse(b).parts[0].text;r.writeHead(204);r.end();send('session.status',{sessionID:id,status:{type:'busy'}});if(t==='hang')return;if(t==='die')process.exit(4);if(t==='retry')return send('session.status',{sessionID:id,status:{type:'retry',message:'too busy'}});
if(t==='bad')send('session.error',{sessionID:id,error:{name:'X',data:{message:'no model'}}});else{const part={id:'p'+(++n),sessionID:id,type:'text',text:'You said '+t+' in '+new URL(q.url,'http://x').searchParams.get('directory').split(/[\\\\/]/).pop()+' as '+names.get(id)};send('message.part.updated',{part});for(const k of [1,2])send('message.part.updated',{part:{...part,time:{end:1}}})}send('session.status',{sessionID:id,status:{type:'idle'}});return}j({},404)})}).listen(+process.argv[process.argv.indexOf('--port')+1],'127.0.0.1',()=>console.log('opencode server listening on http://127.0.0.1:'+process.argv[process.argv.indexOf('--port')+1]));`;
function setup(t, more = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'office-ocr-')), f = path.join(d, 'fake.cjs'), work = path.join(d, 'work'); fs.writeFileSync(f, FAKE); fs.mkdirSync(work); const r = new OpenCodeRuns({ bin: process.execPath, args: [f], folder: path.join(d, 'office'), env: { ...process.env, ...more } });
  t.after(async () => { r.stopAll(); await until(() => { try { fs.rmSync(d, { recursive: true, force: true }); return true; } catch { return false; } }); }); return { d, work, r, get: id => r.list().find(x => x.id === id) };
}
test('OpenCode agents start, chat, fail clearly, stop and carry on', async t => {
  const { d, work, r, get } = setup(t); fs.mkdirSync(path.join(d, 'office')); fs.writeFileSync(path.join(d, 'office', 'opencode-run-99999999-ab.json'), ''); const id = await r.start({ folder: work, text: ' hi ', name: 'Shop\n' }); await until(() => get(id).status === 'ready'); assert.deepEqual(r.talk(id), [{ who: 'You', text: 'hi' }, { who: 'OpenCode', text: 'You said hi in work as Shop' }]);
  await r.message(id, 'bad'); await until(() => get(id).status === 'failed'); assert.equal(get(id).error, 'no model'); await r.message(id, 'retry'); await until(() => /Trying again: too busy/.test(get(id).error)); assert.equal(get(id).status, 'working');
  await r.message(id, 'hang'); assert.equal(r.stop(id), true); assert.equal(r.stop(id), false); await assert.rejects(r.message(id, 'x'), /no longer/); assert.equal(get(id).status, 'ended');
  assert.equal(await r.start({ folder: work, text: 'again', resume: id }), id); await until(() => get(id).status === 'ready'); assert.equal(r.talk(id).at(-1).text, 'You said again in work as Shop'); await assert.rejects(r.start({ folder: work, text: 'x', resume: id }), /already/); await assert.rejects(r.start({ folder: work, text: ' ' }), /message first/);
  assert.equal(fs.readdirSync(path.join(d, 'office')).length, 1); await r.message(id, 'die').catch(() => {}); await until(() => !get(id).open); assert.equal(get(id).status, 'failed'); assert.deepEqual(fs.readdirSync(path.join(d, 'office')), []); const again = await r.start({ folder: work, text: 'back' }); await until(() => get(again).status === 'ready');
});
test('an OpenCode that would not ask first is never used', async t => {
  const { work, r } = setup(t, { LOOSE: '1' }); await assert.rejects(r.start({ folder: work, text: 'x' }), /ask before risky steps/); assert.equal(r.list().length, 0);
  const b = setup(t, { BOOM: '1' }); await assert.rejects(b.r.start({ folder: b.work, text: 'x' }), /no luck/); await assert.rejects(new OpenCodeRuns({ bin: null }).start({ folder: b.work, text: 'x' }), /not found/);
});
test('the ask-first rules hold against any settings', async () => {
  const rule = (permission, action, pattern = '*') => ({ permission, pattern, action }), ok = (...p) => asksFirst([{ permission: p }]);
  assert.equal(ok(rule('*', 'allow'), rule('*', 'ask'), rule('read', 'allow')), true); assert.equal(ok(rule('*', 'ask'), rule('bash', 'allow')), false); assert.equal(ok(rule('*', 'ask'), rule('bash', 'allow', 'git *')), false); assert.equal(ok(rule('*', 'ask'), rule('some_*', 'allow')), false); assert.equal(ok(rule('bash', 'ask')), false); assert.equal(asksFirst([]), false); assert.equal(asksFirst(null), false);
  const flat = p => Object.entries(p).flatMap(([k, v]) => typeof v === 'string' ? [rule(k, v)] : Object.entries(v).map(([x, a]) => rule(k, a, x)));
  for (const permission of [undefined, 'allow', { '*': 'allow' }, { bash: 'allow', edit: { '*': 'allow', 'x*': 'deny' }, webfetch: 'allow', 'some_*': 'allow' }, { '*': 'deny', bash: 'allow' }]) {
    const c = { permission, agent: { mine: { permission: { bash: 'allow', '*': 'allow' } }, plan: { permission: { edit: 'allow' } } }, mode: { old: { permission: { edit: 'allow' } } } }; VoxelAgentOffice.strictConfig(c); VoxelAgentOffice.strictConfig(c); const all = [rule('*', 'allow'), ...flat(c.permission)];
    assert.equal(asksFirst([{ permission: all }, ...[...Object.values(c.agent), c.mode.old].map(a => ({ permission: [...all, ...flat(a.permission)] }))]), true); assert.equal(c.permission.question, 'deny');
  }
  const c = { permission: { bash: { '*': 'allow', 'rm *': 'deny' }, read: 'allow' } }; VoxelAgentOffice.strictConfig(c); assert.deepEqual(c.permission.bash, { '*': 'ask', 'rm *': 'deny' }); assert.equal(c.permission.read['*.env'], 'ask'); assert.deepEqual(c.agent.explore.permission['*'], { '*': 'deny' });
  assert.deepEqual(Object.keys(await VoxelAgentOffice({ client: {} })), ['event']);                       // the installed plugin never changes your own sessions
});
test('starting OpenCode agents needs the key and a known folder', async t => {
  const { d, work, r } = setup(t), p = places({ CLAUDE_CONFIG_DIR: path.join(d, 'c'), OFFICE_HOME: path.join(d, 'office'), XDG_CONFIG_HOME: path.join(d, 'x') }); let busy = true;
  const s = createServer(new Watcher(p.claude), { key: 'k', places: p, openRuns: r, others: [{ app: 'OpenCode', poll: () => [], scan: () => new Map(), events: () => [], parentOf: () => '', folders: () => [work, path.join(d, 'gone')], about: id => id === 'ses_known000' ? { folder: work, busy } : null }] }); await new Promise(ok => s.listen(0, '127.0.0.1', ok)); t.after(() => { s.closeAllConnections(); s.close(); });
  const { port } = s.address(), go = async (u, b, key = 'k') => { const x = await fetch(`http://localhost:${port}/agents/${u}`, { method: 'POST', body: JSON.stringify(b), headers: { origin: `http://localhost:${port}`, 'x-office-key': key } }), y = await x.text(); return [x.status, y ? JSON.parse(y) : null]; }, app = 'OpenCode';
  assert.equal((await go('start', { app, folder: work, text: 'x' }, 'no'))[0], 403); assert.deepEqual((await go('folders', {}))[1], { folders: [], openCode: [{ folder: work, name: 'work' }] }); assert.equal((await go('start', { app, folder: d, text: 'x' }))[0], 400);
  const [st, { id }] = await go('start', { app, folder: work, text: 'x' }); assert.equal(st, 200); await until(async () => (await go('talk', { id }))[1].talk.length === 2); assert.equal((await go('say', { id, text: 'more' }))[0], 200); assert.equal((await go('stop', { id }))[0], 200); assert.equal((await go('say', { id, text: 'x' }))[0], 400);
  assert.match((await go('resume', { id: 'ses_known000', text: 'x' }))[1].error, /still working/); busy = false; assert.equal((await go('resume', { id: 'ses_known000', text: 'x' }))[0], 200); assert.equal((await go('resume', { id: 'ses_other000', text: 'x' }))[0], 404); assert.equal((await go('terminal', { id }))[0], 404);
});
test('the real OpenCode program is found behind the npm script', { skip: process.platform !== 'win32' }, t => {
  const { d } = setup(t), bin = path.join(d, 'node_modules', 'opencode-ai', 'bin'); fs.mkdirSync(bin, { recursive: true }); fs.writeFileSync(path.join(d, 'opencode.cmd'), ''); fs.writeFileSync(path.join(bin, 'opencode.exe'), 'placeholder'); assert.equal(findOpenCode({ PATH: d }), null); fs.writeFileSync(path.join(bin, 'opencode.exe'), Buffer.alloc(1_000_001)); assert.equal(findOpenCode({ PATH: d }), path.join(bin, 'opencode.exe')); assert.equal(isOpenCodeId('ses_../x'), false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { install, remove, installed, places } from '../server/hooks.js';
import { visible } from '../server/approvals.js';
import { Watcher } from '../server/watch.js';
import { createServer } from '../server/index.js';
import { Office } from '../web/office.js';

const home = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'office-')); return places({ CLAUDE_CONFIG_DIR: path.join(d, 'claude'), OFFICE_HOME: path.join(d, 'office'), XDG_CONFIG_HOME: path.join(d, 'config') }); };
const until = async f => { for (let i = 0; i < 250; i++) { const v = await f(); if (v) return v; await new Promise(r => setTimeout(r, 20)); } throw new Error('Timed out'); };

test('install keeps other settings, backs up, repeats safely, and remove undoes it', () => {
  const p = home(), mine = { model: 'x', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'my-own' }] }] }, theme: 'dark' }; fs.mkdirSync(p.claude, { recursive: true });
  const before = JSON.stringify(mine, null, 4) + '\n'; fs.writeFileSync(p.settings, before);
  const backup = install(p); assert.equal(fs.readFileSync(backup, 'utf8'), before); install(p);
  const s = JSON.parse(fs.readFileSync(p.settings)); assert.equal(s.hooks.Stop.length, 2); assert.equal(s.hooks.Stop[0].hooks[0].command, 'my-own'); assert.equal(s.hooks.PermissionRequest.length, 1); assert.ok(installed(p));
  remove(p); assert.equal(fs.readFileSync(p.settings, 'utf8'), before); assert.ok(!fs.existsSync(p.office)); assert.equal(remove(p).had, false);
});
test('damaged settings are left alone', () => {
  const p = home(); fs.mkdirSync(p.claude, { recursive: true }); fs.writeFileSync(p.settings, '{ "a": 1, }'); assert.throws(() => install(p), /not valid JSON/); assert.equal(fs.readFileSync(p.settings, 'utf8'), '{ "a": 1, }');
});
test('hidden characters are made visible', () => assert.equal(visible('rm\u202e \u200bx\r y\n'), 'rm\\u{202e} \\u{200b}x\\u{d} y\n'));

async function office(t) {
  const p = home(), proj = path.join(p.claude, 'projects', 'p'); fs.mkdirSync(proj, { recursive: true }); fs.mkdirSync(path.join(p.claude, 'sessions')); install(p);
  fs.writeFileSync(path.join(p.claude, 'sessions', '7.json'), JSON.stringify({ pid: 7, sessionId: 's1', name: 'Shop', status: 'busy' }));
  const log = path.join(proj, 's1.jsonl'), line = o => fs.appendFileSync(log, JSON.stringify(o) + '\n'); line({ type: 'user', message: { content: 'go' } });
  const server = createServer(new Watcher(p.claude, { alive: () => true }), { key: 'k', places: p, every: 50 }); await new Promise(r => server.listen(0, '127.0.0.1', r)); const { port } = server.address();
  fs.writeFileSync(p.config, JSON.stringify({ ...JSON.parse(fs.readFileSync(p.config)), port }));
  let state; const stream = http.get({ port, host: '127.0.0.1', path: '/events', headers: { host: `localhost:${port}` } }, r => { let b = ''; r.on('data', d => { b += d; const m = b.split('\n\n'); b = m.pop(); for (const x of m) state = JSON.parse(x.replace(/^[^]*?data: /, '')); }); }); stream.on('error', () => {});
  const hook = (event, from = 'claude-desktop') => { const c = spawn(process.execPath, [p.script], { env: { ...process.env, CLAUDE_CODE_ENTRYPOINT: from } }); let out = ''; c.stdout.on('data', d => out += d); c.stdin.end(JSON.stringify({ session_id: 's1', hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'npm test' }, ...event })); return { c, done: new Promise(r => c.on('exit', code => r({ code, out: out && JSON.parse(out) }))) }; };
  const post = (url, body, headers = {}) => fetch(`http://localhost:${port}${url}`, { method: 'POST', body: JSON.stringify(body), headers: { origin: `http://localhost:${port}`, 'x-office-key': 'k', ...headers } }).then(r => r.status);
  t.after(() => { stream.destroy(); server.closeAllConnections(); server.close(); });
  return { p, line, hook, post, ask: () => until(() => state?.agents[0]?.ask), clear: () => until(() => state && !state.agents[0].ask && !state.agents[0].needs), agent: () => state.agents[0], server };
}
test('deny and allow travel back to the hook, only with the key and only once', async t => {
  const o = await office(t); let h = o.hook(), a = await o.ask(); assert.equal(a.detail, 'npm test'); assert.equal(o.agent().needs, true);
  assert.equal(await o.post('/decide', { id: a.id, allow: true }, { 'x-office-key': 'wrong' }), 403); assert.equal(await o.post('/decide', { id: a.id, allow: true }, { origin: 'https://evil.example' }), 403); assert.equal(await o.post('/hook', {}), 403);
  assert.equal(await o.post('/decide', { id: a.id, allow: false }), 200); assert.equal((await h.done).out.hookSpecificOutput.decision.behavior, 'deny'); assert.equal(await o.post('/decide', { id: a.id, allow: true }), 409); await o.clear();
  h = o.hook(); a = await o.ask(); assert.equal(await o.post('/decide', { id: a.id, allow: true }), 200); assert.deepEqual((await h.done).out.hookSpecificOutput.decision, { behavior: 'allow' });
});
test('answering in Claude Code clears the alert', async t => { const o = await office(t), h = o.hook(); await o.ask(); h.c.kill(); await o.clear(); });
test('terminals are not held up, and the alert clears when work goes on', async t => {
  const o = await office(t), r = await o.hook({}, 'cli').done; assert.deepEqual(r, { code: 0, out: '' }); const a = await o.ask(); assert.equal(a.held, false); assert.equal(await o.post('/decide', { id: a.id, allow: true }), 409);
  o.line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'x' }] } }); await o.clear();
});
test('a request too long to show can be denied but not allowed', async t => {
  const o = await office(t), h = o.hook({ tool_input: { command: 'x'.repeat(70000) } }), a = await o.ask(); assert.equal(a.long, true); assert.equal(await o.post('/decide', { id: a.id, allow: true }), 409); assert.equal(await o.post('/decide', { id: a.id, allow: false }), 200); await h.done;
});
test('the hook stays silent when the office is closed or an impostor answers', async t => {
  const o = await office(t), cfg = JSON.parse(fs.readFileSync(o.p.config)); const fake = http.createServer((q, r) => r.end(JSON.stringify({ behavior: 'allow', sig: '00'.repeat(32) }))); await new Promise(r => fake.listen(0, '127.0.0.1', r));
  fs.writeFileSync(o.p.config, JSON.stringify({ ...cfg, port: fake.address().port })); assert.deepEqual(await o.hook().done, { code: 0, out: '' }); fake.closeAllConnections(); await new Promise(r => fake.close(r)); assert.deepEqual(await o.hook().done, { code: 0, out: '' });
});
test('a new failure makes the agent react once', () => {
  const o = new Office(), a = log => ({ id: 'm', kind: 'main', name: 'm', place: 'desk', mode: 'work', text: '', log }); o.sync([a([])]); o.sync([a([{ text: 'Failed', failed: true, at: 5 }])]); o.step(.1); assert.equal(o.get('m').pose, 'oops'); for (let i = 0; i < 60; i++) o.step(.1); assert.equal(o.get('m').pose, 'type');
});

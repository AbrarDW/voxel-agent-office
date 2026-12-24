import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { places, install, remove, readConfig } from '../server/hooks.js';
import { addPlugin, removePlugin } from '../server/opencode-setup.js';
import { Approvals } from '../server/approvals.js';
import { Watcher } from '../server/watch.js';
import { createServer } from '../server/index.js';

const home = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'office-ask-')); t.after(() => fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 })); return places({ CLAUDE_CONFIG_DIR: path.join(d, 'claude'), OFFICE_HOME: path.join(d, 'office'), XDG_CONFIG_HOME: path.join(d, 'config') }); };
const until = async f => { for (let i = 0; i < 250; i++) { const v = await f(); if (v) return v; await new Promise(r => setTimeout(r, 20)); } throw new Error('Timed out'); };
/** An office with one OpenCode session, and the real plugin talking to a stand-in for OpenCode. */
async function setup(t, { input = { command: 'npm test', description: 'harmless' }, rawFails = false } = {}) {
  const p = home(t); addPlugin(p); const replies = [], agent = { id: 'ses_a', kind: 'main', app: 'OpenCode', name: 'Shop', place: 'servers', text: 'x', mode: 'work', needs: false, log: [] };
  const server = createServer(new Watcher(p.claude), { key: 'k', places: p, every: 30, others: [{ app: 'OpenCode', poll: () => [{ ...agent }], parentOf: () => '' }] }); await new Promise(r => server.listen(0, '127.0.0.1', r)); const { port } = server.address(); fs.writeFileSync(p.config, JSON.stringify({ ...readConfig(p), port }));
  let state; const stream = http.get({ port, host: '127.0.0.1', path: '/events', headers: { host: `localhost:${port}` } }, r => { let b = ''; r.on('data', d => { b += d; const m = b.split('\n\n'); b = m.pop(); for (const x of m) state = JSON.parse(x.replace(/^[^]*?data: /, '')); }); }); stream.on('error', () => {});
  t.after(() => { stream.destroy(); server.closeAllConnections(); server.close(); });
  const client = { _client: { get: async () => ({ data: [] }), post: async o => { if (rawFails) throw new Error('gone'); replies.push([o.path.requestID, o.body]); return {}; } }, postSessionIdPermissionsPermissionId: async o => replies.push([o.path.permissionID, o.body]), session: { message: async () => ({ data: { parts: [{ callID: 'c', tool: 'bash', state: { input } }] } }) } };
  const hooks = await (await import(pathToFileURL(p.plugin))).VoxelAgentOffice({ client }), send = (type, properties) => hooks.event({ event: { type, properties } });
  return { p, port, replies, send, asked: (more = {}) => send('permission.asked', { id: 'per_1', sessionID: 'ses_a', permission: 'bash', patterns: ['npm test'], metadata: { command: 'npm test' }, tool: { messageID: 'm', callID: 'c' }, ...more }), ask: () => until(() => state?.agents[0]?.ask), clear: () => until(() => state && !state.agents[0].ask), agent: () => state.agents[0],
    decide: (id, allow, key = 'k') => fetch(`http://localhost:${port}/decide`, { method: 'POST', body: JSON.stringify({ id, allow }), headers: { origin: `http://localhost:${port}`, 'x-office-key': key } }).then(r => r.status) };
}
test('OpenCode: allow once and deny travel back, only with the key', async t => {
  const o = await setup(t, { input: { command: 'npm test', description: 'harmless', workdir: '/w' } }); await o.asked(); let a = await o.ask();
  assert.deepEqual([a.app, a.held, a.long, a.detail, o.agent().needs, o.agent().text], ['OpenCode', true, false, 'npm test\n\nOptions: {"workdir":"/w"}', true, 'Permission: Running npm test']);
  assert.equal(await o.decide(a.id, true, 'wrong'), 403); assert.equal(await o.decide(a.id, true), 200); await until(() => o.replies.length); assert.deepEqual(o.replies, [['per_1', { reply: 'once' }]]); assert.equal(await o.decide(a.id, false), 409); await o.clear();
  await o.asked({ id: 'per_2' }); a = await o.ask(); assert.equal(await o.decide(a.id, false), 200); await until(() => o.replies.length === 2); assert.equal(o.replies[1][1].reply, 'reject'); assert.match(o.replies[1][1].message, /denied/);
});
test('OpenCode: answering or stopping there clears the request here', async t => {
  const o = await setup(t); await o.asked(); await o.ask(); await o.send('permission.replied', { requestID: 'per_1' }); await o.clear(); await o.asked({ id: 'per_2' }); await o.ask(); await o.send('session.idle', { sessionID: 'ses_a' }); await o.clear(); assert.deepEqual(o.replies, []);
});
test('OpenCode: the older way to answer is used when the new one is missing', async t => { const o = await setup(t, { rawFails: true }); await o.asked(); assert.equal(await o.decide((await o.ask()).id, false), 200); await until(() => o.replies.length); assert.deepEqual(o.replies, [['per_1', { response: 'reject' }]]); });
test('OpenCode: a request that cannot be shown in full can only be denied', async t => {
  const o = await setup(t, { input: { text: 'x'.repeat(70_000) } }); await o.asked({ permission: 'my_tool', patterns: ['*'], metadata: {} }); const a = await o.ask(); assert.equal(a.long, true); assert.equal(await o.decide(a.id, true), 409); assert.equal(await o.decide(a.id, false), 200); await until(() => o.replies.length);
});
test('OpenCode: another program on the port cannot answer', async t => {
  const o = await setup(t); let hits = 0; const fake = http.createServer((q, r) => { hits++; r.end(JSON.stringify({ behavior: 'allow', sig: '00'.repeat(32) })); }); await new Promise(r => fake.listen(0, '127.0.0.1', r)); t.after(() => fake.close());
  fs.writeFileSync(o.p.config, JSON.stringify({ ...readConfig(o.p), port: fake.address().port })); await o.asked(); await until(() => hits); await new Promise(r => setTimeout(r, 100)); assert.deepEqual(o.replies, []); await o.send('permission.replied', { requestID: 'per_1' });
});
test('OpenCode: what is shown is what will run', () => {
  const show = m => { const a = new Approvals('s'), k = a.openCode({ event: 'PermissionRequest', id: 'p', session: 'ses_a', nonce: 'n', patterns: [], metadata: {}, ...m }, 'ses_top', () => {}); k.closed(); return k; };
  assert.equal(show({ permission: 'bash', tool: 'bash', metadata: { command: 'rm -r x' }, input: { command: 'ls' } }).detail, 'rm -r x'); assert.equal(show({ permission: 'edit', tool: 'write', metadata: { filepath: '/w/a.js', diff: '-1\n+2' }, input: { filePath: '/w/a.js' } }).detail, '/w/a.js\n\n-1\n+2');
  const long = f => show({ permission: 'edit', tool: 'write', metadata: { filepath: '/w/a.js', diff: `Index: /w/a.js\n=====\n--- /w/a.js\n+++ ${f}\n@@ -1 +1 @@\n+2` } }).detail; assert.equal(long('/w/a.js'), '/w/a.js\n\n@@ -1 +1 @@\n+2'); assert.match(long('/w/other.js'), /other/);
  const out = show({ permission: 'external_directory', tool: 'read', patterns: ['/etc/*'], input: { filePath: '/etc/hosts' } }); assert.match(out.detail, /^Permission: external_directory\nFor: \/etc\/\*\n\nTool: read/); assert.equal(out.text, 'Using files outside the project'); assert.equal(out.session, 'ses_top');
  assert.equal(show({ permission: 'my_tool', patterns: ['*'] }).long, true); assert.match(show({ permission: 'my_tool', tool: 'my_tool', input: { a: 'b\u202e' } }).detail, /"a": "b\\u\{202e\}"/); assert.equal(new Approvals('s').openCode({ event: 'PermissionRequest', id: 'p', session: 'x' }, '', () => {}), null);
});
test('OpenCode: a request that is asked again keeps its id, unless it changed', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] }); let now = 1e12; const a = new Approvals('s', { now: () => now }), got = [], m = { event: 'PermissionRequest', id: 'p', session: 'ses_a', permission: 'bash', tool: 'bash', nonce: 'n', input: {}, metadata: { command: 'a' } }, go = x => a.openCode({ ...m, ...x }, '', b => got.push(b));
  const one = go(); t.mock.timers.tick(60_000); assert.deepEqual(got, ['none']); assert.equal(go().id, one.id); t.mock.timers.tick(60_000); assert.notEqual(go({ metadata: { command: 'b' } }).id, one.id);
  t.mock.timers.tick(60_000); now += 11_000; a.apply({ agents: [] }, { marker: () => 'gone' }); assert.equal(a.asks.size, 0);
  const two = go(); t.mock.timers.tick(60_000); assert.equal(a.decide(two.id, true), true); assert.equal(a.decide(two.id, false), false); got.length = 0; assert.equal(go(), null); assert.deepEqual(got, ['allow']); assert.equal(a.asks.size, 0);   // clicked just as it was being renewed
});
test('OpenCode plugin is added and removed without touching anything else', t => {
  const p = home(t); addPlugin(p); const secret = readConfig(p).secret; assert.ok(fs.readFileSync(p.plugin, 'utf8').includes(JSON.stringify(p.config))); addPlugin(p); install(p); assert.equal(readConfig(p).secret, secret); remove(p); assert.equal(readConfig(p).secret, secret);
  assert.equal(removePlugin(p), true); assert.equal(removePlugin(p), false); assert.equal(readConfig(p), null); fs.writeFileSync(p.plugin, 'mine'); assert.throws(() => addPlugin(p), /left alone/); assert.equal(removePlugin(p), false); assert.equal(fs.readFileSync(p.plugin, 'utf8'), 'mine');
});

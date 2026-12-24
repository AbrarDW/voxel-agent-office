import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { applyLine, describeTool, newState, Tail } from '../server/logs.js';
import { Watcher } from '../server/watch.js';
import { createServer } from '../server/index.js';

const use = (id, name, input = {}) => ({ type: 'assistant', cwd: 'C:\\code\\shop', message: { model: 'claude-x', stop_reason: 'tool_use', usage: { input_tokens: 2, cache_read_input_tokens: 1000 }, content: [{ type: 'tool_use', id, name, input }] } });
const result = (id, extra = {}, err = false) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: err }] }, ...extra });
const say = (text, stop) => ({ type: 'assistant', message: { stop_reason: stop, content: [{ type: 'text', text }] } });
const prompt = text => ({ type: 'user', message: { content: text } });
const run = (...lines) => lines.reduce(applyLine, newState());
const jsonl = (...l) => l.map(x => JSON.stringify(x) + '\n').join('');

test('tools map to places', () => {
  assert.deepEqual(describeTool('Edit', { file_path: 'C:\\a\\cart.ts' }), { place: 'desk', text: 'Editing cart.ts' });
  assert.equal(describeTool('Read', { file_path: '/a/b.md' }).place, 'library');
  assert.equal(describeTool('Bash', { command: 'npm test' }).text, 'Running npm test');
  assert.equal(describeTool('WebFetch', { url: 'https://www.example.com/x' }).text, 'Reading example.com');
  assert.equal(describeTool('mcp__Claude_Browser__navigate', {}).place, 'web');
  assert.equal(describeTool('AskUserQuestion', {}).needs, true);
  assert.equal(describeTool('SomethingNew', undefined).place, 'desk');
});
test('a turn goes from message to work to finished', () => {
  let s = run(prompt('hi'), use('1', 'Read', { file_path: 'a.js' }));
  assert.equal(s.text, 'Reading a.js'); assert.equal(s.tokens, 1002);
  applyLine(s, result('1')); assert.equal(s.mode, 'think'); assert.equal(s.place, 'library');
  applyLine(s, say('done', 'end_turn')); assert.equal(s.mode, 'rest'); assert.equal(s.ended, true);
});
test('parallel tools: a question wins, then the rest continue', () => {
  const s = run(use('1', 'Bash', { command: 'x' }), use('2', 'AskUserQuestion'), use('3', 'Read', { file_path: 'z' }));
  assert.equal(s.needs, true); applyLine(s, result('2')); assert.equal(s.needs, false); assert.equal(s.text, 'Reading z');
});
test('the last thinking block is not the end, and an ended agent can carry on', () => {
  const s = run(prompt('x'), use('1', 'Read', { file_path: 'a' }), result('1'), { type: 'assistant', message: { stop_reason: 'end_turn', content: [{ type: 'thinking' }] } });
  assert.equal(s.ended, false); applyLine(s, say('done', 'end_turn')); assert.equal(s.ended, true);
  applyLine(s, say('one more thing', 'tool_use')); assert.equal(s.ended, false); assert.equal(s.place, 'desk');
});
test('failures, interrupts, hand-backs and hidden messages', () => {
  assert.equal(run(use('1', 'Bash', { command: 'x' }), result('1', {}, true)).log[0].failed, true);
  assert.equal(run(use('1', 'Bash'), prompt('[Request interrupted by user]')).text, 'Stopped by you');
  assert.equal(run(use('1', 'SubagentHandback'), result('1', { toolEndsTurn: true })).ended, true);
  assert.equal(run(say('ok', 'end_turn'), { ...prompt('note'), isMeta: true }).ended, true);
  assert.doesNotThrow(() => run(null, {}, { type: 'user' }, { type: 'assistant' }, { type: 'new-thing' }));
});
test('Tail waits for half-written lines and skips into large files', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'office-')), 'a.jsonl');
  fs.writeFileSync(f, '{"n":1}\n{"n":'); const t = new Tail(f);
  assert.deepEqual(t.read(), [{ n: 1 }]); assert.deepEqual(t.read(), []);
  fs.appendFileSync(f, '"é"}\n'); assert.deepEqual(t.read(), [{ n: 'é' }]);
  fs.writeFileSync(f, '{"n":1}\n{"n":2}\n{"n":3}\n'); assert.deepEqual(new Tail(f, 10).read(), [{ n: 3 }]);
});

function fakeHome() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'office-')), proj = path.join(root, 'projects', 'p'), subs = path.join(proj, 's1', 'subagents');
  fs.mkdirSync(subs, { recursive: true }); fs.mkdirSync(path.join(root, 'sessions'));
  const reg = (o = {}) => fs.writeFileSync(path.join(root, 'sessions', '7.json'), JSON.stringify({ pid: 7, sessionId: 's1', name: 'Fix cart', status: 'busy', ...o }));
  reg(); fs.writeFileSync(path.join(proj, 's1.jsonl'), jsonl(prompt('go'), use('t1', 'Agent', { subagent_type: 'Explore' })));
  fs.writeFileSync(path.join(proj, 'old.jsonl'), jsonl(prompt('closed session')));
  return { root, proj, subs, reg };
}
test('watcher follows a session, its subagents and its exit', () => {
  const h = fakeHome(); let alive = true, skew = 0; const w = new Watcher(h.root, { alive: () => alive, now: () => Date.now() + skew });
  assert.deepEqual(w.poll().agents.map(a => [a.name, a.kind, a.text]), [['Fix cart', 'main', 'Briefing Explore']]);
  const add = (id, tool, ...l) => { fs.writeFileSync(path.join(h.subs, `agent-${id}.jsonl`), jsonl(...l)); fs.writeFileSync(path.join(h.subs, `agent-${id}.meta.json`), JSON.stringify({ agentType: 'web-fetch', toolUseId: tool })); };
  add('a', 't1', prompt('look'), use('t2', 'Agent', {})); add('b', 't2', prompt('deeper'), use('t3', 'Grep', { pattern: 'x' }));
  let a = w.poll().agents; assert.deepEqual(a.map(x => [x.id, x.parent]), [['s1', undefined], ['a', 's1'], ['b', 'a']]); assert.equal(a[1].name, 'Web fetch');
  fs.appendFileSync(path.join(h.subs, 'agent-b.jsonl'), jsonl(result('t3'), say('found', 'end_turn')));
  assert.equal(w.poll().agents.length, 3); skew = 4000; assert.deepEqual(w.poll().agents.map(x => x.id), ['s1', 'a']);
  h.reg({ status: 'idle' }); assert.equal(w.poll().agents[0].mode, 'rest');
  alive = false; assert.deepEqual(w.poll().agents, []);
});
test('server streams state and refuses other hosts and paths', async () => {
  const h = fakeHome(), server = createServer(new Watcher(h.root, { alive: () => true })); await new Promise(r => server.listen(0, '127.0.0.1', r));
  const { port } = server.address(), get = (p, host = 'localhost', method = 'GET') => new Promise(ok => { const q = http.request({ port, host: '127.0.0.1', path: p, method, headers: { host } }, r => { if (r.statusCode === 200) r.once('data', d => { ok([200, String(d)]); q.destroy(); }); else { r.resume(); ok([r.statusCode]); } }); q.on('error', () => {}); q.end(); });
  assert.match((await get('/events'))[1], /Fix cart/);
  assert.equal((await get('/events', 'evil.example'))[0], 403); assert.equal((await get('/events', 'localhost', 'POST'))[0], 403);
  assert.equal((await get('/..%5cpackage.json'))[0], 404); assert.equal((await get('/../package.json'))[0], 404);
  server.closeAllConnections(); await new Promise(r => server.close(r));
});

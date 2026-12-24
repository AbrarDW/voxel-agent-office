import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OpenCodeWatcher, describeOpenCode, databasePath } from '../server/opencode.js';
import { History } from '../server/history.js';
import { Watcher } from '../server/watch.js';
let Db = null; try { Db = (await import('node:sqlite')).DatabaseSync; } catch { /* old Node */ }
const DDL = `PRAGMA journal_mode=WAL;
CREATE TABLE session(id text primary key, project_id text not null, parent_id text, directory text not null, title text not null, agent text, time_created integer not null, time_updated integer not null, time_archived integer);
CREATE TABLE message(id text primary key, session_id text not null, time_created integer not null, time_updated integer not null, data text not null);
CREATE TABLE part(id text primary key, message_id text not null, session_id text not null, time_created integer not null, time_updated integer not null, data text not null);`;
/** A stand-in for OpenCode that writes the same tables, and stays open like the real one. */
function fake(t) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'office-oc-')), file = path.join(d, 'opencode.db'), db = new Db(file); db.exec(DDL); let clock = Date.now() - 60_000; const w = new OpenCodeWatcher(file);
  t.after(() => { w.close(); db.close(); fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); });
  const put = (table, id, more, data) => { const at = clock += 1000, c = { id, time_created: at, time_updated: at, ...more, ...(data && { data: typeof data === 'string' ? data : JSON.stringify(data) }) }, k = Object.keys(c); db.prepare(`INSERT INTO ${table}(${k}) VALUES(${k.map(() => '?')}) ON CONFLICT(id) DO UPDATE SET time_updated=excluded.time_updated${data ? ', data=excluded.data' : ''}`).run(...Object.values(c)); return at; };
  return { d, w, db, tick: () => clock += 1000, session: (id, more = {}) => put('session', id, { project_id: 'p', directory: '/w/shop', title: 'New session - 2026', ...more }), message: (id, s, data) => put('message', id, { session_id: s }, data), part: (id, m, s, data) => put('part', id, { message_id: m, session_id: s }, data) };
}
const TOK = { input: 40, output: 7, reasoning: 2, cache: { read: 60, write: 10 } }, skip = !Db && 'needs node:sqlite';

test('OpenCode sessions are followed live, with subagents and questions', { skip }, t => {
  const o = fake(t); assert.deepEqual(o.w.poll(), []);
  o.session('ses_a'); o.message('msg_1', 'ses_a', { role: 'user' }); o.part('prt_1', 'msg_1', 'ses_a', { type: 'text', text: 'Fix the basket' }); o.part('prt_1b', 'msg_1', 'ses_a', { type: 'text', text: 'secret helper text', synthetic: true });
  let [a] = o.w.poll(); assert.deepEqual([a.name, a.project, a.app, a.kind, a.text], ['Fix the basket', 'shop', 'OpenCode', 'main', 'Reading a new message']);
  o.message('msg_2', 'ses_a', { role: 'assistant', modelID: 'big-model', tokens: TOK }); o.part('prt_2', 'msg_2', 'ses_a', { type: 'tool', tool: 'bash', state: { status: 'running', input: { command: 'npm test' }, time: { start: o.tick() } } });
  [a] = o.w.poll(); assert.deepEqual([a.place, a.text, a.mode, a.model], ['servers', 'Running npm test', 'work', 'big-model']);
  o.part('prt_2', 'msg_2', 'ses_a', { type: 'tool', tool: 'bash', state: { status: 'error', input: { command: 'npm test' }, error: 'x', time: { start: o.tick(), end: o.tick() } } }); [a] = o.w.poll(); assert.equal(a.text, 'Thinking'); assert.ok(a.log.some(l => l.failed));
  o.part('prt_3', 'msg_2', 'ses_a', { type: 'tool', tool: 'task', state: { status: 'running', input: { subagent_type: 'explore' }, time: { start: o.tick() } } });
  o.session('ses_b', { parent_id: 'ses_a', title: 'Find the bug (@explore subagent)', agent: 'explore' }); o.message('msg_3', 'ses_b', { role: 'assistant' }); o.part('prt_4', 'msg_3', 'ses_b', { type: 'tool', tool: 'read', state: { status: 'pending', input: {}, raw: '' } });
  const sub = o.w.poll().find(x => x.id === 'ses_b'); assert.deepEqual([sub.kind, sub.parent, sub.name, sub.task, sub.text], ['sub', 'ses_a', 'Explore', 'Find the bug', 'Reading a file']);
  o.part('prt_5', 'msg_2', 'ses_a', { type: 'tool', tool: 'question', state: { status: 'running', input: {}, time: { start: o.tick() } } }); assert.equal(o.w.poll().find(x => x.id === 'ses_a').needs, true);
  o.part('prt_6', 'msg_2', 'ses_a', '{broken'); assert.equal(o.w.poll().length, 2); const later = new OpenCodeWatcher(o.w.file, { now: () => Date.now() + 2 * 3_600_000 }); assert.equal(later.poll().length, 0); later.close();
});
test('OpenCode sessions are in History, with tokens and search', { skip }, async t => {
  const o = fake(t), end = (id, s, finish, more) => { const at = o.tick(); o.message(id, s, { role: 'assistant', modelID: 'm', finish, tokens: TOK, time: { completed: at }, ...more }); };
  o.session('ses_a', { title: 'Basket repair' }); o.message('msg_1', 'ses_a', { role: 'user' }); o.part('prt_1', 'msg_1', 'ses_a', { type: 'text', text: 'Fix the basket' });
  o.message('msg_2', 'ses_a', { role: 'assistant', tokens: TOK }); o.part('prt_2', 'msg_2', 'ses_a', { type: 'tool', tool: 'edit', state: { status: 'completed', input: { filePath: 'C:\\w\\cart.js' }, output: 'hidden output', time: { start: o.tick(), end: o.tick() } } }); end('msg_2', 'ses_a', 'tool-calls');
  assert.equal(o.w.poll()[0].mode, 'think'); o.message('msg_3', 'ses_a', { role: 'assistant' }); o.part('prt_3', 'msg_3', 'ses_a', { type: 'text', text: 'All sorted now' }); end('msg_3', 'ses_a', 'stop');
  const [a] = o.w.poll(); assert.deepEqual([a.name, a.mode, a.tokens], ['Basket repair', 'rest', 110]);
  o.session('ses_b', { parent_id: 'ses_a', title: 'Look around (@general subagent)' }); o.message('msg_4', 'ses_b', { role: 'user' }); o.part('prt_4', 'msg_4', 'ses_b', { type: 'text', text: 'Look at everything' }); o.message('msg_5', 'ses_b', { role: 'assistant' }); end('msg_5', 'ses_b', undefined, { error: { name: 'MessageAbortedError' } });
  const h = new History(new Watcher(path.join(o.d, 'none')), [o.w]), l = await h.list(); assert.deepEqual(l.sessions.map(s => [s.app, s.title, s.subagents, s.prompts, s.project]), [['OpenCode', 'Basket repair', 1, 1, 'shop']]); assert.deepEqual(l.tokens, { fresh: 150, written: 27, reused: 180 });
  const s = await h.session('ses_a'); assert.deepEqual(s.agents.map(x => [x.kind, x.name, x.task]), [['main', 'Basket repair', undefined], ['sub', 'General', 'Look around']]); assert.ok(s.agents[0].changes.some(c => c[2] === 'Editing cart.js')); assert.equal(s.agents[1].changes.at(-1)[2], 'Stopped by you');
  assert.equal((await h.search('sorted')).hits[0].found[0].who, 'OpenCode'); assert.equal((await h.search('hidden')).hits.length, 0); assert.deepEqual(await h.folders(), []); assert.equal(await h.folderOf('ses_a'), '');
  o.part('prt_9', 'msg_3', 'ses_a', { type: 'text', text: 'One extra line' }); assert.equal((await h.search('extra')).hits.length, 1);
  assert.throws(() => o.w.db.exec('DELETE FROM session'), /readonly/);
});
test('OpenCode problems never stop the office', { skip }, t => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'office-oc-')), f = path.join(d, 'x.db'), w = new OpenCodeWatcher(f), quiet = t.mock.method(console, 'error', () => {}); t.after(() => { w.close(); fs.rmSync(d, { recursive: true, force: true }); });
  assert.deepEqual(w.poll(), []); assert.equal(w.scan().size, 0); assert.equal(quiet.mock.callCount(), 0); fs.writeFileSync(f, 'this is not a database, only some text'.repeat(40)); assert.deepEqual(w.poll(), []); assert.deepEqual(w.poll(), []); assert.equal(quiet.mock.callCount(), 1);
  if (Db) { let now = Date.now(); const g = path.join(d, 'new.db'), db = new Db(g), n = new OpenCodeWatcher(g, { now: () => now }); assert.deepEqual(n.poll(), []); assert.equal(quiet.mock.callCount(), 1); db.exec(DDL); now += 1001; assert.deepEqual(n.poll(), []); assert.ok(n.db); assert.equal(quiet.mock.callCount(), 1); n.close(); db.close(); }   // seen while OpenCode is making it
  assert.equal(databasePath({}, '/h'), path.join('/h', '.local', 'share', 'opencode', 'opencode.db')); assert.equal(databasePath({ XDG_DATA_HOME: '/x', OPENCODE_DB: 'my.db' }, '/h'), path.join('/x', 'opencode', 'my.db')); assert.equal(describeOpenCode('github_create_issue').text, 'Using github create issue');
});

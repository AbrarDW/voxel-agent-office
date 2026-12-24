// Everything that knows how OpenCode saves its sessions: one SQLite database, only ever opened for reading.
// Written from the source code of version 1.19.6 and tested with it. Anything unknown is ignored.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { newState, note, showPending, finish, cut, agentLabel } from './logs.js';
let sqlite = null; try { sqlite = (await import('node:sqlite')).DatabaseSync || null; } catch { /* Node older than 22.13 */ }

const base = p => String(p || '').split(/[\\/]/).filter(Boolean).pop() || '';
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return cut(u, 40) || 'a page'; } };
/** Where OpenCode keeps its database. The same folder on Windows, macOS and Linux. */
export function databasePath(env = process.env, home = os.homedir()) {
  const dir = path.join(env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'opencode'), f = env.OPENCODE_DB; return f && f !== ':memory:' ? path.isAbsolute(f) ? f : path.join(dir, f) : path.join(dir, 'opencode.db');
}

export function describeOpenCode(tool, i = {}) {
  const at = (place, text, extra) => ({ place, text: cut(text), ...extra }), file = base(i.filePath) || 'a file';
  switch (tool) {
    case 'bash': case 'shell': return at('servers', i.description || `Running ${i.command || 'a command'}`);
    case 'read': return at('library', `Reading ${file}`); case 'edit': case 'multiedit': return at('desk', `Editing ${file}`); case 'write': return at('desk', `Writing ${file}`);
    case 'apply_patch': case 'patch': { const m = /\*\*\* (Add|Update|Delete) File: (.+)/.exec(i.patchText || ''); return at('desk', m ? `${{ Add: 'Writing', Update: 'Editing', Delete: 'Deleting' }[m[1]]} ${base(m[2])}` : 'Editing files'); }
    case 'grep': return at('library', `Searching for “${cut(i.pattern, 40)}”`); case 'glob': return at('library', `Finding ${cut(i.pattern, 40) || 'files'}`); case 'list': return at('library', 'Looking through a folder'); case 'lsp': return at('library', `Looking up code in ${file}`);
    case 'webfetch': return at('web', `Reading ${host(i.url)}`); case 'websearch': return at('web', `Searching the web: ${i.query || ''}`);
    case 'task': return at('desk', `Briefing ${agentLabel(i.subagent_type)}`); case 'todowrite': case 'todoread': return at('board', 'Updating the plan'); case 'skill': return at('library', `Using the ${cut(i.name, 40)} skill`);
    case 'question': return at('desk', 'Has a question for you', { needs: true }); case 'plan_exit': return at('desk', 'Has a plan for you to approve', { needs: true });
  }
  return at('desk', `Using ${String(tool || 'a tool').replace(/[_-]+/g, ' ')}`);
}

/** Apply one event, made by OpenCodeWatcher.events, to an agent's state. */
export function applyOpenCode(s, o) {
  const at = Date.parse(o?.timestamp) || 0; if (at) s.lastAt = at;
  const wake = () => { if (s.ended) Object.assign(s, { ended: false, place: 'desk', mode: 'think', text: 'Thinking' }); };
  switch (o?.type) {
    case 'session': Object.assign(s, { title: o.title, cwd: o.cwd, meta: o.meta }); break;
    case 'ask': s.steps++; s.pending.clear(); s.first ||= cut(o.text, 48); Object.assign(s, { ended: false, mode: 'think', needs: false, place: 'desk', text: 'Reading a new message' }); note(s, 'Got a new message', at); break;
    case 'step': wake(); s.model = o.model || s.model; break;
    case 'say': if (!s.pending.size) { wake(); Object.assign(s, { mode: 'think', text: 'Writing a reply' }); } break;
    case 'tool': { wake(); const d = describeOpenCode(o.tool, o.input); note(s, d.text, at); s.pending.set(o.id, d); showPending(s); break; }
    case 'tool-end': { s.steps++; const d = s.pending.get(o.id); s.pending.delete(o.id); if (d && o.failed) note(s, `Failed: ${d.text}`, at, true); showPending(s); break; }
    case 'condensed': note(s, 'Condensed its memory', at); break;
    case 'retry': note(s, 'Hit an API error, retrying', at, true); break;
    case 'end':
      if (o.use) s.tokens = o.use[0] + o.use[2] || s.tokens;
      if (o.error === 'MessageAbortedError') { finish(s, at); s.text = 'Stopped by you'; }
      else if (o.error) { note(s, 'Failed: could not get a reply', at, true); finish(s, at); s.text = 'Stopped by an error'; }
      else if (o.finish && !['tool-calls', 'unknown'].includes(o.finish)) finish(s, at);              // OpenCode's own rule for the end of a turn
  }
  return s;
}
export const openCodeFormat = {
  apply: applyOpenCode, dated: o => o?.type !== 'session',
  spoken: o => ['ask', 'say'].includes(o?.type) && o.text?.trim() ? { who: o.type === 'ask' ? 'You' : 'OpenCode', text: o.text.replace(/\s+/g, ' ').trim().slice(0, 20_000) } : null,
  usage: o => o?.use ? { id: o.id, use: o.use } : null,
};

const QUIET = 10 * 60_000, WAITING = 60 * 60_000, DAY = 24 * 60 * 60_000;
const J = (...names) => names.map(n => `json_extract(data, '$.${n}') AS "${n}"`).join(', ');
const INPUTS = ['filePath', 'command', 'description', 'pattern', 'url', 'query', 'subagent_type', 'name'];
export class OpenCodeWatcher {
  app = 'OpenCode'; format = openCodeFormat;
  constructor(file = databasePath(), { now = Date.now } = {}) { this.file = file; this.now = now; this.db = null; this.live = new Map(); this.version = null; this.said = ''; this.next = 0; this.early = 0; }
  /** Run a read. A missing, busy or changed database gives nothing now and is tried again later. */
  read(fn, none) {
    try {
      if (!this.db) { if (this.now() < this.next || !fs.existsSync(this.file)) return none; if (!sqlite) throw new Error('reading them needs Node 22.13 or newer'); this.db = new sqlite(this.file, { readOnly: true, timeout: 200 }); this.version = null; this.said = ''; }
      return fn(this.db);
    } catch (e) {
      if (/no such table/.test(e.message) && this.early++ < 10) { this.close(); this.next = this.now() + 1000; return none; }   // OpenCode is still making its database
      if (this.said !== e.message) console.error(`Could not read the OpenCode sessions: ${this.said = e.message}`); this.close(); this.next = this.now() + 10_000; return none;
    }
  }
  close() { try { this.db?.close(); } catch { /* already closed */ } this.db = null; }

  /** Every session with something that changes whenever it does. */
  scan() {
    return this.read(db => new Map(db.prepare(`SELECT s.id, s.time_updated AS u, (SELECT count(*) || ' ' || max(time_updated) FROM message WHERE session_id = s.id) AS m, (SELECT count(*) || ' ' || max(time_updated) FROM part WHERE session_id = s.id) AS p FROM session s`).all().map(r => [r.id, `${r.u} ${r.m} ${r.p}`])), new Map());
  }
  /** What happened in a session, in order. Tool output is never read. */
  events(id, limit = -1) { return this.read(db => this.rows(db, id, limit), []); }
  rows(db, id, limit) {
    const s = db.prepare('SELECT * FROM session WHERE id = ?').get(id); if (!s) return [];
    const newest = `session_id = ? AND json_valid(data) ORDER BY id DESC LIMIT ?`, child = /^(.*) \(@(.+) subagent\)$/.exec(s.title || '');
    const messages = db.prepare(`SELECT id, time_created, ${J('role', 'time.completed', 'finish', 'error.name', 'modelID', 'tokens')} FROM message WHERE ${newest}`).all(id, limit).reverse();
    const parts = db.prepare(`SELECT id, message_id, time_created, ${J('type', 'synthetic', 'ignored', 'tool', 'state.status', 'state.time.start', 'state.time.end', 'time.start', ...INPUTS.map(n => 'state.input.' + n))}, CASE json_extract(data, '$.type') WHEN 'text' THEN json_extract(data, '$.text') END AS text, substr(json_extract(data, '$.state.input.patchText'), 1, 500) AS patch FROM part WHERE ${newest}`).all(id, limit).reverse();
    const of = new Map(); for (const p of parts) of.has(p.message_id) ? of.get(p.message_id).push(p) : of.set(p.message_id, [p]);
    const out = [], add = (at, o) => out.push({ at: Number(at) || 0, ...o });
    for (const m of messages) {
      const mine = of.get(m.id) || [], start = m.time_created;
      if (m.role === 'user') { const text = mine.filter(p => p.type === 'text' && !p.synthetic && !p.ignored).map(p => p.text).join('\n').trim(); add(start, text ? { type: 'ask', text } : { type: 'step' }); if (mine.some(p => p.type === 'compaction')) add(start, { type: 'condensed' }); continue; }
      let t = null; try { t = JSON.parse(m.tokens); } catch { /* none yet */ } const n = v => Number(v) || 0, use = t && [n(t.input) + n(t.cache?.write), n(t.output) + n(t.reasoning), n(t.cache?.read)], done = m['time.completed'];
      add(start, { type: 'step', model: m.modelID, ...(!done && use && { id: m.id, use }) });
      for (const p of mine) {
        if (p.type === 'text' && p.text?.trim() && !p.synthetic && !p.ignored) add(p['time.start'] || p.time_created, { type: 'say', text: p.text });
        else if (p.type === 'retry') add(p.time_created, { type: 'retry' });
        else if (p.type === 'tool') {
          const input = { patchText: p.patch }; for (const k of INPUTS) { const v = p['state.input.' + k]; if (typeof v === 'string') input[k] = v; }
          add(p['state.time.start'] || p.time_created, { type: 'tool', id: p.id, tool: p.tool, input }); if (['completed', 'error'].includes(p['state.status'])) add(p['state.time.end'] || p['state.time.start'], { type: 'tool-end', id: p.id, failed: p['state.status'] === 'error' });
        }
      }
      if (done) add(done, { type: 'end', id: m.id, finish: m.finish, error: m['error.name'], use });
    }
    out.sort((a, b) => a.at - b.at);
    return [{ type: 'session', cwd: s.directory, title: child ? cut(child[1], 60) : /^(New|Child) session - /.test(s.title || '') ? '' : cut(s.title, 60), meta: { parent: s.parent_id || '', name: child?.[2] || s.agent || '', task: child ? cut(child[1]) : '' } }, ...out.map(({ at, ...o }) => ({ timestamp: new Date(at).toISOString(), ...o }))];
  }
  /** Folders used with OpenCode, newest first. */
  folders() { return this.read(db => db.prepare(`SELECT directory AS folder, max(time_updated) AS at FROM session WHERE parent_id IS NULL GROUP BY directory ORDER BY at DESC LIMIT 200`).all().map(r => r.folder), []); }
  /** Where a main session belongs, and whether it is in the middle of something. */
  about(id) { return this.read(db => { const s = db.prepare('SELECT directory FROM session WHERE id = ? AND parent_id IS NULL').get(id); if (!s) return null; this.poll(); const l = this.live.get(id); return { folder: s.directory, busy: !!l && !l.state.ended && this.now() - l.at < QUIET }; }, null); }
  parentOf(id) { return this.live.get(id)?.state.meta?.parent || ''; }
  /** Sessions in `keep` wait for a permission. OpenCode keeps no list of open sessions, so a session counts as open while it is being written, or longer while a step runs. */
  poll(keep = new Set()) {
    this.read(db => {
      const v = db.prepare('PRAGMA data_version').get().data_version; if (v === this.version) return; const seen = new Set();
      for (const r of db.prepare(`SELECT s.id, max(s.time_updated, coalesce((SELECT max(time_updated) FROM message WHERE session_id = s.id), 0), coalesce((SELECT max(time_updated) FROM part WHERE session_id = s.id), 0)) AS at, (SELECT count(*) FROM part WHERE session_id = s.id) AS n FROM session s WHERE s.time_updated > ? AND s.time_archived IS NULL ORDER BY s.time_updated DESC LIMIT 60`).all(this.now() - DAY)) {
        seen.add(r.id); const old = this.live.get(r.id), stamp = `${r.at} ${r.n}`; if (old?.stamp === stamp) continue; if (this.now() - r.at > WAITING) { this.live.delete(r.id); continue; }
        const state = newState(); for (const o of this.rows(db, r.id, 400)) applyOpenCode(state, o); this.live.set(r.id, { id: r.id, at: r.at, stamp, state });
      }
      for (const id of this.live.keys()) if (!seen.has(id)) this.live.delete(id); this.version = v;
    });
    if (!this.db) return [];
    const open = [...this.live.values()].filter(s => { const age = this.now() - s.at; return s.state.lastAt && (keep.has(s.id) || age < (s.state.pending.size ? WAITING : QUIET) && !(s.state.meta?.parent && s.state.ended && age > 3000)); }), ids = new Set(open.map(s => s.id));
    return open.map(s => { const { place, text, mode, needs, model, tokens, log, meta, first, cwd, title } = s.state, sub = !!meta?.parent && ids.has(meta.parent); return { id: s.id, kind: sub ? 'sub' : 'main', ...(sub && { parent: meta.parent }), app: this.app, name: sub ? agentLabel(meta.name) : title || first || 'OpenCode session', task: sub ? meta.task : '', project: base(cwd), place, text, mode, needs, model, tokens, log: log.slice(0, 6) }; });
  }
}

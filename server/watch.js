// Finds open Claude Code sessions and their subagents, and keeps a live snapshot. Only ever reads.
import fs from 'node:fs';
import path from 'node:path';
import { Tail, applyLine, newState, agentLabel } from './logs.js';

const json = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const list = d => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };
const mtime = f => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };
const isAlive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };   // signal 0 only checks
const QUIET = 10 * 60_000, RECENT = 2 * 60_000, SETTLED = 3000;

export class Watcher {
  constructor(root, { alive = isAlive, now = Date.now } = {}) {
    this.root = root; this.alive = alive; this.now = now; this.sessions = new Map(); this.files = new Map();
  }

  /** Open sessions, from Claude Code's own list. Older versions have none, so fall back to recently written logs. */
  openSessions() {
    const dir = path.join(this.root, 'sessions'), out = new Map();
    if (fs.existsSync(dir)) {
      for (const e of list(dir)) if (/^\d+\.json$/.test(e.name)) {
        const o = json(path.join(dir, e.name)); if (o?.sessionId && this.alive(o.pid)) out.set(o.sessionId, o);
      }
    } else for (const [id, f] of this.scan()) if (this.now() - mtime(f) < RECENT) out.set(id, { sessionId: id });
    return out;
  }
  scan() {
    const root = path.join(this.root, 'projects'), found = new Map();
    for (const p of list(root)) if (p.isDirectory()) for (const f of list(path.join(root, p.name))) if (f.name.endsWith('.jsonl')) {
      const id = f.name.slice(0, -6), full = path.join(root, p.name, f.name);
      if (!found.has(id) || mtime(full) > mtime(found.get(id))) found.set(id, full);
    }
    return found;
  }

  poll() {
    const open = this.openSessions();
    for (const id of this.sessions.keys()) if (!open.has(id)) this.sessions.delete(id);
    const missing = [...open.keys()].some(id => !this.sessions.has(id));
    if (missing || !(this.tick = ((this.tick ?? 0) + 1) % 20)) this.files = this.scan();   // sessions can move folder
    for (const [id, info] of open) {
      const file = this.files.get(id); if (!file) continue;                                // nothing said yet
      let s = this.sessions.get(id);
      if (!s || s.file !== file) this.sessions.set(id, s = { id, file, tail: new Tail(file), state: newState(), subs: new Map() });
      s.info = info;
      for (const o of s.tail.read()) applyLine(s.state, o);
      this.pollSubs(s);
    }
    return this.snapshot();
  }
  pollSubs(s) {
    const dir = path.join(s.file.slice(0, -6), 'subagents');
    for (const e of list(dir)) {
      const m = /^agent-(.+)\.jsonl$/.exec(e.name); if (!m) continue;
      const file = path.join(dir, e.name), at = mtime(file); let a = s.subs.get(m[1]);
      if (!a) {
        if (this.now() - at > QUIET) continue;                                             // old work, never load it
        s.subs.set(m[1], a = { id: m[1], tail: new Tail(file), state: newState(), meta: {} });
      }
      a.at = at; for (const o of a.tail.read()) applyLine(a.state, o);
      if (!a.meta.finished) a.meta = json(file.replace(/\.jsonl$/, '.meta.json')) || a.meta;
      // A finished subagent can be told to continue right away, so give it a moment.
      a.done = (a.state.ended && this.now() - at > SETTLED) || this.now() - at > QUIET || (a.meta.finished && this.now() - at > 5000);
    }
  }

  /** Changes whenever an agent gets past what it was waiting for. */
  marker(id) {
    for (const s of this.sessions.values()) { const a = s.id === id ? s : s.subs.get(id); if (a) return `${a.state.steps}${a.state.ended}${a.done ?? ''}${s.info.status === 'idle'}`; }
    return 'gone';
  }

  snapshot() {
    const agents = [];
    for (const s of this.sessions.values()) {
      const st = s.state, live = [...s.subs.values()].filter(a => !a.done);
      const idle = s.info.status === 'idle', view = pick(st);
      if (idle && !view.needs) Object.assign(view, { mode: 'rest', place: 'lounge', text: st.text === 'Stopped by you' ? st.text : 'Finished' });
      else if (st.ended && s.info.status === 'busy') Object.assign(view, { mode: 'think', place: 'desk', text: live.length ? 'Waiting for subagents' : 'Working' });
      agents.push({ id: s.id, kind: 'main', name: s.info.name || st.title || path.basename(st.cwd || s.info.cwd || 'Session'), project: path.basename(st.cwd || s.info.cwd || ''), ...view });
      for (const a of live) {
        const boss = [...s.subs.values()].find(b => b !== a && b.state.toolIds.has(a.meta.toolUseId));
        agents.push({ id: a.id, kind: 'sub', parent: boss && !boss.done ? boss.id : s.id, name: agentLabel(a.meta.agentType), task: a.meta.description || '', project: path.basename(a.state.cwd || ''), ...pick(a.state) });
      }
    }
    return { agents };
  }
}
const pick = ({ place, text, mode, needs, model, tokens, log }) => ({ place, text, mode, needs, model, tokens, log: log.slice(0, 6) });

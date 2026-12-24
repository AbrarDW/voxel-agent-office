// Past sessions: what each agent did and when, tokens, and search. Reads the logs, keeps the result in memory, writes nothing.
import fs from 'node:fs';
import path from 'node:path';
import { Tail, newState, agentLabel, claudeFormat } from './logs.js';

const rest = () => new Promise(r => setImmediate(r));          // lets the live view breathe between files
const name = p => String(p || '').split(/[\\/]/).filter(Boolean).pop() || '';
const HITS = 40, PER_SESSION = 3;

/** One log file, read once and then only where it grew. Sessions kept in a database are read again when their stamp changes. */
class Log {
  constructor(file, format) { this.file = file; this.format = format; this.reset(); }
  reset() { Object.assign(this, { tail: new Tail(this.file, Infinity), state: newState(), changes: [], said: [], uses: new Map(), folder: '', first: 0, last: 0, prompts: 0, sig: '', stamp: '' }); }
  read(saved) {
    if (saved) { if (saved.stamp !== this.stamp) { this.reset(); for (const o of saved.events()) this.add(o); this.stamp = saved.stamp; } return; }
    const st = fs.statSync(this.file), stamp = `${st.size} ${st.mtimeMs}`; if (stamp === this.stamp) return;
    if (st.size < (this.tail.offset || 0)) this.reset();       // the file was rewritten
    for (const o of this.tail.read()) this.add(o);
    this.stamp = stamp;
  }
  add(o) {
    const s = this.state, top = s.log[0], at = Date.parse(o?.timestamp) || 0; this.format.apply(s, o); this.folder ||= s.cwd;
    const u = this.format.usage(o, this.file); if (u) this.uses.set(u.id, u.use);
    if (!at || !this.format.dated(o)) return;
    this.first = this.first ? Math.min(this.first, at) : at; this.last = Math.max(this.last, at);
    const t = this.format.spoken(o); if (t) { this.said.push({ at, ...t }); if (t.who === 'You') this.prompts++; }
    const failed = s.log[0] !== top && s.log[0]?.failed ? s.log[0].text : '', sig = [s.place, s.text, s.mode, s.needs].join('|');
    if (sig !== this.sig || failed) { this.sig = sig; this.changes.push([at, s.place, s.text, s.mode, s.needs ? 1 : 0, s.tokens, failed]); }
  }
}
const sum = maps => { const seen = new Map(maps.flatMap(m => [...m])), t = [0, 0, 0]; for (const u of seen.values()) u.forEach((n, i) => t[i] += n); return { fresh: t[0], written: t[1], reused: t[2] }; };

export class History {
  /** `others` are the watchers of other coding agents, such as Codex. */
  constructor(watcher, others = []) { this.watcher = watcher; this.others = others; this.logs = new Map(); this.sessions = new Map(); }
  /** Bring everything up to date. Calls that overlap share one run. */
  refresh() { return this.busy ||= this.run().finally(() => { this.busy = null; }); }
  async run() {
    const next = new Map(), keep = new Set();
    const load = async (file, format = claudeFormat, saved) => { keep.add(file); let l = this.logs.get(file); if (!l) this.logs.set(file, l = new Log(file, format)); try { l.read(saved); } catch (e) { console.error(`Could not read ${path.basename(file)}: ${e.message}`); } await rest(); return l; };
    for (const [id, file] of this.watcher.scan()) {
      const main = await load(file), subs = [], dir = path.join(file.slice(0, -6), 'subagents'); let names = []; try { names = fs.readdirSync(dir); } catch { /* no subagents */ }
      for (const f of names) {
        const m = /^agent-(.+)\.jsonl$/.exec(f); if (!m) continue; const log = await load(path.join(dir, f)); let meta = {}; try { meta = JSON.parse(fs.readFileSync(path.join(dir, f.replace(/\.jsonl$/, '.meta.json')), 'utf8')) || {}; } catch { /* older version */ }
        if (log.changes.length) subs.push({ id: m[1], log, meta });
      }
      if (main.changes.length) next.set(id, { id, main, subs });
    }
    for (const o of this.others) for (const [id, at] of o.scan()) { const log = await (o.events ? load(`${o.app} ${id}`, o.format, { stamp: at, events: () => o.events(id) }) : load(at, o.format)); if (log.changes.length) next.set(id, { id, main: log, subs: [], app: o.app }); }
    // Other agents keep subagents as sessions of their own, next to the main ones.
    for (const s of [...next.values()]) { const m = s.app && s.main.state.meta; let boss = m?.parent && next.get(m.parent); for (let i = 0; boss?.under && i < 9; i++) boss = next.get(boss.under); if (boss && boss !== s && boss.app) { s.under = boss.id; boss.subs.push({ id: s.id, log: s.main, meta: { agentType: m.name || 'Subagent', description: m.task }, boss: m.parent }); } }
    for (const s of [...next.values()]) if (s.under) next.delete(s.id);
    for (const f of this.logs.keys()) if (!keep.has(f)) this.logs.delete(f);
    this.sessions = next;
  }
  brief(s) {
    const all = [s.main, ...s.subs.map(a => a.log)], first = s.main.said.find(t => t.who === 'You')?.text || 'Untitled session';
    return { id: s.id, title: s.main.state.title || (first.length > 60 ? first.slice(0, 59) + '…' : first), project: name(s.main.state.cwd), app: s.app || 'Claude Code', from: Math.min(...all.map(l => l.first)), to: Math.max(...all.map(l => l.last)), prompts: s.main.prompts, subagents: s.subs.length, tokens: sum(all.map(l => l.uses)) };
  }
  /** Folders that Claude Code has been used in, latest first. New agents can only start in one of these. */
  async folders() {
    await this.refresh(); const seen = new Map(); for (const s of [...this.sessions.values()].filter(s => !s.app).sort((a, b) => b.main.last - a.main.last)) if (s.main.folder && !seen.has(s.main.folder)) { let ok = false; try { ok = path.isAbsolute(s.main.folder) && fs.statSync(s.main.folder).isDirectory(); } catch { /* gone */ } if (ok) seen.set(s.main.folder, name(s.main.folder)); }
    return [...seen].map(([folder, n]) => ({ folder, name: n }));
  }
  async folderOf(id) { await this.refresh(); const s = this.sessions.get(id); return s && !s.app ? s.main.folder : ''; }
  async list() {
    await this.refresh(); const all = [...this.sessions.values()];
    return { sessions: all.map(s => this.brief(s)).sort((a, b) => b.to - a.to), tokens: sum(all.flatMap(s => [s.main.uses, ...s.subs.map(a => a.log.uses)])) };
  }
  async session(id) {
    await this.refresh(); const s = this.sessions.get(String(id)); if (!s) return null;
    const agent = (a, log, more) => ({ id: a, model: log.state.model, tokens: sum([log.uses]), changes: log.changes, ...more }), b = this.brief(s);
    return { ...b, agents: [agent(s.id, s.main, { kind: 'main', name: b.title, project: b.project }), ...s.subs.sort((p, q) => p.log.first - q.log.first).map(a => {
      const boss = s.subs.find(o => o !== a && o.log.state.toolIds.has(a.meta.toolUseId));
      return agent(a.id, a.log, { kind: 'sub', parent: a.boss || boss?.id || s.id, name: agentLabel(a.meta.agentType), task: a.meta.description || '', project: b.project });
    })] };
  }
  /** Sessions where one message, step or title holds every word. Newest first. */
  async search(q) {
    await this.refresh(); const words = String(q ?? '').toLowerCase().slice(0, 200).split(/\s+/).filter(Boolean); if (!words.length) return { hits: [], more: false };
    const has = t => { const l = t.toLowerCase(); return words.every(w => l.includes(w)); }, hits = [];
    for (const s of this.sessions.values()) {
      const b = this.brief(s), found = [];
      for (const [agent, who, log] of [[s.id, '', s.main], ...s.subs.map(a => [a.id, agentLabel(a.meta.agentType), a.log])]) {
        for (const t of log.said) if (has(t.text)) found.push({ agent, at: t.at, who: agent === s.id ? t.who : t.who === 'You' ? `Brief for ${who}` : who, text: around(t.text, words) });
        for (const c of log.changes) if (c[3] === 'work' && has(c[2])) found.push({ agent, at: c[0], who: 'Step', text: c[2] });
      }
      if (found.length || has(`${b.title} ${b.project}`)) hits.push({ ...b, count: found.length, found: found.sort((x, y) => y.at - x.at).slice(0, PER_SESSION) });
      await rest();
    }
    hits.sort((x, y) => y.to - x.to); return { hits: hits.slice(0, HITS), more: hits.length > HITS };
  }
}
/** The part of a long text around the first word that matched. */
function around(t, words) {
  const l = t.toLowerCase(), i = Math.min(...words.map(w => l.indexOf(w)).filter(n => n >= 0)), a = Math.max(0, i - 50), b = a + 160;
  return (a ? '…' : '') + t.slice(a, b) + (b < t.length ? '…' : '');
}

// Everything that knows the log format of OpenAI Codex. Written from its public source code; anything unknown is ignored.
import fs from 'node:fs';
import path from 'node:path';
import { Tail, newState, note, showPending, finish, cut } from './logs.js';

const base = p => String(p || '').split(/[\\/]/).filter(Boolean).pop() || '';
const parse = s => { if (typeof s !== 'string') return s || {}; try { return JSON.parse(s) || {}; } catch { return {}; } };
export function describeCodex(name, input) {
  const at = (place, text) => ({ place, text: cut(text) }), a = parse(input), raw = typeof input === 'string' ? input : '';
  if (name === 'apply_patch') return patch(a.input || a.patch || raw);
  if (['shell', 'shell_command', 'local_shell', 'exec_command', 'container.exec', 'unified_exec'].includes(name)) {
    let c = a.cmd ?? a.command ?? a.input ?? ''; if (Array.isArray(c)) c = /^(ba|z|)sh$|^bash|powershell|pwsh/i.test(base(c[0])) && c.length > 2 ? c.at(-1) : c.join(' ');
    return /\bapply_patch\b/.test(c) && /\*\*\* /.test(c) ? patch(c) : at('servers', `Running ${c || 'a command'}`);
  }
  if (name === 'write_stdin') return at('servers', 'Using a running command'); if (name === 'update_plan') return at('board', 'Updating the plan'); if (name === 'web_search') return at('web', `Searching the web: ${a.query || a.queries?.[0] || ''}`);
  if (name === 'view_image') return at('library', `Looking at ${base(a.path)}`); if (/^(read_file|list_dir|grep_files)$/.test(name)) return at('library', `Reading ${base(a.file_path || a.dir_path || a.path) || 'files'}`); if (/spawn_agent/.test(name || '')) return at('desk', 'Briefing a subagent');
  return at('desk', `Using ${String(name || 'a tool').replace(/^mcp__/, '').replace(/[_-]+/g, ' ')}`);
}
const patch = t => { const m = /\*\*\* (Add|Update|Delete) File: (.+)/.exec(t); return { place: 'desk', text: cut(m ? `${{ Add: 'Writing', Update: 'Editing', Delete: 'Deleting' }[m[1]]} ${base(m[2])}` : 'Editing files') }; };
const failed = out => { const t = typeof out === 'string' ? out : JSON.stringify(out ?? ''), code = /"exit_code\\?"\s*:\s*(-?\d+)/.exec(t) || /^(?:Exit code:|Process exited with code) (-?\d+)/m.exec(t); return !!code && code[1] !== '0'; };

export function applyCodex(s, o) {
  if (!o || typeof o !== 'object' || !o.payload || typeof o.payload !== 'object') return s;
  const p = o.payload, at = Date.parse(o.timestamp) || 0; if (at) s.lastAt = at;
  if (o.type === 'session_meta') { const sub = p.source?.subagent?.thread_spawn || {}; s.meta ||= { id: p.id, parent: p.parent_thread_id || sub.parent_thread_id || '', name: p.agent_nickname || sub.agent_nickname || p.agent_role || sub.agent_role || '' }; s.cwd = p.cwd || s.cwd; }
  else if (o.type === 'turn_context') { s.model = p.model || s.model; s.cwd = p.cwd || s.cwd; }
  else if (o.type === 'compacted') note(s, 'Condensed its memory', at);
  else if (o.type === 'event_msg') {
    if (p.type === 'user_message') { s.steps++; s.ended = false; s.pending.clear(); s.first ||= cut(p.message, 48); Object.assign(s, { mode: 'think', needs: false, place: 'desk', text: 'Reading a new message' }); note(s, 'Got a new message', at); }
    else if (p.type === 'task_started' || p.type === 'turn_started') { if (s.ended) Object.assign(s, { ended: false, place: 'desk', mode: 'think', text: 'Thinking' }); }
    else if (p.type === 'task_complete' || p.type === 'turn_complete') finish(s, at);
    else if (p.type === 'turn_aborted') { finish(s, at); s.text = 'Stopped by you'; }
    else if (p.type === 'token_count') s.tokens = p.info?.last_token_usage?.input_tokens || s.tokens;
    else if (p.type === 'agent_message' && !s.pending.size && !s.ended) Object.assign(s, { mode: 'think', text: 'Writing a reply' });
  } else if (o.type === 'response_item') {
    const id = p.call_id || p.id;
    if (['function_call', 'custom_tool_call', 'local_shell_call', 'web_search_call'].includes(p.type)) {
      const d = p.type === 'local_shell_call' ? describeCodex('shell', p.action) : p.type === 'web_search_call' ? describeCodex('web_search', p.action) : describeCodex(p.name, p.arguments ?? p.input);
      if (s.ended) s.ended = false; note(s, d.text, at); s.pending.set(id, d); showPending(s);
      if (p.type === 'web_search_call' && p.status === 'completed') s.pending.delete(id);               // logged once, when it is over
    } else if (['function_call_output', 'custom_tool_call_output'].includes(p.type)) {
      s.steps++; const d = s.pending.get(id); s.pending.delete(id); if (d && failed(p.output)) note(s, `Failed: ${d.text}`, at, true); showPending(s);
    }
  }
  return s;
}
/** The same three helpers the history reader uses for Claude Code logs. */
export const codexFormat = {
  apply: applyCodex, dated: o => ['event_msg', 'response_item'].includes(o?.type),
  spoken: o => o?.type === 'event_msg' && ['user_message', 'agent_message'].includes(o.payload?.type) && typeof o.payload.message === 'string' && o.payload.message.trim() ? { who: o.payload.type === 'user_message' ? 'You' : 'Codex', text: o.payload.message.replace(/\s+/g, ' ').trim().slice(0, 20_000) } : null,
  usage: (o, file) => { const u = o?.type === 'event_msg' && o.payload?.type === 'token_count' && o.payload.info?.total_token_usage; return u ? { id: `codex ${file}`, use: [Math.max(0, (u.input_tokens || 0) - (u.cached_input_tokens || 0)), u.output_tokens || 0, u.cached_input_tokens || 0] } : null; },   // a running total
};

const QUIET = 10 * 60_000, list = d => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } }, mtime = f => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };
export class CodexWatcher {
  app = 'Codex'; format = codexFormat;
  constructor(root, { now = Date.now } = {}) { this.root = root; this.now = now; this.open = new Map(); this.files = new Map(); this.tick = -1; }
  scan() {
    const out = new Map(), walk = (d, deep) => { for (const e of list(d)) { const f = path.join(d, e.name); if (e.isDirectory() && deep) walk(f, deep - 1); const m = /^rollout-.*?([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:_.*)?\.jsonl$/i.exec(e.name); if (m && (!out.has(m[1]) || mtime(f) > mtime(out.get(m[1])))) out.set(m[1], f); } };
    walk(path.join(this.root, 'sessions'), 3); return out;
  }
  /** Codex keeps no list of open sessions, so a session counts as open while its log is being written. */
  poll() {
    if (!(this.tick = (this.tick + 1) % 20)) this.files = this.scan();
    for (const [id, file] of this.files) {
      const at = mtime(file); if (this.now() - at > QUIET) { this.open.delete(id); continue; }
      let s = this.open.get(id); if (!s || s.file !== file) this.open.set(id, s = { id, file, tail: new Tail(file, 20_000_000), state: newState() }); s.at = at; for (const o of s.tail.read()) applyCodex(s.state, o);
    }
    for (const id of this.open.keys()) if (!this.files.has(id)) this.open.delete(id);
    const gone = s => s.state.meta?.parent && s.state.ended && this.now() - s.at > 3000;
    return [...this.open.values()].filter(s => !gone(s)).map(s => { const { place, text, mode, needs, model, tokens, log, meta, first, cwd } = s.state, sub = !!meta?.parent && this.open.has(meta.parent); return { id: s.id, kind: sub ? 'sub' : 'main', ...(sub && { parent: meta.parent }), app: 'Codex', name: sub ? meta.name || 'Subagent' : first || 'Codex session', task: '', project: base(cwd), place, text, mode, needs, model, tokens, log: log.slice(0, 6) }; });
  }
}

// Everything that knows the Claude Code log format lives here.
// If a Claude Code update changes the format, this is the only file to fix.
import fs from 'node:fs';

const base = p => String(p || '').split(/[\\/]/).filter(Boolean).pop() || '';
export const cut = (s, n = 70) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return cut(u, 40); } };

/** Turn a tool call into where the agent goes and what its bubble says. */
export function describeTool(name, input = {}) {
  const at = (place, text, extra) => ({ place, text: cut(text), ...extra });
  switch (name) {
    case 'Edit': case 'MultiEdit': return at('desk', `Editing ${base(input.file_path)}`);
    case 'Write': return at('desk', `Writing ${base(input.file_path)}`);
    case 'NotebookEdit': return at('desk', `Editing ${base(input.notebook_path)}`);
    case 'Read': return at('library', `Reading ${base(input.file_path)}`);
    case 'Grep': return at('library', `Searching for “${cut(input.pattern, 40)}”`);
    case 'Glob': return at('library', `Finding ${cut(input.pattern, 40)}`);
    case 'Bash': case 'PowerShell': return at('servers', input.description || `Running ${input.command ?? 'a command'}`);
    case 'WebSearch': return at('web', `Searching the web: ${input.query ?? ''}`);
    case 'WebFetch': return at('web', `Reading ${host(input.url)}`);
    case 'Agent': case 'Task': return at('desk', `Briefing ${agentLabel(input.subagent_type)}`);
    case 'TodoWrite': case 'EnterPlanMode': case 'mcp__ccd_turn__update_plan': return at('board', 'Updating the plan');
    case 'ExitPlanMode': return at('desk', 'Has a plan for you to approve', { needs: true });
    case 'AskUserQuestion': return at('desk', 'Has a question for you', { needs: true });
    case 'Skill': return at('library', `Using the ${cut(input.skill, 40)} skill`);
    case 'ToolSearch': return at('library', 'Looking for a tool');
    case 'SubagentHandback': return at('desk', 'Writing up the results');
  }
  const mcp = /^mcp__(.+?)__(.+)$/.exec(name || '');
  if (mcp) {
    if (/browser|chrome/i.test(mcp[1])) return at('web', 'Using the browser');
    if (/terminal/i.test(mcp[1])) return at('servers', 'Using the terminal');
    return at('desk', `Using ${mcp[2].replace(/[_-]+/g, ' ')}`);
  }
  return at('desk', `Using ${name || 'a tool'}`);
}

export function agentLabel(type) {
  const s = String(type || 'Subagent').replace(/^.*:/, '').replace(/[-_]+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export const newState = () => ({
  place: 'desk', text: 'Getting started', mode: 'think', needs: false, ended: false,
  title: '', cwd: '', model: '', tokens: 0, log: [], pending: new Map(), toolIds: new Set(), lastAt: 0, steps: 0,
});

export function note(s, text, at, failed = false) {
  if (s.log[0]?.text === text && !failed) return;
  s.log.unshift({ text, at, failed });
  s.log.length = Math.min(s.log.length, 12);
}
export function showPending(s) {
  const all = [...s.pending.values()], t = all.find(p => p.needs) || all.at(-1);
  if (t) Object.assign(s, { place: t.place, text: t.text, needs: !!t.needs, mode: 'work' });
  else Object.assign(s, { text: 'Thinking', needs: false, mode: 'think' });   // stays where it was
}

/** Apply one parsed log line to an agent's state. Unknown lines are ignored. */
export function applyLine(s, o) {
  if (!o || typeof o !== 'object') return s;
  const at = Date.parse(o.timestamp) || 0;
  if (o.type === 'custom-title' && o.customTitle) s.title = cut(o.customTitle, 60);
  if (o.type !== 'user' && o.type !== 'assistant' && o.type !== 'system') return s;
  if (o.cwd) s.cwd = o.cwd;
  if (at) s.lastAt = at;
  const content = o.message?.content, parts = Array.isArray(content) ? content : [];

  if (o.type === 'assistant') {
    if (s.ended) { s.ended = false; s.place = 'desk'; }        // carried on after finishing
    const u = o.message?.usage;
    if (u) s.tokens = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) || s.tokens;
    if (o.message?.model && !o.message.model.startsWith('<')) s.model = o.message.model;
    let used = false;
    for (const c of parts) if (c.type === 'tool_use') {
      const d = describeTool(c.name, c.input); used = true;
      s.pending.set(c.id, d); s.toolIds.add(c.id); note(s, d.text, at);
    }
    if (used) showPending(s);
    // The last thinking block also says end_turn, seconds before the reply itself, so only text counts.
    else if (parts.some(c => c.type === 'text') && ['end_turn', 'stop_sequence', 'refusal'].includes(o.message?.stop_reason)) finish(s, at);
    else if (!s.pending.size) Object.assign(s, { mode: 'think', needs: false, text: parts.some(c => c.type === 'text') ? 'Writing a reply' : 'Thinking' });
  } else if (o.type === 'user') {
    s.steps++;                                                 // something was answered or finished
    const results = parts.filter(c => c.type === 'tool_result');
    if (results.length) {
      for (const r of results) {
        const d = s.pending.get(r.tool_use_id); s.pending.delete(r.tool_use_id);
        if (r.is_error && d) note(s, `Failed: ${d.text}`, at, true);
      }
      if (o.toolEndsTurn) finish(s, at); else showPending(s);
    } else if (!o.isMeta && !o.isVisibleInTranscriptOnly) {
      s.pending.clear();
      const text = typeof content === 'string' ? content : parts.map(c => c.text || '').join(' ');
      if (text.startsWith('[Request interrupted')) { finish(s, at); s.text = 'Stopped by you'; }
      else { s.ended = false; Object.assign(s, { mode: 'think', needs: false, place: 'desk', text: 'Reading a new message' }); note(s, 'Got a new message', at); }
    }
  } else if (o.subtype === 'compact_boundary') note(s, 'Condensed its memory', at);
  else if (o.subtype === 'api_error') note(s, 'Hit an API error, retrying', at, true);
  return s;
}
export function finish(s, at) {
  s.pending.clear(); note(s, 'Finished', at);
  Object.assign(s, { ended: true, mode: 'rest', needs: false, place: 'lounge', text: 'Finished' });
}

/** Reads new complete lines from a growing .jsonl file. Starts near the end of large files. */
export class Tail {
  constructor(file, startBytes = 2_000_000) { this.file = file; this.offset = null; this.start = startBytes; }
  read() {
    let size; try { size = fs.statSync(this.file).size; } catch { return []; }
    let skip = false;
    if (this.offset === null) { this.offset = Math.max(0, size - this.start); skip = this.offset > 0; }
    if (size < this.offset) this.offset = 0;                  // file was rewritten
    if (size === this.offset) return [];
    const buf = Buffer.alloc(size - this.offset), fd = fs.openSync(this.file, 'r');
    let got; try { got = fs.readSync(fd, buf, 0, buf.length, this.offset); } finally { fs.closeSync(fd); }
    const end = buf.subarray(0, got).lastIndexOf(10); if (end < 0) { if (skip) this.offset = null; return []; }
    const from = skip ? buf.indexOf(10) + 1 : 0;
    this.offset += end + 1;                                   // a half-written last line waits for next time
    const out = [];
    for (const line of buf.toString('utf8', from, end + 1).split('\n')) if (line) try { out.push(JSON.parse(line)); } catch { /* damaged line */ }
    return out;
  }
}

/** What was said in a log line, for searching. Leaves out tool output and text that Claude Code adds by itself. */
export function spokenText(o) {
  if ((o?.type !== 'user' && o?.type !== 'assistant') || o.isMeta || o.isVisibleInTranscriptOnly || o.isCompactSummary) return null;
  const c = o.message?.content, raw = typeof c === 'string' ? c : Array.isArray(c) ? c.filter(p => p.type === 'text').map(p => p.text).join('\n') : '';
  const text = raw.replace(/<(system-reminder|task-notification|local-command-[a-z]+|command-[a-z]+)>[\s\S]*?<\/\1>/g, ' ').replace(/\s+/g, ' ').trim();
  return text && !text.startsWith('[Request interrupted') ? { who: o.type === 'user' ? 'You' : 'Claude', text: text.slice(0, 20_000) } : null;
}
/** Tokens of one reply. A reply is logged once per block, always with the same id, so count each id once. */
export function usageOf(o) {
  const u = o?.type === 'assistant' && o.message?.usage; if (!u || !o.message.id) return null;
  return { id: o.message.id, use: [(u.input_tokens || 0) + (u.cache_creation_input_tokens || 0), u.output_tokens || 0, u.cache_read_input_tokens || 0] };
}
export const claudeFormat = { apply: applyLine, spoken: spokenText, usage: usageOf, dated: o => ['user', 'assistant', 'system'].includes(o?.type) };

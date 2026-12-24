// Agents started from the office: Claude Code running in the background, kept open so it can be sent more messages.
import { spawn as realSpawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const MAX = 6, KEEP = 60, LONG = 20_000;
export const isId = s => typeof s === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);
/** Full path of a program, so that a file in the project folder can never be started in its place. */
export function findProgram(name, env = process.env) {
  const exts = process.platform === 'win32' ? ['.exe'] : [''];
  for (const d of (env.PATH || env.Path || '').split(path.delimiter)) if (path.isAbsolute(d)) for (const e of exts) { const f = path.join(d, name + e); try { if (fs.statSync(f).isFile() || fs.lstatSync(f).isSymbolicLink()) return f; } catch { try { if (fs.lstatSync(f)) return f; } catch { /* not here */ } } }
  return null;
}
const friendly = t => /\/login|not logged in|log in|invalid api key|authenticat/i.test(t) ? 'The claude command is signed out. Open a terminal, run claude, sign in, then try again.' : t;

export class Runs {
  constructor({ bin = process.env.CLAUDE_BIN || findProgram('claude'), args = [], spawn = realSpawn, onchange = () => {} } = {}) { Object.assign(this, { bin, args, spawn, onchange }); this.all = new Map(); }
  has(id) { const r = this.all.get(id); return !!r && !r.closed; }
  /** Start a session in a folder, or carry on with an old one when `resume` is given. */
  start({ folder, text, name, resume }) {
    text = clean(text); if (!text) throw new Error('Write a message first.'); if (!this.bin) throw new Error('The claude command was not found on this computer.');
    if ([...this.all.values()].filter(r => !r.closed).length >= MAX) throw new Error(`The office can run ${MAX} agents at once. Stop one first.`);
    if (resume && this.has(resume)) throw new Error('This session is already running here.');
    const id = resume || randomUUID(), title = String(name || '').replace(/[\u0000-\u001f]/g, ' ').trim().replace(/^-+/, '').slice(0, 60), env = { ...process.env };
    for (const k of ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SESSION_ID']) delete env[k];          // it is not a child of another session
    // "manual" always asks before risky steps. The requests reach the office through the hook; unanswered ones are refused.
    const args = [...this.args, '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'manual', '--disallowedTools=AskUserQuestion', ...(resume ? ['--resume', id] : ['--session-id', id]), ...(title ? [`--name=${title}`] : [])];
    const child = this.spawn(this.bin, args, { cwd: folder, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const run = { id, child, status: 'working', error: '', seq: this.all.get(id)?.seq || 0, talk: this.all.get(id)?.talk || [], closed: false, waiting: 0 }; this.all.set(id, run);
    let rest = '', err = '';
    child.stdout.setEncoding('utf8').on('data', d => { rest += d; const lines = rest.split('\n'); rest = lines.pop(); for (const l of lines) { let o; try { o = JSON.parse(l); } catch { continue; } this.line(run, o); } });
    child.stderr.setEncoding('utf8').on('data', d => { err = (err + d).slice(-2000); }); child.stdin.on('error', () => {});
    child.on('error', e => { err = e.message; end(1); }); child.on('close', code => end(code));
    const end = code => { if (run.closed) return; run.closed = true; if (code && !run.stopped && !run.error) run.error = friendly(err.trim().split('\n').pop() || `Claude Code stopped with code ${code}.`); run.status = run.error ? 'failed' : 'ended'; this.touch(run); };
    this.say(run, text); return id;
  }
  say(run, text) { run.talk.push({ who: 'You', text }); run.waiting++; run.status = 'working'; run.error = ''; run.child.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } }) + '\n'); this.touch(run); }
  message(id, text) { const r = this.all.get(id); text = clean(text); if (!text) throw new Error('Write a message first.'); if (!r || r.closed) throw new Error('This agent is no longer running.'); this.say(r, text); }
  line(run, o) {
    if (o.type === 'assistant' && !o.parent_tool_use_id) { const t = (o.message?.content || []).filter(c => c.type === 'text').map(c => c.text).join('\n').trim(); if (t) { run.talk.push({ who: 'Claude', text: t.slice(0, LONG) }); this.touch(run); } }
    if (o.type === 'result') { run.waiting = Math.max(0, run.waiting - 1); run.error = o.is_error ? friendly(String(o.result || o.errors?.join(' ') || 'Something went wrong.').slice(0, 500)) : ''; run.status = run.error ? 'failed' : run.waiting ? 'working' : 'ready'; this.touch(run); }
  }
  /** Close the input so it can finish neatly, and end it for good if it does not. */
  stop(id) {
    const r = this.all.get(id); if (!r || r.closed) return false; r.stopped = true; const busy = r.status === 'working'; r.child.stdin.end();
    const kill = () => { if (r.closed) return; if (process.platform === 'win32' && r.child.pid) realSpawn('taskkill', ['/PID', String(r.child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => r.child.kill()); else r.child.kill(); };
    if (busy) kill(); else setTimeout(kill, 4000).unref(); return true;
  }
  stopAll() { for (const id of this.all.keys()) this.stop(id); }
  touch(run) { run.seq++; run.talk = run.talk.slice(-KEEP); this.onchange(); }
  list() { return [...this.all.values()].slice(-30).map(r => ({ id: r.id, status: r.status, seq: r.seq, error: r.error, open: !r.closed })); }
  talk(id) { return this.all.get(id)?.talk || null; }
}
export const clean = t => typeof t === 'string' ? t.trim().slice(0, 50_000) : '';

/** Command that opens a normal terminal window in a folder, optionally carrying on with a session there. */
export function terminalCommand(folder, resume, { platform = process.platform, find = findProgram } = {}) {
  if (platform === 'win32') {
    const claude = resume && find('claude'), wt = find('wt'); if (resume && !claude) return null;
    if (wt) return [wt, ['-d', folder.replaceAll(';', '\\;'), ...(claude ? [claude.replaceAll(';', '\\;'), '--resume', resume] : [])]];       // ; separates commands in Windows Terminal
    return null;
  }
  if (platform === 'darwin' && !resume) return ['/usr/bin/open', ['-a', 'Terminal', folder]];
  return null;
}
export function openTerminal(folder, resume) {
  const c = terminalCommand(folder, resume); if (!c) throw new Error('Windows Terminal was not found on this computer.');
  return new Promise((ok, no) => { const p = realSpawn(c[0], c[1], { cwd: folder, detached: true, stdio: 'ignore' }); p.on('error', () => no(new Error('The terminal could not be opened.'))); p.on('spawn', () => { p.unref(); ok(); }); });
}

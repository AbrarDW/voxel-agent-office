// OpenCode agents started from the office. They share one OpenCode server, which only this office can use and which closes with it.
import { spawn as realSpawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { findProgram, clean } from './runs.js';

const PLUGIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'hook', 'office-opencode.js'), MAX = 6, KEEP = 60, LONG = 20_000;
export const isOpenCodeId = s => typeof s === 'string' && /^ses_[0-9A-Za-z]{8,60}$/.test(s);
/** The real program. On Windows, npm puts only a script on the PATH and the program in a folder next to it. */
export function findOpenCode(env = process.env, platform = process.platform) {
  const found = findProgram('opencode', env); if (found || platform !== 'win32') return found;
  for (const d of (env.PATH || env.Path || '').split(path.delimiter)) if (path.isAbsolute(d)) for (const f of ['opencode-ai/bin/opencode.exe', ...['x64', 'x64-baseline', 'arm64'].flatMap(a => [`opencode-ai/node_modules/opencode-windows-${a}/bin/opencode.exe`, `opencode-windows-${a}/bin/opencode.exe`])]) { const p = path.join(d, 'node_modules', f); try { if (fs.statSync(p).size > 1e6) return p; } catch { /* not here */ } }       // a tiny file is only npm's placeholder
  return null;
}
const like = (text, pattern) => new RegExp(`^${String(pattern).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 's').test(text);
/** True when every agent has to ask before commands, edits, web pages and tools the office does not know. OpenCode uses the last rule that fits. */
export function asksFirst(agents) {
  return Array.isArray(agents) && agents.length > 0 && agents.every(a => Array.isArray(a.permission) && ['bash', 'edit', 'webfetch', 'some_other_tool'].every(tool => {
    const rules = a.permission.filter(r => like(tool, r.permission)), last = rules.findLastIndex(r => r.pattern === '*' && ['ask', 'deny'].includes(r.action)); return last >= 0 && !rules.slice(last).some(r => r.action === 'allow');
  }));
}
const freePort = () => new Promise((ok, no) => { const s = net.createServer().on('error', no).listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const textOf = e => String(e?.data?.message || e?.message || e?.name || 'Something went wrong.').slice(0, 500);

export class OpenCodeRuns {
  constructor({ bin = findOpenCode(), args = [], env = process.env, folder = os.tmpdir(), spawn = realSpawn, onchange = () => {}, startup = 120_000 } = {}) { Object.assign(this, { bin, args, env, folder, spawn, onchange, startup }); this.all = new Map(); this.secret = randomBytes(32).toString('hex'); this.port = 0; this.server = null; }
  has(id) { const r = this.all.get(id); return !!r && !r.closed; }
  active() { return [...this.all.values()].filter(r => !r.closed).length; }

  /** The shared server, started when first needed. */
  serve() {
    if (this.server) return this.server.ready;
    const s = this.server = { password: randomBytes(24).toString('base64url'), url: '', config: path.join(this.folder, `opencode-run-${process.pid}-${randomBytes(6).toString('hex')}.json`), gone: false };
    s.ready = (async () => {
      const port = await freePort(); if (s.gone) throw new Error('Stopped.');
      fs.mkdirSync(this.folder, { recursive: true, mode: 0o700 });
      for (const f of fs.readdirSync(this.folder)) { const pid = /^opencode-run-(\d+)-[0-9a-f]+\.json$/.exec(f)?.[1]; if (pid) try { process.kill(Number(pid), 0); } catch (e) { if (e.code === 'ESRCH') fs.rmSync(path.join(this.folder, f), { force: true }); } }      // left by an office that was cut off
      fs.writeFileSync(s.config, JSON.stringify({ port: this.port, secret: this.secret }), { mode: 0o600 });
      let own = {}; try { own = JSON.parse(this.env.OPENCODE_CONFIG_CONTENT) || {}; } catch { /* none */ }
      const env = { ...this.env, OPENCODE_SERVER_USERNAME: 'opencode', OPENCODE_SERVER_PASSWORD: s.password, VOXEL_OFFICE_RUN: s.config, VOXEL_OFFICE_PID: String(process.pid), OPENCODE_CONFIG_CONTENT: JSON.stringify({ ...own, plugin: [...(own.plugin || []), pathToFileURL(PLUGIN).href] }) };
      const child = s.child = this.spawn(this.bin, [...this.args, 'serve', '--hostname', '127.0.0.1', '--port', String(port)], { cwd: this.folder, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      await new Promise((ok, no) => {
        let out = '', err = ''; const timer = setTimeout(() => { no(new Error('OpenCode did not start in time.')); this.close(s); }, this.startup);
        const over = e => { clearTimeout(timer); const why = e?.message || err.trim().split('\n').pop()?.slice(0, 300) || 'OpenCode stopped.'; no(new Error(why)); this.lost(s, why); };
        child.stdout.setEncoding('utf8').on('data', d => { if (s.url) return; out += d; const m = /listening on (http:\/\/127\.0\.0\.1:\d+)/.exec(out); if (m) { s.url = m[1]; clearTimeout(timer); ok(); } });
        child.stderr.setEncoding('utf8').on('data', d => { err = (err + d).slice(-2000); }); child.on('error', over); child.on('close', () => over());
      });
      this.listen(s); return s;
    })();
    s.ready.catch(() => { if (this.server === s) this.close(s); }); return s.ready;
  }
  async api(s, method, url, folder, body, time = this.startup) {
    const r = await fetch(`${s.url}${url}${folder ? `${url.includes('?') ? '&' : '?'}directory=${encodeURIComponent(folder)}` : ''}`, { method, headers: { authorization: `Basic ${Buffer.from(`opencode:${s.password}`).toString('base64')}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(time) }), t = await r.text();
    let o = null; try { o = t ? JSON.parse(t) : null; } catch { /* not JSON */ } if (!r.ok) throw new Error(`OpenCode could not do that: ${textOf(o?.error || o)}`); return o;
  }
  /** Start a session in a folder, or carry on with an old one when `resume` is given. */
  async start({ folder, text, name, resume }) {
    text = clean(text); if (!text) throw new Error('Write a message first.'); if (!this.bin) throw new Error('The opencode command was not found on this computer.');
    if (this.active() >= MAX) throw new Error(`The office can run ${MAX} agents at once. Stop one first.`); if (resume && this.has(resume)) throw new Error('This session is already running here.');
    const s = await this.serve();
    // Checked before anything is sent: if OpenCode did not take over the strict rules, nothing starts.
    if (!asksFirst(await this.api(s, 'GET', '/agent', folder))) throw new Error('OpenCode did not accept the rule to ask before risky steps, so the agent was not started.');
    const title = String(name || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 60), id = resume || (await this.api(s, 'POST', '/session', folder, title ? { title } : {}))?.id; if (!isOpenCodeId(id)) throw new Error('OpenCode did not start a session.');
    if (resume && this.has(resume)) throw new Error('This session is already running here.');
    const old = this.all.get(id), run = { id, folder, s, status: 'working', error: '', seq: old?.seq || 0, talk: old?.talk || [], closed: false }; this.all.set(id, run);
    try { await this.say(run, text); } catch (e) { run.closed = true; run.status = 'failed'; run.error = e.message; this.touch(run); throw e; }
    return id;
  }
  async say(run, text) { run.talk.push({ who: 'You', text }); run.status = 'working'; run.error = ''; this.touch(run); await this.api(run.s, 'POST', `/session/${run.id}/prompt_async`, run.folder, { parts: [{ type: 'text', text }] }, 30_000); }
  async message(id, text) { const r = this.all.get(id); text = clean(text); if (!text) throw new Error('Write a message first.'); if (!r || r.closed) throw new Error('This agent is no longer running.'); await this.say(r, text); }

  /** Follow what the server reports, and connect again if the line drops. */
  async listen(s) {
    while (!s.gone) {
      try {
        const r = await fetch(`${s.url}/global/event`, { headers: { authorization: `Basic ${Buffer.from(`opencode:${s.password}`).toString('base64')}` }, signal: (s.stop = new AbortController()).signal }); let b = ''; const d = new TextDecoder();
        for await (const part of r.body) { b += d.decode(part, { stream: true }); const m = b.split(/\r?\n\r?\n/); b = m.pop(); for (const x of m) { try { this.event(JSON.parse(x.replace(/^data: ?/, '')).payload); } catch { /* not for us */ } } }
      } catch { /* closed, or tried again below */ }
      if (s.gone) return; await new Promise(r => setTimeout(r, 1000));
      for (const run of this.all.values()) if (!run.closed && run.s === s && run.status === 'working') try { if (!(await this.api(s, 'GET', '/session/status', run.folder, undefined, 5000))?.[run.id]) { run.status = 'ready'; this.touch(run); } } catch { /* next time */ }
    }
  }
  event(e) {
    const p = e?.properties || {}, run = this.all.get(p.sessionID || p.part?.sessionID); if (!run || run.closed) return;
    if (e.type === 'message.part.updated' && p.part.type === 'text' && p.part.time?.end && !p.part.synthetic && !p.part.ignored && p.part.text?.trim()) { if (run.last !== p.part.id) { run.last = p.part.id; run.talk.push({ who: 'OpenCode', text: p.part.text.trim().slice(0, LONG) }); this.touch(run); } }
    else if (e.type === 'session.status') { const t = p.status?.type; if (t === 'idle') { if (run.status === 'working') { run.status = 'ready'; this.touch(run); } } else if (t) { run.status = 'working'; run.error = t === 'retry' ? `Trying again: ${String(p.status.message || 'no answer').slice(0, 300)}` : ''; this.touch(run); } }
    else if (e.type === 'session.error' && p.error?.name !== 'MessageAbortedError') { run.status = 'failed'; run.error = textOf(p.error); this.touch(run); }
  }
  stop(id) {
    const r = this.all.get(id); if (!r || r.closed) return false; r.closed = true; r.status = 'ended'; r.error = ''; this.touch(r); const s = r.s;
    this.api(s, 'POST', `/session/${id}/abort`, r.folder, {}, 5000).catch(() => {}).then(() => { if (!this.active() && this.server === s) { clearTimeout(this.idle); this.idle = setTimeout(() => !this.active() && this.close(s), 60_000); this.idle.unref?.(); } }); return true;
  }
  lost(s, why) { for (const r of this.all.values()) if (r.s === s && !r.closed) { r.closed = true; r.status = 'failed'; r.error = why; this.touch(r); } this.close(s); }
  close(s = this.server) {
    if (!s || s.gone) return; s.gone = true; if (this.server === s) this.server = null; s.stop?.abort(); try { fs.rmSync(s.config, { force: true }); } catch { /* gone */ }
    const c = s.child; if (!c?.pid || c.exitCode !== null) return; if (process.platform === 'win32') realSpawn('taskkill', ['/PID', String(c.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => c.kill()); else c.kill();
  }
  stopAll() { for (const r of this.all.values()) if (!r.closed) { r.closed = true; r.status = 'ended'; } this.close(); }
  touch(run) { run.seq++; run.talk = run.talk.slice(-KEEP); this.onchange(); }
  list() { return [...this.all.values()].slice(-30).map(r => ({ id: r.id, status: r.status, seq: r.seq, error: r.error, open: !r.closed })); }
  talk(id) { return this.all.get(id)?.talk || null; }
}

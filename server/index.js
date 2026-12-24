// Local-only web server: serves the office and streams live agent state to it.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Watcher } from './watch.js';
import { Approvals } from './approvals.js';
import * as hooks from './hooks.js';
import { Store } from './store.js';
import { History } from './history.js';
import { CodexWatcher } from './codex.js';
import { OpenCodeWatcher } from './opencode.js';
import { Runs, isId, openTerminal } from './runs.js';
import { OpenCodeRuns, isOpenCodeId } from './opencode-runs.js';
import { phoneHost } from './phone.js';

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const HEADERS = {
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin',
  // connect-src 'self': the page cannot send what it shows anywhere else
  'Content-Security-Policy': "default-src 'none'; script-src 'self' https://cdn.jsdelivr.net/npm/three@0.128.0/; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self' vscode-webview: vscode-file:",
};

const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
const bodyOf = req => new Promise((ok, no) => { let s = ''; req.setEncoding('utf8'); req.on('data', d => { s += d; if (s.length > 1_000_000) { req.destroy(); no(new Error('Too long')); } }).on('end', () => { try { ok(JSON.parse(s) || {}); } catch (e) { no(e); } }).on('error', no); });

/** `key` is needed to answer permission requests. It is only ever printed in the terminal, so agents cannot approve themselves. */
export function createServer(watcher, { every = 500, key = randomBytes(24).toString('base64url'), places = hooks.places(), others = [], runs = new Runs(), openRuns = new OpenCodeRuns({ folder: places.office }), terminal = openTerminal } = {}) {
  const both = [runs, openRuns], code = others.find(o => o.app === 'OpenCode' && o.folders), runsOf = id => isOpenCodeId(id) ? openRuns : runs;
  const clients = new Set(), store = new Store(places.office), past = new History(watcher, others), approvals = new Approvals(hooks.readConfig(places)?.secret || randomBytes(32).toString('hex')); let last = '';
  const update = () => {
    let next; try { const snap = watcher.poll(); for (const o of others) snap.agents.push(...o.poll(approvals.waiting())); next = JSON.stringify({ ...approvals.apply(snap, watcher), hooks: hooks.installed(places), rev: store.rev, phone: !!phoneHost(places), runs: both.flatMap(r => r.list()) }); } catch (e) { console.error('Could not read the logs:', e.message); return; }
    if (next !== last) { last = next; for (const c of clients) c.write(`data: ${last}\n\n`); }
  };
  const server = http.createServer((req, res) => {
    // Refuse other host names, so a website cannot reach this server through DNS tricks.
    const name = (req.headers.host || '').replace(/:\d+$/, '');
    // Requests that Tailscale passes on carry these headers, whatever host they claim, and always need the key.
    const far = ['x-forwarded-for', 'x-forwarded-host', 'tailscale-user-login'].some(h => h in req.headers), phone = far && phoneHost(places), known = far ? phone && name === phone : ['localhost', '127.0.0.1'].includes(name);
    if (!known || !['GET', 'POST'].includes(req.method)) { res.writeHead(403, HEADERS); return res.end('Forbidden'); }
    const url = new URL(req.url, 'http://localhost').pathname;
    if (req.method === 'POST') return post(req, res, url, far).catch(() => { if (!res.headersSent) res.writeHead(400, HEADERS); res.end(); });
    if (far && ['/events', '/office'].includes(url) && !same(/(?:^|;\s*)office=([\w-]+)/.exec(req.headers.cookie || '')?.[1] || '', key)) { res.writeHead(403, HEADERS); return res.end('Open the phone link again'); }
    if (url === '/events') {
      res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/event-stream' });
      if (!clients.size) update();
      clients.add(res); res.write(`retry: 1500\ndata: ${last || '{"agents":[]}'}\n\n`);
      return req.on('close', () => clients.delete(res));
    }
    if (url === '/office') { res.writeHead(200, { ...HEADERS, 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ rev: store.rev, data: store.data })); }
    const file = path.join(WEB, url === '/' ? 'index.html' : url), type = TYPES[path.extname(file)];
    if (!file.startsWith(WEB + path.sep) || !type) { res.writeHead(404, HEADERS); return res.end('Not found'); }
    fs.readFile(file, (e, data) => { res.writeHead(e ? 404 : 200, { ...HEADERS, 'Content-Type': type }); res.end(e ? 'Not found' : data); });
  });
  async function post(req, res, url, far) {
    const send = (code, o = {}) => { res.writeHead(code, { ...HEADERS, 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); }, { origin, host } = req.headers, mine = origin === `${far ? 'https' : 'http'}://${host}`;
    if (url === '/hook') {
      if (origin || far) return send(403);                                      // browsers always send this; the hook never does
      const m = await bodyOf(req), config = hooks.readConfig(places); if (config) approvals.secret = config.secret;
      const answer = (behavior, sig) => send(200, { behavior, sig }); watcher.poll();
      const ask = m.app === 'OpenCode' ? approvals.openCode(m, others.find(o => o.app === m.app)?.parentOf(m.session), answer, m.run === true ? openRuns.secret : undefined) : approvals.event(m, watcher, answer, runs.has(m.session));
      if (ask) res.on('close', () => { ask.closed(); update(); });
      return update();
    }
    if (url === '/office' && mine && !far) return office();               // only from our own page; changing furniture needs no key
    async function office() {
      const m = await bodyOf(req); let ok; try { ok = store.save(m.rev, m.data); } catch (e) { return send(400, { error: e.message }); }
      update(); return send(ok ? 200 : 409, { rev: store.rev });
    }
    if (!mine || !same(req.headers['x-office-key'] || '', key)) return send(403);
    if (url === '/office') return office();
    if (url === '/check') { if (far) res.setHeader('Set-Cookie', `office=${key}; Path=/; HttpOnly; Secure; SameSite=Strict`); return send(200); }
    if (url === '/phone') return send(200, { host: phoneHost(places) });
    if (url.startsWith('/agents/')) try {
      const m = await bodyOf(req);
      if (url === '/agents/folders') return send(200, { folders: await past.folders(), openCode: await openFolders() });
      if (url === '/agents/start' || url === '/agents/resume') { if (both.reduce((n, r) => n + r.list().filter(x => x.open).length, 0) >= 6) throw new Error('The office can run 6 agents at once. Stop one first.'); openRuns.port = server.address().port; }
      if (url === '/agents/start' && m.app === 'OpenCode') { if (!(await openFolders()).some(f => f.folder === m.folder)) throw new Error('Choose one of your project folders.'); return send(200, { id: await openRuns.start({ folder: m.folder, text: m.text, name: m.name }) }); }
      if (url === '/agents/start') { if (!(await past.folders()).some(f => f.folder === m.folder)) throw new Error('Choose one of your project folders.'); return send(200, { id: runs.start({ folder: m.folder, text: m.text, name: m.name }) }); }
      if (!isId(m.id) && !isOpenCodeId(m.id)) return send(404, { error: 'That session was not found.' });
      if (url === '/agents/talk') { const talk = runsOf(m.id).talk(m.id); return send(talk ? 200 : 404, { talk }); }
      if (url === '/agents/say') { await runsOf(m.id).message(m.id, m.text); return send(200); }
      if (url === '/agents/stop') return send(runsOf(m.id).stop(m.id) ? 200 : 404);
      if (isOpenCodeId(m.id)) {
        const s = url === '/agents/resume' && code?.about(m.id); if (!s) return send(404, { error: 'That session was not found.' }); if (!fs.existsSync(s.folder)) throw new Error('The folder of this session was not found.');
        if (s.busy && !openRuns.has(m.id)) throw new Error('This session is still working somewhere else. Wait for it or stop it there first.'); return send(200, { id: await openRuns.start({ folder: s.folder, text: m.text, resume: m.id }) });
      }
      const folder = await past.folderOf(m.id), open = watcher.openSessions().has(m.id) || runs.has(m.id); if (!folder || !fs.existsSync(folder)) throw new Error('The folder of this session was not found.');
      if (url === '/agents/resume') { if (open) throw new Error('This session is still open somewhere else. Close it there first.'); return send(200, { id: runs.start({ folder, text: m.text, resume: m.id }) }); }
      if (url === '/agents/terminal') { if (far) throw new Error('Terminals open on the computer, so use this button there.'); await terminal(folder, m.resume === true && !open ? m.id : ''); return send(200); }
    } catch (e) { return send(400, { error: e.message }); }
    if (url === '/history/list') return send(200, await past.list());       // past conversations need the private link too
    if (url === '/history/search') return send(200, await past.search((await bodyOf(req)).q));
    if (url === '/history/session') { const s = await past.session((await bodyOf(req)).id); return send(s ? 200 : 404, s || {}); }
    if (url === '/decide') { const m = await bodyOf(req), ok = approvals.decide(m.id, m.allow === true); update(); return send(ok ? 200 : 409); }
    if (url === '/remove-hooks') { try { hooks.remove(places); update(); return send(200); } catch (e) { return send(500, { error: e.message }); } }
    send(404);
  }
  /** Folders for OpenCode agents: those used with OpenCode or Claude Code. None when OpenCode is not installed. */
  async function openFolders() {
    if (!openRuns.bin) return []; const seen = new Map((await past.folders()).map(f => [path.normalize(f.folder), f])), out = [];
    for (const f of code?.folders() || []) { const k = path.normalize(f); if (path.isAbsolute(f) && fs.existsSync(f)) { out.push({ folder: f, name: path.basename(f) || f }); seen.delete(k); } } return [...out, ...seen.values()];
  }
  const timer = setInterval(() => clients.size && update(), every);      // rests when nobody is watching
  runs.onchange = openRuns.onchange = () => clients.size && update();
  server.on('close', () => { clearInterval(timer); runs.stopAll(); openRuns.stopAll(); });
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 4180, root = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const key = randomBytes(24).toString('base64url'), config = hooks.readConfig(), p = hooks.places();
  if (config && config.port !== port) fs.writeFileSync(p.config, JSON.stringify({ ...config, port }), { mode: 0o600 });
  const runs = new Runs(), openRuns = new OpenCodeRuns({ folder: p.office }); for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { runs.stopAll(); openRuns.stopAll(); process.exit(0); });   // agents started here end with the office
  createServer(new Watcher(root), { key, runs, openRuns, others: [new CodexWatcher(process.env.CODEX_HOME || path.join(os.homedir(), '.codex')), new OpenCodeWatcher()] }).on('error', e => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is in use. Set PORT to another number.` : e.message); process.exit(1); })
    .listen(port, '127.0.0.1', () => console.log(`Agent office is open at http://localhost:${port}/#key=${key}\nUse this full link to answer permission requests; keep it to yourself.\n${hooks.installed() ? 'Alerts are on.' : 'For instant alerts, run: npm run hooks:install'}`));
}

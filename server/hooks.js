// Adds or removes the office hooks in Claude Code's settings. Always backs the file up first.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const places = (env = process.env) => {
  const claude = env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), office = env.OFFICE_HOME || path.join(os.homedir(), '.voxel-agent-office');
  return { claude, office, settings: path.join(claude, 'settings.json'), script: path.join(office, 'office-hook.mjs'), config: path.join(office, 'hook.json'),
    plugin: path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'opencode', 'plugins', 'voxel-agent-office.js') };
};
const SOURCE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'hook', 'office-hook.mjs');
const isOurs = h => h?.type === 'command' && Array.isArray(h.args) && h.args.some(a => /[\\/]office-hook\.mjs$/.test(a));

function readSettings(p) {
  if (!fs.existsSync(p.settings)) return { data: {}, text: null };
  const text = fs.readFileSync(p.settings, 'utf8');
  try { const data = JSON.parse(text.replace(/^\uFEFF/, '')); if (data && typeof data === 'object' && !Array.isArray(data)) return { data, text }; } catch { /* below */ }
  throw new Error(`${p.settings} is not valid JSON, so it was left alone.`);
}
function save(p, data, text) {
  let backup = null;
  if (text !== null) { backup = `${p.settings}.office-backup-${new Date().toISOString().replace(/[:.]/g, '-')}`; fs.writeFileSync(backup, text, { flag: 'wx' }); }
  const indent = /^\{\r?\n([ \t]+)/.exec(text || '')?.[1] || '  ', tmp = `${p.settings}.office-tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, indent) + '\n'); fs.renameSync(tmp, p.settings);
  return backup;
}
/** Take out only our own hooks; everything else keeps its place. */
function without(data) {
  const out = { ...data, hooks: {} };
  for (const [event, groups] of Object.entries(data.hooks || {})) {
    const kept = !Array.isArray(groups) ? groups : groups.map(g => Array.isArray(g?.hooks) && g.hooks.some(isOurs) ? { ...g, hooks: g.hooks.filter(h => !isOurs(h)) } : g).filter(g => !(Array.isArray(g?.hooks) && !g.hooks.length));
    if (!Array.isArray(kept) || kept.length) out.hooks[event] = kept;
  }
  if (!Object.keys(out.hooks).length) delete out.hooks;
  return out;
}
export function installed(p = places()) {
  try { return Object.values(readSettings(p).data.hooks || {}).some(gs => gs.some(g => g.hooks?.some(isOurs))); } catch { return false; }
}
export function install(p = places(), port = 4180) {
  const { data, text } = readSettings(p);
  fs.mkdirSync(p.office, { recursive: true, mode: 0o700 }); fs.mkdirSync(p.claude, { recursive: true });
  fs.copyFileSync(SOURCE, p.script); fs.writeFileSync(p.config, JSON.stringify({ port, secret: readConfig(p)?.secret || randomBytes(32).toString('hex') }), { mode: 0o600 });
  const hook = extra => ({ type: 'command', command: process.execPath, args: [p.script], ...extra }), next = without(data);
  next.hooks = { ...next.hooks };
  for (const [event, h] of [['PermissionRequest', hook({ timeout: 600 })], ['Notification', hook({ async: true, timeout: 10 })], ['Stop', hook({ async: true, timeout: 10 })]]) next.hooks[event] = [...(next.hooks[event] || []), { hooks: [h] }];
  return save(p, next, text);
}
export function remove(p = places()) {
  const { data, text } = readSettings(p), had = installed(p), backup = had ? save(p, without(data), text) : null;
  for (const f of fs.existsSync(p.plugin) ? [p.script] : [p.script, p.config]) fs.rmSync(f, { force: true });
  try { fs.rmdirSync(p.office); } catch { /* not empty or not there */ }
  return { had, backup };
}
export const readConfig = (p = places()) => { try { return JSON.parse(fs.readFileSync(p.config, 'utf8')); } catch { return null; } };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv[2] === 'install') { const b = install(places(), Number(process.env.PORT) || 4180); console.log(`Office hooks added.${b ? `\nBackup: ${b}` : ''}\nRemove them any time with: npm run hooks:remove`); }
    else if (process.argv[2] === 'remove') { const r = remove(); console.log(r.had ? `Office hooks removed.\nBackup: ${r.backup}` : 'There were no office hooks to remove.'); }
    else console.log(installed() ? 'Office hooks are installed.' : 'Office hooks are not installed.');
  } catch (e) { console.error(e.message); process.exit(1); }
}

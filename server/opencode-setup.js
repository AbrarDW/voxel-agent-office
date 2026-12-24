// Adds or removes the small OpenCode plugin that makes Allow and Deny work. Touches no other OpenCode file.
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { places, readConfig, installed } from './hooks.js';

const SOURCE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'hook', 'office-opencode.js');
const isOurs = f => fs.readFileSync(f, 'utf8').startsWith('// Voxel Agent Office plugin');
export function addPlugin(p = places(), port = 4180) {
  if (fs.existsSync(p.plugin) && !isOurs(p.plugin)) throw new Error(`${p.plugin} is not from the office, so it was left alone.`);
  fs.mkdirSync(p.office, { recursive: true, mode: 0o700 }); fs.mkdirSync(path.dirname(p.plugin), { recursive: true });
  if (!readConfig(p)?.secret) fs.writeFileSync(p.config, JSON.stringify({ port, secret: randomBytes(32).toString('hex') }), { mode: 0o600 });
  fs.writeFileSync(p.plugin, fs.readFileSync(SOURCE, 'utf8').replace(`'OFFICE_CONFIG'`, () => JSON.stringify(p.config)));
  return p.plugin;
}
export function removePlugin(p = places()) {
  if (!fs.existsSync(p.plugin) || !isOurs(p.plugin)) return false;
  fs.rmSync(p.plugin); if (!installed(p)) fs.rmSync(p.config, { force: true });
  return true;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv[2] === 'on') console.log(`Added ${addPlugin(places(), Number(process.env.PORT) || 4180)}\nRestart OpenCode and the office. OpenCode's permission requests then show in the office too.\nRemove it any time with: npm run opencode:off`);
    else console.log(removePlugin() ? 'Removed. Restart OpenCode to finish.' : 'The office plugin was not in OpenCode.');
  } catch (e) { console.error(e.message); process.exit(1); }
}

// Phone access through Tailscale: `npm run phone` turns it on, `npm run phone:off` turns it off.
// The office keeps listening on this computer only. Tailscale passes requests on, encrypted, from your own devices.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { places } from './hooks.js';

const file = (p = places()) => path.join(p.office, 'phone.json');
export const phoneHost = p => { try { const h = JSON.parse(fs.readFileSync(file(p), 'utf8')).host; return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net$/.test(h) ? h : ''; } catch { return ''; } };
export const savePhone = (host, p = places()) => { fs.mkdirSync(p.office, { recursive: true, mode: 0o700 }); fs.writeFileSync(file(p), JSON.stringify({ host }), { mode: 0o600 }); };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const run = (args, opt = {}) => spawnSync('tailscale', args, { encoding: 'utf8', ...opt }), stop = m => { console.error(m); process.exit(1); };
  const port = Number(process.env.PORT) || 4180, on = process.argv[2] !== 'off', st = run(['status', '--json']); if (st.error) stop('Tailscale was not found. Install it from tailscale.com first.');
  let s = {}; try { s = JSON.parse(st.stdout); } catch { /* handled below */ }
  let web = {}; try { web = JSON.parse(run(['serve', 'status', '--json']).stdout || '{}').Web || {}; } catch { /* nothing served */ }
  const used = Object.entries(web).filter(([k]) => k.endsWith(':443')).flatMap(([, v]) => Object.values(v.Handlers || {})), ours = used.length === 1 && used[0].Proxy === `http://127.0.0.1:${port}`;
  if (!on) { if (ours) run(['serve', '--https=443', 'off'], { stdio: 'inherit' }); fs.rmSync(file(), { force: true }); console.log('Phone access is off.'); process.exit(0); }
  if (s.BackendState !== 'Running' || !s.Self?.DNSName) stop('Tailscale is not connected. Open the Tailscale app, sign in, then run this again.');
  if (used.length && !ours) stop('Tailscale is already sharing something else at this address, so nothing was changed.');
  const r = run(['serve', '--bg', '--https=443', `http://127.0.0.1:${port}`], { stdio: 'inherit' }); if (r.status !== 0) stop('Tailscale could not share the office. See its message above.');
  savePhone(s.Self.DNSName.replace(/\.$/, '').toLowerCase()); console.log('\nPhone access is on, for devices in your Tailscale network.\nIn the office, open Settings and choose "Show phone link", then scan it with your phone.\nTurn it off any time with: npm run phone:off');
}

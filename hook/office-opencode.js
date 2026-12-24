// Voxel Agent Office plugin for OpenCode. Shows permission requests in the office, and passes on Allow once or Deny.
// If anything at all goes wrong it stays silent, and OpenCode's own prompt keeps working as usual.
import http from 'node:http';
import fs from 'node:fs';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const RUN = process.env.VOXEL_OFFICE_RUN || '';                              // set only for agents started from the office
const CONFIG = RUN || 'OFFICE_CONFIG', NO = 'The user denied this from the agent office.';
const pause = ms => new Promise(r => { setTimeout(r, ms).unref?.(); });

/** Ask the office once. Gives 'allow', 'deny', 'none' (still waiting) or '' when the office is not there. */
function ask(body, w) {
  return new Promise(done => {
    try {
      const { port, secret } = JSON.parse(fs.readFileSync(CONFIG, 'utf8')), nonce = randomBytes(16).toString('hex'), text = JSON.stringify({ ...body, nonce });
      const req = http.request({ host: '127.0.0.1', port, path: '/hook', method: 'POST', headers: { host: `localhost:${port}`, 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) } }, async res => {
        try {
          let t = ''; for await (const part of res) t += part;
          const { behavior, sig } = JSON.parse(t), want = createHmac('sha256', secret).update(`${nonce}\n${behavior}`).digest(), got = Buffer.from(String(sig), 'hex');
          // The signature proves the answer came from the real office, not another program on this port.
          done(res.statusCode === 200 && ['allow', 'deny', 'none'].includes(behavior) && got.length === want.length && timingSafeEqual(got, want) ? behavior : '');
        } catch { done(''); }
      });
      req.on('error', () => done('')); w.stop = () => { w.over = true; req.destroy(); done(''); }; req.end(text);
    } catch { done(''); }
  });
}

// Agents started from the office always ask first, whatever the settings say. Rules that deny or ask stay as they are.
const FREE = ['read', 'grep', 'glob', 'list', 'lsp', 'todowrite', 'todoread', 'task', 'skill'], ASK = ['question', 'plan_enter', 'plan_exit'];
const BASE = { '*': 'ask', ...Object.fromEntries(FREE.map(k => [k, 'allow'])), read: { '*': 'allow', '*.env': 'ask', '*.env.*': 'ask', '*.env.example': 'allow' } };
const LOOK = { '*': 'deny', grep: 'allow', glob: 'allow', list: 'allow', read: BASE.read, bash: 'ask', webfetch: 'ask', websearch: 'ask' };          // OpenCode's own limits for its Explore helper
const many = v => typeof v === 'string' ? { '*': v } : v && typeof v === 'object' ? v : {};
function strict(own, base = {}) {
  const mine = many(own), out = many(mine['*'])['*'] === 'deny' ? {} : { ...base };
  for (const [k, v] of Object.entries(mine)) { const rules = Object.fromEntries(Object.entries(many(v)).map(([p, a]) => [p, a === 'allow' && !FREE.includes(k) ? 'ask' : a])); out[k] = { ...many(out[k]), ...rules }; }
  return out;
}
function strictConfig(c) {
  c.permission = { ...strict(c.permission, BASE), ...Object.fromEntries(ASK.map(k => [k, 'deny'])) };          // nobody could answer these questions
  c.agent ||= {}; for (const [k, base] of [['plan', { edit: 'deny' }], ['explore', LOOK]]) c.agent[k] = { ...c.agent[k], permission: strict(c.agent[k]?.permission, base) };
  for (const group of [c.agent, c.mode]) for (const a of Object.values(group || {})) if (a?.permission) a.permission = strict(a.permission);
}

const VoxelAgentOffice = async ({ client }) => {
  const open = globalThis[Symbol.for('voxel-agent-office')] ||= new Map(), raw = client?._client;
  /** The full input of the step, because some requests only carry the name of the tool. */
  async function inputOf(p) {
    try { const r = await client.session.message({ path: { id: p.sessionID, messageID: p.tool.messageID } }), part = r.data.parts.find(x => x.callID === p.tool.callID); return { tool: part.tool, input: part.state.input }; } catch { return {}; }
  }
  async function reply(p, allow) {
    try { const r = await raw.post({ url: '/permission/{requestID}/reply', path: { requestID: p.id }, headers: { 'Content-Type': 'application/json' }, body: allow ? { reply: 'once' } : { reply: 'reject', message: NO } }); if (!r.error) return; } catch { /* the older way below */ }
    try { await client.postSessionIdPermissionsPermissionId({ path: { id: p.sessionID, permissionID: p.id }, body: { response: allow ? 'once' : 'reject' } }); } catch { /* answered in OpenCode already */ }
  }
  const waiting = async p => { try { const r = await raw.get({ url: '/permission' }); return !Array.isArray(r.data) || r.data.some(x => x.id === p.id); } catch { return true; } };
  async function follow(p) {
    const w = { over: false, session: p.sessionID, stop() { w.over = true; } }; open.set(p.id, w);
    try {
      let body = { event: 'PermissionRequest', app: 'OpenCode', run: !!RUN, id: p.id, session: p.sessionID, permission: p.permission, patterns: p.patterns, metadata: p.metadata, ...await inputOf(p) };
      if (JSON.stringify(body).length > 60_000) body = { ...body, patterns: [], metadata: {}, input: undefined, long: true };
      while (!w.over) {
        const a = await ask(body, w); if (w.over) break;
        if (a === 'allow' || a === 'deny') { await reply(p, a === 'allow'); break; }
        if (!a) await pause(3000);                                            // the office may be opened later
        if (!w.over && !await waiting(p)) break;
      }
    } catch { /* OpenCode's own prompt is still there */ }
    open.delete(p.id);
  }
  if (RUN && !globalThis[Symbol.for('voxel-agent-office-guard')]) {               // never outlive the office
    const office = Number(process.env.VOXEL_OFFICE_PID); globalThis[Symbol.for('voxel-agent-office-guard')] = setInterval(() => { try { process.kill(office, 0); } catch (e) { if (e.code === 'ESRCH') { try { fs.rmSync(RUN, { force: true }); } catch { /* gone */ } process.exit(0); } } }, 3000);
  }
  return {
    ...(RUN && { config: async c => strictConfig(c), 'shell.env': async (_, o) => { o.env.OPENCODE_SERVER_PASSWORD = ''; o.env.VOXEL_OFFICE_RUN = ''; } }),       // commands of an agent do not get the password
    event: async ({ event }) => {
      try {
        const p = event?.properties;
        if (event?.type === 'permission.asked' && p?.id && !open.has(p.id)) follow(p);                          // never awaited, so OpenCode is not held up
        else if (event?.type === 'permission.replied') open.get(p.requestID)?.stop();                          // answered here or in OpenCode
        else if (event?.type === 'session.idle' || event?.type === 'session.deleted') for (const w of open.values()) if (w.session === (p.sessionID || p.info?.id)) w.stop();
      } catch { /* never disturb OpenCode */ }
    },
  };
};
VoxelAgentOffice.strictConfig = strictConfig;                              // for the tests; OpenCode calls every export
export { VoxelAgentOffice };

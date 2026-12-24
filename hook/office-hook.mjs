// Run by Claude Code. Tells the office about permission requests and finished turns.
// If anything at all goes wrong it stays silent, and Claude Code shows its normal prompt.
import http from 'node:http';
import fs from 'node:fs';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const quit = () => process.exit(0);
process.on('uncaughtException', quit); process.on('unhandledRejection', quit);
const { port, secret } = JSON.parse(fs.readFileSync(new URL('./hook.json', import.meta.url), 'utf8'));
let raw = ''; for await (const part of process.stdin) raw += part;
const e = JSON.parse(raw), ask = e.hook_event_name === 'PermissionRequest';
if (ask && ['AskUserQuestion', 'ExitPlanMode'].includes(e.tool_name)) quit();      // answered in Claude Code, never from the office

const nonce = randomBytes(16).toString('hex'), input = JSON.stringify(e.tool_input ?? {}), long = input.length > 60_000;
const body = JSON.stringify({ event: e.hook_event_name, session: e.session_id, agent: e.agent_id, tool: e.tool_name, input: long ? {} : e.tool_input, long,
  type: e.notification_type, from: process.env.CLAUDE_CODE_ENTRYPOINT || '', nonce });
const req = http.request({ host: '127.0.0.1', port, path: '/hook', method: 'POST', headers: { host: `localhost:${port}`, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } }, async res => {
  let text = ''; for await (const part of res) text += part;
  if (!ask || res.statusCode !== 200) quit();
  const { behavior, sig } = JSON.parse(text), want = createHmac('sha256', secret).update(`${nonce}\n${behavior}`).digest();
  // The signature proves the answer came from the real office, not another program on this port.
  if (!['allow', 'deny'].includes(behavior) || !timingSafeEqual(Buffer.from(sig, 'hex'), want)) quit();
  const decision = behavior === 'allow' ? { behavior } : { behavior, message: 'The user denied this from the agent office.' };
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } }), quit);
});
req.on('error', quit); req.on('socket', s => { const t = setTimeout(quit, 1000); s.on('connect', () => clearTimeout(t)); });
req.end(body);

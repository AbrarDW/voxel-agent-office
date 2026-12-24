// Permission requests that are waiting for an answer, and how they show on an agent.
import { createHmac } from 'node:crypto';
import { describeTool } from './logs.js';
import { describeOpenCode } from './opencode.js';

const MINUTE = 60_000;
// How long a request may wait for the office. Apps that show their own prompt at the same time can wait;
// terminals are told to carry on at once, because their prompt might otherwise be held up.
const waitFor = from => from === 'cli' || !from ? 0 : from === 'sdk-cli' ? MINUTE : 9.5 * MINUTE;
/** Text safe to judge by eye: invisible and direction-changing characters are written out. */
export const visible = s => String(s).replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202f\u2060-\u206f\ufeff]|[\u{e0000}-\u{e0fff}]/gu, c => `\\u{${c.codePointAt(0).toString(16)}}`);
function detailOf(tool, input = {}) {
  if (typeof input.command !== 'string') return visible(JSON.stringify(input, null, 2));
  const { command, description, ...rest } = input;                    // the description is Claude's own wording, so it is not shown as fact
  return visible(command) + (Object.keys(rest).length ? `\n\nOptions: ${visible(JSON.stringify(rest))}` : '');
}

/** What an OpenCode request is about. `blind` when it cannot be shown in full, so it must not be allowed from here. */
function openCodeDetail(m) {
  const meta = m.metadata && typeof m.metadata === 'object' ? m.metadata : {}, input = m.input && typeof m.input === 'object' ? m.input : null, { diff, filepath, ...more } = meta;
  if (m.long) return { detail: '', blind: true };
  const same = [m.tool, 'edit', undefined].includes(m.permission), head = same ? '' : `Permission: ${visible(m.permission)}\nFor: ${visible((m.patterns || []).join('\n     '))}\n\n`;
  if (typeof meta.command === 'string') return { detail: head + detailOf(m.tool, { ...input, command: meta.command }) };      // the command OpenCode will run
  if (typeof diff === 'string' && diff) return { detail: head + visible(`${filepath || (m.patterns || []).join('\n')}\n\n${withoutHeading(diff, filepath)}`) + (Object.keys(more).length ? `\n\nOptions: ${visible(JSON.stringify(more))}` : '') };
  return { detail: head + (input ? `Tool: ${visible(m.tool)}\n${detailOf(m.tool, input)}` : visible(JSON.stringify({ patterns: m.patterns, ...meta }, null, 2))), blind: !input };
}
/** The change without its heading, but only where that says nothing except the path already shown above it. */
const withoutHeading = (diff, f) => { const m = /^(?:Index: (.*)\r?\n=+\r?\n)?--- (.*)\r?\n\+\+\+ (.*)\r?\n/.exec(diff); return m && [m[1] ?? f, m[2], m[3]].every(x => x.trim() === f) ? diff.slice(m[0].length) : diff; };
const PERMITS = { external_directory: 'Using files outside the project', doom_loop: 'Repeating the same step' };

export class Approvals {
  constructor(secret, { now = Date.now } = {}) { this.secret = secret; this.now = now; this.asks = new Map(); this.alerts = new Map(); this.n = 0; }

  /** A message from the hook. `reply(behavior, signature)` answers it; returns the held request, if any. */
  event(m, watcher, reply, ours = false) {
    const agent = String(m.agent || m.session).replace(/^agent-/, ''), pass = () => { reply('none', ''); return null; };
    if (typeof m.session !== 'string') return pass();
    if (m.event === 'Notification') { if (['permission_prompt', 'elicitation_dialog', 'elicitation_url_dialog', 'agent_needs_input'].includes(m.type)) this.alerts.set(m.session, { mark: watcher.marker(m.session), at: this.now() }); return pass(); }
    if (m.event !== 'PermissionRequest') return pass();
    const id = `ask${++this.n}`, wait = ours ? 9.5 * MINUTE : waitFor(m.from), d = describeTool(m.tool, m.input);
    const ask = { id, agent, session: m.session, tool: String(m.tool), text: d.text, place: d.place, detail: m.long ? '' : detailOf(m.tool, m.input), long: !!m.long, at: this.now(), mark: watcher.marker(agent), held: wait > 0 };
    this.asks.set(id, ask);
    if (!wait) { pass(); return null; }
    let open = true;
    ask.answer = b => { if (!open) return false; open = false; clearTimeout(timer); reply(b, createHmac('sha256', this.secret).update(`${m.nonce}\n${b}`).digest('hex')); if (b !== 'none') this.asks.delete(id); else ask.held = false; return true; };
    const timer = setTimeout(() => ask.answer('none'), wait); timer.unref?.();
    ask.closed = () => { if (open) { open = false; clearTimeout(timer); this.asks.delete(id); } };      // answered in Claude Code itself
    return ask;
  }
  /** A request from the OpenCode plugin. It asks again every minute while the request is open, so the request keeps its id. */
  openCode(m, parent, reply, secret = this.secret) {
    const sign = b => reply(b, createHmac('sha256', secret).update(`${m.nonce}\n${b}`).digest('hex')), agent = m.session;
    if (m.event !== 'PermissionRequest' || typeof agent !== 'string' || !agent.startsWith('ses_') || typeof m.id !== 'string') { reply('none', ''); return null; }
    const { detail, blind = false } = openCodeDetail(m), meta = m.metadata || {}, d = describeOpenCode(m.permission === 'edit' ? m.tool || 'edit' : m.permission, { ...m.input, ...meta, filePath: m.input?.filePath || meta.filepath, description: undefined, patchText: m.input?.patchText });
    const text = PERMITS[m.permission] || d.text, old = [...this.asks.values()].find(a => a.request === m.id && a.agent === agent && a.detail === detail && a.text === text && !a.held), id = old?.id || `ask${++this.n}`;
    let open = true; const ask = { id, request: m.id, app: 'OpenCode', agent, session: parent || agent, tool: String(m.permission), text, place: d.place, detail, long: blind, at: this.now(), held: true };
    const end = b => { if (!open) return false; open = false; clearTimeout(timer); if (b === 'none') Object.assign(ask, { held: false, at: this.now() }); else this.asks.delete(id); sign(b); return true; };
    const timer = setTimeout(() => end('none'), MINUTE); timer.unref?.();
    ask.answer = end; ask.closed = () => { if (open) { open = false; clearTimeout(timer); if (this.asks.get(id) === ask) this.asks.delete(id); } };   // answered in OpenCode itself
    this.asks.set(id, ask); if (old?.queued) { end(old.queued); return null; } return ask;
  }
  waiting() { return new Set([...this.asks.values()].filter(a => a.app).flatMap(a => [a.agent, a.session])); }
  decide(id, allow) {
    const a = this.asks.get(id); if (!a || (allow && a.long)) return false;
    if (a.app && !a.held && !a.queued) { a.queued = allow ? 'allow' : 'deny'; return true; }                     // given when the plugin asks again, a moment later
    if (!a.held) return false;
    return a.answer(allow ? 'allow' : 'deny');
  }
  /** Mark agents that are waiting, and forget requests that have been dealt with. */
  apply(snap, watcher) {
    for (const [id, a] of this.asks) if (!a.held && (a.app ? this.now() - a.at > 10_000 : watcher.marker(a.agent) !== a.mark || this.now() - a.at > 30 * MINUTE)) this.asks.delete(id);
    for (const [s, a] of this.alerts) if (watcher.marker(s) !== a.mark || this.now() - a.at > 30 * MINUTE) this.alerts.delete(s);
    for (const g of snap.agents) {
      const a = [...this.asks.values()].find(x => x.agent === g.id) || (g.kind === 'main' && [...this.asks.values()].find(x => x.session === g.id && !snap.agents.some(o => o.id === x.agent)));
      if (a) Object.assign(g, { needs: true, mode: 'work', text: `Permission: ${a.text}`, ask: { id: a.id, tool: a.tool, detail: a.detail, long: a.long, held: a.held || !!a.app, app: a.app } });
      else if (this.alerts.has(g.id) && !g.needs && !snap.agents.some(o => o.parent === g.id && [...this.asks.values()].some(x => x.agent === o.id))) Object.assign(g, { needs: true, mode: 'work', text: 'Needs you in Claude Code' });
    }
    return snap;
  }
}

// Shows the agent office in a VS Code tab, and a short summary in the status bar. The office itself runs with npm start.
const vscode = require('vscode'), http = require('node:http'), { randomBytes } = require('node:crypto');
const setting = k => vscode.workspace.getConfiguration('agentOffice').get(k), port = () => Number(setting('port')) || 4180;
let panel, bar, stream, timer, key = '', over = false;                 // the key is kept in memory only

/** What the status bar says about a list of agents. */
function summary(agents) {
  const needs = agents.filter(a => a.needs).length, busy = agents.filter(a => !a.needs && a.mode !== 'rest').length;
  return { needs, text: needs ? `$(bell) ${needs} agent${needs > 1 ? 's need' : ' needs'} you` : busy ? `$(sync~spin) ${busy} agent${busy > 1 ? 's' : ''} working` : agents.length ? '$(check) Agents resting' : '$(home) Agent office' };
}
function page(url) {
  const origin = new URL(url).origin;
  return `<!DOCTYPE html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${origin}; style-src 'unsafe-inline'"><style>html,body,iframe{margin:0;padding:0;border:0;width:100%;height:100%;overflow:hidden;display:block}</style></head><body><iframe title="Agent office" allow="autoplay; clipboard-write" src="${url}"></iframe></body></html>`;
}
const online = () => new Promise(ok => http.get({ host: '127.0.0.1', port: port(), path: '/', timeout: 1500 }, r => { r.resume(); ok(r.statusCode === 200); }).on('error', () => ok(false)).on('timeout', function () { this.destroy(); }));
async function open() {
  if (!await online()) return void vscode.window.showWarningMessage(`The agent office is not running on port ${port()}. Start it with npm start in its folder, then try again.`);
  if (!panel) { panel = vscode.window.createWebviewPanel('agentOffice', 'Agent office', vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true }); panel.onDidDispose(() => { panel = undefined; }); }
  // The changing part before the # makes the frame load again when a new link is used.
  panel.webview.html = page(`http://localhost:${port()}/?v=${randomBytes(4).toString('hex')}${key ? `#key=${key}` : ''}`); panel.reveal();
}
async function connect() {
  const link = await vscode.window.showInputBox({ title: 'Connect to the agent office', prompt: 'Paste the link that npm start printed. It is forgotten when VS Code closes.', password: true, ignoreFocusOut: true, validateInput: v => /#key=[\w-]+\s*$/.test(v) ? null : 'The link ends with #key= and a code.' });
  if (link) { key = /#key=([\w-]+)\s*$/.exec(link)[1]; await open(); }
}
/** Follow the office's live updates, and look again every 15 seconds while it is closed. */
function follow() {
  clearTimeout(timer); stream?.destroy(); stream = null; if (over) return; if (!setting('statusBar')) return bar.hide(); bar.show();
  const again = () => { if (over || stream !== req) return; bar.text = '$(home) Agent office'; bar.tooltip = 'The agent office is not running'; bar.backgroundColor = undefined; timer = setTimeout(follow, 15_000); };
  const req = http.get({ host: '127.0.0.1', port: port(), path: '/events' }, r => {
    let b = ''; r.setEncoding('utf8').on('data', d => {
      b += d; const parts = b.split('\n\n'); b = parts.pop(); const m = /^data: (.*)$/m.exec(parts.at(-1) || ''); if (!m) return;
      try { const { agents } = JSON.parse(m[1]), s = summary(agents); bar.text = s.text; bar.tooltip = agents.map(a => `${a.name}: ${a.text}`).join('\n') || 'No agents right now'; bar.backgroundColor = s.needs ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined; } catch { /* wait for the next one */ }
    }).on('close', again);
  }); stream = req; req.on('error', again);
}
exports.activate = c => {
  bar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 50); bar.name = 'Agent office'; bar.command = 'agentOffice.open'; bar.text = '$(home) Agent office';
  c.subscriptions.push(bar, vscode.commands.registerCommand('agentOffice.open', open), vscode.commands.registerCommand('agentOffice.connect', connect), vscode.workspace.onDidChangeConfiguration(e => { if (e.affectsConfiguration('agentOffice')) follow(); })); follow();
};
exports.deactivate = () => { over = true; clearTimeout(timer); stream?.destroy(); };

// Packs the extension into a .vsix file and installs it in VS Code: npm run vscode (add -- --pack to only make the file).
import fs from 'node:fs';
import path from 'node:path';
import { crc32 } from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), pkg = JSON.parse(fs.readFileSync(path.join(here, 'package.json'), 'utf8')), out = path.join(here, 'voxel-agent-office.vsix');
const files = {
  '[Content_Types].xml': '<?xml version="1.0" encoding="utf-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension=".json" ContentType="application/json"/><Default Extension=".js" ContentType="application/javascript"/><Default Extension=".vsixmanifest" ContentType="text/xml"/></Types>',
  'extension.vsixmanifest': `<?xml version="1.0" encoding="utf-8"?><PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011"><Metadata><Identity Language="en-US" Id="${pkg.name}" Version="${pkg.version}" Publisher="${pkg.publisher}"/><DisplayName>${pkg.displayName}</DisplayName><Description xml:space="preserve">${pkg.description}</Description><Categories>Other</Categories><Properties><Property Id="Microsoft.VisualStudio.Code.Engine" Value="${pkg.engines.vscode}"/><Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="ui"/></Properties></Metadata><Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation><Dependencies/><Assets><Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/></Assets></PackageManifest>`,
  'extension/package.json': fs.readFileSync(path.join(here, 'package.json')), 'extension/extension.js': fs.readFileSync(path.join(here, 'extension.js')),
};
// A plain zip file without compression.
const parts = [], index = []; let at = 0;
for (const [name, content] of Object.entries(files)) {
  const n = Buffer.from(name), d = Buffer.from(content), h = Buffer.alloc(30), c = Buffer.alloc(46), crc = crc32(d);
  h.writeUInt32LE(0x04034b50); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x21, 12); h.writeUInt32LE(crc, 14); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(d.length, 22); h.writeUInt16LE(n.length, 26);
  c.writeUInt32LE(0x02014b50); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x21, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(d.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
  parts.push(h, n, d); index.push(c, n); at += 30 + n.length + d.length;
}
const dir = Buffer.concat(index), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(index.length / 2, 8); end.writeUInt16LE(index.length / 2, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
fs.writeFileSync(out, Buffer.concat([...parts, dir, end])); console.log(`Made ${out}`);
if (!process.argv.includes('--pack')) {
  const r = spawnSync(`code --install-extension "${out}" --force`, { shell: true, stdio: 'inherit' });       // code is a script on Windows, so it needs a shell
  if (r.status !== 0) { console.error('VS Code could not be reached. In VS Code, choose "Install from VSIX" and pick the file above.'); process.exit(1); } console.log('Installed. In VS Code, press Ctrl+Shift+P and choose "Agent Office: Open".');
}

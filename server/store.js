// Saves offices and looks in one file in the office folder. Everything is checked before it is written or shown.
import fs from 'node:fs';
import path from 'node:path';
import { cleanStore, newStore } from '../web/layout.js';

export class Store {
  constructor(dir) { this.file=path.join(dir,'offices.json'); this.rev=1; this.data=this.load(); }
  load() {
    let raw; try { raw=fs.readFileSync(this.file,'utf8'); } catch { return newStore(); }
    try { return cleanStore(JSON.parse(raw)); }
    catch { const aside=`${this.file}.damaged-${Date.now()}`; try { fs.copyFileSync(this.file,aside); console.error(`The saved offices could not be read. A copy is at ${aside}`); } catch { /* start fresh */ } return newStore(); }
  }
  /** `rev` is the version the page started from, so two open pages cannot silently overwrite each other. */
  save(rev, data) {
    if (rev!==this.rev) return false;
    const next=cleanStore(data), tmp=`${this.file}.tmp`; fs.mkdirSync(path.dirname(this.file),{recursive:true,mode:0o700});
    fs.writeFileSync(tmp,JSON.stringify(next,null,1),{mode:0o600}); fs.renameSync(tmp,this.file); this.data=next; this.rev++; return true;
  }
}

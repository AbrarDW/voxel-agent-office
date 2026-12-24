import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/index.js';
import { Store } from '../server/store.js';
import { Watcher } from '../server/watch.js';
import { newStore } from '../web/layout.js';
const temp = t => { const d=fs.mkdtempSync(path.join(os.tmpdir(),'office-store-')); t.after(() => fs.rmSync(d,{recursive:true,force:true})); return d; };

test('offices survive a restart, and old versions cannot overwrite new ones', t => {
  const dir=temp(t), s=new Store(dir), data=newStore(); data.offices.push({name:'Attic',layout:data.offices[0].layout}); data.current='Attic'; data.looks['project:x']={animal:'cat',hat:'crown',extra:'none'};
  assert.equal(s.save(1,data),true); assert.equal(s.save(1,newStore()),false); const again=new Store(dir); assert.deepEqual(again.data,data);
  assert.throws(() => s.save(2,{offices:[]})); assert.deepEqual(new Store(dir).data,data);
});
test('a damaged file is kept aside, not thrown away', t => {
  const dir=temp(t); fs.writeFileSync(path.join(dir,'offices.json'),'{oops'); t.mock.method(console,'error',() => {}); assert.equal(new Store(dir).data.current,'Main office');
  const copy=fs.readdirSync(dir).find(f => f.includes('damaged')); assert.equal(fs.readFileSync(path.join(dir,copy),'utf8'),'{oops');
});
test('only our own page can save, and bad data is refused', async t => {
  const dir=temp(t), places={office:dir,config:path.join(dir,'hook.json'),settings:path.join(dir,'settings.json'),script:path.join(dir,'office-hook.mjs')};
  const server=createServer(new Watcher(dir),{places}); await new Promise(r => server.listen(0,'127.0.0.1',r)); t.after(() => { server.closeAllConnections(); server.close(); });
  const url=`http://localhost:${server.address().port}`, save=(body,origin) => fetch(url+'/office',{method:'POST',headers:origin?{origin}:{},body:JSON.stringify(body)}).then(async r => [r.status,await r.json().catch(() => null)]);
  const {rev,data}=await (await fetch(url+'/office')).json(); assert.equal(data.offices.length,1);
  assert.equal((await save({rev,data},'https://evil.example'))[0],403); assert.equal((await save({rev,data}))[0],403);
  assert.deepEqual(await save({rev,data},url),[200,{rev:rev+1}]); assert.equal((await save({rev,data},url))[0],409); assert.equal((await save({rev:rev+1,data:{}},url))[0],400);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';

async function boot(t) {
  const dir=await mkdtemp(join(tmpdir(),'fp-test-'));
  const file=join(dir,'rooms.sqlite');
  async function launch() {
    const server=spawn(process.execPath,['src/server.js'],{env:{PATH:process.env.PATH,PORT:'0',HOST:'127.0.0.1',DATA_FILE:file}});
    t.after(async()=>{if(server.exitCode===null && server.signalCode===null){server.kill();await once(server,'exit');}});
    let timeout;
    try {
      return await Promise.race([
        once(server.stdout,'data').then(([chunk])=>({server, origin:'http://127.0.0.1:'+String(chunk).trim().split(':').at(-1)})),
        once(server,'exit').then(()=>{throw Error('Serverstart fehlgeschlagen');}),
        new Promise((_,no)=>timeout=setTimeout(()=>no(Error('Serverstart dauerte zu lange')),5000))
      ]);
    } finally {clearTimeout(timeout);}
  }
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return {file,launch,...await launch()};
}

async function call(origin,url,data,cookie) {
 const response=await fetch(origin+url,{headers:{...(data?{'content-type':'application/json'}:{}),...(cookie?{cookie}:{})},...(data?{method:'POST',body:JSON.stringify(data)}:{})});
 return {status:response.status, data:await response.json(), cookie:response.headers.get('set-cookie')?.split(';')[0]};
}
const settings={depth:2,timer:0,pools:['basic']};

test('Zwei unabhängige Spieler, persistente Anmeldung und Rotationsrunde', async t=>{
  const s=await boot(t);
  const a=await call(s.origin,'/api/rooms',{name:'Host',title:'Testabend'});
  assert.equal(a.status,201);
  const url='/api/rooms/'+a.data.code;
  const b=await call(s.origin,url+'/join',{name:'Gast'});
  assert.equal(b.status,200);
  assert.notEqual(a.cookie,b.cookie);
  assert.equal((await call(s.origin,url,undefined,b.cookie)).data.players.length,2);
  assert.equal((await call(s.origin,url+'/start',{...settings,round:0},a.cookie)).data.round.focus,a.data.you);
  await call(s.origin,url+'/submit',{round:1,path:'LR'},a.cookie);
  const pre=await call(s.origin,url,undefined,b.cookie);
  assert.equal(pre.data.round.own,null);assert.equal(pre.data.round.result,null);
  const final=await call(s.origin,url+'/submit',{round:1,path:'LR'},b.cookie);
  assert.equal(final.data.round.phase,'revealed');
  assert.equal(final.data.round.result.guesses[0].points,4);
  s.server.kill();await once(s.server,'exit');
  const restarted=await s.launch();
  assert.equal((await call(restarted.origin,url,undefined,a.cookie)).data.round.phase,'revealed');
  const next=await call(restarted.origin,url+'/start',{...settings,round:1},a.cookie);
  assert.equal(next.data.round.focus,b.data.you);
  assert.equal(next.data.players.find(p=>p.id===b.data.you).total,4);
  assert.equal((await call(restarted.origin,url+'/close',{},a.cookie)).data.closed,true);
  assert.equal((await call(restarted.origin,url,undefined,b.cookie)).status,404);
});

test('Timer wertet nur abgegebene Pfade; App-Shell und Manifest sind verfügbar',async t=>{
  const s=await boot(t);
  for(const path of ['/','/sw.js','/manifest.webmanifest','/icons/icon-192.png','/privacy.html']) {
    assert.equal((await fetch(s.origin+path)).status,200,path);
  }
  const a=await call(s.origin,'/api/rooms',{name:'Host',title:'Timer'});
  const url='/api/rooms/'+a.data.code;
  const b=await call(s.origin,url+'/join',{name:'Gast'});
  await call(s.origin,url+'/start',{...settings,timer:30,round:0},a.cookie);
  const db=new DatabaseSync(s.file);
  const row=JSON.parse(db.prepare('SELECT data FROM rooms WHERE code=?').get(a.data.code).data);
  row.round.end=Date.now()-1;
  db.prepare('UPDATE rooms SET data=? WHERE code=?').run(JSON.stringify(row),a.data.code);
  db.close();
  const expired=await call(s.origin,url,undefined,b.cookie);
  assert.equal(expired.data.round.phase,'revealed');
  assert.equal(expired.data.round.result.truth,null);
  assert.equal(expired.data.round.result.guesses[0].points,0);
});

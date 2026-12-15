const http = require('http'), {spawn} = require('child_process'), assert = require('assert'), fs = require('fs'), path = require('path');
const cli = path.resolve(__dirname, '../app/wc.js'), tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || '/tmp', 'wc-t8-cli-')), f = path.join(tmp, 'text'); fs.writeFileSync(f, 'hello');
const server = http.createServer((req,res) => { let b=''; req.on('data',c=>b+=c); req.on('end',()=>{ requests.push([req.url,JSON.parse(b)]); if (retryOnce) { retryOnce = false; res.statusCode = 503; } res.end('{"ok":true}'); }); }); let requests=[], retryOnce=false;
server.listen(0,'127.0.0.1',async()=>{ const env={...process.env,WHEELCHAIR_SESSION_TOKEN:'test',WHEELCHAIR_MACHINE_URL:`http://127.0.0.1:${server.address().port}`};
async function run(args){return await new Promise((resolve,reject)=>{let out=''; const p=spawn(process.execPath,[cli,...args],{env}); p.stdout.on('data',x=>out+=x); p.on('error',reject); p.on('close',()=>resolve(JSON.parse(out)));});}
try { retryOnce=true; await run(['project-lead','attachments']); assert.deepStrictEqual(requests.shift(),['/project-lead',{action:'attachments'}]); assert.deepStrictEqual(requests.pop(),['/project-lead',{action:'attachments'}]); await run(['project-lead','handoffs','--cursor','next']); assert.deepStrictEqual(requests.pop(),['/project-lead',{action:'handoffs',cursor:'next'}]); await run(['project-lead','message','t','--text-file',f,'--operation-key','key','--attachment-ref','a','--attachment-ref','b']); assert.deepStrictEqual(requests.pop(),['/project-lead',{action:'message',thread:'t',text:'hello',operation_key:'key',attachment_refs:['a','b']}]); for (const group of ['project-lead','assistant']) { await run([group,'message','t','--text-file',f]); assert.deepStrictEqual(requests.pop(),[`/${group}`,{action:'message',thread:'t',text:'hello'}]); } for (const args of [['project-lead','attachments','--cursor'],['project-lead','handoffs','--cursor','--bad'],['project-lead','message','t','--text-file',f,'--operation-key','k','--attachment-ref'],['project-lead','message','t','--text-file',f,'--attachment-ref','a'],['project-lead','message','t','--text-file',f,'--operation-key','k','--attachment-ref','a','--wat','x']]) { const r=await run(args); assert.equal(r.ok,false); assert.equal(requests.length,0); } console.log('CLI fake-machine checks passed'); } catch(e){console.error(e);process.exitCode=1} finally {server.close();fs.rmSync(tmp, { recursive: true, force: true })} });

const test = require('node:test');
const { assistantRequest } = require('../app/wc.js');

test('the personal assistant rejects project-lead attachment history commands', () => {
  for (const action of ['attachments', 'handoffs']) {
    assert.throws(() => assistantRequest(action, []), /unsupported assistant action/);
  }
});

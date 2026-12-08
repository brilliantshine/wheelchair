'use strict';
// Independent verifier repro for attempt 8. Run: node --test <this file> with WT set to the worktree.
const WT = require('node:path').resolve(__dirname, '../..');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { Hub } = require(WT + '/viewer/app/hub.js');
const { makeTemp } = require(WT + '/test-support/run-dir.js');
const { api, card: postCard, close, event, setup, thread: makeThread } = require(WT + '/viewer/test/helpers/app.js');
const OLD = 'a'.repeat(40), PR = 'https://github.com/o/r/pull/7';
const delay = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, t = 8000) { const e = Date.now() + t; while (Date.now() < e) { const v = await fn(); if (v) return v; await delay(25); } assert.fail('timeout'); }
const log = (...a) => console.log('REPRO', ...a);

async function env() {
  const dir = await makeTemp('v8-gh-'); const view = path.join(dir, 'view.json');
  await fs.writeFile(path.join(dir, 'gh'), `#!/bin/sh\ncat '${view}'\n`, { mode: 0o755 });
  const old = process.env.PATH; process.env.PATH = `${dir}:${old}`;
  const context = await setup({ env: { WHEELCHAIR_QUIET_GRACE_MS: '1500', WHEELCHAIR_QUEUE_RETRY_MS: '25' } });
  const hub = new Hub({ stateDir: context.state });
  const made = await makeThread(context); const id = made.id; const lead = made.sessions[0].name;
  const setView = v => fs.writeFile(view, JSON.stringify(v));
  await setView({ state: 'MERGED', headRefOid: OLD, headRefName: `wc/${id}`, baseRefName: 'main' });
  const submits = (name = lead) => context.machine.sessions.get(name)?.raw_submits || context.machine.sessions.get(name)?.submits || [];
  const deliver = async (m, name = lead) => { for (let i = 0; i < 4 && !submits(name).some(x => x.includes(m)); i++) { await event(context, id, name, 'turn-ended'); await delay(50); }
    const t = await until(() => submits(name).find(x => x.includes(m))); const i = /\nid: (\S+)/.exec(t), p = /\nproof: (\S+)/.exec(t); return i ? { id: i[1], proof: p[1] } : { raw: t }; };
  const P = (v, name = lead) => postCard(context, id, name, v);
  const press = (cardId, action, value) => api(context, `/threads/${id}/cards/${cardId}/press`, { method: 'POST', body: { action, value } });
  const say = text => api(context, `/threads/${id}/messages`, { method: 'POST', body: { text } });
  const children = async () => (await hub.state.allThreads()).filter(t => t.parent === id);
  const read = () => hub.thread(id);
  return { context, hub, id, lead, setView, deliver, P, press, say, children, read, done: async () => { process.env.PATH = old; await close(context); } };
}


for (const state of ['MERGED', 'OPEN']) test(`Check receipt ${state} and stale PR`, async () => {
 const f = await env();
 try {
  await f.setView({state, headRefOid: OLD, headRefName: `wc/${f.id}`, baseRefName: 'main'});
  const done = await f.P({kind:'done', title:'Done', can_do:[], left_as_is:[], pr_url:PR, head:OLD, verification:'quick'});
  assert.equal(done.status, 202);
  const chk = await f.P({kind:'check', head:OLD, update:'Try it', steps:[{where:'app', do:'Open totals', see:'Correct sum', agent:'broken', note:'off by one'}]});
  assert.equal(chk.status, 202);
  assert.equal((await f.press(chk.body.id, 'fix')).status, 202);
  const receipt = await f.deliver(`[card ${chk.body.id}] fix what the check found`);
  assert.ok(receipt.id && receipt.proof);
  if (state === 'OPEN') {
   assert.equal((await f.P({kind:'disposition', ...receipt, outcome:'working', action:'fix'})).status, 202);
   await f.setView({state, headRefOid:'b'.repeat(40)});
   assert.equal((await f.P({kind:'disposition', ...receipt, outcome:'working', action:'fix'})).status, 422);
  } else {
   assert.equal((await f.P({kind:'disposition', ...receipt, outcome:'working', action:'follow-up'})).status, 422);
   assert.equal((await f.P({kind:'disposition', ...receipt, outcome:'working', action:'fix'})).status, 422);
   const options = [{id:'open',label:'Open a follow-up',consequence:'New thread'}, {id:'leave',label:'Leave it',consequence:'No change'}];
   const offer = await f.P({kind:'question',fits:'Check',question:'Open a follow-up?',options,leaning:'open',why:'Merged',consent:{record:receipt.id,proof:receipt.proof,actions:{open:'follow-up',leave:'none'}}});
   assert.equal(offer.status, 202, JSON.stringify(offer.body));
   assert.equal((await f.press(offer.body.id,'picked','Open a follow-up')).status, 202);
   const yes = await f.deliver('picked: Open a follow-up');
   assert.equal((await f.P({kind:'disposition',...yes,outcome:'working',action:'fix'})).status, 422);
   assert.equal((await f.P({kind:'disposition',...yes,outcome:'working',action:'follow-up'})).status, 202);
   const stub = {kind:'stub',title:'Fix totals',summary:'Fix the check findings',depends_on_parent:true,decision:{record:yes.id,proof:yes.proof}};
   assert.equal((await f.P(stub)).status, 202);
   assert.equal((await f.P(stub)).status, 409);
   assert.equal((await f.children()).length, 1);
  }
 } finally { await f.done(); }
});

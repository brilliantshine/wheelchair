'use strict';
const R = '..';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Hub } = require(R + '/app/hub.js');
const followThrough = require(R + '/app/follow-through.js');
const { makeTemp } = require('../../test-support/run-dir.js');
const { api, card: postCard, close, event, setup, thread: makeThread } = require('./helpers/app.js');
const OLD = 'a'.repeat(40), PR = 'https://github.com/o/r/pull/7';
const delay = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, t = 8000) { const e = Date.now() + t; while (Date.now() < e) { const v = await fn(); if (v) return v; await delay(25); } assert.fail('timeout'); }
const log = (...a) => console.log('PROBE', ...a);
test('missed-merge stub after an approved in-place fix', async () => {
  const dir = await makeTemp('v-gh-'); const view = path.join(dir, 'view.json');
  await fs.writeFile(view, JSON.stringify({ state: 'OPEN', headRefOid: OLD }));
  await fs.writeFile(path.join(dir, 'gh'), `#!/bin/sh\ncat '${view}'\n`, { mode: 0o755 });
  const old = process.env.PATH; process.env.PATH = `${dir}:${old}`;
  const context = await setup({ env: { WHEELCHAIR_QUIET_GRACE_MS: '1500', WHEELCHAIR_QUEUE_RETRY_MS: '25' } });
  try {
    const hub = new Hub({ stateDir: context.state });
    const made = await makeThread(context); const id = made.id; const lead = made.sessions[0].name;
    const submits = () => context.machine.sessions.get(lead)?.raw_submits || context.machine.sessions.get(lead)?.submits || [];
    const deliver = async m => { for (let i = 0; i < 4 && !submits().some(x => x.includes(m)); i++) { await event(context, id, lead, 'turn-ended'); await delay(50); }
      const t = await until(() => submits().find(x => x.includes(m))); return { id: /\nid: (\S+)/.exec(t)[1], proof: /\nproof: (\S+)/.exec(t)[1] }; };
    const P = v => postCard(context, id, lead, v);
    let st = structuredClone(await hub.thread(id));
    st.cards.push({ id: 'prior-done', kind: 'done', title: 'Done', pr_url: PR, head: OLD, created_at: '2026-01-01T00:00:00Z' });
    await hub.save(st);
    await api(context, `/threads/${id}/messages`, { method: 'POST', body: { text: 'The total is off by one.' } });
    const req = await deliver('The total is off by one.');
    const FIX = [{ id: 'fix', label: 'Fix it', consequence: 'Changes code' }, { id: 'leave', label: 'Leave it', consequence: 'No change' }];
    const off = await P({ kind: 'question', fits: 'r', question: 'Fix?', options: FIX, leaning: 'fix', why: 'w', consent: { record: req.id, proof: req.proof, actions: { fix: 'fix', leave: 'none' } } });
    assert.equal(off.status, 202);
    await api(context, `/threads/${id}/cards/${off.body.id}/press`, { method: 'POST', body: { action: 'picked', value: 'Fix it' } });
    const yes = await deliver('picked: Fix it');
    let r = await P({ kind: 'disposition', ...yes, outcome: 'working', action: 'fix' }); assert.equal(r.status, 202);
    // PR merges at another commit before the fix lands
    await fs.writeFile(view, JSON.stringify({ state: 'MERGED', headRefOid: 'c'.repeat(40) }));
    const stub = { kind: 'stub', title: 'Fix missed merge', summary: 'The fix missed the merged PR', depends_on_parent: true, commits: ['d'.repeat(40)] };
    r = await P(stub); assert.equal(r.status, 422);
    r = await P({ ...stub, decision: { record: yes.id, proof: yes.proof } }); assert.equal(r.status, 422);
    const OPEN = [{ id: 'open', label: 'Open a follow-up', consequence: 'New thread' }, { id: 'leave', label: 'Leave it', consequence: 'No change' }];
    const re = await P({ kind: 'question', fits: 'r', question: 'Follow-up?', options: OPEN, leaning: 'open', why: 'merged', consent: { record: yes.id, proof: yes.proof, actions: { open: 'follow-up', leave: 'none' } } });
    assert.equal(re.status, 202);
    let next = null;
    if (re.status !== 202) {
      const plain = await P({ kind: 'question', fits: 'r', question: 'Follow-up?', options: OPEN, leaning: 'open', why: 'merged' });
      log('plain question (no consent)', plain.status);
    } else {
      await api(context, `/threads/${id}/cards/${re.body.id}/press`, { method: 'POST', body: { action: 'picked', value: 'Open a follow-up' } });
      next = await deliver('picked: Open a follow-up');
      r = await P({ kind: 'disposition', ...next, outcome: 'working', action: 'follow-up' }); assert.equal(r.status, 202);
      r = await P({ ...stub, decision: { record: next.id, proof: next.proof } }); assert.equal(r.status, 202); assert.deepEqual((await hub.thread(id)).cards.find(c => c.id === r.body.id).commits, stub.commits);
    }
    // stopping the fix record
    r = await P({ kind: 'disposition', ...yes, outcome: 'stopped' }); log('stop fix record', r.status, r.body.detail);
    // design change after done from chat
    await api(context, `/threads/${id}/messages`, { method: 'POST', body: { text: 'Change the button colour to blue.' } });
    const d = await deliver('Change the button colour to blue.');
    r = await P({ kind: 'stub', title: 'Design change', summary: '"Change the button colour to blue."', depends_on_parent: true }); log('design-change stub after done', r.status, r.body.detail);
  } finally { process.env.PATH = old; await close(context); }
});


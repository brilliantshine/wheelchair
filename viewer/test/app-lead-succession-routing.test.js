'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeDir } = require('./helpers/server.js');
const { Hub } = require('../app/hub.js');
const { activeLead, currentLiveLead, resolveLeadRecipient, isEligibleDesignerFeedback } = require('../app/lead-recipient.js');

async function fixture() {
  const dir = await makeDir('succession-routing-');
  const hub = new Hub({ stateDir: dir }); await hub.state.init();
  await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({ hub: { address: 'local', port: 7374 } }));
  await fs.writeFile(path.join(dir, 'machine.json'), JSON.stringify({ host: 'local', port: 7374 }));
  hub.deliver = async () => {};
  const thread = { id: 's'.repeat(12), machine: 'hub', project: '/one', cli: 'codex', active_lead: 'lead-1', cards: [], pinned: {}, queues: {}, sessions: [
    { name: 'lead-1', role: 'lead', live: true, queue: [] },
    { name: 'lead-2', role: 'lead', live: true, succession_candidate: 'try', queue: [] },
    { name: 'worker', role: 'worker', live: true, started_by: 'lead-1', queue: [] },
  ] };
  await hub.state.save(thread); return { hub, thread };
}
const find = (t, name) => t.sessions.find(s => s.name === name);
const result = (hub, t) => hub.acceptCard({ thread_id: t.id, session: 'worker', kind: 'result', task: 'T', outcome: 'done', summary: 'finished' });

test('candidate cannot receive cards or child failure while predecessor is active', async () => {
  const { hub, thread } = await fixture();
  await hub.acceptCard({ thread_id: thread.id, session: 'worker', kind: 'message', to: 'lead-2', text: 'question' });
  await result(hub, thread);
  await hub.event({ thread_id: thread.id, session: 'worker', type: 'turn-failed', error: 'boom', delivery_id: 'fail-1' });
  const saved = await hub.thread(thread.id);
  assert.equal(find(saved, 'lead-1').queue.length, 3);
  assert.match(find(saved, 'lead-1').queue[2].text, /turn failed: boom/);
  assert.equal(find(saved, 'lead-2').queue.length, 0);
});

test('inherited results follow promotion and a later ordinary restart', async () => {
  const { hub, thread } = await fixture();
  find(thread, 'lead-1').live = false; delete find(thread, 'lead-2').succession_candidate; thread.active_lead = 'lead-2'; await hub.save(thread);
  await result(hub, thread);
  let saved = await hub.thread(thread.id);
  assert.equal(find(saved, 'lead-2').queue.length, 1); assert.equal(find(saved, 'worker').started_by, 'lead-1');
  find(saved, 'lead-2').live = false; saved.sessions.push({ name: 'lead-3', role: 'lead', live: true, queue: [] }); saved.active_lead = 'lead-3'; await hub.save(saved);
  await result(hub, saved); saved = await hub.thread(thread.id);
  assert.equal(find(saved, 'lead-3').queue.length, 1); assert.equal(find(saved, 'worker').started_by, 'lead-1');
});

test('dead recorded lead holds arrivals and fallback excludes candidates and failures', async () => {
  const old = { name: 'old', role: 'lead', live: false }, candidate = { name: 'candidate', role: 'lead', live: true, succession_candidate: 'x' }, failed = { name: 'failed', role: 'lead', live: true, succession_failed: 'x' };
  const t = { active_lead: 'old', sessions: [old, candidate, failed] };
  assert.equal(activeLead(t), old); assert.equal(currentLiveLead(t), null); assert.equal(resolveLeadRecipient(t, 'candidate'), 'old');
  delete t.active_lead; assert.equal(activeLead(t), null);
  old.live = true; assert.equal(activeLead(t), old);
  const { hub, thread } = await fixture(); find(thread, 'lead-1').live = false; await hub.save(thread);
  await hub.acceptCard({ thread_id: thread.id, session: 'worker', kind: 'message', to: 'lead-2', text: 'held' });
  const saved = await hub.thread(thread.id); assert.equal(find(saved, 'lead-1').queue.length, 1); assert.equal(find(saved, 'lead-2').queue.length, 0);
});

test('active lead alone can reopen an inherited finished designer', async () => {
  const { hub, thread } = await fixture();
  find(thread, 'lead-1').live = false; delete find(thread, 'lead-2').succession_candidate; thread.active_lead = 'lead-2';
  thread.sessions.push({ name: 'lead-3', role: 'lead', live: true, succession_candidate: 'try2', queue: [] }, { name: 'designer', role: 'designer', live: true, ready: true, turn_ended: true, finished: true, started_by: 'lead-1', queue: [] }); await hub.save(thread);
  for (const sender of ['lead-1', 'lead-3', 'lead-2']) await hub.acceptCard({ thread_id: thread.id, session: sender, kind: 'message', to: 'designer', text: sender });
  let saved = await hub.thread(thread.id); const designer = find(saved, 'designer');
  assert.deepEqual(designer.queue.map(q => q.reopen_designer), [false, false, true]);
  assert.equal(isEligibleDesignerFeedback(saved, find(saved, 'lead-2'), designer), true);
  hub.call = async () => ({});
  const deliver = require('../app/sessions.js').deliver;
  for (let i = 0; i < 3; i++) { saved = await hub.thread(thread.id); find(saved, 'designer').turn_ended = true; await deliver(hub, saved, find(saved, 'designer')); saved = await hub.thread(thread.id); assert.equal(find(saved, 'designer').finished, i !== 2); }
});

test('quiet child alerts active lead or raises dead card when none is live', async () => {
  for (const live of [true, false]) {
    const { hub, thread } = await fixture(); find(thread, 'lead-1').live = false; delete find(thread, 'lead-2').succession_candidate; find(thread, 'lead-2').live = live; thread.active_lead = 'lead-2';
    Object.assign(find(thread, 'worker'), { quiet_stage: 1, quiet_check_at: new Date(0).toISOString(), owes_reply: true, turn_ended: true }); await hub.save(thread);
    await require('../app/quiet.js').checkQuiet(hub); const saved = await hub.thread(thread.id);
    assert.equal(find(saved, 'lead-2').queue.length, live ? 1 : 0);
    assert.equal(saved.cards.some(c => c.reason === 'quiet_agent'), !live);
    if (live) assert.match(find(saved, 'lead-2').queue[0].text, /ended two turns/);
  }
});

test('active successor clears an inherited child quiet card while candidate cannot', async () => {
  const { hub, thread } = await fixture();
  find(thread, 'lead-1').live = false;
  delete find(thread, 'lead-2').succession_candidate;
  thread.active_lead = 'lead-2';
  thread.sessions.push({ name: 'lead-3', role: 'lead', live: true, succession_candidate: 'next', queue: [] });
  thread.cards.push({ id: 'quiet-1', kind: 'needs', answered: false });
  Object.assign(find(thread, 'worker'), { quiet_card: 'quiet-1', quiet_stage: 3 });
  await hub.save(thread);
  await hub.acceptCard({ thread_id: thread.id, session: 'lead-3', kind: 'message', to: 'worker', text: 'candidate' });
  let saved = await hub.thread(thread.id);
  assert.equal(find(saved, 'worker').quiet_card, 'quiet-1');
  assert.equal(saved.cards.find(c => c.id === 'quiet-1').answered, false);
  await hub.acceptCard({ thread_id: thread.id, session: 'lead-2', kind: 'message', to: 'worker', text: 'follow up' });
  saved = await hub.thread(thread.id);
  assert.equal(find(saved, 'worker').quiet_card, undefined);
  assert.equal(find(saved, 'worker').quiet_stage, 0);
  assert.equal(saved.cards.find(c => c.id === 'quiet-1').answered, true);
});

test('command and sudo outcomes retain queue order through promotion', async () => {
  const { hub, thread } = await fixture();
  const cards = require('../app/cards.js');
  thread.cards.push({ id: 'command', kind: 'command', session: 'lead-1', state: 'running' }, { id: 'sudo', kind: 'sudo', session: 'lead-1', state: 'running' });
  thread.sudo_index = { request: 'sudo' };
  await hub.enqueue(thread, 'lead-1', 'queued work', 'user');
  await cards.applyCommandState(hub, thread, 'command', { state: 'ran', exit_code: 0, output: 'command done' });
  await cards.applySudoState(hub, thread, 'request', { state: 'ran', exit_code: 0, output: 'sudo done' });
  assert.equal(find(thread, 'lead-2').queue.length, 0);
  const predecessor = find(thread, 'lead-1'), successor = find(thread, 'lead-2');
  successor.queue = predecessor.queue.splice(0); predecessor.live = false; delete successor.succession_candidate; thread.active_lead = successor.name;
  await hub.enqueue(thread, successor.name, 'later user message', 'user');
  assert.deepEqual(successor.queue.map(item => item.text), ['queued work', '[card command] ran: exit 0\ncommand done', '[card sudo] sudo ran: exit 0\nsudo done', 'later user message']);
});

test('side conversation reply goes to predecessor during preparation', async () => {
  const { hub, thread } = await fixture();
  const aside = { number: 1, anchor: { quote: 'context' }, history: [], pending: [] };
  await require('../app/asides.js').change(hub, thread, aside, 'close', { outcome: 'changed', line: 'reply' });
  assert.match(find(thread, 'lead-1').queue[0].text, /^reply/);
  assert.equal(find(thread, 'lead-2').queue.length, 0);
});

test('credential outcomes stay with predecessor through promotion or abort', async () => {
  for (const promote of [true, false]) {
    const { hub, thread } = await fixture();
    thread.local_run_id = 'run';
    for (const lead of thread.sessions.filter(s => s.role === 'lead')) lead.local_run_id = 'run';
    const adm = { admission_id: 'admission', local_run_id: 'run', state: 'waiting', dispatch: { instance: 'broker' }, card_id: 'credential' };
    thread.cards.push({ id: 'credential', kind: 'private_secret', session: 'lead-1' });
    const result = require('../app/private-secrets.js').applyBrokerOutcomeLocked(hub, thread, adm, { ok: true, instance: 'broker', state: 'cancelled' });
    assert.equal(result.deliverTo, 'lead-1');
    const old = find(thread, 'lead-1'), candidate = find(thread, 'lead-2');
    assert.equal(candidate.queue.length, 0);
    if (promote) { candidate.queue = old.queue.splice(0); old.live = false; delete candidate.succession_candidate; thread.active_lead = candidate.name; }
    else { candidate.live = false; candidate.succession_failed = true; }
    const target = promote ? candidate : old;
    await hub.enqueue(thread, target.name, 'later user message', 'user');
    assert.equal(target.queue[0].text, '[card credential] declined');
    assert.equal(target.queue[1].text, 'later user message');
    if (!promote) assert.equal(candidate.queue.length, 0);
  }
});

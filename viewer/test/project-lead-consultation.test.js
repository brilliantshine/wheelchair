'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { api, close, machinePost, setup, thread } = require('./helpers/app.js');
const { makeDir } = require('./helpers/server.js');
const { Hub } = require('../app/hub.js');
const settings = require('../app/settings.js');
const sessions = require('../app/sessions.js');
const { emptyThread } = require('../app/threads.js');
const { project, seed, edit } = require('./helpers/project-lead.js');

test('read-only existing lead discovery uses exact project identity and current eligibility', async () => {
  const pl = require('../app/project-lead.js');
  const hub = new Hub({ stateDir: await makeDir('consult-discovery-') }); await hub.state.init();
  const registry = { local: { name: 'local', address: 'host', port: 7374 }, remote: { name: 'remote', address: 'other' } };
  await fs.writeFile(path.join(hub.state.dir, 'machine.json'), JSON.stringify({ host: 'host', port: 7374 }));
  const value = { project_leads: 'on', multi_repo_projects: [{ id: 'group', name: 'Current' }], disconnected_projects: [] };
  const source = { id: 'source', machine: 'hub', project: '/p/', archived: true };
  const lead = { id: 'pl', machine: 'local', project: '/p', project_lead: true, sessions: [
    { name: 'old', role: 'lead', live: true, created_at: '2020', consultation_supported: true },
    { name: 'new', role: 'lead', live: true, created_at: '2021', consultation_supported: true },
  ] };
  const remote = { ...lead, id: 'remote', machine: 'remote', sessions: [{ name: 'remote', role: 'lead', live: true, consultation_supported: true }] };
  const multi = require('../app/multi-repo.js');
  const grouped = { ...lead, id: 'grouped', project: multi.multiRepoKey('group'), multi_repo: { id: 'group', name: 'Old' } };
  const records = [source, lead, remote, grouped];
  const before = structuredClone(records);
  const get = query => pl.discoverExisting(hub, query, value, registry, records);
  assert.equal((await get({ thread: 'source' })).session, 'new');
  assert.equal((await get({ machine: 'remote', project: '/p/' })).thread, 'remote');
  assert.equal((await get({ machine: 'hub', project: grouped.project })).thread, 'grouped');
  assert.equal((await get({ machine: 'remote', project: grouped.project })).status, 'unavailable');
  assert.equal((await get({ thread: 'pl' })).status, 'unavailable');
  assert.equal((await get({ machine: 'hub', project: '/absent' })).status, 'unavailable');
  assert.deepEqual(records, before);
  assert.equal(pl.eligibility(grouped, { ...value, multi_repo_projects: [] }, 'hub', new Set()).status, 422);
  assert.equal(pl.eligibility(lead, { ...value, project_leads: 'off' }, 'hub', new Set()).status, 404);
  assert.equal(pl.eligibility(lead, { ...value, disconnected_projects: [{ machine: 'hub', path: '/p/' }] }, 'hub', new Set()).status, 409);
  assert.equal(pl.eligibility(lead, value, 'hub', new Set([settings.projectKey('hub', '/p')])).status, 409);
  lead.sessions = [{ role: 'lead', live: true, status: 'waiting' }];
  assert.equal((await get({ thread: 'source' })).status, 'unavailable');
  lead.sessions = [{ role: 'lead', live: false, status: 'stopped' }];
  assert.equal((await get({ thread: 'source' })).status, 'unavailable');
  lead.sessions = [{ role: 'lead', live: true, status: 'running' }];
  assert.equal((await get({ thread: 'source' })).status, 'restart_required');
  lead.handed_off = { at: 'now' };
  assert.equal((await get({ thread: 'source' })).status, 'unavailable');
});

test('consultation machine authentication binds a unique canonical identity', async () => {
  const { MachineClient } = require('../app/machine-client.js');
  const hub = new Hub({ stateDir: await makeDir('consult-secret-') }); await hub.state.init();
  const local = { name: 'local', address: 'host', secret: 'one' };
  let registry = { local, remote: { name: 'remote', address: 'other', secret: 'two' } };
  await fs.writeFile(path.join(hub.state.dir, 'machine.json'), JSON.stringify({ host: 'host' }));
  hub.state.machines = async () => registry;
  const client = new MachineClient(hub.state);
  const request = secret => ({ headers: { 'x-wheelchair-machine-secret': secret } });
  assert.equal(await client.authenticatedMachine(request('one')), 'hub');
  assert.equal(await client.authenticatedMachine(request('two')), 'remote');
  assert.equal(await client.authenticatedMachine(request('wrong')), null);
  assert.equal(await client.authenticates(request('two')), true);
  registry = { hub: { ...local }, local: { ...local }, remote: registry.remote };
  assert.equal(await client.authenticatedMachine(request('one')), 'hub');
  registry = { ...registry, remote: { ...registry.remote, secret: 'one' } };
  assert.equal(await client.authenticatedMachine(request('one')), null);
  assert.equal(await client.authenticates(request('one')), true);
});

test('consultation routes exchange a scoped hidden turn from a legacy assistant and reject a duplicate reply', async (t) => {
  const c = await setup(); t.after(() => close(c));
  await fs.writeFile(path.join(c.state, 'settings.json'), JSON.stringify({ assistant: 'on', project_leads: 'on' }));
  await fs.writeFile(path.join(c.state, 'machine.json'), JSON.stringify({ host: '127.0.0.1', port: c.machine.port }));
  await fs.writeFile(path.join(c.state, 'machines.json'), JSON.stringify({ local: { name: 'local', address: '127.0.0.1', port: c.machine.port, secret: c.machine.secret }, other: { name: 'other', address: 'localhost', port: c.machine.port, secret: 'other-secret' } }));
  const source = await seed(c, { assistant: true, project: null, sessions: [{ name: 'assistant-consult', role: 'lead', live: true }] });
  const lead = await seed(c, { project_lead: true, sessions: [{ name: 'lead-consult', role: 'lead', live: true, status: 'ready', ready: true, turn_ended: true, consultation_supported: true, queue: [] }] });
  const ordinary = await seed(c, { archived: true });
  c.machine.sessions.set('lead-consult', { name: 'lead-consult', thread_id: lead.id });
  const input = { action: 'consult', calling_session: 'assistant-consult', thread: ordinary.id, text: 'Scoped question' };
  assert.equal((await api(c, '/machine/assistant', { method: 'POST', secret: 'other-secret', body: input })).status, 403);
  await edit(c, source.id, (record) => { record.cli = 'codex'; delete record.provider; });
  const pending = machinePost(c, '/machine/assistant', input);
  const until = Date.now() + 5000;
  while (!c.machine.calls.some(call => call.path.endsWith('/lead-consult/submit')) && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 20));
  const submit = c.machine.calls.find(call => call.path.endsWith('/lead-consult/submit'));
  assert.ok(submit);
  assert.match(submit.body.text, /^\[wc:from app\]\n\[wc:consultation /);
  assert.match(submit.body.text, /Scoped question/);
  const id = submit.body.text.match(/\[wc:consultation ([^\]]+)\]/)[1];
  const reply = { action: 'consult-reply', calling_session: 'lead-consult', request_id: id, text: 'Scoped answer' };
  assert.equal((await api(c, '/machine/project-lead', { method: 'POST', secret: 'other-secret', body: reply })).status, 403);
  assert.equal((await machinePost(c, '/machine/project-lead', { ...reply, calling_session: 'wrong-lead' })).status, 403);
  assert.equal((await machinePost(c, '/machine/project-lead', reply)).status, 200);
  assert.deepEqual((await pending).body, { status: 'answered', answer: 'Scoped answer' });
  const assistantRecord = JSON.parse(await fs.readFile(path.join(c.state, 'threads', source.id + '.json'), 'utf8'));
  assert.equal(assistantRecord.provider, undefined);
  assert.equal((await machinePost(c, '/machine/project-lead', reply)).status, 409);
  const visible = await api(c, `/threads/${lead.id}/chat`);
  assert.doesNotMatch(JSON.stringify(visible.body), /Scoped question|Scoped answer/);
  assert.equal(c.machine.calls.some(call => call.path === '/v1/sessions' && call.method === 'POST'), false);
  const registry = JSON.parse(await fs.readFile(path.join(c.state, 'machines.json'), 'utf8'));
  registry.other.secret = c.machine.secret;
  await fs.writeFile(path.join(c.state, 'machines.json'), JSON.stringify(registry));
  assert.equal((await machinePost(c, '/machine/assistant', input)).status, 403);
  assert.equal((await machinePost(c, '/machine/project-lead', reply)).status, 403);
});

async function consultationFixture(t, timeout = 1000) {
  const { startMachine } = require('./helpers/app-machine.js');
  const machine = await startMachine();
  const state = await makeDir('consultation-');
  await fs.writeFile(path.join(state, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret } }));
  const hub = new Hub({ stateDir: state });
  await hub.init();
  hub.consultationTimeoutMs = timeout;
  await settings.update(hub, value => { value.assistant = 'on'; value.project_leads = 'on'; });
  const source = { ...emptyThread({ machine: 'hub', project: null }), assistant: true, sessions: [{ name: 'assistant-test', role: 'lead', live: true }] };
  const target = { ...emptyThread({ machine: 'hub', project }), project_lead: true, sessions: [{ name: 'lead-test', role: 'lead', live: true, status: 'ready', ready: false, turn_ended: true, consultation_supported: true, queue: [] }] };
  const ordinary = { ...emptyThread({ machine: 'hub', project }), archived: true };
  for (const item of [source, target, ordinary]) await hub.save(item);
  machine.sessions.set('lead-test', { name: 'lead-test' });
  t.after(async () => { await hub.close(); await machine.stop(); });
  return { hub, source, target, ordinary, machine };
}

async function waitForConsultQueue(hub, id) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const thread = await hub.thread(id);
    if (thread.sessions[0].queue.length) return thread;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail('consultation did not reach the queue');
}

test('consultation deadline includes a held target lock and never enqueues after release', async (t) => {
  const { hub, target, ordinary, machine } = await consultationFixture(t, 100);
  let release;
  let entered;
  const locked = new Promise(resolve => { entered = resolve; });
  const hold = hub.withThread(target.id, async () => { entered(); await new Promise(resolve => { release = resolve; }); });
  await locked;
  const result = await require('../app/consultation.js').consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: 'private' }, 'hub');
  assert.deepEqual(result, { status: 'timed_out' });
  release(); await hold;
  await hub.withThread(target.id, async () => {});
  assert.deepEqual((await hub.thread(target.id)).sessions[0].queue, []);
  assert.equal(machine.calls.some(call => call.path.endsWith('/submit')), false);
});

test('consultation deadline prevents persistence while the settings lock is held', async (t) => {
  const { hub, target, ordinary, machine } = await consultationFixture(t, 200);
  target.sessions[0].ready = true; await hub.save(target);
  let release, entered;
  const locked = new Promise(resolve => { entered = resolve; });
  let hold;
  const enqueue = hub.enqueue.bind(hub);
  hub.enqueue = async (...args) => {
    hold = hub.state.withSettingsLock(async () => { entered(); await new Promise(resolve => { release = resolve; }); });
    await locked;
    return enqueue(...args);
  };
  const pending = require('../app/consultation.js').consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: 'private' }, 'hub');
  await locked;
  assert.deepEqual(await pending, { status: 'timed_out' });
  release(); await hold;
  await hub.withThread(target.id, async () => {});
  assert.deepEqual((await hub.thread(target.id)).sessions[0].queue, []);
  assert.equal(machine.calls.some(call => call.path.endsWith('/submit')), false);
});

test('consultation deadline prevents publication after staging the target thread', async (t) => {
  const { hub, target, ordinary, machine } = await consultationFixture(t, 200);
  let deliveries = 0;
  const deliver = hub.deliver.bind(hub);
  hub.deliver = async (...args) => { deliveries++; return deliver(...args); };
  const originalWrite = fs.writeFile;
  let entered, release;
  const staged = new Promise(resolve => { entered = resolve; });
  const resume = new Promise(resolve => { release = resolve; });
  fs.writeFile = async (file, value, options) => {
    if (String(file).includes(`/.${target.id}.`) && /"source": ?"consultation"/.test(String(value))) {
      entered();
      await resume;
    }
    return originalWrite(file, value, options);
  };
  try {
    const pending = require('../app/consultation.js').consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: 'private' }, 'hub');
    await Promise.race([staged, pending.then(() => { throw new Error('staging was not reached'); })]);
    assert.deepEqual(await pending, { status: 'timed_out' });
    release();
    await hub.withThread(target.id, async () => {});
    assert.deepEqual((await hub.thread(target.id)).sessions[0].queue, []);
    assert.equal(deliveries, 0);
    assert.equal(machine.calls.some(call => call.path.endsWith('/submit')), false);
    assert.equal((await fs.readdir(hub.state.threadsDir)).some(file => file.startsWith(`.${target.id}.`)), false);
  } finally {
    release();
    fs.writeFile = originalWrite;
  }
});

test('consultation checks expiry again after final project eligibility lookup', async (t) => {
  for (const action of ['submit', 'reply']) {
    const { hub, target, ordinary, machine } = await consultationFixture(t);
    const consultation = require('../app/consultation.js');
    const pending = consultation.consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: 'private' }, 'hub');
    const thread = await waitForConsultQueue(hub, target.id);
    const entry = thread.sessions[0].queue[0];
    const request = hub.consultations.get(entry.request_id);
    const allThreads = hub.allThreads.bind(hub);
    let checks = 0;
    hub.allThreads = async () => {
      const snapshot = await allThreads();
      // The caller lookup reads the polling projection now, so the eligibility lookup is the first scan.
      if (++checks === 1) request.deadline = Date.now() - 1;
      return snapshot;
    };
    if (action === 'submit') {
      assert.equal(await consultation.submit(hub, thread, thread.sessions[0], entry, { text: entry.text }), null);
    } else {
      await assert.rejects(consultation.reply(hub, { calling_session: 'lead-test', request_id: request.id, text: 'late' }, 'hub'), /no longer active/);
    }
    assert.deepEqual(await pending, { status: 'timed_out' });
    assert.equal(machine.calls.some(call => call.path.endsWith('/submit')), false);
  }
});

test('durable opt-out invalidates queued consultations even after re-enable', async (t) => {
  const { hub, target, ordinary, machine } = await consultationFixture(t);
  const pending = require('../app/consultation.js').consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: 'private' }, 'hub');
  await waitForConsultQueue(hub, target.id);
  await settings.update(hub, value => { value.assistant = 'off'; });
  assert.deepEqual(await pending, { status: 'unavailable' });
  await settings.update(hub, value => { value.assistant = 'on'; });
  await hub.withThread(target.id, async () => { const thread = await hub.thread(target.id); thread.sessions[0].ready = true; await sessions.deliver(hub, thread, thread.sessions[0]); });
  assert.equal(machine.calls.some(call => call.path.endsWith('/submit')), false);
  assert.deepEqual((await hub.thread(target.id)).sessions[0].queue, []);
});

test('ending a target session resolves its queued waiter', async (t) => {
  const { hub, target, ordinary } = await consultationFixture(t);
  const pending = require('../app/consultation.js').consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: 'private' }, 'hub');
  const thread = await waitForConsultQueue(hub, target.id);
  thread.sessions[0].live = false;
  await hub.save(thread);
  assert.deepEqual(await pending, { status: 'unavailable' });
});

test('opt-out during asynchronous machine lookup prevents submission after re-enable', async (t) => {
  const { hub, target, ordinary, machine } = await consultationFixture(t);
  await hub.withThread(target.id, async () => { const thread = await hub.thread(target.id); thread.sessions[0].ready = true; await hub.save(thread); });
  const original = hub.state.machine.bind(hub.state);
  let release, entered;
  const waiting = new Promise(resolve => { entered = resolve; });
  hub.state.machine = async (...args) => { entered(); await new Promise(resolve => { release = resolve; }); return original(...args); };
  const pending = require('../app/consultation.js').consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: 'private' }, 'hub');
  await waiting;
  await settings.update(hub, value => { value.assistant = 'off'; });
  assert.deepEqual(await pending, { status: 'unavailable' });
  await settings.update(hub, value => { value.assistant = 'on'; });
  release();
  await hub.withThread(target.id, async () => {});
  assert.equal(machine.calls.some(call => call.path.endsWith('/submit')), false);
});

test('project revocation after submit refuses the original reply after restoration', async (t) => {
  const { hub, target, ordinary, machine } = await consultationFixture(t);
  await hub.withThread(target.id, async () => { const thread = await hub.thread(target.id); thread.sessions[0].ready = true; await hub.save(thread); });
  const pending = require('../app/consultation.js').consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: 'private' }, 'hub');
  const deadline = Date.now() + 5000;
  while (!machine.calls.some(call => call.path.endsWith('/submit')) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
  const call = machine.calls.find(call => call.path.endsWith('/submit'));
  assert.ok(call);
  const id = call.body.text.match(/\[wc:consultation ([^\]]+)\]/)[1];
  await settings.update(hub, value => { value.project_leads = 'off'; });
  assert.deepEqual(await pending, { status: 'unavailable' });
  await settings.update(hub, value => { value.project_leads = 'on'; });
  await assert.rejects(require('../app/consultation.js').reply(hub, { calling_session: 'lead-test', request_id: id, text: 'late' }, 'hub'), /no longer active/);
});

test('expired consultation at the queue head does not delay an ordinary message', async (t) => {
  const { hub, target, machine } = await consultationFixture(t);
  await hub.withThread(target.id, async () => {
    const thread = await hub.thread(target.id);
    const lead = thread.sessions[0];
    lead.ready = true;
    lead.queue = [{ source: 'consultation', request_id: 'expired', deadline: Date.now() - 1, text: 'private' }, { source: 'user', text: 'ordinary', at: new Date().toISOString() }];
    thread.queues[lead.name] = lead.queue;
    await hub.save(thread);
    assert.equal(await sessions.deliver(hub, thread, lead), true);
  });
  const sent = machine.calls.find(call => call.path.endsWith('/submit'));
  assert.ok(sent);
  assert.equal(sent.body.text, 'ordinary');
});

test('machine session polling resolves a waiter after the submitted lead dies', async (t) => {
  const { hub, target, ordinary, machine } = await consultationFixture(t, 5000);
  await hub.withThread(target.id, async () => { const thread = await hub.thread(target.id); thread.sessions[0].ready = true; await hub.save(thread); });
  const pending = require('../app/consultation.js').consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: 'private' }, 'hub');
  const deadline = Date.now() + 5000;
  while (!machine.calls.some(call => call.path.endsWith('/submit')) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(machine.calls.some(call => call.path.endsWith('/submit')));
  await hub.withThread(target.id, async () => {
    const current = await hub.thread(target.id);
    assert.equal(current.sessions[0].queue.length, 0);
  });
  machine.sessions.delete('lead-test');
  machine.sessions.set('assistant-test', { name: 'assistant-test', running: true });
  await sessions.pollDead(hub);
  assert.deepEqual(await pending, { status: 'unavailable' });
});

test('disconnecting a project invalidates its queued request permanently', async (t) => {
  const { hub, target, ordinary, machine } = await consultationFixture(t);
  const pending = require('../app/consultation.js').consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: 'private' }, 'hub');
  await waitForConsultQueue(hub, target.id);
  await settings.update(hub, value => { value.disconnected_projects.push({ machine: 'hub', path: project }); });
  assert.deepEqual(await pending, { status: 'unavailable' });
  await settings.update(hub, value => { value.disconnected_projects = []; });
  await hub.withThread(target.id, async () => { const thread = await hub.thread(target.id); thread.sessions[0].ready = true; await sessions.deliver(hub, thread, thread.sessions[0]); });
  assert.equal(machine.calls.some(call => call.path.endsWith('/submit')), false);
});

test('removing a multi-repo identity invalidates its queued request', async (t) => {
  const { hub, target, ordinary, machine } = await consultationFixture(t);
  await settings.update(hub, value => { value.multi_repo_projects.push({ id: 'group', machine: 'hub', name: 'Group', primary: 'one', repos: [] }); });
  for (const record of [target, ordinary]) { record.project = 'multi:group'; await hub.save(record); }
  const pending = require('../app/consultation.js').consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: 'private' }, 'hub');
  await waitForConsultQueue(hub, target.id);
  await settings.update(hub, value => { value.multi_repo_projects = []; });
  assert.deepEqual(await pending, { status: 'unavailable' });
  await settings.update(hub, value => { value.multi_repo_projects.push({ id: 'group', machine: 'hub', name: 'Group', primary: 'one', repos: [] }); });
  await hub.withThread(target.id, async () => { const thread = await hub.thread(target.id); thread.sessions[0].ready = true; await sessions.deliver(hub, thread, thread.sessions[0]); });
  assert.equal(machine.calls.some(call => call.path.endsWith('/submit')), false);
});

test('public thread intake and chat omit queued consultation while counting ordinary messages', async (t) => {
  const c = await setup(); t.after(() => close(c));
  await fs.writeFile(path.join(c.state, 'settings.json'), JSON.stringify({ assistant: 'on', project_leads: 'on' }));
  await seed(c, { assistant: true, project: null, sessions: [{ name: 'assistant-queue', role: 'lead', live: true }] });
  const userEntry = { id: 'user-entry', text: 'visible user message', source: 'user', at: new Date().toISOString() };
  const lead = await seed(c, { project_lead: true, sessions: [{ name: 'lead-queue', role: 'lead', live: true, status: 'ready', ready: false, turn_ended: true, consultation_supported: true, queue: [userEntry] }], queues: { 'lead-queue': [userEntry] } });
  const ordinary = await seed(c);
  c.machine.sessions.set('lead-queue', { name: 'lead-queue', transcript: '' });
  const pending = machinePost(c, '/machine/assistant', { action: 'consult', calling_session: 'assistant-queue', thread: ordinary.id, text: 'hidden question' });
  let stored;
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    stored = JSON.parse(await fs.readFile(path.join(c.state, 'threads', lead.id + '.json'), 'utf8'));
    if (stored.sessions[0].queue.length === 2) break;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.equal(stored.sessions[0].queue.length, 2);
  const chat = await api(c, `/threads/${lead.id}/chat`);
  assert.equal(chat.status, 200);
  assert.equal(chat.body.queued, 1);
  assert.match(JSON.stringify(chat.body), /visible user message/);
  assert.doesNotMatch(JSON.stringify(chat.body), /hidden question|request_id/);
  const list = await api(c, '/threads');
  assert.doesNotMatch(JSON.stringify(list.body), /hidden question|request_id/);
  const id = stored.sessions[0].queue[1].request_id;
  assert.equal((await machinePost(c, '/machine/project-lead', { action: 'consult-reply', calling_session: 'lead-queue', request_id: id, text: 'answer' })).status, 200);
  assert.equal((await pending).body.status, 'answered');
});

test('separate project consultations contain only their own scoped text and identity', async (t) => {
  const { hub, target, ordinary, machine } = await consultationFixture(t);
  const second = { ...emptyThread({ machine: 'hub', project: '/tmp/second' }), project_lead: true, sessions: [{ name: 'second-lead', role: 'lead', live: true, status: 'ready', ready: true, turn_ended: true, consultation_supported: true, queue: [] }] };
  await hub.save(second);
  machine.sessions.set('second-lead', { name: 'second-lead' });
  await hub.withThread(target.id, async () => { const thread = await hub.thread(target.id); thread.sessions[0].ready = true; await hub.save(thread); });
  const consult = require('../app/consultation.js');
  const first = consult.consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: 'first scoped question' }, 'hub');
  const other = consult.consult(hub, { calling_session: 'assistant-test', machine: 'hub', project: '/tmp/second', text: 'second scoped question' }, 'hub');
  const deadline = Date.now() + 5000;
  while (machine.calls.filter(call => call.path.endsWith('/submit')).length < 2 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
  const calls = machine.calls.filter(call => call.path.endsWith('/submit'));
  assert.equal(calls.length, 2);
  const firstCall = calls.find(call => call.path.includes('/lead-test/'));
  const secondCall = calls.find(call => call.path.includes('/second-lead/'));
  assert.match(firstCall.body.text, /first scoped question/);
  assert.doesNotMatch(firstCall.body.text, /second scoped question|\/tmp\/second/);
  assert.match(secondCall.body.text, /second scoped question/);
  assert.doesNotMatch(secondCall.body.text, /first scoped question|\/tmp\/project/);
  for (const [call, name] of [[firstCall, 'lead-test'], [secondCall, 'second-lead']]) {
    const request_id = call.body.text.match(/\[wc:consultation ([^\]]+)\]/)[1];
    await consult.reply(hub, { calling_session: name, request_id, text: name }, 'hub');
  }
  assert.deepEqual(await first, { status: 'answered', answer: 'lead-test' });
  assert.deepEqual(await other, { status: 'answered', answer: 'second-lead' });
});

test('expired consultation debris remains inert after a hub restart', async (t) => {
  const { hub, target, ordinary, machine } = await consultationFixture(t, 100);
  const pending = require('../app/consultation.js').consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: 'private debris' }, 'hub');
  const queued = await waitForConsultQueue(hub, target.id);
  const request_id = queued.sessions[0].queue[0].request_id;
  assert.deepEqual(await pending, { status: 'timed_out' });
  await assert.rejects(require('../app/consultation.js').reply(hub, { calling_session: 'lead-test', request_id, text: 'late' }, 'hub'), /no longer active/);
  await hub.close();
  const restarted = new Hub({ stateDir: hub.stateDir });
  await restarted.init();
  t.after(() => restarted.close());
  await restarted.withThread(target.id, async () => { const thread = await restarted.thread(target.id); thread.sessions[0].ready = true; await sessions.deliver(restarted, thread, thread.sessions[0]); });
  assert.equal(machine.calls.some(call => call.path.endsWith('/submit')), false);
  assert.deepEqual((await restarted.thread(target.id)).sessions[0].queue, []);
});

test('disconnect and multi-repo deletion reject replies already in flight', async (t) => {
  for (const kind of ['disconnect', 'multi']) {
    const { hub, target, ordinary, machine } = await consultationFixture(t);
    if (kind === 'multi') {
      await settings.update(hub, value => { value.multi_repo_projects.push({ id: 'group', machine: 'hub', name: 'Group', primary: 'one', repos: [] }); });
      for (const record of [target, ordinary]) { record.project = 'multi:group'; await hub.save(record); }
    }
    await hub.withThread(target.id, async () => { const thread = await hub.thread(target.id); thread.sessions[0].ready = true; await hub.save(thread); });
    const consult = require('../app/consultation.js');
    const pending = consult.consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: kind }, 'hub');
    const deadline = Date.now() + 5000;
    while (!machine.calls.some(call => call.path.endsWith('/submit')) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
    const sent = machine.calls.find(call => call.path.endsWith('/submit'));
    assert.ok(sent);
    const request_id = sent.body.text.match(/\[wc:consultation ([^\]]+)\]/)[1];
    await settings.update(hub, value => { if (kind === 'multi') value.multi_repo_projects = []; else value.disconnected_projects.push({ machine: 'hub', path: project }); });
    assert.deepEqual(await pending, { status: 'unavailable' });
    await settings.update(hub, value => { if (kind === 'multi') value.multi_repo_projects.push({ id: 'group', machine: 'hub', name: 'Group', primary: 'one', repos: [] }); else value.disconnected_projects = []; });
    await assert.rejects(consult.reply(hub, { calling_session: 'lead-test', request_id, text: 'late' }, 'hub'), /no longer active/);
  }
});

test('consultation: enrolled project lead uses consultation entry point with request_id and deadline and keeps private text out of sent history', async (t) => {
  const { hub, target, ordinary, machine } = await consultationFixture(t, 2000);
  target.sessions[0].ready = true;
  await hub.save(target);
  const leadInputPath = path.resolve(__dirname, '../app/lead-input.js');
  const hadPrevious = Object.hasOwn(require.cache, leadInputPath);
  const previous = require.cache[leadInputPath];
  // The polling projection (read by the consultation caller lookup) needs this list.
  const { PRIVATE_THREAD_FIELDS } = require(leadInputPath);
  require.cache[leadInputPath] = {
    id: leadInputPath,
    filename: leadInputPath,
    loaded: true,
    exports: {
      PRIVATE_THREAD_FIELDS,
      canDispatchConsultation: () => ({ ok: true }),
      consultationSubmitRoute: (thread, session, payload) => ({
        path: `/v1/lead-input/${encodeURIComponent(session.name)}/consultation`,
        body: {
          request_id: payload.request_id,
          deadline: payload.deadline,
          text: payload.text,
          machine: thread.machine,
          session: session.name,
        },
        enrolled: true,
      }),
    },
  };
  t.after(() => {
    if (hadPrevious) require.cache[leadInputPath] = previous;
    else delete require.cache[leadInputPath];
  });
  const pending = require('../app/consultation.js').consult(hub, { calling_session: 'assistant-test', thread: ordinary.id, text: 'Private enrolled question' }, 'hub');
  const deadline = Date.now() + 5000;
  while (!machine.calls.some(call => call.path.endsWith('/lead-input/lead-test/consultation')) && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 15));
  }
  const call = machine.calls.find(c => c.path.endsWith('/lead-input/lead-test/consultation'));
  assert.ok(call);
  assert.equal(call.body.session, 'lead-test');
  assert.equal(call.body.machine, 'hub');
  assert.ok(typeof call.body.request_id === 'string' && call.body.request_id.length > 0);
  assert.ok(typeof call.body.deadline === 'number' && call.body.deadline > Date.now() - 5000);
  assert.match(call.body.text, /Private enrolled question/);
  assert.equal(machine.calls.some(c => c.path.endsWith('/lead-test/submit')), false);

  await require('../app/consultation.js').reply(hub, { calling_session: 'lead-test', request_id: call.body.request_id, text: 'Private enrolled answer' }, 'hub');
  assert.deepEqual(await pending, { status: 'answered', answer: 'Private enrolled answer' });
  const stored = await hub.thread(target.id);
  assert.equal((stored.sent || []).length, 0);
});

test('consultation: canDispatchConsultation refusal blocks dispatch without calling machine', async (t) => {
  const { hub, target, machine } = await consultationFixture(t, 2000);
  const leadInputPath = path.resolve(__dirname, '../app/lead-input.js');
  const hadPrevious = Object.hasOwn(require.cache, leadInputPath);
  const previous = require.cache[leadInputPath];
  // The polling projection (read by the consultation caller lookup) needs this list.
  const { PRIVATE_THREAD_FIELDS } = require(leadInputPath);
  require.cache[leadInputPath] = {
    id: leadInputPath,
    filename: leadInputPath,
    loaded: true,
    exports: {
      PRIVATE_THREAD_FIELDS,
      canDispatchConsultation: () => ({ ok: false, reason: 'enrolled receipt owns the pane' }),
      consultationSubmitRoute: () => { throw new Error('should not build route'); },
    },
  };
  t.after(() => {
    if (hadPrevious) require.cache[leadInputPath] = previous;
    else delete require.cache[leadInputPath];
  });
  await assert.rejects(
    require('../app/consultation.js').submit(hub, target, target.sessions[0], { request_id: 'req-1', deadline: Date.now() + 2000 }, { text: 'private' }),
    (err) => err.status === 409 && /enrolled receipt owns the pane/.test(err.message),
  );
  assert.equal(machine.calls.some(c => c.path.includes('/consultation') || c.path.endsWith('/submit')), false);
});

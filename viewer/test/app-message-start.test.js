'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { makeTemp } = require('../../test-support/run-dir');
const { Hub } = require('../app/hub');
const { emptyThread } = require('../app/threads');
const sessions = require('../app/sessions');

async function fixture(t) {
  const hub = new Hub({ stateDir: await makeTemp('message-start-integration-') });
  await hub.init();
  t.after(() => hub.close());
  const thread = emptyThread({ machine: 'hub', project: '/tmp/project' });
  const target = { name: `wc-${thread.id}-worker`, role: 'worker', cli: 'codex', provider: 'gpt',
    live: true, ready: true, status: 'ready', turn_ended: true, first_message: true,
    session_instance: 'instance-1', pane_generation: 1, queue: [] };
  thread.sessions = [target]; thread.queues = { [target.name]: target.queue };
  const calls = []; let release;
  const response = new Promise(resolve => { release = resolve; });
  hub.call = async (_machine, path, method, body) => {
    calls.push({ path, method, body: body && structuredClone(body) });
    if (path.endsWith('/capability')) return { version: 1, supported: true, session_instance: 'instance-1', pane_generation: 1 };
    if (path.endsWith('/submit')) return response;
    if (path.endsWith('/ack')) return { ...body, acknowledged: true };
    throw new Error(`unexpected route ${path}`);
  };
  await sessions.enqueue(hub, thread, target.name, 'private payload', 'app', false, { deliver: false });
  await sessions.deliver(hub, thread, target, { coordinated: true });
  const deadline = Date.now() + 3000;
  while (!calls.some(c => c.path.endsWith('/submit')) && Date.now() < deadline) await new Promise(r => setTimeout(r, 10));
  assert.equal(calls.filter(c => c.path.endsWith('/submit')).length, 1);
  return { hub, thread, target, calls, release };
}

test('authenticated positive event settles a reserved delivery before its late reply, once', async t => {
  const f = await fixture(t);
  const submit = f.calls.find(c => c.path.endsWith('/submit'));
  assert.equal(submit.path, `/v1/sessions/${encodeURIComponent(f.target.name)}/message-start/v1/submit`);
  assert.equal(submit.method, 'POST');
  assert.equal(submit.body.kind, 'initial');
  assert.equal(submit.body.chain_id, submit.body.attempt_id);
  const saved = await f.hub.thread(f.thread.id);
  assert.equal(saved.sessions[0].queue[0].submit_id, submit.body.attempt_id);
  assert.equal(saved.sessions[0].retain_queue, true);
  const verdict = { type: 'message-start-verdict', delivery_id: 'proof-1', session: f.target.name,
    thread_id: f.thread.id, version: 1, session_instance: 'instance-1', chain_id: submit.body.chain_id,
    attempt_id: submit.body.attempt_id, state: 'started' };
  await f.hub.event(verdict, 'hub');
  let settled = await f.hub.thread(f.thread.id);
  assert.equal(settled.sessions[0].queue.length, 0);
  assert.equal(settled.sessions[0].retain_queue, undefined);
  assert.equal(f.calls.filter(c => c.path.endsWith('/ack')).length, 1);
  f.release({ ...submit.body, state: 'watching' });
  await new Promise(r => setTimeout(r, 50));
  await f.hub.event(verdict, 'hub');
  settled = await f.hub.thread(f.thread.id);
  assert.equal(settled.sessions[0].queue.length, 0);
  assert.equal(f.calls.filter(c => c.path.endsWith('/submit')).length, 1);
  assert.equal(f.calls.filter(c => c.path.endsWith('/ack')).length, 1);
});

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
  const typingTransfers = require('../app/typing-transfers.js');
  assert.deepEqual(typingTransfers.attemptsFor(saved, f.target.name, {
    session_instance: 'instance-1', pane_generation: 1,
  }), []);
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

async function scriptedFixture(t, { sender = false } = {}) {
  let now = Date.now();
  const hub = new Hub({
    stateDir: await makeTemp('message-start-scripted-'), now: () => now, queueRetryInterval: 600000,
  });
  await hub.init();
  t.after(() => hub.close());
  const thread = emptyThread({ machine: 'hub', project: '/tmp/project' });
  const target = { name: `wc-${thread.id}-worker`, role: 'worker', cli: 'codex', provider: 'gpt',
    live: true, ready: true, status: 'ready', turn_ended: true, session_instance: 'original', pane_generation: 1, queue: [] };
  const author = { name: `wc-${thread.id}-sub-lead`, role: 'sub-lead', live: true, ready: true,
    status: 'ready', turn_ended: false, session_instance: 'sender', queue: [] };
  if (sender) target.started_by = author.name;
  thread.sessions = sender ? [target, author] : [target];
  thread.queues = { [target.name]: target.queue };
  const calls = [];
  const result = (identity, state, extra) => ({
    version: 1, session_instance: identity.session_instance, chain_id: identity.chain_id,
    attempt_id: identity.attempt_id, state, ...extra,
  });
  const f = {
    hub, calls, target, author, thread, result, advance: ms => { now += ms; },
    submit: body => result(body, 'watching'),
    status: identity => result(identity, 'watching'),
    async tick() {
      await hub.retryQueues();
      await Promise.all([...hub.queueRetryRuns]);
    },
    edit: operation => hub.withThread(thread.id, async () => {
      const saved = await hub.thread(thread.id);
      await operation(saved, saved.sessions[0]);
      await hub.save(saved);
    }),
    read: () => hub.thread(thread.id),
    async enqueue(text = 'original payload') {
      await sessions.enqueue(hub, thread, target.name, text, sender ? 'session' : 'user', false, {
        deliver: false, ...(sender ? { onEnqueued: entry => {
          entry._message_sender = { name: author.name, session_instance: author.session_instance };
        } } : {}),
      });
    },
    proof(body, state, delivery_id = 'stable-proof', extra) {
      return { ...result(body, state, extra), type: 'message-start-verdict', delivery_id,
        session: target.name, thread_id: thread.id };
    },
  };
  hub.call = async (_machine, route, method, body) => {
    calls.push({ route, method, body: body && structuredClone(body) });
    if (route === '/v1/sessions' && f.roster) return f.roster;
    if (route.endsWith('/capability')) return { version: 1, supported: true, session_instance: 'original', pane_generation: 1 };
    if (route.includes('/status?')) return f.status(Object.fromEntries(new URL(route, 'http://machine.test').searchParams));
    if (route.endsWith('/v1/submit')) return f.submit(body);
    if (route.endsWith('/v1/ack')) return { ...body, acknowledged: true };
    if (route.endsWith('/submit')) return { ok: true };
    throw new Error(`unexpected route ${route}`);
  };
  return f;
}

const watchedSubmits = f => f.calls.filter(item => item.route.endsWith('/v1/submit')).map(item => item.body);
const failedCards = thread => thread.cards.filter(item => item.reason === 'message_start_failed');

test('a completed start after a draft mismatch closes the warning and advances the queue once', async t => {
  const f = await scriptedFixture(t);
  const blocked = { reason: 'draft_mismatch', no_keys: false };
  f.submit = body => f.result(body, 'blocked', blocked);
  f.status = identity => f.result(identity, 'blocked', blocked);
  await f.enqueue('held request');
  await f.enqueue('next request');
  await f.tick();
  const [initial] = watchedSubmits(f);
  const held = await f.read();
  assert.deepEqual(held.sessions[0].queue.map(entry => entry.text), ['held request', 'next request']);
  assert.equal(failedCards(held).length, 0);

  f.submit = body => f.result(body, 'watching');
  f.status = identity => f.result(identity, 'watching');
  const verdict = f.proof(initial, 'started', 'late-proof', { turn_state: 'ended', turn_id: 'later-turn' });
  await f.hub.event(verdict, 'hub');
  await f.hub.event(verdict, 'hub');
  await f.tick();

  const settled = await f.read();
  assert.equal(failedCards(settled).length, 0);
  assert.equal(settled.sent.filter(entry => entry.text === 'held request').length, 1);
  assert.deepEqual(watchedSubmits(f).map(body => body.text), ['held request', 'next request']);
});

test('empty queue status applies proof after an old transport receipt and hides private watch fields', async t => {
  const f = await scriptedFixture(t, { sender: true });
  await f.enqueue();
  await f.tick();
  const [initial] = watchedSubmits(f);
  const verdict = f.proof(initial, 'started');
  await f.edit((thread, target) => {
    assert.equal(target.queue.length, 0);
    assert.ok(target.retain_queue);
    assert.equal(sessions.publicSession(target)._message_start, undefined);
    assert.equal(sessions.publicSession(target)._message_start_gate, undefined);
    assert.equal(sessions.publicQueues({ target: [{ text: 'public', submit_id: 'hidden-id',
      _message_start_submit: true, _message_sender: { name: 'hidden' } }] }).target[0].submit_id, undefined);
    thread.delivered_ids = [verdict.delivery_id];
  });
  f.status = identity => f.result(identity, 'started', { verdicts: [verdict] });
  await f.tick();
  await f.hub.event(verdict, 'hub');
  const settled = await f.read();
  assert.equal(settled.sessions[0].retain_queue, undefined);
  assert.deepEqual(settled.delivered_ids, [verdict.delivery_id]);
  assert.equal(settled.sent.length, 1);
  assert.equal(settled.sent[0].text, 'original payload');
  assert.equal(settled.sent[0].submit_id, undefined);
  assert.equal(watchedSubmits(f).length, 1);
  assert.equal(f.calls.filter(item => item.route.endsWith('/v1/ack')).length, 1);
});

test('automatic retry respects independent holds and exact exit moves the failed start into private recovery once', async t => {
  const f = await scriptedFixture(t, { sender: true });
  await f.enqueue();
  await f.tick();
  const [initial] = watchedSubmits(f);
  await f.edit((_thread, target) => { target.permission_open = true; });
  f.status = identity => f.result(identity, 'unstarted');
  await f.hub.event(f.proof(initial, 'unstarted', 'negative-1'), 'hub');
  await f.tick();
  assert.equal(watchedSubmits(f).length, 1);
  await f.edit((_thread, target) => { delete target.permission_open; });
  f.submit = body => f.result(body, 'blocked', { no_keys: true, reason: 'screen_unsafe' });
  await f.tick();
  const [, retry] = watchedSubmits(f);
  assert.equal(retry.kind, 'automatic');
  assert.equal(retry.window_ms, 60000);
  assert.notEqual(retry.attempt_id, initial.attempt_id);
  f.status = identity => f.result(identity, 'blocked', { no_keys: true });
  await f.hub.event(f.proof(retry, 'blocked', 'negative-2', { no_keys: true }), 'hub');
  f.advance(60_000);
  await f.tick();
  let saved = await f.read();
  assert.equal(failedCards(saved).length, 0);
  assert.equal(saved.sessions[0]._stall.reason, 'queue');
  assert.equal(saved.sessions[1].queue.length, 1);
  assert.equal(saved.sessions[1].queue[0].source, 'app');
  const chain = saved.sessions[0]._message_start;
  assert.equal(chain.chain_id, initial.chain_id);
  assert.equal(chain.current, retry.attempt_id);
  assert.equal(chain.settled, false);
  assert.ok(chain.attempts[retry.attempt_id].dispatched_at);

  const exit = { name: f.target.name, thread_id: f.thread.id, managed: true, running: false,
    session_instance: initial.session_instance, pane_generation: f.target.pane_generation };
  f.roster = [{ ...exit, pane_generation: exit.pane_generation + 1 }, { name: f.author.name, running: true }];
  await f.hub.pollDead();
  saved = await f.read();
  assert.equal(saved.sessions[0].live, true);
  assert.equal(saved.sessions[0]._helper_recovery, undefined);
  assert.equal(failedCards(saved).length, 0);

  f.roster[0] = exit;
  await f.hub.pollDead();
  await f.tick();
  await f.hub.pollDead();
  saved = await f.read();
  const retired = saved.sessions[0];
  assert.equal(retired.live, false);
  assert.equal(retired.status, 'ended');
  assert.equal(retired.queue.length, 0);
  assert.deepEqual(retired._helper_recovery.proof, { kind: 'roster', name: exit.name,
    instance: exit.session_instance, attempt: null, pane_generation: exit.pane_generation });
  assert.deepEqual(retired._helper_recovery.items.map(({ id, text, delivery }) => ({ id, text, delivery })),
    [{ id: chain.entry.id, text: 'original payload', delivery: 'uncertain' }]);
  assert.equal(failedCards(saved).length, 0);
  assert.equal(saved.sessions[1].queue.length, 2);
  assert.equal(saved.sessions[1].queue.filter(entry => entry.source === 'helper_recovery_notice'
    && entry.about === f.target.name).length, 1);
  assert.equal(watchedSubmits(f).length, 2);
});

test('lost reply and machine rollback keep the saved ID until a user-dismissed retry is admitted', async t => {
  const f = await scriptedFixture(t);
  f.submit = () => { throw new Error('lost reply'); };
  f.status = () => { throw Object.assign(new Error('not found'), { status: 404 }); };
  await f.enqueue();
  await f.tick();
  const [initial] = watchedSubmits(f);
  f.advance(60001);
  await f.tick();
  const held = await f.read();
  assert.equal(failedCards(held).length, 0);
  assert.equal(held.sessions[0]._stall.reason, 'queue');
  assert.equal(held.sessions[0].queue[0].submit_id, initial.attempt_id);
  assert.ok(held.sessions[0].retain_queue);
  assert.equal(f.calls.filter(item => item.route.endsWith('/submit') && !item.route.endsWith('/v1/submit')).length, 0);
  await f.edit((_thread, target) => { target.permission_open = true; });
  await f.tick();
  assert.equal((await f.read()).sessions[0]._message_start.chain_id, initial.chain_id);
  f.status = identity => f.result(identity, 'absent');
  await f.tick();
  assert.equal(watchedSubmits(f).length, 1);
  await f.edit((_thread, target) => { delete target.permission_open; });
  f.submit = body => f.result(body, 'watching');
  await f.tick();
  assert.equal(watchedSubmits(f).length, 2);
  assert.equal(watchedSubmits(f)[1].attempt_id, initial.attempt_id);
});

test('a reservation from before upgrade keeps the legacy ID and saved payload', async t => {
  const f = await scriptedFixture(t);
  await f.enqueue();
  await f.edit((_thread, target) => {
    target.queue[0].submit_id = 'legacy-pinned-id';
    target.queue[0]._managed_retry = { session: target.name, text: 'immutable legacy payload', ambiguous: true };
  });
  await f.tick();
  assert.equal(watchedSubmits(f).length, 0);
  const submitted = f.calls.filter(item => item.route.endsWith('/submit'));
  assert.equal(submitted.length, 1);
  assert.deepEqual(submitted[0].body, { text: 'immutable legacy payload', submit_id: 'legacy-pinned-id' });
});

test('paste_pending after watching releases provisional busy state and retries Enter', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'watching', { action: 'paste', pasted: true });
  await f.enqueue(); await f.tick();
  const [initial] = watchedSubmits(f);
  let saved = await f.read();
  assert.equal(saved.sessions[0].turn_ended, false);
  await f.hub.event(f.proof(initial, 'blocked', 'pending-after-watch', { reason: 'paste_pending', pasted: true }), 'hub');
  saved = await f.read();
  assert.equal(saved.sessions[0].turn_ended, true);
  assert.equal(saved.sessions[0]._message_start_busy, undefined);
  f.status = identity => f.result(identity, 'blocked', { reason: 'paste_pending', pasted: true });
  f.submit = body => f.result(body, 'started', { action: 'enter_only', pasted: false });
  await f.tick();
  assert.deepEqual(watchedSubmits(f)[1].allow, { enter_only: true, paste: false });
  saved = await f.read();
  assert.equal(saved.sent.filter(entry => entry.text === 'original payload').length, 1);
});

test('an active typing transfer holds retries until it ends', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'blocked', { reason: 'paste_pending', pasted: true });
  f.status = identity => f.result(identity, 'blocked', { reason: 'paste_pending', pasted: true });
  await f.enqueue(); await f.tick();
  const endTyping = require('../app/typing-transfers').begin(f.hub, f.thread.id, f.target.name);
  await f.tick();
  assert.equal(watchedSubmits(f).length, 1);
  f.advance(60_000); await f.tick();
  assert.equal(watchedSubmits(f).length, 1);
  assert.equal((await f.read()).sessions[0]._stall.reason, 'queue');
  endTyping();
  f.submit = body => f.result(body, 'started', { action: 'enter_only', pasted: false });
  await f.tick();
  assert.deepEqual(watchedSubmits(f)[1].allow, { enter_only: true, paste: false });
  assert.equal((await f.read()).sent.filter(entry => entry.text === 'original payload').length, 1);
});

// The pane and tmux boundary are scripted; the service, connector evidence and hub
// delivery state are the same implementations used by the running application.
async function joinedTerminal(t, { ignoreEnter = false } = {}) {
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const { MachineService } = require('../../machine/service');
  const f = await scriptedFixture(t);
  const root = await makeTemp('joined-message-machine-');
  const transcript = path.join(root, 'transcript.jsonl');
  await fs.writeFile(transcript, JSON.stringify({ type: 'prior' }) + '\n');
  let now = Date.now(), pane = '› Ask Codex to do anything\n', draft = '', busy = !ignoreEnter;
  const calls = [], events = [];
  const service = new MachineService({ stateDir: root, pasteSettleMs: 0, messageStartNow: () => now,
    messageStartEnterClearTimeoutMs: 0 });
  const s = { ...f.target, thread_id: f.thread.id, status: 'ready', account: 'default-codex',
    worktree: root, source_transcript: transcript, cli_session_id: 'session', codex_thread_id: 'session' };
  service.sessions[s.name] = s;
  service.liveTmux = () => new Set([s.name]);
  service.pane = () => pane;
  service.persistSessions = async () => {};
  service.spool = async (_kind, event) => { events.push(event); };
  service.tmux = (args, opts) => {
    calls.push({ args, input: opts?.input });
    if (args[0] === 'load-buffer') draft = opts.input;
    if (args[0] === 'paste-buffer') pane = `› ${draft}\n${busy ? '• Working (2s • esc to interrupt)\n' : ''}`;
    if (args[0] === 'send-keys' && args.includes('-l')) { draft += args[args.indexOf('--') + 1]; pane = `› ${draft}\n`; }
    if (args[0] === 'send-keys' && args.includes('Enter')) {
      if (ignoreEnter) return { ok: true, status: 0, stdout: '', stderr: '' };
      pane = '› Ask Codex to do anything\n';
      const rows = [{ type: 'task_started', turn_id: 'one' }, { type: 'user_message', message: draft },
        { type: 'task_complete', turn_id: 'one' }];
      require('node:fs').appendFileSync(transcript, rows.map(payload => JSON.stringify({ type: 'event_msg', payload }) + '\n').join(''));
    }
    return { ok: true, status: 0, stdout: args[0] === 'display-message' ? `${s.name}\t1234\t@1\t%1\t0\n` : '', stderr: '' };
  };
  f.hub.call = async (_machine, route, _method, body) => {
    const match = route.match(/\/message-start\/v1\/(capability|submit|status|ack)/);
    if (!match) throw new Error(`unexpected route ${route}`);
    const input = match[1] === 'status' ? Object.fromEntries(new URL(route, 'http://machine.test').searchParams) : body;
    if (input?.version) input.version = Number(input.version);
    return service.messageStartRoute(s.name, match[1], input);
  };
  return { ...f, service, session: s, calls, events, setReady() { busy = false; pane = `› ${draft}\n`; },
    allowEnter() { ignoreEnter = false; }, pane: () => pane,
    advanceMachine(ms) { now += ms; },
    async drain() { while (events.length) await f.hub.event(events.shift(), 'hub'); },
    now: () => now };
}

test('joined post-paste busy screen retains custody until one Enter starts the message', async t => {
  const f = await joinedTerminal(t);
  await f.enqueue('joined payload'); await f.tick(); await f.drain();
  let saved = await f.read();
  assert.equal(saved.sessions[0].queue.length, 1);
  assert.equal(saved.sessions[0]._message_start.pasted, true);
  assert.equal(saved.sessions[0].retain_queue, true);
  assert.equal(saved.sessions[0].queue[0].submit_id, saved.sessions[0]._message_start.chain_id);
  const record = await f.service.messageStartRecord('original');
  const attempt = Object.values(record.data.chains)[0].attempts[saved.sessions[0]._message_start.chain_id];
  assert.equal(attempt.reason, 'paste_pending'); assert.equal(attempt.pasted, true);
  assert.equal(f.calls.filter(c => c.args[0] === 'paste-buffer').length, 1);
  assert.equal(f.calls.filter(c => c.args[0] === 'send-keys' && c.args.includes('Enter')).length, 0);
  f.setReady(); f.advance(5000); f.advanceMachine(5000);
  await f.tick(); await f.drain();
  saved = await f.read();
  assert.equal(f.calls.filter(c => c.args[0] === 'paste-buffer').length, 1);
  assert.equal(f.calls.filter(c => c.args[0] === 'send-keys' && c.args.includes('Enter')).length, 1);
  assert.equal(saved.sessions[0].queue.length, 0);
  assert.equal(saved.sent.filter(entry => entry.text === 'joined payload').length, 1);
});

test('joined Enter retry schedule survives a hub reload after five minutes', async t => {
  async function run(reload) {
    const f = await joinedTerminal(t, { ignoreEnter: true });
    let hub = f.hub;
    const route = hub.call;
    await f.enqueue('held payload');
    const tick = async () => {
      await hub.retryQueues();
      await Promise.all([...hub.queueRetryRuns]);
      while (f.events.length) await hub.event(f.events.shift(), 'hub');
    };
    await tick();
    const times = [300_000, 660_000, 2_455_000, 4_255_000, 6_055_000, 7_200_000];
    for (let at = 5000; at <= 60_000; at += 5000) times.push(at);
    for (let at = 85_000; at <= 655_000; at += 30_000) times.push(at);
    let previous = 0;
    for (const elapsed of [...new Set(times)].sort((a, b) => a - b)) {
      const step = elapsed - previous; previous = elapsed;
      f.advance(step); f.advanceMachine(step);
      if (reload && elapsed === 300_000) {
        const stateDir = hub.stateDir;
        await hub.close();
        hub = new Hub({ stateDir, now: f.now, queueRetryInterval: 600_000 });
        await hub.init(); hub.call = route;
      }
      await tick();
    }
    const saved = await hub.thread(f.thread.id);
    assert.equal(saved.sessions[0].queue.length, 1);
    assert.equal(f.calls.filter(c => c.args[0] === 'paste-buffer').length, 1);
    const count = f.calls.filter(c => c.args[0] === 'send-keys' && c.args.includes('Enter')).length;
    if (reload) await hub.close();
    return count;
  }
  const uninterrupted = await run(false);
  const reloaded = await run(true);
  assert.equal(uninterrupted, 35);
  assert.equal(reloaded, uninterrupted);
});

test('joined real typing lease holds Enter until released', async t => {
  const f = await joinedTerminal(t, { ignoreEnter: true });
  await f.enqueue('held payload'); await f.tick(); await f.drain();
  const keys = () => f.calls.filter(c => c.args[0] === 'send-keys' && c.args.includes('Enter')).length;
  assert.equal(keys(), 1);
  const identity = { session_instance: 'original', pane_generation: 1, view: 'view', generation: 'generation' };
  const meta = f.service.typing.metadata(f.session, identity.view, identity.generation);
  const acquired = await f.service.typing.execute(f.session.name, { ...identity, op: 'acquire', epoch: meta.epoch, revision: meta.revision });
  f.allowEnter(); f.advance(5000); f.advanceMachine(5000);
  await f.tick(); await f.drain();
  assert.equal(keys(), 1);
  assert.match(f.pane(), /held payload/);
  await f.service.typing.execute(f.session.name, { ...identity, op: 'release', epoch: meta.epoch, revision: acquired.typing.revision });
  f.advance(5000); f.advanceMachine(5000);
  await f.tick(); await f.drain();
  assert.equal(keys(), 2);
  const saved = await f.read();
  assert.equal(saved.sessions[0].queue.length, 0);
  assert.equal(saved.sent.filter(entry => entry.text === 'held payload').length, 1);
});

test('joined typing lease keeps a changed draft untouched and reports draft', async t => {
  const f = await joinedTerminal(t, { ignoreEnter: true });
  await f.enqueue('held payload'); await f.tick(); await f.drain();
  const keys = () => f.calls.filter(c => c.args[0] === 'send-keys' && c.args.includes('Enter')).length;
  const identity = { session_instance: 'original', pane_generation: 1, view: 'view', generation: 'generation' };
  const meta = f.service.typing.metadata(f.session, identity.view, identity.generation);
  const acquired = await f.service.typing.execute(f.session.name, { ...identity, op: 'acquire', epoch: meta.epoch, revision: meta.revision });
  await f.service.typing.execute(f.session.name, { ...identity, op: 'batch', epoch: meta.epoch, revision: acquired.typing.revision,
    seq: 1, entries: [{ text: ' changed by person' }] });
  await f.service.typing.execute(f.session.name, { ...identity, op: 'release', epoch: meta.epoch, revision: acquired.typing.revision });
  const draft = f.pane();
  f.allowEnter();
  for (let elapsed = 5000; elapsed <= 65_000; elapsed += 5000) {
    f.advance(5000); f.advanceMachine(5000); await f.tick(); await f.drain();
  }
  assert.equal(keys(), 1);
  assert.equal(f.pane(), draft);
  const saved = await f.read();
  assert.equal(saved.sessions[0]._stall?.reason, 'draft');
  assert.equal(saved.sessions[0].queue.length, 1);
});

// Uses the machine's tmux wrapper and activity sampler with a fake executable.
async function joinedStall(t, { oldMachine = false } = {}) {
  const fs = require('node:fs');
  const path = require('node:path');
  const { ActivityTracker } = require('../../machine/lib/activity');
  const oldNow = Date.now, oldPath = process.env.PATH, oldPane = process.env.WC_TEST_PANE,
    oldBuffer = process.env.WC_TEST_BUFFER, oldKeys = process.env.WC_TEST_KEYS, oldLive = process.env.WC_TEST_LIVE;
  let now = oldNow(); Date.now = () => now;
  t.after(() => {
    Date.now = oldNow; process.env.PATH = oldPath;
    for (const [key, value] of [['WC_TEST_PANE', oldPane], ['WC_TEST_BUFFER', oldBuffer], ['WC_TEST_KEYS', oldKeys], ['WC_TEST_LIVE', oldLive]]) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
  const f = await joinedTerminal(t, { ignoreEnter: true });
  const dir = await makeTemp('joined-stall-pane-');
  const paneFile = path.join(dir, 'pane'), bufferFile = path.join(dir, 'buffer'), keysFile = path.join(dir, 'keys'), liveFile = path.join(dir, 'live');
  const checkout = path.join(dir, 'checkout');
  fs.mkdirSync(checkout);
  require('node:child_process').execFileSync('git', ['init', '-q', '-b', 'worker-branch', checkout]);
  fs.writeFileSync(path.join(checkout, 'kept.txt'), 'checkout contents');
  fs.writeFileSync(paneFile, '› Ask Codex to do anything\n'); fs.writeFileSync(keysFile, ''); fs.writeFileSync(liveFile, 'live');
  fs.writeFileSync(path.join(dir, 'tmux'), `#!/bin/sh
case "$1" in
  display-message)
    case "$*" in
      *session_name*) printf '%s\\t1234\\t@1\\t%%1\\t0\\n' "${f.session.name}" ;;
      *) printf '0\\n' ;;
    esac ;;
  kill-session) rm -f "$WC_TEST_LIVE" ;;
  load-buffer) cat > "$WC_TEST_BUFFER" ;;
  paste-buffer) printf '› %s\\n' "$(cat "$WC_TEST_BUFFER")" > "$WC_TEST_PANE" ;;
  send-keys) printf x >> "$WC_TEST_KEYS"; printf '› %s\\nredraw %s\\n' "$(cat "$WC_TEST_BUFFER")" "$(cat "$WC_TEST_KEYS")" > "$WC_TEST_PANE" ;;
esac
`, { mode: 0o755 });
  process.env.PATH = `${dir}${path.delimiter}${oldPath}`;
  process.env.WC_TEST_PANE = paneFile; process.env.WC_TEST_BUFFER = bufferFile; process.env.WC_TEST_KEYS = keysFile; process.env.WC_TEST_LIVE = liveFile;
  delete f.service.tmux;
  let paneFails = false, deletes = 0;
  f.service.pane = () => { if (paneFails) throw new Error('scripted read failure'); return fs.readFileSync(paneFile, 'utf8'); };
  f.service.liveTmux = () => new Set(fs.existsSync(liveFile) ? [f.session.name] : []);
  f.service.activity = new ActivityTracker({ sampleMs: 0, settleMs: 0, schedule: fn => fn() });
  const lead = { name: `wc-${f.thread.id}-lead`, role: 'lead', live: true, ready: false, status: 'ready', turn_ended: false, queue: [] };
  const starter = { name: `wc-${f.thread.id}-sub`, role: 'sub-lead', live: true, ready: false, status: 'ready', turn_ended: false, queue: [] };
  const sender = { name: `wc-${f.thread.id}-sender`, role: 'worker', live: true, ready: false, status: 'ready', turn_ended: false, queue: [] };
  f.target.started_by = starter.name; f.target.worktree = checkout; f.target.branch = 'worker-branch';
  f.session.worktree = checkout;
  f.thread.sessions = [lead, starter, sender, f.target]; f.thread.active_lead = lead.name;
  f.thread.queues = Object.fromEntries(f.thread.sessions.map(s => [s.name, s.queue]));
  const originalCall = f.hub.call;
  f.hub.call = async (machine, route, method, body) => {
    if (route === '/v1/sessions') {
      const rows = f.service.sessionList();
      if (oldMachine) for (const row of rows) { delete row.activity_at; delete row.progress_at; }
      return [...rows, ...[lead, starter, sender].map(s => ({ name: s.name, running: true }))];
    }
    if (route.endsWith('/pane')) return { pane: f.service.pane(), typing: f.service.typing.paneMetadata(f.session) };
    if (method === 'DELETE' && route === `/v1/sessions/${f.session.name}`) { deletes++; return (await f.service.stop(f.session.name)) || { ok: true }; }
    return originalCall(machine, route, method, body);
  };
  await f.service.sampleActivity(f.session);
  const initialActivity = f.service.sessionList().find(row => row.name === f.session.name).activity_at;
  await sessions.enqueue(f.hub, f.thread, f.target.name, 'private payload', 'session', false, { deliver: false,
    onEnqueued: entry => { entry._message_sender = { name: sender.name, session_instance: 'sender-instance' }; } });
  const advanceClock = ms => { now += ms; f.advance(ms); f.advanceMachine(ms); };
  const tick = async (ms = 0) => {
    advanceClock(ms);
    await f.service.sampleActivity(f.session);
    await f.hub.pollDead();
    await f.hub.retryQueues(); await Promise.all([...f.hub.queueRetryRuns]);
    await f.drain();
    await require('../app/quiet').checkQuiet(f.hub);
  };
  return { ...f, tick, advanceClock, initialActivity, lead, starter, sender, deletes: () => deletes,
    keys: () => fs.readFileSync(keysFile, 'utf8').length,
    row: () => f.service.sessionList().find(row => row.name === f.session.name),
    assertCheckout() {
      assert.equal(fs.readFileSync(path.join(checkout, 'kept.txt'), 'utf8'), 'checkout contents');
      assert.equal(require('node:child_process').execFileSync('git', ['-C', checkout, 'symbolic-ref', '--short', 'HEAD'], { encoding: 'utf8' }).trim(), 'worker-branch');
    },
    redraw: () => fs.appendFileSync(paneFile, 'agent output\n'),
    failPane: value => { paneFails = value; } };
}

test('joined ignored Enter remains inactive and the helper is stopped with private recovery', async t => {
  const f = await joinedStall(t);
  await f.tick();
  assert.equal(f.keys(), 1);
  for (let elapsed = 5000; elapsed <= 60_000; elapsed += 5000) {
    await f.tick(5000);
    assert.equal(f.row().activity_at, f.initialActivity);
    const thread = await f.read();
    assert.equal(thread.cards.length, 0);
    if (elapsed < 60_000) assert.equal(thread.sessions.find(s => s.name === f.target.name)._stall, undefined);
  }
  assert.equal(f.keys(), 12);
  let saved = await f.read();
  const session = name => saved.sessions.find(s => s.name === name);
  assert.equal(session(f.target.name)._stall?.reason, 'queue');
  assert.equal(session(f.starter.name).queue.length, 1);
  assert.equal(session(f.lead.name).queue.length, 1);
  assert.equal(session(f.sender.name).queue.length, 0);
  assert.equal(saved.cards.length, 0);
  for (let elapsed = 5000; elapsed <= 295_000; elapsed += 5000) {
    await f.tick(5000); assert.equal(f.row().activity_at, f.initialActivity);
    assert.equal(f.keys(), 12 + Math.floor((elapsed + 5000) / 30_000));
    assert.equal((await f.read()).cards.length, 0);
  }
  await f.tick(4000); assert.equal(f.deletes(), 0);
  await f.tick(1001); assert.equal(f.deletes(), 1);
  saved = await f.read();
  assert.equal(session(f.target.name).live, false);
  assert.equal(session(f.target.name).worktree, f.target.worktree); f.assertCheckout();
  assert.equal(session(f.target.name).branch, 'worker-branch');
  assert.equal(saved.cards.length, 0);
  assert.equal(session(f.lead.name).queue.length, 1);
  assert.equal(session(f.starter.name).queue.length, 2);
  const recovery = await f.hub.sessionRequest({ action: 'recovery-read', calling_session: f.starter.name, name: f.target.name }, async () => 'hub');
  assert.equal(recovery.items.length, 1);
  assert.equal(recovery.items[0].text, 'private payload');
  assert.ok(['uncertain', 'undelivered'].includes(recovery.items[0].delivery));
  assert.equal(session(f.sender.name).queue.length, 0);
  await f.tick(5000); assert.equal(f.deletes(), 1);
});

for (const observation of ['agent redraw', 'failed pane read']) {
  test(`joined ${observation} restarts the helper stop window`, async t => {
    const f = await joinedStall(t);
    await f.tick();
    for (let elapsed = 5000; elapsed <= 180_000; elapsed += 5000) await f.tick(5000);
    const before = f.row().activity_at;
    assert.equal(before, f.initialActivity);
    assert.equal((await f.read()).sessions.find(s => s.name === f.target.name)._stall?.reason, 'queue');
    if (observation === 'agent redraw') {
      f.redraw(); await f.tick();
    } else {
      f.failPane(true); await f.tick();
      assert.equal(f.row().activity_at, undefined);
      f.failPane(false); await f.tick();
    }
    const moved = f.row().activity_at;
    assert.equal(moved, f.initialActivity + 180_000);
    assert.equal(f.deletes(), 0);
    for (let elapsed = 5000; elapsed <= 295_000; elapsed += 5000) await f.tick(5000);
    await f.tick(4000); assert.equal(f.deletes(), 0);
    await f.tick(1001); assert.equal(f.deletes(), 1);
    await f.tick(5000); assert.equal(f.deletes(), 1);
    const stopped = await f.read();
    const worker = stopped.sessions.find(s => s.name === f.target.name);
    assert.equal(worker.live, false); assert.equal(worker.worktree, f.target.worktree);
    assert.equal(worker.branch, 'worker-branch'); f.assertCheckout();
    assert.equal(stopped.cards.length, 0);
    const recovery = await f.hub.sessionRequest({ action: 'recovery-read', calling_session: f.starter.name, name: f.target.name }, async () => 'hub');
    assert.equal(recovery.items.length, 1); assert.equal(recovery.items[0].text, 'private payload');
    assert.ok(['uncertain', 'undelivered'].includes(recovery.items[0].delivery));
  });
}

test('joined old machine without activity keeps the helper and reminds both supervisors', async t => {
  const f = await joinedStall(t, { oldMachine: true });
  await f.tick();
  const row = (await f.hub.call('hub', '/v1/sessions', 'GET')).find(item => item.name === f.target.name);
  assert.equal(Object.hasOwn(row, 'activity_at'), false);
  for (let elapsed = 5000; elapsed <= 60_000; elapsed += 5000) await f.tick(5000);
  await f.tick(299_000); assert.equal(f.deletes(), 0);
  await f.tick(1000); assert.equal(f.deletes(), 0);
  let elapsed = 300_000;
  for (let reminder = 1; reminder <= 4; reminder++) {
    const at = reminder * 1_800_000;
    await f.tick(at - elapsed - 1000); assert.equal(f.deletes(), 0);
    await f.tick(1000); elapsed = at;
    const saved = await f.read();
    for (const name of [f.starter.name, f.lead.name]) {
      const notices = saved.sessions.find(s => s.name === name).queue.filter(entry => entry.text.includes(`${f.target.name} is `) && entry.text.includes('stuck:'));
      assert.equal(notices.length, 1 + reminder);
    }
    assert.equal(saved.sessions.find(s => s.name === f.sender.name).queue.length, 0);
    assert.equal(saved.cards.length, 0); assert.equal(f.deletes(), 0);
  }
  assert.equal((await f.read()).sessions.find(s => s.name === f.target.name).live, true);
});

for (const laterEvent of [false, true]) {
  test(`joined native accepted input waits for a start${laterEvent ? ' and a provider event moves the stop window' : ''}`, async t => {
    const fs = require('node:fs');
    const path = require('node:path');
    const { fork } = require('node:child_process');
    const runner = require('../../machine/lib/native/runner');
    const native = require('../../machine/lib/native/lead');
    const f = await joinedStall(t);
    const dir = f.target.worktree;
    const nativeRoot = path.join(dir, 'native'), clock = path.join(dir, 'clock'), frames = path.join(dir, 'frames');
    fs.mkdirSync(nativeRoot); fs.writeFileSync(clock, String(f.now())); fs.writeFileSync(frames, '');
    const preload = path.join(dir, 'clock.js');
    fs.writeFileSync(preload, `Date.now = () => Number(require('node:fs').readFileSync(${JSON.stringify(clock)}, 'utf8'));`);
    fs.writeFileSync(path.join(dir, 'codex'), `#!${process.execPath}
const fs = require('node:fs');
const send = value => console.log(JSON.stringify(value));
let offset = 0;
fs.watchFile('frames', { interval: 10 }, () => {
  const data = fs.readFileSync('frames', 'utf8'), end = data.lastIndexOf('\\n') + 1;
  if (end > offset) { process.stdout.write(data.slice(offset, end)); offset = end; }
});
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const packet = JSON.parse(line);
  if (packet.method === 'initialize') send({ id: packet.id, result: { protocolVersion: 1 } });
  if (packet.method === 'thread/resume') send({ id: packet.id, result: { thread: { id: 'fixture' }, model: 'test-model' } });
  if (packet.method === 'turn/start') {
    fs.writeFileSync('accepted', packet.id.toString());
    send({ id: packet.id, result: { turn: { id: 'turn' } } });
  }
});
`, { mode: 0o755 });
    const config = { version: 1, name: f.target.name, instance: 'original', generation: 1, thread: f.thread.id,
      account: 'fixture', cli: 'codex', role: 'worker', cwd: dir, env: { PATH: dir }, model: 'test-model',
      versionString: '0.178.0', sandbox: 'read-only', conversation: 'fixture' };
    const handle = runner.launch(nativeRoot, config, (file, args, options) => fork(file, args, { ...options, execArgv: ['--require', preload] }));
    f.service.nativeOwners.owners.set(config.name, handle);
    Object.assign(f.session, { transport: 'native', account: 'fixture', native_runtime: { version: 1 }, worktree: dir });
    await f.hub.withThread(f.thread.id, async () => {
      const thread = await f.hub.thread(f.thread.id);
      Object.assign(thread.sessions.find(s => s.name === f.target.name), { transport: 'native', account: 'fixture', native_runtime: { version: 1 } });
      await f.hub.save(thread);
    });
    const advance = ms => { f.advanceClock(ms); fs.writeFileSync(clock, String(f.now())); };
    const waitFor = async predicate => {
      const deadline = f.now() + 2000;
      while (f.now() < deadline) {
        if (await predicate()) return;
        advance(5); await new Promise(resolve => setTimeout(resolve, 5));
      }
      assert.fail('native runner did not reach the expected state before the injected deadline');
    };
    let deletes = 0;
    f.hub.call = async (_machine, route, method, body) => {
      if (route === '/v1/sessions') {
        if (!handle.stopped) await f.service.nativeOwners.inspect(handle.launch);
        return [...f.service.sessionList(), ...[f.lead, f.starter, f.sender].map(s => ({ name: s.name, running: true }))];
      }
      if (method === 'DELETE') { deletes++; return (await f.service.stop(f.session.name)) || { ok: true }; }
      const prefix = `/v1/lead-input/${f.session.name}`;
      if (route === prefix) return native.status(f.service.nativeOwners, handle);
      if (route === prefix + '/submit') return native.submit(f.service.nativeOwners, handle, body, 0);
      if (route.startsWith(prefix + '/receipts/')) return native.receipt(f.service.nativeOwners, handle, decodeURIComponent(route.slice((prefix + '/receipts/').length)));
      throw new Error(`unexpected native route ${route}`);
    };
    try {
      await waitFor(async () => (await f.service.nativeOwners.inspect(handle.launch)).work === 'idle');
      const frame = () => fs.appendFileSync(frames, JSON.stringify({ method: 'thread/tokenUsage/updated', params: { threadId: 'fixture', turnId: 'turn' } }) + '\n');
      frame();
      await waitFor(async () => { await f.service.nativeOwners.inspect(handle.launch); return Number.isSafeInteger(f.service.sessionList()[0].activity_at); });
      await f.tick();
      await waitFor(() => fs.existsSync(path.join(dir, 'accepted')));
      const queued = (await f.read()).sessions.find(s => s.name === f.target.name).queue[0];
      assert.ok(queued._lead_input?.id);
      await waitFor(async () => (await f.service.nativeOwners.command(handle.launch, { op: 'receipt', id: queued._lead_input.id }))?.outcome === 'accepted');
      for (let elapsed = 5000; elapsed <= 180_000; elapsed += 5000) { fs.writeFileSync(clock, String(f.now() + 5000)); await f.tick(5000); }
      const saved = await f.read();
      assert.equal(saved.sessions.find(s => s.name === f.target.name)._stall?.reason, 'queue');
      assert.equal(deletes, 0);
      if (laterEvent) {
        for (let elapsed = 5000; elapsed <= 120_000; elapsed += 5000) { fs.writeFileSync(clock, String(f.now() + 5000)); await f.tick(5000); }
        const before = f.service.sessionList()[0].activity_at;
        frame();
        await waitFor(async () => { await f.service.nativeOwners.inspect(handle.launch); return f.service.sessionList()[0].activity_at > before; });
      }
      for (let elapsed = 5000; elapsed <= 295_000; elapsed += 5000) {
        fs.writeFileSync(clock, String(f.now() + 5000)); await f.tick(5000);
        if (laterEvent && elapsed === 180_000) assert.equal(deletes, 0);
      }
      fs.writeFileSync(clock, String(f.now() + 4000)); await f.tick(4000); assert.equal(deletes, 0);
      fs.writeFileSync(clock, String(f.now() + 1001)); await f.tick(1001); assert.equal(deletes, 1);
      // Native stop may be pending while the existing runner drains its journal.
      await waitFor(async () => {
        await native.pump(f.service, handle);
        await f.hub.pollDead(); await f.drain();
        return !(await f.read()).sessions.find(s => s.name === f.target.name).live;
      });
      assert.equal(deletes, 1);
      const stopped = await f.read();
      const target = stopped.sessions.find(s => s.name === f.target.name);
      assert.equal(target.live, false); assert.equal(target.worktree, f.target.worktree); f.assertCheckout();
      assert.equal(target.branch, 'worker-branch'); assert.equal(stopped.cards.length, 0);
      const recovery = await f.hub.sessionRequest({ action: 'recovery-read', calling_session: f.starter.name, name: f.target.name }, async () => 'hub');
      const entries = recovery.items.filter(item => item.text === 'private payload');
      assert.equal(entries.length, 1);
      assert.ok(['uncertain', 'undelivered'].includes(entries[0].delivery));
    } finally {
      await runner.call(handle, { op: 'stop' }, 500).catch(() => {});
    }
  });
}

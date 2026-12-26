'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { randomUUID } = require('node:crypto');
const test = require('node:test');
const { MachineService } = require('../../machine/service.js');
const { Hub } = require('../app/hub.js');
const { makeTemp } = require('../../test-support/run-dir.js');
const { freePort, startServer } = require('./helpers/server.js');
const { api, waitForHubEffect } = require('./helpers/app.js');
const adapter = require('../../connectors').machine('claude');

test('manual clear allows later identical chat while the old enrolled receipt is still verifying', { timeout: 30000 }, async (t) => {
  const root = await makeTemp('typing-receipt-integration-');
  const machineState = path.join(root, 'machine');
  const hubState = path.join(root, 'hub');
  const secretFile = path.join(root, 'secret');
  const secret = 'fixture-machine-secret';
  const port = await freePort();
  await fs.mkdir(machineState);
  await fs.mkdir(hubState);
  await fs.writeFile(secretFile, secret, { mode: 0o600 });
  await fs.writeFile(path.join(machineState, 'machine.json'), JSON.stringify({
    secret_file: secretFile, host: '127.0.0.1', port,
  }));
  await fs.writeFile(path.join(hubState, 'machines.json'), JSON.stringify({
    hub: { name: 'hub', address: '127.0.0.1', port, secret },
  }));

  const service = new MachineService({
    win: { procRoot: root, etcRoot: root, runRoot: root },
    stateDir: machineState,
    host: '127.0.0.1',
    port,
    pasteSettleMs: 0,
    submitVerifyTimeoutMs: 12_000,
    submitVerifyPollMs: 10,
  });

  service.screens.ctl = async () => ({ ok: true });

  const id = 'ae1612deface';
  const name = `wc-${id}-lead`;
  const account = 'default-claude';
  const instance = randomUUID();
  const timestamp = () => new Date().toISOString();
  const sameText = 'Repeat the exact wording';
  let draft = '';
  let buffer = '';
  let oldAttempt;
  let verifiedOld = false;
  let releaseEvidence;
  const gate = new Promise(resolve => { releaseEvidence = resolve; });
  const trace = [];
  const started = performance.now();
  function mark(event, details) {
    trace.push({ event, elapsed_ms: Math.round(performance.now() - started), ...details });
  }

  const userText = pasted => pasted.split('\n\n[wc:follow-through]', 1)[0];
  const readyPane = () => draft ? `auto mode on\n❯ ${draft}\n` : 'auto mode on\n❯ Try anything\n';
  service.pane = readyPane;
  service.liveTmux = () => new Set([name]);
  let pasteCount = 0;
  service.tmux = (args, opts) => {
    if (args[0] === 'load-buffer') buffer = String(opts?.input || '');
    if (args[0] === 'paste-buffer') {
      draft = buffer;
      pasteCount++;
      assert.ok([name, `=${name}:@17.%1`].includes(args[args.indexOf('-t') + 1]));
      mark('paste', { text: userText(draft), target: args[args.indexOf('-t') + 1] });
    } else if (args[0] === 'send-keys') {
      assert.ok([name, `=${name}:@17.%1`].includes(args[args.indexOf('-t') + 1]));
      if (args.includes('C-u')) {
        mark('manual clear', { text: userText(draft), target: args[args.indexOf('-t') + 1] });
        draft = '';
      }
      if (args.includes('Enter')) {
        mark('enter', { text: userText(draft), target: args[args.indexOf('-t') + 1] });
        if (pasteCount > 1) draft = '';
      }
    }
    return { ok: true, status: 0, stdout: args[0] === 'display-message' ? `${name}\t2468\t@17\t%1\t0\n` : '', stderr: '' };
  };
  const saved = {};
  const replacements = {
    leadInputComposer: () => ({ focused: true, empty: !draft, ...(draft ? { draft, pasteIndicator: true } : {}) }),
    leadInputBoundary: () => ({ file: 'fixture.jsonl', offset: 100 + pasteCount }),
    leadInputTurn: () => ({ turn_id: null, turn_state: 'ended' }),
    leadInputEvidence: async (_session, rec) => {
      if (!oldAttempt) {
        oldAttempt = rec.id;
        mark('old receipt verification held', { attempt: rec.id });
      }
      if (rec.id === oldAttempt) {
        await gate;
        verifiedOld = true;
        mark('old receipt verification returned', { attempt: rec.id });
        // Emulate content-only evidence from the later identical message.
        return { disposition: 'accepted', turn_id: 'later-turn', turn_state: 'active', transcript_record: { uuid: 'later-record' } };
      }
      mark('successor receipt accepted', { attempt: rec.id });
      return { disposition: 'accepted', turn_id: 'later-turn', turn_state: 'active', transcript_record: { uuid: 'later-record' } };
    },
  };
  for (const [key, value] of Object.entries(replacements)) {
    saved[key] = adapter[key];
    adapter[key] = value;
  }

  let server;
  try {
    await service.listen();
    service.sessions[name] = {
      name, role: 'lead', cli: 'claude', account, account_dir: null, thread_id: id,
      status: 'ready', pane_generation: 1, session_instance: instance,
      worktree: root, created_at: timestamp(),
    };
    const enrolled = await fetch(`http://127.0.0.1:${port}/v1/lead-input/${name}/enroll`, {
      method: 'POST',
      headers: { 'x-wheelchair-machine-secret': secret, 'content-type': 'application/json' },
      body: JSON.stringify({ enrollment_id: 'typing-check-enrollment' }),
    });
    assert.equal(enrolled.status, 200, await enrolled.text());
    const queue = [];
    const hub = new Hub({ stateDir: hubState });
    await hub.save({
      id, title: 'Typing transfer integration fixture', machine: 'hub', active_lead: name,
      project: root, worktree: root, branch: 'main', cli: 'claude', provider: 'claude',
      created_at: timestamp(), updated_at: timestamp(), cards: [], pinned: {}, sent: [],
      queues: { [name]: queue },
      sessions: [{
        name, role: 'lead', cli: 'claude', provider: 'claude', account, live: true,
        ready: true, status: 'ready', turn_ended: true, turn_ended_at: timestamp(),
        pane_generation: 1, session_instance: instance, queue, created_at: timestamp(),
        _lead_input_enrollment: {
          id: 'typing-check-enrollment', session: name, state: 'committed', protocol: 1,
          session_instance: instance, pane_generation: 1, account,
        },
      }],
    });
    server = await startServer({ stateDir: hubState, env: { WHEELCHAIR_QUEUE_RETRY_MS: '100' } });
    const context = { server };
    const config = { timeoutMs: 4000 };
    const pane = await api(context, `/sessions/${name}/pane`, config);
    assert.equal(pane.status, 200, JSON.stringify(pane.body));
    const message = text => api(context, `/threads/${id}/messages`, {
      method: 'POST', body: { text }, timeoutMs: 12_000,
    });
    const firstReply = message(sameText).catch(error => ({ error }));
    const read = () => fs.readFile(path.join(hubState, 'threads', id + '.json'), 'utf8').then(JSON.parse);
    await waitForHubEffect(() => oldAttempt, 'old provider verification');
    const original = (await read()).sessions[0].queue[0].id;
    assert.ok(pane.body.typing);
    const next = await message(sameText);
    assert.equal(next.status, 202, JSON.stringify(next.body));
    const identical = next.body.id;
    assert.notEqual(original, identical);
    const third = await message('Wait behind the second entry');
    assert.equal(third.status, 202, JSON.stringify(third.body));
    const subsequent = third.body.id;
    const view = randomUUID();
    const generation = randomUUID();
    async function typing(body) {
      const result = await api(context, `/sessions/${name}/typing`, { method: 'POST', body, timeoutMs: 4000 });
      assert.equal(result.status, 200, JSON.stringify(result.body));
      return result.body.typing;
    }
    const scope = {
      session_instance: instance, pane_generation: 1, epoch: pane.body.typing.epoch,
      revision: pane.body.typing.revision, view, generation,
    };
    const acquired = await typing({ ...scope, op: 'acquire' });
    const owned = { ...scope, revision: acquired.revision };
    await typing({ ...owned, op: 'batch', seq: 1, entries: [{ key: 'C-u' }] });
    assert.equal(draft, '');
    assert.equal(pasteCount, 1);
    await typing({ ...owned, op: 'release' });

    const laterAttempt = await waitForHubEffect(
      () => trace.find(item => item.event === 'successor receipt accepted')?.attempt,
      'identical successor submission while old verification remains held',
      4000,
    );
    assert.notEqual(laterAttempt, oldAttempt);
    assert.equal(verifiedOld, false);
    releaseEvidence();
    await waitForHubEffect(() => verifiedOld, 'old verification to return');

    assert.equal((await firstReply).status, 202);
    const machineReceipt = await fetch(`http://127.0.0.1:${port}/v1/lead-input/${name}/receipts/${oldAttempt}`, {
      headers: { 'x-wheelchair-machine-secret': secret },
    }).then(response => response.json());
    assert.equal(machineReceipt.terminal_transferred, true, JSON.stringify(machineReceipt));
    assert.notEqual(machineReceipt.disposition, 'accepted');
    const stored = await waitForHubEffect(async () => {
      const current = await read();
      const waiting = current.sessions[0].queue.map(entry => entry.id);
      return !waiting.includes(identical) && waiting.includes(subsequent) && current._typing_transferred?.length ? current : null;
    }, 'successor committed and old entry retained');
    const retained = stored._typing_transferred.find(item => item.entry.id === original);
    assert.equal(retained.entry.text, sameText);
    assert.equal(retained.entry.submit_id, oldAttempt);
    assert.ok(!stored.sessions[0].queue.some(entry => entry.id === original));
    const chat = await api(context, `/threads/${id}/chat`);
    assert.equal(chat.status, 200, JSON.stringify(chat.body));
    const held = chat.body.thread.queues[name].find(entry => entry.id === original);
    assert.deepEqual({ text: held.text, terminal_transferred: held.terminal_transferred }, { text: sameText, terminal_transferred: true });
    assert.equal(pasteCount, 2);
    assert.deepEqual(trace.filter(item => item.event === 'paste').map(item => item.text), [sameText, sameText]);
    assert.equal(trace.filter(item => item.event === 'enter').length, 2);
    t.diagnostic(JSON.stringify({
      trace,
      verifiedOld,
      heldEntry: { id: original, text: held.text, terminal_transferred: held.terminal_transferred },
      successorEntry: identical,
      stillQueued: subsequent,
    }));

  } finally {
    releaseEvidence();
    if (server) await server.stop();
    if (service.server?.listening) await new Promise(resolve => service.server.close(resolve));
    for (const [key, value] of Object.entries(saved)) adapter[key] = value;
  }
});

test('a person can answer a startup screen before the agent is ready', { timeout: 30000 }, async () => {
  const root = await makeTemp('typing-startup-integration-');
  const machineState = path.join(root, 'machine'), hubState = path.join(root, 'hub'), secretFile = path.join(root, 'secret');
  const secret = 'fixture-machine-secret', port = await freePort();
  await fs.mkdir(machineState); await fs.mkdir(hubState);
  await fs.writeFile(secretFile, secret, { mode: 0o600 });
  await fs.writeFile(path.join(machineState, 'machine.json'), JSON.stringify({ secret_file: secretFile, host: '127.0.0.1', port }));
  await fs.writeFile(path.join(hubState, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port, secret } }));
  const service = new MachineService({ win: { procRoot: root, etcRoot: root, runRoot: root }, stateDir: machineState, host: '127.0.0.1', port });
  service.screens.ctl = async () => ({ ok: true });
  const id = 'be1612deface', name = `wc-${id}-lead`, instance = randomUUID(), at = new Date().toISOString();
  const keys = [];
  service.pane = () => 'Trust this repository and your home folder?\n ❯ No, exit\n   Yes, I trust this repository and my home folder\n';
  service.liveTmux = () => new Set([name]);
  service.tmux = args => {
    if (args[0] === 'send-keys') keys.push(args.at(-1));
    return { ok: true, status: 0, stdout: args[0] === 'display-message' ? `${name}\t2468\t@17\t%1\t0\n` : '', stderr: '' };
  };
  const common = { name, role: 'lead', cli: 'claude', account: 'default-claude', status: 'starting', pane_generation: 1, session_instance: instance, created_at: at };
  let server;
  try {
    await service.listen();
    service.sessions[name] = { ...common, account_dir: null, thread_id: id, worktree: root };
    await new Hub({ stateDir: hubState }).save({
      id, title: 'Startup typing fixture', machine: 'hub', active_lead: name, project: root, worktree: root, branch: 'main',
      cli: 'claude', provider: 'claude', created_at: at, updated_at: at, cards: [], pinned: {}, sent: [], queues: { [name]: [] },
      sessions: [{ ...common, provider: 'claude', live: true, ready: false, queue: [] }],
    });
    server = await startServer({ stateDir: hubState });
    const pane = await api({ server }, `/sessions/${name}/pane`);
    assert.equal(pane.status, 200, JSON.stringify(pane.body));
    const post = async body => {
      const result = await api({ server }, `/sessions/${name}/typing`, { method: 'POST', body });
      assert.equal(result.status, 200, JSON.stringify(result.body));
      return result.body.typing;
    };
    const { epoch, revision } = pane.body.typing;
    const scope = { session_instance: instance, pane_generation: 1, epoch, revision, view: randomUUID(), generation: randomUUID() };
    const owned = { ...scope, revision: (await post({ ...scope, op: 'acquire' })).revision };
    await post({ ...owned, op: 'batch', seq: 1, entries: [{ key: 'Down' }, { key: 'Enter' }] });
    assert.deepEqual(keys, ['Down', 'Enter']);
    assert.equal((await post({ ...owned, op: 'release' })).state, 'idle');
  } finally {
    if (server) await server.stop();
    if (service.server?.listening) await new Promise(resolve => service.server.close(resolve));
  }
});

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { makeTemp } = require('../../test-support/run-dir');
const { Hub } = require('../app/hub.js');
const { emptyThread } = require('../app/threads.js');
const routes = require('../app/routes.js');
const { startMachine } = require('./helpers/app-machine.js');

const LEAD_INPUT_PATH = path.resolve(__dirname, '../app/lead-input.js');

async function withMockLeadInput(mock, fn) {
  const hadPrevious = Object.hasOwn(require.cache, LEAD_INPUT_PATH);
  const previous = require.cache[LEAD_INPUT_PATH];
  require.cache[LEAD_INPUT_PATH] = { id: LEAD_INPUT_PATH, filename: LEAD_INPUT_PATH, loaded: true, exports: mock };
  try {
    return await fn();
  } finally {
    if (hadPrevious) require.cache[LEAD_INPUT_PATH] = previous;
    else delete require.cache[LEAD_INPUT_PATH];
  }
}

async function setupHub(t) {
  const stateDir = await makeTemp('durable-adm-');
  const machine = await startMachine();
  await fs.writeFile(path.join(stateDir, 'machines.json'), JSON.stringify({
    hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret },
  }));
  const hub = new Hub({ stateDir });
  const prepare = hub.prepareCall.bind(hub);
  hub.prepareCall = async (...args) => args[1] === '/v1/archive' && Object.hasOwn(hub, 'call') ? () => hub.call(...args) : prepare(...args);
  await hub.init();
  t.after(async () => {
    await hub.close();
    await machine.stop();
  });
  return { hub, machine, stateDir };
}

async function makeThread(hub, machine, overrides = {}) {
  const base = emptyThread({ machine: 'hub', project: '/tmp/project', ...overrides });
  const leadName = `wc-${base.id}-lead`;
  base.sessions = [{
    name: leadName,
    role: 'lead',
    cli: 'codex',
    provider: 'gpt',
    live: true,
    status: 'ready',
    ready: true,
    turn_ended: true,
    queue: [],
    created_at: new Date().toISOString(),
  }];
  base.queues = { [leadName]: base.sessions[0].queue };
  Object.assign(base, overrides);
  await hub.save(base);
  machine.sessions.set(leadName, { name: leadName, thread_id: base.id });
  return base;
}

async function callRoute(hub, method, urlPath, body) {
  let status = 200;
  let payload = null;
  const response = {
    setHeader() {},
    writeHead(code) { status = code; },
    end(text) { payload = text ? JSON.parse(text) : null; },
  };
  const request = {
    method,
    headers: { 'content-type': 'application/json' },
    async *[Symbol.asyncIterator]() {
      if (body !== undefined) yield Buffer.from(JSON.stringify(body));
    },
  };
  try {
    await routes.handle(hub, request, response, new URL(`http://localhost/wheelchair/api${urlPath}`), false);
  } catch (error) {
    return { status: error.status || 500, body: { error: error.message } };
  }
  return { status, body: payload };
}

test('older machine package archive persists its hold before the single POST', { timeout: 5000 }, async (t) => {
  const { hub, machine, stateDir } = await setupHub(t);
  const made = await makeThread(hub, machine, { package: { items: [], rev: 1, confirmed_rev: 1 } });
  const prepare = hub.prepareCall.bind(hub);
  let observedHold;
  t.mock.method(hub, 'prepareCall', async (...args) => {
    const dispatch = await prepare(...args);
    return () => {
      observedHold = fs.readFile(path.join(stateDir, 'threads', `${made.id}.json`), 'utf8')
        .then(contents => JSON.parse(contents)._archive_input_hold);
      return observedHold.then(() => dispatch());
    };
  });
  let timer;
  const res = await Promise.race([
    callRoute(hub, 'POST', `/threads/${made.id}/archive`, {}),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('archive timed out')), 3000); }),
  ]).finally(() => clearTimeout(timer));
  assert.equal(res.status, 200);
  assert.ok((await observedHold)?.id);
  assert.equal(machine.calls.filter(call => call.path === '/v1/archive').length, 1);
  assert.equal((await hub.thread(made.id)).archived, true);
});

test('archive admission refuses unsettled delivery before machine side effects', async (t) => {
  const { hub, machine } = await setupHub(t);
  const made = await makeThread(hub, machine);
  await withMockLeadInput({
    archiveBlockReason: (current) => (current.id === made.id ? 'Wait for lead message delivery to settle before archiving.' : null),
    hasArchiveReceiptsToRefresh: () => false,
    beginArchiveInputHold: async () => { throw new Error('should not begin hold'); },
    clearArchiveInputHold: async () => { throw new Error('should not clear hold'); },
  }, async () => {
    const res = await callRoute(hub, 'POST', `/threads/${made.id}/archive`, {});
    assert.equal(res.status, 409);
    assert.match(res.body.error, /settle before archiving/);
    assert.equal(machine.calls.some((c) => c.path === '/v1/archive'), false);
    const stored = await hub.thread(made.id);
    assert.equal(stored.archived, false);
    assert.equal(stored.sessions[0].live, true);
  });
});

test('archive hold stays on ambiguous 5xx/lost reply and clears on proven 4xx refusal', async (t) => {
  const { hub, machine } = await setupHub(t);
  const made = await makeThread(hub, machine);
  const holds = [];
  const cleared = [];
  await withMockLeadInput({
    archiveBlockReason: () => null,
    beginArchiveInputHold: async (h, current) => {
      const id = `hold-${holds.length + 1}`;
      holds.push(id);
      current._archive_hold = id;
      await h.save(current);
      return id;
    },
    clearArchiveInputHold: async (h, current, holdId) => {
      cleared.push(holdId);
      delete current._archive_hold;
      await h.save(current);
    },
  }, async () => {
    const origCall = hub.call.bind(hub);
    hub.call = async (m, suffix, method, body, timeout) => {
      if (suffix === '/v1/archive') {
        const err = new Error('machine connection dropped');
        err.status = 502;
        throw err;
      }
      return origCall(m, suffix, method, body, timeout);
    };
    const ambiguous = await callRoute(hub, 'POST', `/threads/${made.id}/archive`, {});
    assert.equal(ambiguous.status, 502);
    assert.deepEqual(holds, ['hold-1']);
    assert.deepEqual(cleared, []);
    assert.equal((await hub.thread(made.id))._archive_hold, 'hold-1');

    hub.call = async (m, suffix, method, body, timeout) => {
      if (suffix === '/v1/archive') {
        const err = new Error('receipt busy');
        err.status = 409;
        throw err;
      }
      return origCall(m, suffix, method, body, timeout);
    };
    const refused = await callRoute(hub, 'POST', `/threads/${made.id}/archive`, {});
    assert.equal(refused.status, 409);
    assert.deepEqual(holds, ['hold-1', 'hold-2']);
    assert.deepEqual(cleared, ['hold-2']);
    assert.equal((await hub.thread(made.id))._archive_hold, undefined);
  });
});

test('archive releases hold in the same save on definitive partial results and completion', async (t) => {
  const { hub, machine } = await setupHub(t);
  const made = await makeThread(hub, machine);
  let saves = [];
  const origSave = hub.save.bind(hub);
  hub.save = async (current, opts) => {
    saves.push({ archived: current.archived, hold: current._archive_hold, cards: (current.cards || []).map((c) => c.title) });
    return origSave(current, opts);
  };
  await withMockLeadInput({
    archiveBlockReason: () => null,
    beginArchiveInputHold: async (h, current) => {
      current._archive_hold = 'hold-partial';
      await h.save(current);
      return 'hold-partial';
    },
    clearArchiveInputHold: async (h, current, holdId) => {
      assert.equal(holdId, 'hold-partial');
      delete current._archive_hold;
      await h.save(current);
    },
  }, async () => {
    const origCall = hub.call.bind(hub);
    hub.call = async (m, suffix, method, body, timeout) => {
      if (suffix === '/v1/archive') return { pending: true, pending_sessions: [made.sessions[0].name] };
      return origCall(m, suffix, method, body, timeout);
    };
    saves = [];
    const pendingRes = await callRoute(hub, 'POST', `/threads/${made.id}/archive`, {});
    assert.equal(pendingRes.status, 200);
    assert.equal(pendingRes.body.pending, true);
    assert.equal(saves.at(-1).archived, false);
    assert.equal(saves.at(-1).hold, undefined);
    assert.ok(saves.at(-1).cards.includes('Archive waiting for a session to stop'));

    hub.call = async (m, suffix, method, body, timeout) => {
      if (suffix === '/v1/archive') return { kept: [{ worktree: '/tmp/wt', reason: 'rebase in progress' }], uploads_removed: false, uploads_error: 'busy' };
      return origCall(m, suffix, method, body, timeout);
    };
    saves = [];
    const rebaseRes = await callRoute(hub, 'POST', `/threads/${made.id}/archive`, {});
    assert.equal(rebaseRes.status, 200);
    assert.equal(saves.at(-1).archived, false);
    assert.equal(saves.at(-1).hold, undefined);
    assert.ok(saves.at(-1).cards.includes('Rebase needs attention'));
    assert.ok(saves.at(-1).cards.includes('Uploads could not be removed'));

    hub.call = async (m, suffix, method, body, timeout) => {
      if (suffix === '/v1/archive') return { ok: true, uploads_removed: true };
      return origCall(m, suffix, method, body, timeout);
    };
    saves = [];
    const doneRes = await callRoute(hub, 'POST', `/threads/${made.id}/archive`, {});
    assert.equal(doneRes.status, 200);
    assert.equal(saves.at(-1).archived, true);
    assert.equal(saves.at(-1).hold, undefined);
  });
});

test('handoff quietReason, exportThread and handoff-ops preclaim reject unsettled delivery with empty queue', async (t) => {
  const { hub, machine } = await setupHub(t);
  const made = await makeThread(hub, machine, { slug: 'some-plan' });
  made.sessions[0].live = false;
  made.sessions[0].turn_ended = true;
  made.sessions[0].queue = [];
  made.queues = { [made.sessions[0].name]: [] };
  await hub.save(made);

  const handoff = require('../app/handoff.js');
  const handoffOps = require('../app/handoff-ops.js');
  await withMockLeadInput({
    handoffBlockReason: (current) => (current.id === made.id ? 'Wait for retained turn completion to settle before handing off.' : null),
  }, async () => {
    const current = await hub.thread(made.id);
    assert.equal(handoff.quietReason(hub, current), 'Wait for retained turn completion to settle before handing off.');
    assert.equal(
      handoff.exportReason(hub, current, { repository: 'owner/repo', branch: `wc/${made.id}`, plan_status: 'approved', dirty: false }),
      'Wait for retained turn completion to settle before handing off.',
    );
    hub.client.handoff = async () => ({ result: 'ok', repository: 'owner/repo', branch: `wc/${made.id}`, head: 'abc123', plan_status: 'approved', dirty: false });
    await assert.rejects(handoff.exportThread(hub, made.id), (err) => err.status === 409 && /retained turn completion/.test(err.message));

    current.handed_off = { at: new Date().toISOString(), head: 'abc123', stage: 'approved' };
    await hub.save(current);
    await assert.rejects(handoffOps.undo(hub, made.id), (err) => err.status === 409 && /retained turn completion/.test(err.message));
  });
});

test('guarded keys proxy forwards frame metadata, preserves 409 guidance, and never mutates enrolled turn state', async (t) => {
  const { hub, machine } = await setupHub(t);
  const made = await makeThread(hub, machine);
  const name = made.sessions[0].name;
  made.sessions[0].managed_turn_generation = 7;
  made.sessions[0].turn_ended = true;
  await hub.save(made);

  await withMockLeadInput({
    canSendBrowserKey: () => ({ ok: false, status: 409, error: 'Archive input hold active', guidance: 'Wait for archive to finish.', owned_draft: { owned: true } }),
  }, async () => {
    const blocked = await callRoute(hub, 'POST', `/sessions/${name}/keys`, { keys: 'Enter' });
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.guidance, 'Wait for archive to finish.');
    assert.deepEqual(blocked.body.owned_draft, { owned: true });
    const after = await hub.thread(made.id);
    assert.equal(after.sessions[0].managed_turn_generation, 7);
    assert.equal(after.sessions[0].turn_ended, true);
  });

  await withMockLeadInput({
    canSendBrowserKey: () => ({ ok: true, enrolled: true }),
  }, async () => {
    const origPassThrough = hub.client.passThrough.bind(hub.client);
    const seenBodies = [];
    hub.client.passThrough = async (m, suffix, method, body) => {
      seenBodies.push(body);
      return { status: 409, body: { error: 'owned draft', guidance: 'Copy the draft into chat, then clear the terminal composer.' } };
    };
    const refused = await callRoute(hub, 'POST', `/sessions/${name}/keys`, {
      keys: 'Enter',
      permission_prompt: { id: 'p-1', action: 'Allow', pane_generation: 3 },
      interrupt: { pane_generation: 3, turn_id: 't-1' },
    });
    assert.equal(refused.status, 409);
    assert.equal(refused.body.guidance, 'Copy the draft into chat, then clear the terminal composer.');
    assert.deepEqual(seenBodies[0], {
      keys: 'Enter',
      permission_prompt: { id: 'p-1', action: 'Allow', pane_generation: 3 },
      interrupt: { pane_generation: 3, turn_id: 't-1' },
    });
    let after = await hub.thread(made.id);
    assert.equal(after.sessions[0].managed_turn_generation, 7);
    assert.equal(after.sessions[0].turn_ended, true);

    hub.client.passThrough = async () => { const e = new Error('socket hang up'); e.status = 502; throw e; };
    const lost = await callRoute(hub, 'POST', `/sessions/${name}/keys`, { keys: 'Enter' });
    assert.equal(lost.status, 502);
    after = await hub.thread(made.id);
    assert.equal(after.sessions[0].managed_turn_generation, 7);
    assert.equal(after.sessions[0].turn_ended, true);

    hub.client.passThrough = async () => ({ status: 200, body: { ok: true, compacting: false, no_turn_change: true } });
    const ok = await callRoute(hub, 'POST', `/sessions/${name}/keys`, { keys: 'Enter' });
    assert.equal(ok.status, 200);
    after = await hub.thread(made.id);
    assert.equal(after.sessions[0].managed_turn_generation, 7);
    assert.equal(after.sessions[0].turn_ended, true);
    hub.client.passThrough = origPassThrough;
  });

  await withMockLeadInput({
    canSendBrowserKey: () => ({ ok: true, enrolled: false, legacy: true }),
  }, async () => {
    const legacyOk = await callRoute(hub, 'POST', `/sessions/${name}/keys`, { keys: 'Enter' });
    assert.equal(legacyOk.status, 200);
    const after = await hub.thread(made.id);
    assert.equal(after.sessions[0].managed_turn_generation, undefined);
    assert.equal(after.sessions[0].turn_ended, false);
  });
});

test('archive skips legacy hub input hold when machine advertises lead_input_protocol=1', async (t) => {
  const { hub, machine } = await setupHub(t);
  const made = await makeThread(hub, machine);
  const origCall = hub.call.bind(hub);
  hub.call = async (m, p, method, body, timeout) => {
    if (p === '/v1/status') return { lead_input_protocol: 1 };
    if (p === '/v1/archive') return { ok: true, kept: [], kept_uploads: [] };
    return origCall(m, p, method, body, timeout);
  };

  let holdStarted = false;
  await withMockLeadInput({
    archiveBlockReason: () => null,
    beginArchiveInputHold: async () => { holdStarted = true; return 'unexpected'; },
    clearArchiveInputHold: async () => { throw new Error('should not clear'); },
  }, async () => {
    const res = await callRoute(hub, 'POST', `/threads/${made.id}/archive`, {});
    assert.equal(res.status, 200);
    assert.equal(holdStarted, false);
    const stored = await hub.thread(made.id);
    assert.equal(stored.archived, true);
  });
});

test('archive keeps hold on 408 timeout across hub restart and blocks non-Enter browser keys', async (t) => {
  const { hub, machine, stateDir } = await setupHub(t);
  const made = await makeThread(hub, machine);
  const name = made.sessions[0].name;
  const origCall = hub.call.bind(hub);
  hub.call = async (m, p, method, body, timeout) => {
    if (p === '/v1/status') return {};
    if (p === '/v1/archive') {
      const err = new Error('request timeout');
      err.status = 408;
      throw err;
    }
    return origCall(m, p, method, body, timeout);
  };

  await withMockLeadInput({
    archiveBlockReason: (current) => (current._archive_input_hold ? 'Archive in progress' : null),
    beginArchiveInputHold: async (h, current) => {
      current._archive_input_hold = { id: 'hold-408', at: new Date().toISOString() };
      await h.save(current);
      return 'hold-408';
    },
    clearArchiveInputHold: async () => { throw new Error('408 must not clear hold'); },
  }, async () => {
    const res = await callRoute(hub, 'POST', `/threads/${made.id}/archive`, {});
    assert.equal(res.status, 408);
    const stored = await hub.thread(made.id);
    assert.equal(stored._archive_input_hold?.id, 'hold-408');
  });

  // Restart hub on same stateDir and verify non-Enter browser key is blocked.
  await hub.close();
  const restarted = new Hub({ stateDir });
  await restarted.init();
  t.after(() => restarted.close());

  await withMockLeadInput({
    isEnrollableLead: () => true,
    canSendBrowserKey: (current) => (current._archive_input_hold
      ? { ok: false, status: 409, error: 'Archive is in progress; terminal input is paused.' }
      : { ok: true }),
  }, async () => {
    const blocked = await callRoute(restarted, 'POST', `/sessions/${name}/keys`, { keys: 'a' });
    assert.equal(blocked.status, 409);
    assert.match(blocked.body.error, /Archive is in progress/);
  });
});

test('positively scoped permission response over owned draft reaches machine and acknowledges independently of paused relay', async (t) => {
  const { createLeadTerminalController } = require('../../machine/lib/lead-terminal.js');
  const { hub, machine } = await setupHub(t);
  const made = await makeThread(hub, machine);
  const name = made.sessions[0].name;
  made.sessions[0]._lead_input_enrollment = { id: 'enroll-1', state: 'committed' };
  await hub.save(made);

  const sessionState = {
    name,
    role: 'lead',
    cli: 'codex',
    status: 'ready',
    pane_generation: 1,
    terminal_enrolled: true,
  };
  let relayStarted = false;
  let releaseRelay;
  const relayGate = new Promise((resolve) => { releaseRelay = resolve; });

  const lt = createLeadTerminalController({
    getSession: (n) => (n === name ? sessionState : null),
    getAdapter: () => ({
      observeTerminalState: () => ({
        focus: 'prompt',
        prompt: {
          recognized: true,
          id: 'perm-draft-1',
          action: 'Allow',
          action_visible: true,
          pane_generation: 1,
          turn_id: 'turn-1',
        },
      }),
    }),
    pane: () => 'Allow? [Allow]',
    tmux: () => ({ ok: true }),
    withSessionLock: async (_n, fn) => fn(),
    withHookLock: async (_n, fn) => fn(),
    persistSessions: async () => {},
    emitEvent: async () => {
      relayStarted = true;
      // Simulate paused ingestion waiting on hub thread lock while key request holds it.
      await hub.withThread(made.id, async () => {});
      await relayGate;
    },
  });
  await lt.observePane(name);

  hub.client.passThrough = async (_m, _s, _method, body) => ({
    status: 200,
    body: await lt.handleKey(name, body),
  });

  await withMockLeadInput({
    isEnrollableLead: () => true,
    canSendBrowserKey: () => ({
      ok: false,
      status: 409,
      owned_draft: true,
      error: 'A queued message owns the composer draft; wait for delivery to settle before editing.',
    }),
  }, async () => {
    const res = await callRoute(hub, 'POST', `/sessions/${name}/keys`, {
      keys: 'Enter',
      permission_prompt: {
        id: sessionState.lead_terminal.active_prompt.id,
        action: 'Allow',
        action_visible: true,
        pane_generation: 1,
      },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.kind, 'permission_response');
  });
  releaseRelay();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(typeof relayStarted, 'boolean');
});


test('HTTP keys clear a legacy hold during a matching pending enrollment, then use the enrolled guard', async (t) => {
  const http = require('node:http');
  const leadInput = require('../app/lead-input.js');
  const stateDir = await makeTemp('pending-legacy-http-');
  let status = { protocol: 1, enrolled: false, enrollment_id: null, session_instance: 'instance-1', pane_generation: 3, account: 'acct' };
  const writes = [];
  const machine = http.createServer(async (req, res) => {
    if (req.method === 'GET' && req.url.startsWith('/v1/lead-input/')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(status));
    }
    if (req.method === 'POST' && req.url.endsWith('/keys')) {
      let data = ''; for await (const chunk of req) data += chunk;
      const body = JSON.parse(data); writes.push(body);
      const accepted = !status.enrolled || Boolean(body.permission_prompt?.id);
      res.writeHead(accepted ? 200 : 409, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(accepted ? { ok: true, no_turn_change: true } : { error: 'guarded prompt required' }));
    }
    res.writeHead(404); res.end();
  });
  await new Promise((resolve) => machine.listen(0, '127.0.0.1', resolve));
  await fs.writeFile(path.join(stateDir, 'machines.json'), JSON.stringify({
    hub: { name: 'hub', address: '127.0.0.1', port: machine.address().port, secret: 'test-secret' },
  }));
  const hub = new Hub({ stateDir }); await hub.init();
  const server = http.createServer(async (req, res) => {
    try { await routes.handle(hub, req, res, new URL(req.url, 'http://localhost'), false); }
    catch (err) { res.writeHead(err.status || 500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: err.message })); }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await hub.close(); await new Promise((r) => server.close(r)); await new Promise((r) => machine.close(r)); });
  const thread = emptyThread({ machine: 'hub', project: '/tmp/project' });
  const name = `wc-${thread.id}-lead`;
  const target = { name, role: 'lead', cli: 'codex', provider: 'gpt', live: true, ready: true, queue: [], session_instance: 'instance-1', pane_generation: 3, account: 'acct', _lead_input_enrollment: { id: 'reservation-1', session: name, state: 'pending', session_instance: 'instance-1', pane_generation: 3, account: 'acct' } };
  thread.sessions = [target]; thread.queues = { [name]: target.queue };
  leadInput.applyPromptEvent(hub, thread, target, { type: 'prompt', notification_type: 'permission_prompt' });
  await hub.save(thread);
  const key = async (body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/wheelchair/api/sessions/${name}/keys`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  assert.equal((await key({ keys: 'Enter', permission_prompt: {} })).status, 409);
  assert.equal((await key({ keys: 'Escape', interrupt: {} })).status, 409);
  status = { ...status, session_instance: 'other' };
  assert.equal((await key({ keys: 'Enter' })).status, 409);
  status = { ...status, session_instance: 'instance-1', enrolled: undefined };
  assert.equal((await key({ keys: 'Enter' })).status, 409);
  status = { ...status, enrolled: false };
  let current = await hub.thread(thread.id); current._archive_input_hold = { id: 'archive' }; await hub.save(current);
  assert.equal((await key({ keys: 'Enter' })).status, 409);
  current = await hub.thread(thread.id); delete current._archive_input_hold;
  current.sessions[0].queue = [{ submit_id: 'draft', _lead_input: { state: 'buffered' } }]; await hub.save(current);
  assert.equal((await key({ keys: 'Enter' })).status, 409);
  current = await hub.thread(thread.id); current.sessions[0].queue = []; await hub.save(current);
  assert.equal((await key({ keys: 'Enter' })).status, 200);
  assert.equal(writes.length, 1);
  current = await hub.thread(thread.id);
  leadInput.applyPromptEvent(hub, current, current.sessions[0], { type: 'permission-cleared' }); await hub.save(current);
  status = { ...status, enrolled: true, enrollment_id: 'reservation-1' };
  assert.equal((await key({ keys: 'Enter' })).status, 409);
  assert.equal((await hub.thread(thread.id)).sessions[0]._lead_input_enrollment.state, 'committed');
  assert.equal((await key({ keys: 'Enter', permission_prompt: { id: 'guarded', action: 'Allow' } })).status, 200);
  assert.equal(writes.length, 3);
});


test('replacement context exports refresh helpers and keeps receipt coordinates private', () => {
  const { buildRestartContext, filterLeadQueueItems } = require('../app/threads.js');
  const thread = emptyThread({ machine: 'hub', project: '/tmp/project' });
  thread.sent = [
    { source: 'user', text: 'reconciled message', receipt_binding: { id: 'private' }, transcript_record: { offset: 12 }, at: '2026-01-01' },
    { source: 'card', text: 'card answer', receipt_binding: 'secret', transcript_record: 'secret' },
    { source: 'app', text: 'not included' },
  ];
  const before = structuredClone(thread.sent);
  const context = buildRestartContext(thread, 'assistant', []);
  const state = JSON.parse(context.split('Thread state:\n')[1]);
  assert.deepEqual(state.recent_messages, [
    { source: 'user', text: 'reconciled message', at: '2026-01-01' },
    { source: 'card', text: 'card answer' },
  ]);
  assert.deepEqual(thread.sent, before);
  assert.equal(state.by, 'assistant');
  const queue = [{ source: 'context', text: 'old context' }, { source: 'user', text: 'keep' }];
  assert.deepEqual(filterLeadQueueItems(thread, queue), [queue[1]]);
});

function pinnedLeadThread(extra = {}) {
  const lead = { name: 'lead-a', role: 'lead', live: true, ready: true, turn_ended: true, queue: [{ submit_id: 's1', text: 'pinned', _lead_input: { protocol: 'enrolled', state: 'submitted' } }] };
  const worker = { name: 'worker-a', role: 'worker', live: true, ready: true, turn_ended: true, queue: [{ text: 'work' }], ...extra };
  const lead2 = { name: 'lead-b', role: 'lead', live: true, ready: true, turn_ended: true, queue: [{ text: 'next' }] };
  return { thread: { id: 't', sessions: [lead, worker, lead2], queues: {}, cards: [] }, lead, worker, lead2 };
}

test('a pinned lead receipt no longer blocks non-lead queues but still blocks another lead', () => {
  const { canDeliver } = require('../app/sessions.js');
  const { thread, worker, lead2 } = pinnedLeadThread();
  assert.equal(canDeliver({}, thread, worker), true);
  assert.equal(canDeliver({}, thread, lead2), false);
});

test('non-lead delivery keeps its own per-target holds while a lead receipt is pinned', () => {
  const { canDeliver } = require('../app/sessions.js');
  for (const hold of [{ prompt_hold: { card: 'c', reason: 'prompt' } }, { permission_open: true }, { needs_open: true }, { turn_ended: false }]) {
    const { thread, worker } = pinnedLeadThread(hold);
    assert.equal(canDeliver({}, thread, worker), false, JSON.stringify(hold));
  }
  const { thread, worker } = pinnedLeadThread();
  thread._archive_input_hold = true;
  assert.equal(canDeliver({}, thread, worker), false);
});

test('foreign unresolved head on a lead stays blocked', () => {
  const { canDeliver } = require('../app/sessions.js');
  const { thread, lead2 } = pinnedLeadThread();
  thread.sessions = thread.sessions.filter(s => s.name !== 'lead-a');
  lead2.queue = [{ submit_id: 'x', text: 'moved', _lead_input: { session: 'lead-a', protocol: 'enrolled', state: 'submitted' } }];
  assert.equal(canDeliver({}, thread, lead2), false);
});

test('a reading receipt does not wait for unrelated waiting launches', { timeout: 5000 }, async (t) => {
  const { hub, machine } = await setupHub(t);
  const thread = await makeThread(hub, machine);
  const sessions = require('../app/sessions.js');
  let release;
  let started;
  const launched = new Promise(resolve => { started = resolve; });
  const held = new Promise(resolve => { release = resolve; });
  t.mock.method(sessions, 'retryWaiting', async () => { started(); await held; });
  t.after(() => release());
  const result = await hub.event({ thread_id: thread.id, session: thread.sessions[0].name,
    type: 'step', delivery_id: 'reading-wake', reading: { account: 'example' } });
  assert.deepEqual(result, { ok: true });
  assert.ok((await hub.thread(thread.id)).delivered_ids.includes('reading-wake'));
  await launched;
  release();
});

test('an event receipt is saved before its queued delivery is attempted', { timeout: 5000 }, async (t) => {
  const { hub, machine } = await setupHub(t);
  const thread = await makeThread(hub, machine);
  const target = thread.sessions[0];
  target.role = 'worker';
  await require('../app/sessions.js').enqueue(hub, thread, target.name, 'queued', 'app', false, { deliver: false });
  let release, started;
  const held = new Promise(resolve => { release = resolve; });
  const submitting = new Promise(resolve => { started = resolve; });
  const call = hub.call.bind(hub);
  t.mock.method(hub, 'call', async (...args) => {
    if (args[1].endsWith('/submit')) { started(); await held; }
    return call(...args);
  });
  t.after(() => release());
  const result = await hub.event({ thread_id: thread.id, session: target.name, type: 'ready', delivery_id: 'deferred-submit' });
  assert.deepEqual(result, { ok: true });
  assert.ok((await hub.thread(thread.id)).delivered_ids.includes('deferred-submit'));
  await Promise.race([submitting, new Promise((_, reject) => setTimeout(() => reject(new Error('submit did not start')), 2000))]);
  release();
});

test('a later retry pass admits a new thread while another retry is held', async () => {
  const { retryQueues } = require('../app/sessions.js');
  let release, started;
  const held = new Promise(resolve => { release = resolve; });
  const entered = new Promise(resolve => { started = resolve; });
  const seen = [];
  let candidates = ['a'];
  const hub = {
    initialized: true,
    threadWork: { candidateIds: async () => candidates },
    threadSnapshot: async id => { seen.push(id); if (id === 'a') { started(); await held; } return null; },
    withCoordinatedThread: async () => {},
  };
  const first = retryQueues(hub);
  await entered;
  candidates = ['a', 'b'];
  const second = retryQueues(hub);
  const deadline = Date.now() + 2000;
  while (!seen.includes('b') && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
  try { assert.deepEqual(seen, ['a', 'b']); } finally { release(); }
  await Promise.all([first, second]);
});

async function freshRosterThread(hub, machine) {
  const thread = await makeThread(hub, machine);
  const target = thread.sessions[0];
  Object.assign(target, { cli: 'claude', provider: 'claude', status: 'starting', ready: false,
    first_message: false, session_instance: `instance-${thread.id}`, pane_generation: 1 });
  delete target.turn_ended;
  const remote = { name: target.name, thread_id: thread.id, managed: true, running: true,
    status: 'ready', session_instance: target.session_instance, pane_generation: 1 };
  machine.sessions.set(target.name, remote);
  await require('../app/sessions.js').enqueue(hub, thread, target.name, 'first queued message', 'app', false, { deliver: false });
  return { thread, target, remote };
}

async function waitUntil(check, message) {
  const deadline = Date.now() + 2500;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail(message);
}

test('later roster ticks recover and deliver a new thread while another roster application is held', { timeout: 8000 }, async t => {
  const { hub, machine } = await setupHub(t);
  const a = await freshRosterThread(hub, machine);
  machine.sessions.delete(a.target.name);
  let release, entered, rosterCalls = 0;
  const hold = new Promise(resolve => { release = resolve; });
  const locked = new Promise(resolve => { entered = resolve; });
  const call = hub.call.bind(hub);
  t.mock.method(hub, 'call', async (...args) => {
    if (args[1] === '/v1/sessions' && ++rosterCalls === 2) { entered(); await hold; }
    return call(...args);
  });
  const first = hub.pollDead();
  try {
    await Promise.race([locked, new Promise((_, reject) => setTimeout(() => reject(new Error('first application did not enter')), 2500))]);
    const b = await freshRosterThread(hub, machine);
    await hub.pollDead();
    await waitUntil(() => machine.calls.some(call => call.path === `/v1/sessions/${b.target.name}/submit`), 'new thread was not delivered');
    await waitUntil(async () => (await hub.thread(b.thread.id)).sessions[0].queue.length === 0, 'delivered entry was not removed from the queue');
    const saved = await hub.thread(b.thread.id);
    assert.equal(saved.sessions[0].ready, true);
    assert.equal(saved.sessions[0].queue.length, 0);
    assert.equal((await hub.thread(a.thread.id)).sessions[0].ready, false);
  } finally {
    release();
    await first;
  }
});

test('roster recovery requires fresh exact proof and an unstarted unfenced launch', { timeout: 10000 }, async t => {
  const { hub, machine } = await setupHub(t);
  const cases = [
    ['initialized', (target) => { target.first_message = true; }],
    ['active turn', (target) => { target.turn_started_at = new Date().toISOString(); }],
    ['ambiguous launch', (target) => { delete target.session_instance; }],
    ['ambiguous first message', (target) => { delete target.first_message; }],
    ['wrong thread', (_target, remote) => { remote.thread_id = 'other'; }],
    ['starting machine', (_target, remote) => { remote.status = 'starting'; }],
    ['old launch', (_target, remote) => { remote.session_instance = 'old-instance'; }],
    ['old pane', (_target, remote) => { remote.pane_generation = 2; }],
    ['unknown running', (_target, remote) => { delete remote.running; }],
    ['unmanaged', (_target, remote) => { remote.managed = false; }],
    ['switching', (target) => { target.switching = { id: 'switch' }; }],
    ['succession gate', (target) => { target.init_gate = { state: 'pending' }; }],
    ['handoff', (_target, _remote, thread) => { thread.handed_off = true; }],
    ['archiving', (_target, _remote, thread) => { thread._archive_input_hold = { id: 'archive' }; }],
  ];
  for (const [label, mutate] of cases) {
    const item = await freshRosterThread(hub, machine);
    mutate(item.target, item.remote, item.thread);
    await hub.save(item.thread);
    await hub.pollDead();
    const saved = await hub.thread(item.thread.id);
    assert.equal(saved.sessions[0].ready, ['initialized', 'active turn'].includes(label), label);
    assert.equal(saved.sessions[0].queue.length, 1, label);
    assert.equal(machine.calls.some(call => call.path === `/v1/sessions/${item.target.name}/submit`), false, label);
  }
});

test('roster recovery rechecks the current launch after the observation', { timeout: 8000 }, async t => {
  const { hub, machine } = await setupHub(t);
  const item = await freshRosterThread(hub, machine);
  const call = hub.call.bind(hub);
  let release, observed;
  const hold = new Promise(resolve => { release = resolve; });
  const entered = new Promise(resolve => { observed = resolve; });
  t.mock.method(hub, 'call', async (...args) => {
    if (args[1] === '/v1/sessions') {
      const result = await call(...args);
      observed();
      await hold;
      return result;
    }
    return call(...args);
  });
  t.after(() => release());
  const poll = hub.pollDead();
  await entered;
  await hub.withThread(item.thread.id, async () => {
    const current = await hub.thread(item.thread.id);
    current.sessions[0].session_instance = 'replacement';
    await hub.save(current);
  });
  release();
  await poll;
  const saved = await hub.thread(item.thread.id);
  assert.equal(saved.sessions[0].ready, false);
  assert.equal(saved.sessions[0].queue.length, 1);
});

test('recovered initialized launch waits for its matching turn end before delivery', { timeout: 8000 }, async t => {
  const { hub, machine } = await setupHub(t);
  const item = await freshRosterThread(hub, machine);
  item.target.first_message = true;
  item.target.turn_started_at = new Date().toISOString();
  item.target.active_submit_id = 'initial-turn';
  await hub.save(item.thread);
  await hub.pollDead();
  let current = await hub.thread(item.thread.id);
  assert.equal(current.sessions[0].ready, true);
  assert.equal(current.sessions[0].queue.length, 1);
  assert.equal(machine.calls.some(call => call.path === `/v1/sessions/${item.target.name}/submit`), false);
  await hub.event({ thread_id: item.thread.id, session: item.target.name, type: 'turn-ended', pane_generation: 2 });
  await hub.event({ thread_id: item.thread.id, session: item.target.name, type: 'turn-ended', pane_generation: 1 });
  current = await hub.thread(item.thread.id);
  assert.equal(current.sessions[0].turn_ended, undefined);
  assert.equal(current.sessions[0].queue.length, 1);
  await hub.event({ thread_id: item.thread.id, session: item.target.name, type: 'turn-ended', pane_generation: 1, submission: { id: 'initial-turn', state: 'done' } });
  await waitUntil(() => machine.calls.some(call => call.path === `/v1/sessions/${item.target.name}/submit`), 'matching completion did not release the queue');
  await waitUntil(async () => (await hub.thread(item.thread.id)).sessions[0].queue.length === 0, 'delivered entry was not removed from the queue');
  current = await hub.thread(item.thread.id);
  assert.equal(current.sessions[0].queue.length, 0);
});

test('the first completion can prove an initialized launch before roster readiness applies', { timeout: 8000 }, async t => {
  const { hub, machine } = await setupHub(t);
  const item = await freshRosterThread(hub, machine);
  item.target.first_message = true;
  item.target.turn_started_at = new Date().toISOString();
  await hub.save(item.thread);
  const input = {
    thread_id: item.thread.id, session: item.target.name, type: 'turn-ended',
    session_instance: item.target.session_instance, pane_generation: 1, turn_end_seq: 1,
    delivery_id: 'exact-first-completion-before-roster',
  };
  const stale = { ...input, session_instance: 'retired-launch', delivery_id: 'stale-first-completion-before-roster' };
  assert.deepEqual(await hub.event(stale), { ok: true });
  const pending = await hub.thread(item.thread.id);
  assert.ok(pending.delivered_ids.includes(stale.delivery_id));
  assert.notEqual(pending.sessions[0].turn_ended, true);
  assert.equal(pending.sessions[0].queue.length, 1);
  const later = { ...input, turn_end_seq: 2, delivery_id: 'later-copy-before-first-completion' };
  assert.deepEqual(await hub.event(later), { ok: true });
  const reordered = await hub.thread(item.thread.id);
  assert.ok(reordered.delivered_ids.includes(later.delivery_id));
  assert.notEqual(reordered.sessions[0].turn_ended, true);
  assert.equal(reordered.sessions[0].queue.length, 1);
  assert.deepEqual(await hub.event(input), { ok: true });
  assert.equal((await hub.thread(item.thread.id)).sessions[0].ready, false);
  assert.equal(machine.calls.some(call => call.path.endsWith('/submit')), false);
  await waitUntil(async () => {
    await hub.pollDead();
    return (await hub.thread(item.thread.id)).sessions[0].queue.length === 0;
  }, 'roster did not release the queue after its witnessed initial completion');
  const saved = await hub.thread(item.thread.id);
  assert.ok(saved.delivered_ids.includes(input.delivery_id));
  assert.equal(saved.sessions[0].roster_startup_completion, undefined);
  assert.deepEqual(machine.sessions.get(item.target.name).submits, ['first queued message']);
});

// ---- pending third-party quota attribution ----
const quotaPending = require('../app/quota-pending.js');
const usageModule = require('../app/usage.js');
const SCOPE = { machine: 'hub', account: 'default-gemini', quota_pool: 'third-party', sign_in_generation: 'g1' };

async function quotaFixture(t) {
  const { hub, machine, stateDir } = await setupHub(t);
  Object.assign(machine.status, { split_quotas: 1, sign_in_generation: 'g1', agy: { installed: true, logged_in: true },
    accounts: [{ id: 'default-gemini', cli: 'agy', logged_in: true }] });
  const thread = await makeThread(hub, machine);
  Object.assign(thread.sessions[0], { role: 'worker', cli: 'agy', provider: 'gemini', account: 'default-gemini', quota_pool: 'third-party', model: 'claude-sonnet-5', sign_in_generation: 'g1' });
  await hub.save(thread);
  usageModule.clearCache(hub);
  return { hub, machine, stateDir, thread, name: thread.sessions[0].name };
}
const limitEvent = (f, id, until, extra = {}) => ({ thread_id: f.thread.id, session: f.name, type: 'limit-hit', delivery_id: id, limited_until: until, ...extra });
const future = (ms) => new Date(Date.now() + ms).toISOString();

test('a quota limit saves its exact pending tuple and fences only its scope without any inventory', { timeout: 8000 }, async (t) => {
  const f = await quotaFixture(t);
  let inventory = 0;
  t.mock.method(usageModule, 'machineAccounts', async () => { inventory++; return new Promise(() => {}); });
  const until = future(3 * 3600_000);
  assert.deepEqual(await f.hub.event(limitEvent(f, 'q-1', until)), { ok: true });
  const saved = await f.hub.thread(f.thread.id);
  assert.ok(saved.delivered_ids.includes('q-1'));
  assert.equal(saved.pending_quota.length, 1);
  assert.deepEqual({ ...saved.pending_quota[0], at: undefined, pane_generation: undefined }, {
    id: 'q-1', machine: 'hub', canonical_machine: 'hub', account: 'default-gemini', quota_pool: 'third-party', sign_in_generation: 'g1',
    model: 'claude-sonnet-5', at: undefined, limited_until: until, retry_hold: false, source_session: f.name, pane_generation: undefined, attempts: 0 });
  assert.ok(Number.isFinite(Date.parse(saved.pending_quota[0].at)));
  assert.ok(quotaPending.fence(f.hub, SCOPE));
  for (const other of [{ account: 'other' }, { sign_in_generation: 'g2' }, { machine: 'elsewhere' }, { quota_pool: 'gemini' }]) assert.equal(quotaPending.fence(f.hub, { ...SCOPE, ...other }), null);
  const placement = await usageModule.thirdPartyEligibility(f.hub, { ...SCOPE, machines: { hub: { reachable: true, accounts: { 'default-gemini': true }, status: { split_quotas: 1, sign_in_generation: 'g1' } } } });
  assert.equal(placement.eligible, false);
  assert.equal(placement.retry_at, until);
  // Its own deadline passing does not release the saved hold.
  assert.ok(quotaPending.fence(f.hub, SCOPE));
});

test('a limit with no stated end derives its hold from the event observation, not from receipt', { timeout: 8000 }, async (t) => {
  const f = await quotaFixture(t);
  t.mock.method(usageModule, 'machineAccounts', async () => new Promise(() => {}));
  const observed = new Date(Date.now() - 5 * 60_000).toISOString();
  await f.hub.event({ thread_id: f.thread.id, session: f.name, type: 'limit-hit', delivery_id: 'q-r', observed_at: observed });
  const [entry] = (await f.hub.thread(f.thread.id)).pending_quota || [];
  assert.ok(entry, 'pending saved');
  assert.equal(entry.retry_hold, true);
  assert.equal(Date.parse(entry.limited_until) - Date.parse(entry.at), 3600_000);
});

test('pending quota is rebuilt from saved work after restart and still fences launches', { timeout: 8000 }, async (t) => {
  const f = await quotaFixture(t);
  t.mock.method(usageModule, 'machineAccounts', async () => new Promise(() => {}));
  await f.hub.event(limitEvent(f, 'q-restart', future(3600_000)));
  await f.hub.close();
  const hub2 = new Hub({ stateDir: f.stateDir });
  await hub2.init();
  t.after(() => hub2.close());
  assert.ok(quotaPending.fence(hub2, SCOPE));
  assert.equal(quotaPending.fence(hub2, { ...SCOPE, account: 'other' }), null);
});

test('background drain records the quota once, releases the fence and a replay is not charged twice', { timeout: 10000 }, async (t) => {
  const f = await quotaFixture(t);
  const until = future(3 * 3600_000);
  await f.hub.event(limitEvent(f, 'q-drain', until));
  await quotaPending.drain(f.hub, f.thread.id);
  assert.equal(quotaPending.fence(f.hub, SCOPE), null);
  const after = await f.hub.thread(f.thread.id);
  assert.equal(after.pending_quota, undefined);
  const store = JSON.parse(await fs.readFile(path.join(f.stateDir, 'usage.json'), 'utf8'));
  const hold = Object.values(store.agy_third_party)[0].holds.generic;
  assert.equal(hold.limited_until, until);
  // Same observation again under a new delivery id: attributed already, nothing changes.
  const sameAt = after.sessions[0].limit_observed_at;
  await f.hub.event(limitEvent(f, 'q-drain-2', until, { observed_at: sameAt }));
  await quotaPending.drain(f.hub, f.thread.id);
  const again = JSON.parse(await fs.readFile(path.join(f.stateDir, 'usage.json'), 'utf8'));
  assert.deepEqual(Object.values(again.agy_third_party)[0].holds.generic, hold);
  assert.equal((await f.hub.thread(f.thread.id)).pending_quota, undefined);
  // The recorded hold, not the pending fence, now blocks the scope.
  const states = { hub: { reachable: true, accounts: { 'default-gemini': true }, status: { split_quotas: 1, sign_in_generation: 'g1' } } };
  assert.equal((await usageModule.thirdPartyEligibility(f.hub, { ...SCOPE, machines: states })).eligible, false);
});

test('a changed sign-in generation drops the pending reading without recording; an unreachable source keeps it', { timeout: 10000 }, async (t) => {
  const f = await quotaFixture(t);
  await f.hub.event(limitEvent(f, 'q-gen', future(3600_000)));
  const original = f.machine.status.sign_in_generation;
  f.machine.status.sign_in_generation = 'g2';
  usageModule.clearCache(f.hub);
  await quotaPending.drain(f.hub, f.thread.id);
  assert.equal(quotaPending.fence(f.hub, SCOPE), null);
  const store = JSON.parse(await fs.readFile(path.join(f.stateDir, 'usage.json'), 'utf8').catch(() => '{}'));
  assert.equal(Object.values(store.agy_third_party || {}).some(e => e.holds?.generic), false);
  f.machine.status.sign_in_generation = original;
  // Unreachable source: the entry stays fenced with backoff recorded.
  await f.hub.event(limitEvent(f, 'q-down', future(3600_000), { observed_at: new Date().toISOString() }));
  t.mock.method(usageModule, 'machineAccounts', async () => ({ hub: { reachable: false, accounts: {} } }));
  await quotaPending.drain(f.hub, f.thread.id);
  const kept = (await f.hub.thread(f.thread.id)).pending_quota;
  assert.equal(kept.length, 1);
  assert.equal(kept[0].attempts, 1);
  assert.ok(kept[0].next_at);
  assert.ok(quotaPending.fence(f.hub, SCOPE));
});

test('older apparent headroom and an earlier reset cannot clear a newer pending hold', { timeout: 8000 }, async (t) => {
  const f = await quotaFixture(t);
  const older = new Date(Date.now() - 600_000).toISOString();
  const store = path.join(f.stateDir, 'usage.json');
  await fs.writeFile(store, JSON.stringify({ readings: {}, seen: {}, agy_third_party: { [JSON.stringify(['default-gemini', 'hub'])]: {
    account: 'default-gemini', machine: 'hub', sign_in_generation: 'g1', at: older, observed_at: older, state: 'present', valid_windows: 1,
    windows: { week: { at: older, value: { used: 100, resets_at: new Date(Date.now() - 300_000).toISOString() } } }, holds: {}, history: [] } } }));
  usageModule.clearCache(f.hub);
  const states = { hub: { reachable: true, accounts: { 'default-gemini': true }, status: { split_quotas: 1, sign_in_generation: 'g1' } } };
  const fresh = new Date().toISOString();
  const entry = JSON.parse(await fs.readFile(store, 'utf8'));
  Object.values(entry.agy_third_party)[0].at = fresh; Object.values(entry.agy_third_party)[0].observed_at = fresh;
  Object.values(entry.agy_third_party)[0].windows.week.at = fresh;
  await fs.writeFile(store, JSON.stringify(entry));
  usageModule.clearCache(f.hub);
  assert.equal((await usageModule.thirdPartyEligibility(f.hub, { ...SCOPE, machines: states })).eligible, true, 'headroom before the event');
  t.mock.method(usageModule, 'machineAccounts', async () => new Promise(() => {}));
  await f.hub.event(limitEvent(f, 'q-newer', future(5 * 3600_000)));
  const blocked = await usageModule.thirdPartyEligibility(f.hub, { ...SCOPE, machines: states });
  assert.equal(blocked.eligible, false);
  assert.match(blocked.reason, /pending/);
});

test('conflicting model evidence keeps the inline conflict path and saves no pending work', { timeout: 8000 }, async (t) => {
  const f = await quotaFixture(t);
  const thread = await f.hub.thread(f.thread.id);
  thread.sessions[0].model = 'gemini-3-pro';
  await f.hub.save(thread);
  await f.hub.event(limitEvent(f, 'q-conflict', future(3600_000)));
  const saved = await f.hub.thread(f.thread.id);
  assert.equal(saved.pending_quota, undefined);
  assert.match(saved.sessions[0].quota_attribution_error || '', /not attributed/);
});

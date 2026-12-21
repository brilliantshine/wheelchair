'use strict';
const noWsl = { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname };
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { MachineService } = require('../service.js');
const connectors = require('../../connectors');
const { makeTemp } = require('../../test-support/run-dir');

const hubHeader = { 'x-wheelchair-machine-secret': 'correct-secret' };
const readyClaude = 'auto mode on\n❯ Try anything\n';

async function write(file, data, mode) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, data, { mode });
}

async function port() {
  const server = http.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const value = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return value;
}

async function setupService(root, { paneText = readyClaude, serviceOptions = {} } = {}) {
  const state = path.join(root, 'state');
  const secret = path.join(root, 'secret');
  const listen = await port();
  await write(secret, 'correct-secret\n', 0o600);
  await write(path.join(state, 'machine.json'), JSON.stringify({ secret_file: secret, host: '127.0.0.1', port: listen }));
  const instance = new MachineService({
    win: noWsl,
    stateDir: state,
    host: '127.0.0.1',
    port: listen,
    pasteSettleMs: 0,
    submitVerifyTimeoutMs: 20,
    submitVerifyPollMs: 5,
    ...serviceOptions,
  });
  instance.typing = { assertUnattended() {}, hasTakenOver() { return false; }, isActive() { return false; } };
  let currentPane = paneText;
  const tmuxCalls = [];
  let liveSet = new Set(['wc-t-lead']);
  let enterShouldFail = false;
  let pasteShouldFail = false;
  instance.pane = () => currentPane;
  instance.liveTmux = () => liveSet;
  instance.tmux = (args, opts) => {
    tmuxCalls.push({ args, input: opts?.input });
    if (args[0] === 'paste-buffer' && pasteShouldFail) return { ok: false, status: 1, stdout: '', stderr: 'paste failed' };
    if (args[0] === 'send-keys' && args.includes('Enter') && enterShouldFail) return { ok: false, status: 1, stdout: '', stderr: 'enter failed' };
    if (args[0] === 'kill-session') {
      const idx = args.indexOf('-t');
      const target = idx >= 0 ? String(args[idx + 1] || '').replace(/^=/, '') : '';
      if (target) liveSet?.delete(target);
    }
    return { ok: true, status: 0, stdout: '', stderr: '' };
  };
  await instance.listen();
  return {
    instance,
    state,
    base: `http://127.0.0.1:${listen}`,
    tmuxCalls,
    setPane: v => { currentPane = v; },
    setLive: s => { liveSet = s; },
    setEnterFail: v => { enterShouldFail = v; },
    setPasteFail: v => { pasteShouldFail = v; },
    async close() {
      await new Promise(resolve => instance.server.close(resolve));
    },
  };
}

async function api(env, method, endpoint, body, headers = hubHeader) {
  const response = await fetch(`${env.base}${endpoint}`, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

function seedLead(env, overrides = {}) {
  const name = overrides.name || 'wc-t-lead';
  const session = {
    name,
    role: 'lead',
    cli: 'claude',
    account: 'default-claude',
    account_dir: null,
    thread_id: 't',
    token: 'tok-1',
    status: 'ready',
    pane_generation: 1,
    session_instance: 'inst-1',
    worktree: path.dirname(env.state),
    created_at: new Date().toISOString(),
    ...overrides,
  };
  env.instance.sessions[name] = session;
  return session;
}

test('enrollment, Pi/non-lead exclusion, legacy prompt gate, and legacy write fencing', async () => {
  const root = await makeTemp('lead-input-enroll-');
  const env = await setupService(root);
  try {
    seedLead(env);
    seedLead(env, { name: 'wc-t-pi', cli: 'pi', account: 'default-openrouter' });
    seedLead(env, { name: 'wc-t-worker', role: 'worker' });

    // Pi and non-lead are excluded with 501
    assert.equal((await api(env, 'GET', '/v1/lead-input/wc-t-pi')).status, 501);
    assert.equal((await api(env, 'POST', '/v1/lead-input/wc-t-pi/enroll', { enrollment_id: 'e1' })).status, 501);
    assert.equal((await api(env, 'GET', '/v1/lead-input/wc-t-worker')).status, 501);

    // Status before enrollment
    const st0 = await api(env, 'GET', '/v1/lead-input/wc-t-lead');
    assert.equal(st0.status, 200);
    assert.equal(st0.body.protocol, 1);
    assert.equal(st0.body.enrolled, false);
    assert.equal(st0.body.session_instance, 'inst-1');
    assert.equal(st0.body.handoff, 1);

    // Legacy prompt open blocks enrollment until cleared & acknowledged
    await env.instance.hook('wc-t-lead', { type: 'prompt', notification_type: 'permission_prompt' });
    const blockedOpen = await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1' });
    assert.equal(blockedOpen.status, 409);

    // Clear prompt without hub delivery (no hub_url configured -> spooled -> unacked)
    await env.instance.checkPrompt(env.instance.sessions['wc-t-lead']);
    const blockedUnacked = await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1' });
    assert.equal(blockedUnacked.status, 409);

    // A stale hub flag cannot stand in for applying this prompt's durable clear.
    const staleAck = await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1', legacy_prompt_acked: true });
    assert.equal(staleAck.status, 409);
    const relayed = [];
    const hub = http.createServer(async (request, response) => {
      let body = '';
      for await (const chunk of request) body += chunk;
      const event = JSON.parse(body);
      relayed.push(event);
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ applied: event.type === 'prompt-cleared' }));
    });
    await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
    try {
      env.instance.config.hub_url = `http://127.0.0.1:${hub.address().port}`;
      await env.instance.drainSpool('events');
      const open = relayed.find(event => event.type === 'prompt');
      const clear = relayed.find(event => event.type === 'prompt-cleared');
      assert.ok(open.legacy_prompt_id);
      assert.equal(clear.legacy_prompt_id, open.legacy_prompt_id);
    } finally {
      delete env.instance.config.hub_url;
      await new Promise(resolve => hub.close(resolve));
    }
    const enrolled = await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1' });
    assert.equal(enrolled.status, 200);
    assert.equal(enrolled.body.enrolled, true);
    assert.equal(enrolled.body.handoff, 1);

    // Re-querying enrollment with same id succeeds even if prompt_open is true
    env.instance.sessions['wc-t-lead'].prompt_open = true;
    const reEnroll = await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1' });
    assert.equal(reEnroll.status, 200);
    assert.equal(reEnroll.body.enrolled, true);
    assert.equal(reEnroll.body.handoff, 1);
    const stEnrolled = await api(env, 'GET', '/v1/lead-input/wc-t-lead');
    assert.equal(stEnrolled.body.enrolled, true);
    assert.equal(stEnrolled.body.enrollment_id, 'e1');
    assert.equal(stEnrolled.body.handoff, 1);
    env.instance.sessions['wc-t-lead'].prompt_open = false;

    // Legacy submit routes are fenced after enrollment, while read-only lookup remains available
    const legacySubmit = await api(env, 'POST', '/v1/sessions/wc-t-lead/submit', { text: 'hi', submit_id: 's1' });
    assert.equal(legacySubmit.status, 409);
    const managedSubmit = await api(env, 'POST', '/v1/managed-turns/wc-t-lead/submit', { text: 'hi', submit_id: 's1' });
    assert.equal(managedSubmit.status, 409);
    env.instance.sessions['wc-t-lead'].accepted_submits = { s0: { id: 's0', state: 'done', accepted: true } };
    const legacyGet = await api(env, 'GET', '/v1/sessions/wc-t-lead/submit/s0');
    assert.equal(legacyGet.status, 200);
    assert.equal(legacyGet.body.submission.state, 'done');

    // Public session listing omits lead_input
    const listed = await api(env, 'GET', '/v1/sessions');
    assert.equal(listed.status, 200);
    const pub = listed.body.find(s => s.name === 'wc-t-lead');
    assert.equal(Object.hasOwn(pub, 'lead_input'), false);
    assert.equal(pub.session_instance, 'inst-1');
  } finally {
    await env.close();
  }
});

test('handoff read is session-token local, confirms the receipt, and refuses unknown ids', async () => {
  const root = await makeTemp('lead-input-handoff-');
  const env = await setupService(root);
  try {
    const session = seedLead(env);
    const helper = require('../lib/handoff-file');
    const saved = await helper.writeHandoff(env.state, session.name, '[wc:context restart]\n{"thread":"t","slug":"plan"}', 'submit-handoff');
    session.lead_input = { receipts: { 'submit-handoff': { id: 'submit-handoff', session_instance: session.session_instance, pane_generation: 1, enter_attempted: true, handoff: saved.handoff } } };
    const headers = { 'x-wheelchair-session-token': 'tok-1' };
    const result = await api(env, 'POST', '/v1/agent/handoff', { id: saved.handoff.id }, headers);
    assert.equal(result.status, 200);
    assert.equal(result.body.wc_private_handoff, true);
    assert.equal(result.body.essentials.slug, 'plan');
    assert.ok(session.lead_input.receipts['submit-handoff'].handoff.confirmed_at);
    const confirmedAt = session.lead_input.receipts['submit-handoff'].handoff.confirmed_at;
    const repeated = await api(env, 'POST', '/v1/agent/handoff', { id: saved.handoff.id }, headers);
    assert.equal(repeated.status, 200);
    assert.equal(session.lead_input.receipts['submit-handoff'].handoff.confirmed_at, confirmedAt);
    const pathLike = await api(env, 'POST', '/v1/agent/handoff', { id: '../../etc/passwd' }, headers);
    assert.equal(pathLike.status, 409);
    seedLead(env, { name: 'wc-other-lead', token: 'tok-other' });
    const otherToken = await api(env, 'POST', '/v1/agent/handoff', { id: saved.handoff.id }, { 'x-wheelchair-session-token': 'tok-other' });
    assert.equal(otherToken.status, 409);
    session.pane_generation = 2;
    const stalePane = await api(env, 'POST', '/v1/agent/handoff', { id: saved.handoff.id }, headers);
    assert.equal(stalePane.status, 409);
    session.pane_generation = 1;
    const receipt = session.lead_input.receipts['submit-handoff'];
    receipt.handoff.confirmed_at = null; receipt.handoff.state = 'unread';
    assert.equal((await api(env, 'POST', '/v1/agent/handoff', { id: saved.handoff.id }, headers)).status, 200);
    assert.equal(receipt.handoff.confirmed_at, null);
    const unknown = await api(env, 'POST', '/v1/agent/handoff', { id: '123e4567-e89b-42d3-a456-426614174000' }, headers);
    assert.equal(unknown.status, 409);
  } finally { await env.close(); }
});

test('handoff cleanup removes ended folders and old leftovers, and keeps live, starting, switching and unknown state', async () => {
  const root = await makeTemp('lead-input-handoff-cleanup-');
  const env = await setupService(root);
  const exists = file => fs.lstat(file).then(() => true, () => false);
  const old = new Date(Date.now() - 700_000);
  const folder = async (name, files = ['x.json']) => {
    const dir = path.join(env.state, 'handoffs', name);
    await fs.mkdir(dir, { recursive: true });
    for (const file of files) { await fs.writeFile(path.join(dir, file), '{}'); await fs.utimes(path.join(dir, file), old, old); }
    return dir;
  };
  try {
    const live = seedLead(env);
    const liveDir = await folder(live.name, ['orphan.json', '.crash.tmp', 'owned.json']);
    await fs.writeFile(path.join(liveDir, 'new.json'), '{}');
    live.lead_input = { receipts: { sub: { handoff: { file: path.join(liveDir, 'owned.json') } } } };
    const ended = { status: 'ended', ended_at: new Date().toISOString() };
    for (const name of ['wc-ended', 'wc-pane', 'wc-starting']) env.instance.sessions[name] = { name, ...ended };
    env.instance.sessions['wc-switching'] = { name: 'wc-switching', status: 'switching' };
    env.instance.startingNames.set('wc-starting', true);
    const gone = [await folder('wc-ended'), await folder('wc-no-record')];
    const kept = [await folder('wc-pane', []), await folder('wc-starting', []), await folder('wc-switching', [])];
    const outside = path.join(root, 'outside');
    await fs.mkdir(outside); await fs.writeFile(path.join(outside, 'keep.json'), '{}'); await fs.utimes(path.join(outside, 'keep.json'), old, old);
    await fs.symlink(outside, path.join(env.state, 'handoffs', 'wc-link'));

    await env.instance.sweepHandoffs(null);
    for (const dir of [...gone, ...kept, path.join(liveDir, 'orphan.json')]) assert.equal(await exists(dir), true, `unknown panes: ${dir}`);

    const logs = [];
    env.instance.log = message => logs.push(String(message));
    const panes = new Set([live.name, 'wc-pane']);
    const rm = fs.rm;
    fs.rm = async (target, options) => { if (target === gone[0]) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return rm(target, options); };
    try { await env.instance.sweepHandoffs(panes); } finally { fs.rm = rm; }
    assert.equal(await exists(gone[0]), true);
    assert.deepEqual(logs, ['handoff cleanup failed wc-ended: EBUSY']);
    await env.instance.sweepHandoffs(panes);
    for (const dir of gone) assert.equal(await exists(dir), false, dir);
    for (const dir of kept) assert.equal(await exists(dir), true, dir);
    assert.deepEqual((await fs.readdir(liveDir)).sort(), ['new.json', 'owned.json']);
    assert.equal(await exists(path.join(outside, 'keep.json')), true);

    await rm(path.join(env.state, 'handoffs'), { recursive: true });
    await fs.mkdir(path.join(outside, 'wc-ended'));
    await fs.symlink(outside, path.join(env.state, 'handoffs'));
    await env.instance.sweepHandoffs(panes);
    assert.equal(await exists(path.join(outside, 'wc-ended')), true);
  } finally { await env.close(); }
});

test('each handoff read state reaches the hook completion once, and a duplicate or late completion cannot change it', async () => {
  const root = await makeTemp('lead-input-handoff-states-');
  const env = await setupService(root);
  const adapter = connectors.machine('claude');
  const original = adapter.leadInputCompletion;
  adapter.leadInputCompletion = (_session, event) => ({ disposition: 'complete', turn_id: event.turn_id });
  try {
    const session = seedLead(env);
    await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e' });
    const { writeHandoff } = require('../lib/handoff-file');
    const spoil = {
      read: receipt => { receipt.handoff.confirmed_at = new Date().toISOString(); },
      unread: () => {},
      missing: receipt => fs.rm(receipt.handoff.file),
      changed: receipt => fs.appendFile(receipt.handoff.file, 'x'),
      unreadable: async receipt => { await fs.rm(receipt.handoff.file); await fs.mkdir(receipt.handoff.file); },
    };
    for (const [state, prepare] of Object.entries(spoil)) {
      const { handoff } = await writeHandoff(env.state, session.name, '[wc:context restart]\n{"thread":"t"}');
      const receipt = session.lead_input.receipts[state] = { id: state, kind: 'context', session_instance: 'inst-1', pane_generation: 1,
        account: 'default-claude', disposition: 'accepted', turn_id: `turn-${state}`, turn_state: 'active', handoff };
      await prepare(receipt);
      const event = { type: 'turn-ended', turn_id: receipt.turn_id };
      await env.instance.hook(session.name, { ...event, source_id: `one-${state}` });
      assert.deepEqual(receipt.completion.handoff, { id: state, state });
      const first = receipt.completion.delivery_id;
      await env.instance.hook(session.name, { ...event, source_id: `one-${state}` });
      assert.equal(receipt.completion.delivery_id, first, 'a duplicate keeps the saved completion');
      receipt.handoff.confirmed_at = state === 'read' ? null : new Date().toISOString();
      await env.instance.hook(session.name, { ...event, source_id: `late-${state}` });
      assert.deepEqual(receipt.completion.handoff, { id: state, state });
      const lookup = await api(env, 'GET', `/v1/lead-input/wc-t-lead/receipts/${state}`);
      assert.deepEqual(lookup.body.handoff, { id: state, state });
    }
  } finally { adapter.leadInputCompletion = original; await env.close(); }
});

test('C1: a structured Stop before the receipt has a turn id reports the read once, and never takes another message\'s turn', async () => {
  const env = await setupService(await makeTemp('lead-input-handoff-c1-'));
  try {
    const session = seedLead(env);
    const accepted = { disposition: 'accepted', turn_state: 'active', account: 'default-claude', pane_generation: 1 };
    session.lead_input = { enrolled: true, receipts: {
      c1: { ...accepted, disposition: 'pending', turn_state: undefined, id: 'c1', turn_id: null, text: 'pointer', boundary: { unbound: true }, handoff: { id: 'file-uuid', file: '/unused-after-read', digest: '', confirmed_at: new Date().toISOString() } },
      other: { ...accepted, id: 'other', turn_id: 'turn-other' },
    } };
    const { c1, other } = session.lead_input.receipts;
    const { prepareStructuredCompletion } = require('../lib/structured-turns');
    const stop = turn_id => prepareStructuredCompletion(env.instance, session,
      { session_id: 'thread-c1', turn_id, file: '/tmp/c1.jsonl', outcome: 'success', answer: 'done' },
      { adapter, defaultAccount: () => 'default-claude' });
    const seen = [];
    // The adapter binds a boundary it is given; the receipt's own must stay untouched.
    const adapter = { leadInputEvidence: async (sess, receipt) => { seen.push({ sess, receipt }); receipt.boundary.unbound = false; return { disposition: 'accepted', turn_id: 'turn-c1' }; } };

    const unrelated = await stop('turn-other');
    assert.equal(unrelated.handoff, undefined);
    assert.equal(other.completion.delivery_id, unrelated.delivery_id);
    assert.equal(c1.completion, undefined);
    assert.equal(c1.handoff.state, undefined);

    const event = await stop('turn-c1');
    assert.deepEqual(event.handoff, { id: 'c1', state: 'read' });
    assert.equal(seen.at(-1).sess.codex_thread_id, 'thread-c1');
    assert.equal(seen.at(-1).sess.source_transcript, '/tmp/c1.jsonl');
    assert.equal(c1.boundary.unbound, true, 'the receipt\'s own boundary is not mutated');
    assert.equal(c1.disposition, 'pending', 'the receipt poll, not the Stop, accepts it');
    assert.equal((await stop('turn-c1')).delivery_id, event.delivery_id);

    // Receipt poll: a receipt that learns its turn afterwards takes the same saved completion.
    Object.assign(c1, { disposition: 'accepted', turn_id: 'turn-c1', turn_state: 'active' }); delete c1.completion;
    session.hook_transport = 'structured-stop';
    const lookup = await api(env, 'GET', '/v1/lead-input/wc-t-lead/receipts/c1');
    assert.equal(lookup.body.completion.delivery_id, event.delivery_id);
    assert.deepEqual(lookup.body.completion.handoff, { id: 'c1', state: 'read' });
  } finally { await env.close(); }
});

test('handoff read refuses symlinked, changed, missing and unreadable files', async () => {
  const root = await makeTemp('lead-input-handoff-file-refusals-'); const env = await setupService(root);
  try {
    const session = seedLead(env); const helper = require('../lib/handoff-file');
    const headers = { 'x-wheelchair-session-token': 'tok-1' };
    for (const mode of ['symlink', 'changed', 'missing', 'unreadable']) {
      const saved = await helper.writeHandoff(env.state, session.name, `[wc:context restart]\n{"mode":"${mode}"}`);
      const filename = saved.handoff.file;
      if (mode === 'symlink') { await fs.unlink(filename); await fs.symlink(path.join(root, 'target'), filename); }
      if (mode === 'changed') await fs.writeFile(filename, 'changed');
      if (mode === 'missing') await fs.unlink(filename);
      if (mode === 'unreadable') await fs.chmod(filename, 0);
      session.lead_input = { receipts: { [`submit-${mode}`]: { id: `submit-${mode}`, session_instance: session.session_instance, pane_generation: 1, enter_attempted: true, handoff: saved.handoff } } };
      const result = await api(env, 'POST', '/v1/agent/handoff', { id: saved.handoff.id }, headers);
      assert.equal(result.status, 409, mode);
    }
  } finally { await env.close(); }
});

test('handoff submit rejects non-context text with 400 and marks malformed context permanently', async () => {
  const root = await makeTemp('lead-input-handoff-refusal-');
  const env = await setupService(root);
  try {
    const session = seedLead(env);
    await api(env, 'POST', `/v1/lead-input/${session.name}/enroll`, { enrollment_id: 'handoff-enroll' });
    const before = env.tmuxCalls.length;
    const invalid = await api(env, 'POST', `/v1/lead-input/${session.name}/submit`, {
      id: 'invalid-handoff', text: 'do not type', kind: 'context', intent: 'ordinary', handoff: 1,
      pane_generation: 1, session_instance: session.session_instance, account: session.account,
    });
    assert.equal(invalid.status, 400);
    assert.equal(env.tmuxCalls.length, before);
    assert.equal(await fs.stat(path.join(env.state, 'handoffs')).then(() => true, () => false), false);
    const badKind = await api(env, 'POST', `/v1/lead-input/${session.name}/submit`, {
      id: 'wrong-kind-handoff', text: '[wc:context restart]\n{}', kind: 'ordinary', intent: 'ordinary', handoff: 1,
      pane_generation: 1, session_instance: session.session_instance, account: session.account,
    });
    assert.equal(badKind.status, 400);
    assert.equal(Object.hasOwn(session.lead_input.receipts, 'wrong-kind-handoff'), false);
    const malformed = await api(env, 'POST', `/v1/lead-input/${session.name}/submit`, {
      id: 'malformed-handoff', text: '[wc:context restart]\n{bad json}', kind: 'context', intent: 'ordinary', handoff: 1,
      pane_generation: 1, session_instance: session.session_instance, account: session.account,
    });
    assert.equal(malformed.status, 200);
    assert.equal(malformed.body.disposition, 'no_effect');
    assert.equal(malformed.body.permanent, true);
    assert.equal(malformed.body.reason, 'handoff_invalid');
    assert.equal(env.tmuxCalls.length, before);
  } finally { await env.close(); }
});

test('handoff file is deferred across three refusals, then one successful attempt writes once', async () => {
  const root = await makeTemp('lead-input-handoff-orphans-');
  const env = await setupService(root);
  const adapter = connectors.machine('claude'); const oldComposer = adapter.leadInputComposer; const oldBoundary = adapter.leadInputBoundary;
  adapter.leadInputComposer = () => ({ focused: true, empty: true });
  adapter.leadInputBoundary = () => ({ kind: 'file', offset: 0, dev: 1, ino: 1, cli_session_id: 'test' });
  try {
    const session = seedLead(env);
    await api(env, 'POST', `/v1/lead-input/${session.name}/enroll`, { enrollment_id: 'handoff-enroll' });
    const body = { id: 'same-handoff-id', text: '[wc:context restart]\n{"thread":"t","payload":"private context"}', kind: 'context', intent: 'ordinary', handoff: 1,
      pane_generation: 1, session_instance: session.session_instance, account: session.account };
    let fingerprint;
    for (const refusal of [{ status: 'starting' }, { status: 'ready', compacting: true }, { status: 'ready', compacting: false, prompt_open: true }]) {
      Object.assign(session, { status: refusal.status, compacting: Boolean(refusal.compacting), prompt_open: Boolean(refusal.prompt_open) });
      const refused = await api(env, 'POST', `/v1/lead-input/${session.name}/submit`, body);
      assert.equal(refused.status, 200);
      assert.equal(refused.body.disposition, 'no_effect');
      fingerprint ||= session.lead_input.receipts[body.id].text_fingerprint;
      assert.equal(session.lead_input.receipts[body.id].text_fingerprint, fingerprint);
      assert.equal(await fs.stat(path.join(env.state, 'handoffs', session.name)).then(() => true, () => false), false);
    }
    Object.assign(session, { status: 'ready', compacting: false, prompt_open: false });
    const sent = await api(env, 'POST', `/v1/lead-input/${session.name}/submit`, body);
    assert.equal(sent.status, 200);
    assert.ok(sent.body.handoff, JSON.stringify({ result: sent.body, rec: session.lead_input.receipts[body.id] }));
    const files = await fs.readdir(path.join(env.state, 'handoffs', session.name));
    const fileId = session.lead_input.receipts[body.id].handoff.id;
    assert.deepEqual(files.filter(file => file.endsWith('.json')), [`${fileId}.json`]);
    const resent = await api(env, 'POST', `/v1/lead-input/${session.name}/submit`, body);
    assert.equal(resent.status, 200);
    assert.equal(resent.body.handoff.id, sent.body.handoff.id);
    assert.deepEqual((await fs.readdir(path.join(env.state, 'handoffs', session.name))).filter(file => file.endsWith('.json')), files.filter(file => file.endsWith('.json')));
    const rec = session.lead_input.receipts[body.id];
    assert.equal(rec.text_fingerprint, fingerprint);
    assert.match(rec.text, /session handoff-read/);
    assert.doesNotMatch(rec.text, /private context/);
    const legacy = { ...rec, id: 'pre-update-handoff', text: body.text, disposition: 'accepted', handoff: undefined };
    delete legacy.handoff; delete legacy.handoff_requested;
    session.lead_input.receipts[legacy.id] = legacy;
    const oldResend = await api(env, 'POST', `/v1/lead-input/${session.name}/submit`, { ...body, id: legacy.id });
    assert.equal(oldResend.status, 200);
    assert.equal(Object.hasOwn(oldResend.body, 'handoff'), false);
    assert.equal(legacy.text, body.text);
    assert.deepEqual((await fs.readdir(path.join(env.state, 'handoffs', session.name))).filter(file => file.endsWith('.json')), files.filter(file => file.endsWith('.json')));
    rec.disposition = 'accepted'; rec.turn_state = 'ended'; rec.enter_attempted = true;
    const plainBody = { ...body, id: 'plain-no-handoff' }; delete plainBody.handoff;
    const plain = await api(env, 'POST', `/v1/lead-input/${session.name}/submit`, plainBody);
    assert.equal(plain.status, 200, JSON.stringify(plain));
    assert.equal(session.lead_input.receipts[plainBody.id].text, body.text);
    assert.ok(env.tmuxCalls.some(call => call.args[0] === 'load-buffer' && call.input === body.text));
  } finally { adapter.leadInputComposer = oldComposer; adapter.leadInputBoundary = oldBoundary; await env.close(); }
});

test('a handoff that cannot be saved, or is gone or changed on retry, is refused for good with nothing typed', async () => {
  const adapter = connectors.machine('claude'); const oldComposer = adapter.leadInputComposer; const oldBoundary = adapter.leadInputBoundary;
  adapter.leadInputComposer = () => ({ focused: true, empty: true });
  adapter.leadInputBoundary = () => ({ kind: 'file', offset: 0, dev: 1, ino: 1, cli_session_id: 'test' });
  try {
    for (const reason of ['handoff_write_failed', 'handoff_missing', 'handoff_changed']) {
      const env = await setupService(await makeTemp('lead-input-handoff-gone-'));
      try {
        const session = seedLead(env);
        await api(env, 'POST', `/v1/lead-input/${session.name}/enroll`, { enrollment_id: 'handoff-gone' });
        const body = { id: 'gone', text: '[wc:context restart]\n{"thread":"t","payload":"private context"}', kind: 'context', intent: 'ordinary', handoff: 1,
          pane_generation: 1, session_instance: session.session_instance, account: session.account };
        const submit = () => api(env, 'POST', `/v1/lead-input/${session.name}/submit`, body);
        if (reason === 'handoff_write_failed') await fs.writeFile(path.join(env.state, 'handoffs'), 'not a folder');
        else {
          env.setPasteFail(true); await submit(); env.setPasteFail(false);
          const { file } = session.lead_input.receipts.gone.handoff;
          if (reason === 'handoff_missing') await fs.unlink(file); else await fs.writeFile(file, 'changed');
        }
        const before = env.tmuxCalls.filter(call => ['load-buffer', 'paste-buffer', 'send-keys'].includes(call.args[0])).length;
        for (let attempt = 0; attempt < 2; attempt++) {
          const refused = await submit();
          assert.equal(refused.body.disposition, 'no_effect', reason);
          assert.equal(refused.body.permanent, true, reason);
          assert.equal(refused.body.reason, reason);
        }
        assert.equal(env.tmuxCalls.filter(call => ['load-buffer', 'paste-buffer', 'send-keys'].includes(call.args[0])).length, before, `${reason} types nothing`);
        assert.ok(!env.tmuxCalls.some(call => String(call.input || '').includes('private context')), 'the full text is never typed');
      } finally { await env.close(); }
    }
  } finally { adapter.leadInputComposer = oldComposer; adapter.leadInputBoundary = oldBoundary; }
});

test('handoff buffered retry after service restart reuses the persisted file and prompt', async () => {
  const root = await makeTemp('lead-input-handoff-restart-'); let env = await setupService(root);
  const adapter = connectors.machine('claude'); const oldComposer = adapter.leadInputComposer; const oldBoundary = adapter.leadInputBoundary;
  adapter.leadInputComposer = () => ({ focused: true, empty: true });
  adapter.leadInputBoundary = () => ({ kind: 'file', offset: 0, dev: 1, ino: 1, cli_session_id: 'test' });
  try {
    const session = seedLead(env);
    await api(env, 'POST', `/v1/lead-input/${session.name}/enroll`, { enrollment_id: 'handoff-restart' });
    const body = { id: 'restart-handoff-id', text: '[wc:context restart]\n{"thread":"restart","payload":"private"}', kind: 'context', intent: 'ordinary', handoff: 1,
      pane_generation: 1, session_instance: session.session_instance, account: session.account };
    env.setPasteFail(true);
    const first = await api(env, 'POST', `/v1/lead-input/${session.name}/submit`, body);
    assert.equal(first.status, 200);
    assert.equal(first.body.disposition, 'no_effect');
    assert.ok(session.lead_input.receipts[body.id].handoff);
    const fileId = session.lead_input.receipts[body.id].handoff.id;
    const prompt = session.lead_input.receipts[body.id].handoff.prompt;
    await env.close();
    env = await setupService(root);
    const restarted = env.instance.sessions[session.name];
    assert.ok(restarted?.lead_input?.receipts?.[body.id]);
    env.setPasteFail(false);
    const retry = await api(env, 'POST', `/v1/lead-input/${session.name}/submit`, body);
    assert.equal(retry.status, 200);
    assert.equal(restarted.lead_input.receipts[body.id].handoff.id, fileId);
    assert.equal(restarted.lead_input.receipts[body.id].handoff.prompt, prompt);
    assert.equal((await fs.readdir(path.join(env.state, 'handoffs', session.name))).filter(file => file.endsWith('.json')).length, 1);
  } finally { adapter.leadInputComposer = oldComposer; adapter.leadInputBoundary = oldBoundary; await env.close(); }
});

test('receipts: command refusal, buffered Enter-only retry, send_now->ordinary retry, and finalize fence', async () => {
  const root = await makeTemp('lead-input-receipts-');
  const env = await setupService(root);
  const adapter = connectors.machine('claude');
  const origComposer = adapter.leadInputComposer;
  const origBoundary = adapter.leadInputBoundary;
  const origEvidence = adapter.leadInputEvidence;
  const origTurn = adapter.leadInputTurn;

  let composerState = { focused: true, empty: true };
  let boundaryState = { file: 'log.jsonl', offset: 100 };
  let evidenceState = { disposition: 'pending' };
  let turnState = { turn_id: 'turn-active-1', turn_state: 'active' };

  adapter.leadInputComposer = () => composerState;
  adapter.leadInputBoundary = () => boundaryState;
  adapter.leadInputEvidence = () => evidenceState;
  adapter.leadInputTurn = () => turnState;

  try {
    seedLead(env);
    await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1' });
    env.tmuxCalls.length = 0;

    // 1. Absent lookup
    const abs = await api(env, 'GET', '/v1/lead-input/wc-t-lead/receipts/r-missing');
    assert.equal(abs.status, 200);
    assert.equal(abs.body.disposition, 'absent');

    // 2. Permanent provider-local command refusal
    const cmdRef = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'r-cmd', text: '/compact', kind: 'user',
      pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'ordinary',
    });
    assert.equal(cmdRef.status, 200);
    assert.equal(cmdRef.body.disposition, 'no_effect');
    assert.equal(cmdRef.body.permanent, true);
    assert.equal(cmdRef.body.reason, 'provider_local_command');
    assert.deepEqual(env.tmuxCalls, []);

    // 3. Stale pane_generation rejected before paste
    const stale = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'r-stale', text: 'hello', kind: 'user',
      pane_generation: 2, session_instance: 'inst-1', account: 'default-claude', intent: 'ordinary',
    });
    assert.equal(stale.status, 409);

    // 4. Send now paste succeeds, Enter fails -> buffered draft
    env.setEnterFail(true);
    composerState = { focused: true, empty: true };
    const origPaste = env.instance.tmux;
    env.instance.tmux = (args, opts) => {
      if (args[0] === 'paste-buffer') composerState = { focused: true, empty: false, pasteIndicator: true, draft: 'steer me' };
      return origPaste(args, opts);
    };
    const buf = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'r-steer', text: 'steer me', kind: 'user',
      pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'send_now', turn_id: 'turn-active-1',
    });
    assert.equal(buf.status, 200);
    assert.equal(buf.body.disposition, 'buffered');

    // With foreign draft text, Enter-only retry refuses to press Enter
    env.setEnterFail(false);
    composerState = { focused: true, empty: false, draft: 'something else' };
    const badDraft = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'r-steer', text: 'steer me', kind: 'user',
      pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'ordinary', retry: true,
    });
    assert.equal(badDraft.body.disposition, 'buffered');
    assert.equal(badDraft.body.reason, 'draft_unverified');

    // Retry conversion requires confirmed predecessor completion
    composerState = { focused: true, empty: false, draft: 'steer me' };
    const stillActiveRetry = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'r-steer', text: 'steer me', kind: 'user',
      pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'ordinary', retry: true,
    });
    assert.equal(stillActiveRetry.body.disposition, 'buffered');
    assert.equal(stillActiveRetry.body.reason, 'predecessor_turn_unsettled');
    assert.equal(env.instance.sessions['wc-t-lead'].lead_input.receipts['r-steer'].intent, 'send_now');

    // With verified full draft and retry: true after original turn ended -> Enter-only ordinary retry succeeds
    turnState = { turn_id: null, turn_state: 'ended' };
    evidenceState = { disposition: 'accepted', turn_id: 'turn-2', turn_state: 'active', transcript_record: { uuid: 'u2' } };
    const pastesBefore = env.tmuxCalls.filter(c => c.args[0] === 'paste-buffer').length;
    const retried = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'r-steer', text: 'steer me', kind: 'user',
      pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'ordinary', retry: true,
    });
    assert.equal(retried.status, 200);
    assert.equal(retried.body.disposition, 'accepted');
    assert.equal(retried.body.turn_id, 'turn-2');
    assert.equal(env.tmuxCalls.filter(c => c.args[0] === 'paste-buffer').length, pastesBefore);
    assert.equal(env.instance.sessions['wc-t-lead'].lead_input.receipts['r-steer'].initial_intent, 'send_now');

    // 5. Finalize absent ID writes unsent fence and blocks late submit
    const fin = await api(env, 'POST', '/v1/lead-input/wc-t-lead/receipts/r-late/finalize', {});
    assert.equal(fin.status, 200);
    assert.equal(fin.body.disposition, 'unsent');
    const lateSubmit = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'r-late', text: 'late', kind: 'user',
      pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'ordinary',
    });
    assert.equal(lateSubmit.status, 409);

    // 6. Idle boundary equality guard on first POST
    composerState = { focused: true, empty: true };
    boundaryState = { file: 'log.jsonl', offset: 200 };
    const badBoundary = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'r-idle-mismatch', text: 'hello', kind: 'user',
      pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'ordinary',
      idle_boundary: { file: 'log.jsonl', offset: 100 },
    });
    assert.equal(badBoundary.status, 200);
    assert.equal(badBoundary.body.disposition, 'no_effect');
    assert.equal(badBoundary.body.reason, 'intended_boundary_changed');
  } finally {
    adapter.leadInputComposer = origComposer;
    adapter.leadInputBoundary = origBoundary;
    adapter.leadInputEvidence = origEvidence;
    adapter.leadInputTurn = origTurn;
    await env.close();
  }
});

test('atomic completion prepare, replay, continued-stop retirement, and limit expiry anchor', async () => {
  const root = await makeTemp('lead-input-comp-');
  const env = await setupService(root);
  const adapter = connectors.machine('claude');
  const origComp = adapter.leadInputCompletion;
  let compResult = { disposition: 'continued', reason: 'parallel_hook' };
  adapter.leadInputCompletion = () => compResult;

  try {
    const s = seedLead(env);
    await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1' });
    s.lead_input.receipts['r1'] = {
      id: 'r1', kind: 'user', initial_intent: 'ordinary', intent: 'ordinary',
      session_instance: 'inst-1', pane_generation: 1, account: 'default-claude',
      text_fingerprint: 'fp', disposition: 'accepted', permanent: false,
      turn_id: 'turn-1', turn_state: 'active', created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    s.lead_input.active_turn_id = 'turn-1';

    // 1. Continued Stop is retired and ignored; replay stays ignored
    const cont = await env.instance.hook('wc-t-lead', { type: 'turn-ended', source_id: 'src-1', turn_id: 'turn-1' });
    assert.equal(cont.ignored, true);
    assert.ok(s.lead_input.retired_candidates['src-1']);
    compResult = { disposition: 'terminal', turn_id: 'turn-1' };
    const contReplay = await env.instance.hook('wc-t-lead', { type: 'turn-ended', source_id: 'src-1', turn_id: 'turn-1' });
    assert.equal(contReplay.ignored, true);

    // 2. Terminal limit-hit anchors limited_until to original observation time and replays identically
    const oldObs = '2026-01-01T00:00:00.000Z';
    compResult = { disposition: 'terminal', turn_id: 'turn-1', reading: { reached: true, five_hour: { used: 100, resets_at: '2026-01-01T02:00:00.000Z' }, week: null } };
    await env.instance.hook('wc-t-lead', { type: 'limit-hit', source_id: 'src-2', turn_id: 'turn-1', observed_at: oldObs }, { deliveryId: 'deliv-2', receivedAt: oldObs });
    const prepared = s.lead_input.prepared_completions['src-2'];
    assert.ok(prepared);
    assert.equal(prepared.delivery_id, 'deliv-2');
    assert.equal(prepared.event.receipt_turn_id, 'turn-1');
    assert.equal(prepared.event.limited_until, '2026-01-01T02:00:00.000Z');
    assert.equal(s.lead_input.receipts['r1'].turn_state, 'ended');
    const seqBefore = s.turn_end_seq;

    // Replay same source_id: must not allocate a new turn_end_seq
    await env.instance.hook('wc-t-lead', { type: 'limit-hit', source_id: 'src-2', turn_id: 'turn-1' });
    assert.equal(s.turn_end_seq, seqBefore);
  } finally {
    adapter.leadInputCompletion = origComp;
    await env.close();
  }
});

test('archive, switch, compact, and consultation admission guards + discovered stop', async () => {
  const root = await makeTemp('lead-input-guards-');
  const env = await setupService(root);
  try {
    const s = seedLead(env, { project_lead: true, project_dir: path.dirname(env.state) });
    await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1' });

    // Place a buffered unsubmitted receipt
    s.lead_input.receipts['r-buf'] = {
      id: 'r-buf', kind: 'user', initial_intent: 'ordinary', intent: 'ordinary',
      session_instance: 'inst-1', pane_generation: 1, account: 'default-claude',
      text_fingerprint: 'fp', disposition: 'buffered', permanent: false, enter_attempted: false,
      turn_id: null, turn_state: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };

    // Archive, switch, compact, and consultation must all refuse (409) while unsettled
    const arch = await api(env, 'POST', '/v1/archive', { thread_id: 't' });
    assert.equal(arch.status, 409);
    assert.equal(env.instance.closingThreads.has('t'), false);

    const sw = await api(env, 'POST', '/v1/sessions/wc-t-lead/switch', {
      switch_id: 'sw1', account: { id: 'default-claude', dir: null }, model: null, project: path.basename(path.dirname(env.state)), project_dir: path.dirname(env.state), project_lead: true,
    });
    assert.equal(sw.status, 409);

    const cmp = await api(env, 'POST', '/v1/sessions/wc-t-lead/compact', {});
    assert.equal(cmp.status, 409);

    const consBlocked = await api(env, 'POST', '/v1/lead-input/wc-t-lead/consultation', {
      request_id: 'c1', text: 'secret question', deadline: Date.now() + 10000, pane_generation: 1, session_instance: 'inst-1',
    });
    assert.equal(consBlocked.status, 409);

    // Discovered pane loss finalizes unsubmitted buffered draft as unsent and stops session
    env.setLive(new Set());
    await env.instance.reconcileLostLeadPanes();
    assert.equal(s.status, 'stopped');
    assert.equal(s.lead_input.receipts['r-buf'].disposition, 'unsent');

    // Re-ready session with no unsettled receipt allows consultation and keeps text out of sessions.json
    s.status = 'ready';
    env.setLive(new Set([s.name]));
    env.setPane('❯\nauto mode on\n');
    const origTmux = env.instance.tmux;
    env.instance.tmux = (args, opts) => {
      if (args[0] === 'paste-buffer') env.setPane('❯ secret question\nauto mode on\n');
      return origTmux(args, opts);
    };
    const consOk = await api(env, 'POST', '/v1/lead-input/wc-t-lead/consultation', {
      request_id: 'c2', text: 'secret question', deadline: Date.now() + 10000, pane_generation: 1, session_instance: 'inst-1',
    });
    env.instance.tmux = origTmux;
    assert.equal(consOk.status, 200);
    const savedRaw = await fs.readFile(path.join(env.state, 'sessions.json'), 'utf8');
    assert.equal(savedRaw.includes('secret question'), false);
  } finally {
    await env.close();
  }
});

test('stop serialization with in-flight writer, stale compaction fence, archive upload race, and restart recovery', async () => {
  const root = await makeTemp('lead-input-races-');
  const env = await setupService(root);
  try {
    const s = seedLead(env);
    await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1' });

    // 1. Archive refuses before destroying an open upload stream when receipt is unsettled
    s.lead_input.receipts['r-open'] = {
      id: 'r-open', kind: 'user', initial_intent: 'ordinary', intent: 'ordinary',
      session_instance: 'inst-1', pane_generation: 1, account: 'default-claude',
      text_fingerprint: 'fp', disposition: 'pending', permanent: false, enter_attempted: true,
      turn_id: null, turn_state: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    let uploadDestroyed = false;
    env.instance.uploadRequests.set('t', new Set([{ destroy() { uploadDestroyed = true; } }]));
    const archBlocked = await api(env, 'POST', '/v1/archive', { thread_id: 't' });
    assert.equal(archBlocked.status, 409);
    assert.equal(uploadDestroyed, false);
    env.instance.uploadRequests.clear();

    // 2. Stale compaction watcher clearCompactionInput cannot write over a queued draft or after compaction ends
    env.tmuxCalls.length = 0;
    s.compacting = { started_at: 12345, baseline_size: 0, cancelling: false, error: null };
    assert.equal(env.instance.clearCompactionInput('wc-t-lead', 12345), false); // blocked by r-open
    assert.equal(env.instance.clearCompactionInput('wc-t-lead', 99999), false); // stale started_at
    assert.equal(env.tmuxCalls.length, 0);
    s.compacting = null;

    // 3. Restart preserves receipts and session_instance from sessions.json
    await env.instance.persistSessions();
    const listen2 = await port();
    const restarted = new MachineService({
      win: noWsl,
      stateDir: env.state,
      host: '127.0.0.1',
      port: listen2,
    });
    restarted.liveTmux = () => new Set(['wc-t-lead']);
    restarted.pane = () => readyClaude;
    await restarted.listen();
    try {
      const rGet = await api({ base: `http://127.0.0.1:${listen2}` }, 'GET', '/v1/lead-input/wc-t-lead/receipts/r-open');
      assert.equal(rGet.status, 200);
      assert.equal(rGet.body.disposition, 'pending');
      assert.equal(rGet.body.session_instance, 'inst-1');
    } finally {
      await new Promise(resolve => restarted.server.close(resolve));
    }

    // 4. Stop serializes with an in-flight writer and a second writer arriving during stop cleanup
    let releaseWriter;
    const writerEntered = new Promise(resolve => {
      env.instance.withSessionLock('wc-t-lead', async () => {
        resolve();
        await new Promise(r => { releaseWriter = r; });
      });
    });
    await writerEntered;
    const stopPromise = env.instance.stop('wc-t-lead');
    const secondWriter = api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'r-during-stop', text: 'late', kind: 'user',
      pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'ordinary',
    });
    releaseWriter();
    await stopPromise;
    const secondRes = await secondWriter;
    assert.equal(secondRes.status, 200);
    assert.equal(secondRes.body.disposition, 'no_effect');
    assert.equal(secondRes.body.reason, 'session_not_ready');
    // pending (enter_attempted: true) stays pending on stop (pane loss alone cannot settle it)
    assert.equal(s.lead_input.receipts['r-open'].disposition, 'pending');
  } finally {
    await env.close();
  }
});

test('Codex adapter route acceptance with simulated rollout UserMessage and restart, plus paste_possible and pre-Enter/Enter-failure guards', async () => {
  const root = await makeTemp('lead-input-codex-guards-');
  const env = await setupService(root, { paneText: '› Ask Codex to do anything\n' });
  const codex = connectors.machine('codex');
  const origComposer = codex.leadInputComposer;
  const origBoundary = codex.leadInputBoundary;
  const origEvidence = codex.leadInputEvidence;
  const origTurn = codex.leadInputTurn;

  const rolloutPath = path.join(root, 'codex-rollout.jsonl');
  await fs.writeFile(rolloutPath, `${JSON.stringify({ type: 'session_meta', payload: { id: 'thread-1' } })}\n`);
  let composerState = { focused: true, empty: true };
  let turnState = { turn_id: null, turn_state: 'ended' };

  codex.leadInputComposer = () => composerState;
  codex.leadInputBoundary = () => ({ file: rolloutPath, offset: 0 });
  codex.leadInputEvidence = async (session, receipt) => {
    const raw = await fs.readFile(rolloutPath, 'utf8');
    const lines = raw.trim().split('\n').filter(Boolean).map(l => JSON.parse(l));
    const userMsg = lines.find(l => l.type === 'event_msg' && l.payload?.type === 'user_message' && l.payload?.message === receipt.text);
    if (!userMsg) return { disposition: 'pending' };
    return { disposition: 'accepted', turn_id: 'codex-turn-1', turn_state: 'active', transcript_record: userMsg };
  };
  codex.leadInputTurn = () => turnState;

  try {
    const s = seedLead(env, {
      name: 'wc-t-codex',
      cli: 'codex',
      account: 'default-gpt',
      codex_thread_id: 'thread-1',
      source_transcript: rolloutPath,
    });
    env.setLive(new Set(['wc-t-codex']));
    await api(env, 'POST', '/v1/lead-input/wc-t-codex/enroll', { enrollment_id: 'e-codex' });

    // 1. Submit via Codex route; rollout UserMessage not written yet -> pending, persists receipt.text
    const origTmux = env.instance.tmux;
    env.instance.tmux = (args, opts) => {
      if (args[0] === 'paste-buffer') {
        composerState = { focused: true, empty: false, pasteIndicator: true, draft: 'codex prompt' };
        env.setPane('› codex prompt\n');
      }
      if (args[0] === 'send-keys' && args.includes('Enter')) {
        composerState = { focused: true, empty: true };
        env.setPane('› Ask Codex to do anything\n');
      }
      return origTmux(args, opts);
    };
    const sub = await api(env, 'POST', '/v1/lead-input/wc-t-codex/submit', {
      id: 'r-codex-1', text: 'codex prompt', kind: 'user',
      pane_generation: 1, session_instance: 'inst-1', account: 'default-gpt', intent: 'ordinary',
    });
    assert.equal(sub.status, 200);
    assert.equal(sub.body.disposition, 'pending');
    assert.equal(s.lead_input.receipts['r-codex-1'].text, 'codex prompt');

    // Restart machine, write rollout UserMessage, and reconcile via GET /receipts/:id
    await env.instance.persistSessions();
    const listen2 = await port();
    const restarted = new MachineService({ win: noWsl, stateDir: env.state, host: '127.0.0.1', port: listen2 });
    restarted.liveTmux = () => new Set(['wc-t-codex']);
    restarted.pane = () => '› Ask Codex to do anything\n';
    await restarted.listen();
    try {
      await fs.appendFile(rolloutPath, `${JSON.stringify({ type: 'event_msg', payload: { type: 'user_message', message: 'codex prompt' } })}\n`);
      const recRes = await api({ base: `http://127.0.0.1:${listen2}` }, 'GET', '/v1/lead-input/wc-t-codex/receipts/r-codex-1');
      assert.equal(recRes.status, 200);
      assert.equal(recRes.body.disposition, 'accepted');
      assert.equal(recRes.body.turn_id, 'codex-turn-1');

      // Settle turn -> receipt.text is removed once correlation no longer needs it
      turnState = { turn_id: 'codex-turn-1', turn_state: 'ended' };
      const endedRes = await api({ base: `http://127.0.0.1:${listen2}` }, 'GET', '/v1/lead-input/wc-t-codex/receipts/r-codex-1');
      assert.equal(endedRes.body.turn_state, 'ended');
      assert.equal(Object.hasOwn(restarted.sessions['wc-t-codex'].lead_input.receipts['r-codex-1'], 'text'), false);
    } finally {
      await new Promise(resolve => restarted.server.close(resolve));
    }
    s.lead_input.receipts['r-codex-1'].disposition = 'accepted';
    s.lead_input.receipts['r-codex-1'].turn_state = 'ended';
    delete s.lead_input.receipts['r-codex-1'].text;
    s.lead_input.receipts['r-codex-1'].disposition = 'accepted';
    s.lead_input.receipts['r-codex-1'].turn_state = 'ended';
    delete s.lead_input.receipts['r-codex-1'].text;

    // 2. paste_possible=true with paste_succeeded=false must NOT finalize as unsent
    s.lead_input.receipts['r-paste-possible'] = {
      id: 'r-paste-possible', kind: 'user', initial_intent: 'ordinary', intent: 'ordinary',
      session_instance: 'inst-1', pane_generation: 1, account: 'default-gpt',
      text_fingerprint: 'fp', text: 'maybe pasted', disposition: 'pending', permanent: false,
      paste_possible: true, paste_succeeded: false, enter_attempted: false,
      turn_id: null, turn_state: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    const finPossible = await api(env, 'POST', '/v1/lead-input/wc-t-codex/receipts/r-paste-possible/finalize', {});
    assert.equal(finPossible.body.disposition, 'pending');
    delete s.lead_input.receipts['r-paste-possible'];

    // 3. Modal appearing during Enter persistence sends ZERO Enter keys
    composerState = { focused: true, empty: true };
    env.tmuxCalls.length = 0;
    const origPersist = env.instance.persistSessions.bind(env.instance);
    env.instance.persistSessions = async () => {
      if (s.lead_input.receipts['r-modal-enter']?.enter_attempted) {
        composerState = { focused: false, empty: false, pasteIndicator: true };
        env.setPane('Unrecognized terminal surface\n');
      }
      return origPersist();
    };
    const modalRes = await api(env, 'POST', '/v1/lead-input/wc-t-codex/submit', {
      id: 'r-modal-enter', text: 'blocked by modal', kind: 'user',
      pane_generation: 1, session_instance: 'inst-1', account: 'default-gpt', intent: 'ordinary',
    });
    env.instance.persistSessions = origPersist;
    assert.equal(modalRes.body.disposition, 'buffered');
    assert.equal(modalRes.body.reason, 'focus_lost_before_enter');
    assert.equal(env.tmuxCalls.filter(c => c.args[0] === 'send-keys' && c.args.includes('Enter')).length, 0);
    delete s.lead_input.receipts['r-modal-enter'];

    // 4. A failed tmux Enter stays pending even while the draft is visible.
    composerState = { focused: true, empty: true };
    env.setPane('› Ask Codex to do anything\n');
    env.instance.tmux = (args, opts) => {
      if (args[0] === 'paste-buffer') {
        composerState = { focused: true, empty: false, pasteIndicator: true, draft: 'uncertain enter' };
        env.setPane('› uncertain enter\n');
      }
      return origTmux(args, opts);
    };
    env.setEnterFail(true);
    const enterUncertain = await api(env, 'POST', '/v1/lead-input/wc-t-codex/submit', {
      id: 'r-enter-uncertain', text: 'uncertain enter', kind: 'user',
      pane_generation: 1, session_instance: 'inst-1', account: 'default-gpt', intent: 'ordinary',
    });
    assert.equal(enterUncertain.body.disposition, 'pending');
    assert.equal(enterUncertain.body.reason, 'tmux_enter_uncertain');
    assert.equal(s.lead_input.receipts['r-enter-uncertain'].enter_attempted, true);
  } finally {
    codex.leadInputComposer = origComposer;
    codex.leadInputBoundary = origBoundary;
    codex.leadInputEvidence = origEvidence;
    codex.leadInputTurn = origTurn;
    await env.close();
  }
});

test('enrolled stop admission: failed/unknown kill and live fatal pane stay 202 pending without cleanup; confirmed stop preserves staged replay', async () => {
  const root = await makeTemp('lead-enrolled-stop-');
  const env = await setupService(root);
  try {
    const name = 'wc-t-enrolled-stop';
    const mcpPath = path.join(env.state, 'settings', `${name}.mcp.json`);
    await write(mcpPath, '{}');
    const sess = seedLead(env, {
      name,
      cli: 'claude',
      account: 'default-claude',
      turn_active: true,
      lead_input: {
        enrolled: true,
        active_turn_id: 'turn-1',
        receipts: {
          'r-active': {
            id: 'r-active', kind: 'user', initial_intent: 'ordinary', intent: 'ordinary',
            disposition: 'accepted', turn_id: 'turn-1', turn_state: 'active',
            session_instance: 'inst-1', pane_generation: 1, account: 'default-claude',
          },
          'r-buf': {
            id: 'r-buf', kind: 'user', initial_intent: 'ordinary', intent: 'ordinary',
            disposition: 'buffered', enter_attempted: false, text: 'draft-text',
            session_instance: 'inst-1', pane_generation: 1, account: 'default-claude',
          },
        },
        pending_candidates: {},
        prepared_completions: {},
        retired_candidates: {},
      },
    });
    env.instance.pendingPastes.set(name, 'draft-text');
    await env.instance.persistSessions();

    // 1. Failed kill-session keeps pane live -> 202 pending, zero cleanup, active receipt & buffered draft untouched
    const origTmux = env.instance.tmux.bind(env.instance);
    let killShouldFail = true;
    env.instance.tmux = (args, opts) => {
      if (args[0] === 'kill-session' && killShouldFail) {
        env.tmuxCalls.push({ args, input: opts?.input });
        return { ok: false, status: 1, stdout: '', stderr: 'kill failed' };
      }
      return origTmux(args, opts);
    };
    env.setLive(new Set([name]));
    const failedRes = await api(env, 'DELETE', `/v1/sessions/${name}`);
    assert.equal(failedRes.status, 202);
    assert.equal(failedRes.body.pending, true);
    assert.equal(failedRes.body.state, 'running');
    assert.deepEqual(env.tmuxCalls.filter(c => c.args[0] === 'kill-session').at(-1).args, ['kill-session', '-t', `=${name}`]);
    assert.equal(sess.status, 'ready');
    assert.equal(sess.lead_input.active_turn_id, 'turn-1');
    assert.equal(sess.lead_input.receipts['r-active'].turn_state, 'active');
    assert.equal(sess.lead_input.receipts['r-active'].no_completion_due, undefined);
    assert.equal(sess.lead_input.receipts['r-buf'].disposition, 'buffered');
    assert.equal(sess.lead_input.receipts['r-buf'].text, 'draft-text');
    assert.equal(env.instance.pendingPastes.get(name), 'draft-text');
    await fs.stat(mcpPath);

    // 2. Unknown tmux state (liveTmux() === null) -> 202 pending, zero cleanup
    env.setLive(null);
    const unknownRes = await api(env, 'DELETE', `/v1/sessions/${name}`);
    assert.equal(unknownRes.status, 202);
    assert.equal(unknownRes.body.pending, true);
    assert.equal(unknownRes.body.state, 'unknown');
    assert.equal(sess.status, 'ready');
    assert.equal(sess.lead_input.receipts['r-active'].turn_state, 'active');
    assert.equal(sess.lead_input.receipts['r-buf'].disposition, 'buffered');
    assert.equal(env.instance.pendingPastes.get(name), 'draft-text');

    // 3. Fatal enrolled pane (pre.end_reason) still live -> 202 pending without finalizing receipt or clearing submit state
    sess.end_reason = 'fatal';
    env.setLive(new Set([name]));
    const liveFatalRes = await api(env, 'DELETE', `/v1/sessions/${name}`);
    assert.equal(liveFatalRes.status, 202);
    assert.equal(liveFatalRes.body.pending, true);
    assert.equal(liveFatalRes.body.state, 'running');
    assert.equal(liveFatalRes.body.end_reason, 'fatal');
    assert.equal(sess.status, 'ready');
    assert.equal(sess.lead_input.receipts['r-active'].turn_state, 'active');
    assert.equal(sess.lead_input.receipts['r-buf'].disposition, 'buffered');
    assert.equal(env.instance.pendingPastes.get(name), 'draft-text');

    // 3b. Persisted stopped label with still-live pane must NOT finalize during reconcileLostLeadPanes()
    sess.status = 'stopped';
    env.setLive(new Set([name]));
    await env.instance.reconcileLostLeadPanes();
    assert.equal(sess.lead_input.receipts['r-active'].turn_state, 'active');
    assert.equal(sess.lead_input.receipts['r-active'].no_completion_due, undefined);
    assert.equal(sess.lead_input.receipts['r-buf'].disposition, 'buffered');
    assert.equal(sess.lead_input.receipts['r-buf'].text, 'draft-text');
    assert.equal(env.instance.pendingPastes.get(name), 'draft-text');
    // Also verify fresh liveness guard when outer liveTmux() missed the pane but freshLive sees it
    let liveCalls = 0;
    const origLiveTmux = env.instance.liveTmux;
    env.instance.liveTmux = () => (++liveCalls === 1 ? new Set() : new Set([name]));
    await env.instance.reconcileLostLeadPanes();
    env.instance.liveTmux = origLiveTmux;
    assert.equal(sess.lead_input.receipts['r-active'].turn_state, 'active');
    assert.equal(sess.lead_input.receipts['r-buf'].disposition, 'buffered');
    sess.status = 'ready';

    // 4. Confirmed stop with staged raw-spooled completion -> preserves matching completion and settles remaining receipt/draft
    const claude = connectors.machine('claude');
    const origComp = claude.leadInputCompletion;
    claude.leadInputCompletion = () => ({ disposition: 'complete', turn_id: 'turn-1' });
    try {
      await write(
        path.join(env.state, 'spool', 'events', `${Date.now()}-stop-replay.json`),
        JSON.stringify({
          session: name,
          type: 'turn-ended',
          turn_id: 'turn-1',
          last_assistant_message: 'done',
        }),
      );
      sess.lead_input.receipts['r-unmatched'] = {
        id: 'r-unmatched', kind: 'user', initial_intent: 'ordinary', intent: 'ordinary',
        disposition: 'accepted', turn_id: 'turn-2', turn_state: 'active',
        session_instance: 'inst-1', pane_generation: 1, account: 'default-claude',
      };
      killShouldFail = false;
      const confirmedRes = await api(env, 'DELETE', `/v1/sessions/${name}`);
      assert.equal(confirmedRes.status, 200);
      assert.equal(confirmedRes.body.ok, true);
      assert.equal(confirmedRes.body.end_reason, 'fatal');
      assert.equal(sess.status, 'stopped');
      assert.equal(sess.lead_input.receipts['r-active'].turn_state, 'ended');
      assert.equal(sess.lead_input.receipts['r-active'].completion_applied, true);
      assert.equal(sess.lead_input.receipts['r-active'].no_completion_due, undefined);
      assert.equal(sess.lead_input.receipts['r-unmatched'].turn_state, 'ended');
      assert.equal(sess.lead_input.receipts['r-unmatched'].no_completion_due, true);
      assert.equal(sess.lead_input.receipts['r-buf'].disposition, 'unsent');
      assert.equal(env.instance.pendingPastes.has(name), false);
      await assert.rejects(fs.stat(mcpPath), { code: 'ENOENT' });
    } finally {
      claude.leadInputCompletion = origComp;
    }
  } finally {
    await env.close();
  }
});

test('R6-B: GET /v1/lead-input/:name/receipts/:id exposes no_completion_due only for accepted ended stop evidence without completion', async () => {
  const root = await makeTemp('lead-input-ncd-');
  const env = await setupService(root);
  try {
    const transcriptPath = path.join(root, 'claude-ncd.jsonl');
    await write(transcriptPath, `${JSON.stringify({ type: 'user', uuid: 'turn-ncd-1', message: { content: 'Accepted before stop' } })}\n`);
    const s = seedLead(env, {
      cli: 'claude',
      provider: 'claude',
      source_transcript: transcriptPath,
      cli_session_id: 'claude-ncd',
    });
    s.lead_input = {
    enrolled: true,
    enrollment_id: 'enr-ncd',
    active_turn_id: null,
    receipts: {
      'r-accepted-ended-ncd': {
        id: 'r-accepted-ended-ncd',
        kind: 'user',
        disposition: 'accepted',
        turn_id: 'turn-ncd-1',
        turn_state: 'ended',
        no_completion_due: true,
        completion: null,
        session_instance: s.session_instance,
        pane_generation: 1,
        account: 'default-claude',
        reason: 'pane_stopped',
      },
      'r-accepted-active-ncd': {
        id: 'r-accepted-active-ncd',
        kind: 'user',
        disposition: 'accepted',
        turn_id: 'turn-ncd-2',
        turn_state: 'active',
        no_completion_due: true,
        completion: null,
        session_instance: s.session_instance,
        pane_generation: 1,
        account: 'default-claude',
      },
      'r-accepted-ended-false': {
        id: 'r-accepted-ended-false',
        kind: 'user',
        disposition: 'accepted',
        turn_id: 'turn-ncd-3',
        turn_state: 'ended',
        no_completion_due: false,
        completion: null,
        session_instance: s.session_instance,
        pane_generation: 1,
        account: 'default-claude',
      },
      'r-accepted-ended-with-completion': {
        id: 'r-accepted-ended-with-completion',
        kind: 'user',
        disposition: 'accepted',
        turn_id: 'turn-ncd-4',
        turn_state: 'ended',
        no_completion_due: true,
        completion: { type: 'turn-end', delivery_id: 'del-4' },
        session_instance: s.session_instance,
        pane_generation: 1,
        account: 'default-claude',
      },
      'r-pending-ncd': {
        id: 'r-pending-ncd',
        kind: 'user',
        disposition: 'pending',
        turn_id: null,
        turn_state: null,
        no_completion_due: true,
        completion: null,
        session_instance: s.session_instance,
        pane_generation: 1,
        account: 'default-claude',
      },
    },
  };
    await env.instance.persistSessions();

    const pos = await api(env, 'GET', `/v1/lead-input/${encodeURIComponent(s.name)}/receipts/r-accepted-ended-ncd`);
    assert.equal(pos.status, 200);
    assert.equal(pos.body.disposition, 'accepted');
    assert.equal(pos.body.turn_state, 'ended');
    assert.equal(pos.body.no_completion_due, true);
    assert.equal(pos.body.completion, null);

    env.setPane('Working…\n');
    const active = await api(env, 'GET', `/v1/lead-input/${encodeURIComponent(s.name)}/receipts/r-accepted-active-ncd`);
    env.setPane(readyClaude);
    assert.equal(active.status, 200);
    assert.equal(active.body.turn_state, 'active');
    assert.equal(Object.hasOwn(active.body, 'no_completion_due'), false);

    const falsy = await api(env, 'GET', `/v1/lead-input/${encodeURIComponent(s.name)}/receipts/r-accepted-ended-false`);
    assert.equal(falsy.status, 200);
    assert.equal(Object.hasOwn(falsy.body, 'no_completion_due'), false);

    const withComp = await api(env, 'GET', `/v1/lead-input/${encodeURIComponent(s.name)}/receipts/r-accepted-ended-with-completion`);
    assert.equal(withComp.status, 200);
    assert.deepEqual(withComp.body.completion, { type: 'turn-end', delivery_id: 'del-4' });
    assert.equal(Object.hasOwn(withComp.body, 'no_completion_due'), false);

    const pending = await api(env, 'GET', `/v1/lead-input/${encodeURIComponent(s.name)}/receipts/r-pending-ncd`);
    assert.equal(pending.status, 200);
    assert.equal(Object.hasOwn(pending.body, 'no_completion_due'), false);

    const absent = await api(env, 'GET', `/v1/lead-input/${encodeURIComponent(s.name)}/receipts/r-does-not-exist`);
    assert.equal(absent.status, 200);
    assert.equal(absent.body.disposition, 'absent');
    assert.equal(Object.hasOwn(absent.body, 'no_completion_due'), false);
  } finally {
    await env.close();
  }
});

test('R7-A: persisted stopped/end_reason label must not finalize accepted receipt or buffered draft when exact pane is live or unknown', async () => {
  const root = await makeTemp('lead-input-r7a-');
  const env = await setupService(root);
  try {
    const s = seedLead(env, {
      cli: 'claude',
      provider: 'claude',
      status: 'stopped',
      end_reason: 'fatal',
      turn_active: true,
    });
    s.lead_input = {
      enrolled: true,
      enrollment_id: 'enr-r7a',
      active_turn_id: 'turn-r7a',
      receipts: {
        'r-accepted': {
          id: 'r-accepted',
          kind: 'user',
          initial_intent: 'ordinary',
          intent: 'ordinary',
          disposition: 'accepted',
          turn_id: 'turn-r7a',
          turn_state: 'active',
          session_instance: s.session_instance,
          pane_generation: 1,
          account: 'default-claude',
        },
        'r-buffered': {
          id: 'r-buffered',
          kind: 'user',
          initial_intent: 'ordinary',
          intent: 'ordinary',
          disposition: 'buffered',
          enter_attempted: false,
          paste_succeeded: true,
          text: 'draft still buffered',
          session_instance: s.session_instance,
          pane_generation: 1,
          account: 'default-claude',
        },
      },
    };
    await env.instance.persistSessions();

    // 1. Exact pane still reported live: retains accepted receipt and buffered draft
    env.setLive(new Set([s.name]));
    env.setPane('Claude still processing');
    const liveLookup = await api(env, 'GET', `/v1/lead-input/${encodeURIComponent(s.name)}/receipts/r-accepted`);
    assert.equal(liveLookup.status, 200);
    assert.equal(liveLookup.body.disposition, 'accepted');
    assert.equal(liveLookup.body.turn_state, 'active');
    assert.equal(Object.hasOwn(liveLookup.body, 'no_completion_due'), false);

    const liveFinalize = await api(env, 'POST', `/v1/lead-input/${encodeURIComponent(s.name)}/receipts/r-buffered/finalize`, {
      session_instance: s.session_instance,
      pane_generation: 1,
    });
    assert.equal(liveFinalize.status, 200);
    assert.equal(liveFinalize.body.disposition, 'buffered');

    await env.instance.reconcileLostLeadPanes();
    assert.equal(s.lead_input.active_turn_id, 'turn-r7a');
    assert.equal(s.lead_input.receipts['r-accepted'].turn_state, 'active');
    assert.equal(s.lead_input.receipts['r-buffered'].disposition, 'buffered');

    // 2. Unknown tmux state (liveTmux() === null): retains accepted receipt and buffered draft
    env.setLive(null);
    env.instance.pane = () => { throw new Error('tmux unavailable'); };
    const unknownLookup = await api(env, 'GET', `/v1/lead-input/${encodeURIComponent(s.name)}/receipts/r-accepted`);
    assert.equal(unknownLookup.status, 200);
    assert.equal(unknownLookup.body.turn_state, 'active');

    const unknownFinalize = await api(env, 'POST', `/v1/lead-input/${encodeURIComponent(s.name)}/receipts/r-buffered/finalize`, {
      session_instance: s.session_instance,
      pane_generation: 1,
    });
    assert.equal(unknownFinalize.status, 200);
    assert.equal(unknownFinalize.body.disposition, 'buffered');

    await env.instance.reconcileLostLeadPanes();
    assert.equal(s.lead_input.active_turn_id, 'turn-r7a');
    assert.equal(s.lead_input.receipts['r-accepted'].turn_state, 'active');
    assert.equal(s.lead_input.receipts['r-buffered'].disposition, 'buffered');

    // 3. Exact pane definitively gone: finalize closes unsubmitted buffered draft; sweep settles accepted stop with no_completion_due
    env.setLive(new Set());
    const goneFinalize = await api(env, 'POST', `/v1/lead-input/${encodeURIComponent(s.name)}/receipts/r-buffered/finalize`, {
      session_instance: s.session_instance,
      pane_generation: 1,
    });
    assert.equal(goneFinalize.status, 200);
    assert.equal(goneFinalize.body.disposition, 'unsent');
    assert.equal(goneFinalize.body.reason, 'pane_stopped_unsubmitted');

    const beforeSweepLookup = await api(env, 'GET', `/v1/lead-input/${encodeURIComponent(s.name)}/receipts/r-accepted`);
    assert.equal(beforeSweepLookup.status, 200);
    assert.equal(beforeSweepLookup.body.turn_state, 'active');

    await env.instance.reconcileLostLeadPanes();
    const afterSweepLookup = await api(env, 'GET', `/v1/lead-input/${encodeURIComponent(s.name)}/receipts/r-accepted`);
    assert.equal(afterSweepLookup.status, 200);
    assert.equal(afterSweepLookup.body.turn_state, 'ended');
    assert.equal(afterSweepLookup.body.no_completion_due, true);
  } finally {
    await env.close();
  }
});

test('R7-B: lookup before spontaneous pane-loss sweep preserves no_completion_due across MachineService + Hub restart and settles genuine spooled completion', async () => {
  const root = await makeTemp('lead-input-r7b-');
  const { Hub } = require('../../viewer/app/hub.js');
  const threads = require('../../viewer/app/threads.js');
  const viewerSessions = require('../../viewer/app/sessions.js');
  let env = await setupService(root);
  try {
    const transcriptPath = path.join(root, 'claude-r7b.jsonl');
    await write(transcriptPath, `${JSON.stringify({ type: 'user', uuid: 'turn-r7b', message: { content: 'Accepted before pane loss.' } })}\n`);
    const s = seedLead(env, {
      cli: 'claude',
      provider: 'claude',
      source_transcript: transcriptPath,
      cli_session_id: 'claude-r7b',
      turn_active: true,
    });
    const receiptId = 'r7b-accepted';
    s.lead_input = {
      enrolled: true,
      enrollment_id: 'enr-r7b',
      active_turn_id: 'turn-r7b',
      receipts: {
        [receiptId]: {
          id: receiptId,
          kind: 'user',
          initial_intent: 'ordinary',
          intent: 'ordinary',
          disposition: 'accepted',
          turn_id: 'turn-r7b',
          turn_state: 'active',
          session_instance: s.session_instance,
          pane_generation: 1,
          account: 'default-claude',
          transcript_record: { offset: 0, type: 'user' },
        },
      },
    };
    await env.instance.persistSessions();

    const hubStateDir = path.join(root, 'hub-state');
    const threadId = 'thread-r7b';
    const wireHubCall = (hubInstance, targetEnv) => {
      hubInstance.call = async (_machine, endpoint, method, body) => {
        const result = await api(targetEnv, method, endpoint, body, hubHeader);
        if (result.status >= 400) throw Object.assign(new Error(result.body.error || 'machine error'), { status: result.status });
        return result.body;
      };
      hubInstance.prepareCall = async (...args) => () => hubInstance.call(...args);
    };

    let hub = new Hub({ stateDir: hubStateDir });
    await hub.state.init();
    wireHubCall(hub, env);
    await hub.save({
      id: threadId,
      machine: 'hub',
      project: root,
      sessions: [{
        name: s.name,
        role: 'lead',
        provider: 'claude',
        cli: 'claude',
        account: 'default-claude',
        live: true,
        ready: true,
        turn_ended: false,
        pane_generation: 1,
        session_instance: s.session_instance,
        lead_input_enrolled: true,
        active_completion_hold: {
          submit_id: receiptId,
          turn_id: 'turn-r7b',
          session: s.name,
          pane_generation: 1,
          session_instance: s.session_instance,
        },
        queue: [],
      }],
      cards: [],
      sent: [{ to: s.name, submit_id: receiptId, queue_id: 'q-r7b', text: 'Accepted before pane loss.' }],
      queues: {},
    });

    // Spontaneous pane loss without DELETE, followed by direct receipt lookup BEFORE sweep
    env.setLive(new Set());
    env.instance.pane = () => { throw new Error('pane gone'); };
    const beforeSweep = await api(env, 'GET', `/v1/lead-input/${encodeURIComponent(s.name)}/receipts/${receiptId}`);
    assert.equal(beforeSweep.status, 200);
    assert.equal(beforeSweep.body.turn_state, 'active');
    assert.equal(Object.hasOwn(beforeSweep.body, 'no_completion_due'), false);

    // Restart both MachineService (init runs reconcileLostLeadPanes) and Hub, then run retryQueues + archive
    await env.close();
    const listen2 = await port();
    const restarted = new MachineService({
      win: noWsl,
      stateDir: env.state,
      host: '127.0.0.1',
      port: listen2,
      pasteSettleMs: 0,
      submitVerifyTimeoutMs: 20,
      submitVerifyPollMs: 5,
    });
    restarted.liveTmux = () => new Set();
    restarted.pane = () => { throw new Error('pane gone'); };
    restarted.tmux = () => ({ ok: true, status: 0, stdout: '', stderr: '' });
    await restarted.listen();
    env = {
      instance: restarted,
      state: env.state,
      base: `http://127.0.0.1:${listen2}`,
      close: () => new Promise(resolve => restarted.server.close(resolve)),
    };

    hub = new Hub({ stateDir: hubStateDir });
    await hub.state.init();
    wireHubCall(hub, env);
    await viewerSessions.retryQueues(hub);

    const afterSweep = await api(env, 'GET', `/v1/lead-input/${encodeURIComponent(s.name)}/receipts/${receiptId}`);
    assert.equal(afterSweep.status, 200);
    assert.equal(afterSweep.body.turn_state, 'ended');
    assert.equal(afterSweep.body.no_completion_due, true);

    const savedThread = await hub.thread(threadId);
    assert.equal(savedThread.sessions[0].active_completion_hold, undefined);

    await hub.withThread(threadId, () => threads.archive(hub, threadId));
    assert.equal((await hub.thread(threadId)).archived, true);

    // Also verify genuine spooled completion on pane loss is prepared instead of inventing no_completion_due
    const s2 = seedLead(env, {
      name: 'wc-r7b-spooled',
      cli: 'claude',
      provider: 'claude',
      source_transcript: transcriptPath,
      cli_session_id: 'claude-r7b-2',
      turn_active: true,
    });
    s2.lead_input = {
      enrolled: true,
      enrollment_id: 'enr-r7b-2',
      active_turn_id: 'turn-spooled',
      receipts: {
        'r-spooled': {
          id: 'r-spooled',
          kind: 'user',
          initial_intent: 'ordinary',
          intent: 'ordinary',
          disposition: 'accepted',
          turn_id: 'turn-spooled',
          turn_state: 'active',
          session_instance: s2.session_instance,
          pane_generation: 1,
          account: 'default-claude',
        },
      },
    };
    await env.instance.persistSessions();
    const claude = connectors.machine('claude');
    const origComp = claude.leadInputCompletion;
    claude.leadInputCompletion = () => ({ disposition: 'complete', turn_id: 'turn-spooled' });
    try {
      await write(
        path.join(env.state, 'spool', 'events', `${Date.now()}-r7b-spooled.json`),
        JSON.stringify({ session: s2.name, type: 'turn-ended', turn_id: 'turn-spooled', last_assistant_message: 'done' }),
      );
      const beforeSpooledSweep = await api(env, 'GET', `/v1/lead-input/${encodeURIComponent(s2.name)}/receipts/r-spooled`);
      assert.equal(beforeSpooledSweep.status, 200);
      assert.equal(beforeSpooledSweep.body.turn_state, 'active');

      await env.instance.reconcileLostLeadPanes();
      const afterSpooledSweep = await api(env, 'GET', `/v1/lead-input/${encodeURIComponent(s2.name)}/receipts/r-spooled`);
      assert.equal(afterSpooledSweep.status, 200);
      assert.equal(afterSpooledSweep.body.turn_state, 'ended');
      assert.equal(afterSpooledSweep.body.completion?.type, 'turn-ended');
      assert.equal(Object.hasOwn(afterSpooledSweep.body, 'no_completion_due'), false);
    } finally {
      claude.leadInputCompletion = origComp;
    }
  } finally {
    await env.close();
  }
});

test('historical stopped lead holds settle from receipts before a restarted lead can drain its queue', async t => {
  for (const outcome of ['no completion', 'missing receipt', 'spooled completion']) {
    await t.test(outcome, async () => {
      const root = await makeTemp('lead-input-historical-stop-');
      const env = await setupService(root);
      try {
        const { Hub } = require('../../viewer/app/hub.js');
        const leadInput = require('../../viewer/app/lead-input.js');
        const sessions = require('../../viewer/app/sessions.js');
        const threads = require('../../viewer/app/threads.js');
        const lead = seedLead(env);
        const successor = `${lead.name}-2`;
        const submitId = 'old-message';
        const turnId = 'old-turn';
        const receiptPath = `/v1/lead-input/${lead.name}/receipts/${submitId}`;
        lead.lead_input = {
          enrolled: true,
          receipts: outcome === 'missing receipt' ? {} : {
            [submitId]: {
              id: submitId, disposition: 'accepted', turn_id: turnId, turn_state: 'ended',
              session_instance: lead.session_instance, pane_generation: 1, account: lead.account,
              completion: null, completion_applied: false,
            },
          },
        };
        const liveReceipt = await api(env, 'GET', receiptPath);
        assert.equal(liveReceipt.status, 200);
        assert.equal(liveReceipt.body.no_completion_due, undefined);
        assert.equal(liveReceipt.body.completion_due, undefined);

        lead.status = 'stopped';
        env.setLive(new Set([successor]));
        const hub = new Hub({ stateDir: path.join(root, 'hub') });
        await hub.state.init();
        const sent = [];
        hub.call = async (_machine, endpoint, method, body) => {
          if (endpoint === `/v1/sessions/${successor}/submit`) {
            sent.push(body.text);
            return { ok: true };
          }
          const result = await api(env, method, endpoint, body);
          if (result.status >= 400) throw Object.assign(new Error(result.body.error), { status: result.status });
          return result.body;
        };
        hub.prepareCall = async (...args) => () => hub.call(...args);
        const hold = { submit_id: submitId, turn_id: turnId, ended_awaiting_completion: false };
        const queue = [
          { id: 'context', text: '[wc:context restart]', source: 'context', restart_context: true },
          { id: 'queued', text: 'Carry on with the work.', source: 'user' },
        ];
        const id = lead.thread_id;
        await hub.save({
          id, machine: 'hub', project: root, active_lead: successor,
          sessions: [
            {
              name: lead.name, role: 'lead', cli: 'claude', live: false, status: 'stopped',
              ended_at: new Date().toISOString(), turn_ended: false, queue: [],
              active_completion_hold: hold, active_turns: { [turnId]: hold },
            },
            { name: successor, role: 'lead', cli: 'pi', live: true, ready: true, turn_ended: true, queue },
          ],
          cards: [], sent: [], queues: { [successor]: queue },
        });
        const before = await hub.thread(id);
        assert.equal(leadInput.hasUnresolvedOtherLead(before, successor), true);
        assert.match(leadInput.archiveBlockReason(before), /completion is still settling/);
        assert.match(leadInput.handoffBlockReason(before), /completion is still settling/);
        await assert.rejects(hub.withThread(id, () => threads.archive(hub, id)), /completion is still settling/);

        if (outcome === 'spooled completion') {
          const event = { session: lead.name, type: 'turn-ended', receipt_turn_id: turnId, last_assistant_message: 'finished' };
          await env.instance.spool('events', { ...event, prepared: true });
          await sessions.retryQueues(hub);
          const pending = await hub.thread(id);
          assert.equal(leadInput.hasUnresolvedOtherLead(pending, successor), true);
          assert.match(leadInput.archiveBlockReason(pending), /completion is still settling/);
          assert.deepEqual(sent, []);
          await hub.withThread(id, () => sessions.event(hub, { ...event, thread_id: id }, new Date().toISOString(), { deliver: false }));
        }

        await sessions.retryQueues(hub);
        const after = await hub.thread(id);
        assert.equal(after.sessions[0].active_completion_hold, undefined);
        assert.equal(after.sessions[0].active_turns, undefined);
        assert.equal(leadInput.hasUnresolvedOtherLead(after, successor), false);
        assert.equal(leadInput.handoffBlockReason(after), null);
        assert.equal(sent.length, 1);
        assert.match(sent[0], /^\[wc:context restart\]/);
        assert.deepEqual(after.sessions[1].queue.map(item => item.id), ['queued']);
        await hub.withThread(id, () => sessions.event(hub, { type: 'turn-ended', session: successor, thread_id: id }, new Date().toISOString()));
        await sessions.retryQueues(hub);
        assert.equal(sent.length, 2);
        assert.match(sent[1], /^Carry on with the work\./);
        assert.deepEqual((await hub.thread(id)).sessions[1].queue, []);
        if (outcome === 'no completion') {
          const saved = JSON.parse(await fs.readFile(path.join(env.state, 'sessions.json'), 'utf8'));
          assert.equal(saved[lead.name].lead_input.receipts[submitId].no_completion_due, true);
        }
        env.setLive(new Set());
        await hub.withThread(id, () => threads.archive(hub, id));
        assert.equal((await hub.thread(id)).archived, true);
      } finally {
        await env.close();
      }
    });
  }
});

test('confirmed Archive freezes input without sending buffers, stops under the session locks and keeps unsettled receipts', async () => {
  const root = await makeTemp('lead-input-confirmed-');
  const env = await setupService(root);
  env.instance.archiveConfirmed.drainWaitMs = 20;
  const confirm = (step, extra = {}) => api(env, 'POST', '/v1/archive-confirmed', { thread_id: 't', operation_id: 'op', incarnation: 'inc', step, ...extra });
  try {
    const s = seedLead(env, { project_lead: true, project_dir: path.dirname(env.state) });
    await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1' });
    const stamp = new Date().toISOString();
    const receipt = (id, disposition, extra = {}) => ({ id, kind: 'user', initial_intent: 'ordinary', intent: 'ordinary', session_instance: 'inst-1', pane_generation: 1, account: 'default-claude', text_fingerprint: id, disposition, permanent: false, enter_attempted: false, turn_id: null, turn_state: null, created_at: stamp, updated_at: stamp, ...extra });
    s.lead_input.receipts['r-buf'] = receipt('r-buf', 'buffered', { text: 'unsent draft' });
    s.lead_input.receipts['r-acc'] = receipt('r-acc', 'accepted', { enter_attempted: true, turn_id: 'turn-9', turn_state: 'started' });
    s.lead_input.receipts['r-pend'] = receipt('r-pend', 'pending', { enter_attempted: true });
    // The legacy path refuses on exactly this evidence; the confirmed one admits and stops.
    assert.equal((await api(env, 'POST', '/v1/archive', { thread_id: 't' })).status, 409);
    env.tmuxCalls.length = 0;
    const first = await confirm('stop'); assert.equal(first.status, 202, JSON.stringify(first.body));
    assert.equal(first.body.stopped, true); assert.deepEqual(first.body.stopped_sessions, ['wc-t-lead']);
    // Nothing was pasted or submitted on the way, and later keys are frozen.
    assert.equal(env.tmuxCalls.some(call => ['paste-buffer', 'load-buffer'].includes(call.args[0]) || (call.args[0] === 'send-keys' && call.args.includes('Enter'))), false);
    assert.equal((await api(env, 'POST', '/v1/sessions/wc-t-lead/keys', { keys: 'Enter' })).status, 409);
    assert.equal((await api(env, 'POST', '/v1/lead-input/wc-t-lead/consultation', { request_id: 'c', text: 'q', deadline: Date.now() + 5000, pane_generation: 1, session_instance: 'inst-1' })).status, 409);
    // The stop settles what it can prove (the unsent draft, the accepted turn that can no longer
    // complete) and claims nothing about a submit whose outcome is unknown.
    assert.equal(s.lead_input.receipts['r-buf'].disposition, 'unsent'); assert.equal(s.lead_input.receipts['r-buf'].reason, 'pane_stopped_unsubmitted');
    assert.equal(s.lead_input.receipts['r-acc'].turn_state, 'ended'); assert.equal(s.lead_input.receipts['r-acc'].no_completion_due, true); assert.equal(s.lead_input.receipts['r-acc'].turn_id, 'turn-9');
    assert.equal(s.lead_input.receipts['r-pend'].disposition, 'pending');
    assert.deepEqual(first.body.attention.map(a => [a.code, a.location]), [['input_unsettled', 'wc-t-lead']]);
    const done = await confirm('preserve'); assert.equal(done.status, 202); assert.equal(done.body.complete, false);
    assert.ok(env.instance.sessions['wc-t-lead'], 'the record with the receipts is kept for late evidence'); assert.equal(env.instance.sessions['wc-t-lead'].archived_pending, true);
    assert.equal(env.instance.sessions['wc-t-lead'].lead_input.receipts['r-acc'].turn_id, 'turn-9');
  } finally { await env.close(); }
});

// Claude's transcript records a typed tab as four spaces. These fixtures use
// synthetic text; the rows are what the connector reads at the receipt boundary.
const TAB_TEXT = 'a\tb\nline';
const SPACED_TEXT = 'a    b\nline';
const TAB_SID = 'claude-tab';
const tabHuman = (uuid, text, extra = {}) => ({ type: 'user', uuid, sessionId: TAB_SID, origin: { kind: 'human' }, message: { content: text }, ...extra });
const tabQueued = (id, text, extra = {}) => ({ type: 'attachment', uuid: `att-${id}`, sessionId: TAB_SID, attachment: { type: 'queued_command', id, commandMode: 'prompt', prompt: text, origin: { kind: 'human' } }, ...extra });

// Writes the rows, returns the receipt boundary (before row `fromRow`) and each row's byte offset.
async function tabTranscript(root, name, rows, fromRow = 0) {
  const file = path.join(root, `${name}.jsonl`);
  await write(file, '');
  const st = await fs.stat(file);
  const lines = rows.map(row => `${JSON.stringify(row)}\n`);
  await fs.writeFile(file, lines.join(''));
  const offsets = [];
  let at = 0;
  for (const line of lines) { offsets.push(at); at += Buffer.byteLength(line); }
  return { file, offsets, boundary: { kind: 'file', cli: 'claude', cli_session_id: TAB_SID, file, dev: st.dev, ino: st.ino, offset: offsets[fromRow] ?? at } };
}

// `claims(offsets)` lists transcript records other receipts already own.
function tabEvidence(root) {
  const claude = connectors.machine('claude');
  return async (name, rows, { text = TAB_TEXT, claims = () => [], fromRow = 0, ...receiptExtra } = {}) => {
    const t = await tabTranscript(root, name, rows, fromRow);
    const receipts = Object.fromEntries(claims(t.offsets).map((transcript_record, i) => [`other-${i}`, { id: `other-${i}`, transcript_record }]));
    const receipt = { id: `r-${name}`, intent: 'ordinary', text, boundary: t.boundary, ...receiptExtra };
    const ev = await claude.leadInputEvidence({ cli_session_id: TAB_SID, status: 'running', lead_input: { receipts } }, receipt, readyClaude);
    return { ev, offsets: t.offsets };
  };
}

test('Claude receipt evidence accepts a tab expanded to four spaces and no other whitespace change', async () => {
  const root = await makeTemp('lead-input-tab-match-');
  const evidence = tabEvidence(root);
  const crypto = require('node:crypto');
  // Starting state differs from the result: the expected text holds a tab, the transcript row does not.
  const spaced = await evidence('spaced', [tabHuman('h-spaced', SPACED_TEXT)]);
  assert.equal(spaced.ev.disposition, 'accepted');
  assert.equal(spaced.ev.transcript_record.uuid, 'h-spaced');
  assert.equal(spaced.ev.transcript_record.offset, spaced.offsets[0]);
  assert.equal((await evidence('exact', [tabHuman('h-exact', TAB_TEXT)])).ev.disposition, 'accepted');
  const queuedPair = await evidence('queued-pair', [tabQueued('q1', SPACED_TEXT), tabHuman('h1', SPACED_TEXT, { queued_command_id: 'q1' })]);
  assert.equal(queuedPair.ev.disposition, 'accepted');
  assert.equal(queuedPair.ev.transcript_record.queued_offset, queuedPair.offsets[0]);
  assert.equal(queuedPair.ev.transcript_record.uuid, 'h1');
  const queuedOnly = await evidence('queued-only', [tabQueued('q1', SPACED_TEXT)]);
  assert.equal(queuedOnly.ev.disposition, 'queued');
  assert.equal(queuedOnly.ev.transcript_record.offset, queuedOnly.offsets[0]);
  // Two expected tabs expand to eight spaces, and each tab expands in full.
  assert.equal((await evidence('two-tabs', [tabHuman('h', 'a        b')], { text: 'a\t\tb' })).ev.disposition, 'accepted');
  assert.equal((await evidence('two-tabs-four', [tabHuman('h', 'a    b')], { text: 'a\t\tb' })).ev.disposition, 'pending');
  assert.equal((await evidence('half', [tabHuman('h', 'a    b\tc')], { text: 'a\tb\tc' })).ev.disposition, 'pending');
  // Any other whitespace difference never matches.
  for (const [name, text] of [
    ['two', 'a  b\nline'], ['three', 'a   b\nline'], ['five', 'a     b\nline'], ['eight', 'a        b\nline'],
    ['indent', 'a    b\n line'], ['trail', 'a    b \nline'], ['nbsp', 'a    b\nline'], ['tab-space', 'a\t b\nline'],
  ]) assert.equal((await evidence(`ws-${name}`, [tabHuman(`h-${name}`, text)])).ev.disposition, 'pending', name);
  // Expansion is one way: expected spaces never match a transcript tab.
  assert.equal((await evidence('reverse', [tabHuman('h', TAB_TEXT)], { text: SPACED_TEXT })).ev.disposition, 'pending');
  // Digest-only receipts keep their exact-digest behaviour.
  const digest = { text: null, text_fingerprint: crypto.createHash('sha256').update(TAB_TEXT).digest('hex') };
  assert.equal((await evidence('digest-spaced', [tabHuman('h', SPACED_TEXT)], digest)).ev.disposition, 'pending');
  assert.equal((await evidence('digest-exact', [tabHuman('h', TAB_TEXT)], digest)).ev.disposition, 'accepted');
  // Scope and provenance gates still apply to an expanded row.
  for (const [name, extra] of [['session', { sessionId: 'other' }], ['meta', { isMeta: true }], ['synthetic', { isSynthetic: true }], ['origin', { origin: { kind: 'task-notification' } }]]) {
    assert.equal((await evidence(`gate-${name}`, [tabHuman('h', SPACED_TEXT, extra)])).ev.disposition, 'pending', name);
  }
  assert.equal((await evidence('before', [tabHuman('h', SPACED_TEXT)], { fromRow: 1 })).ev.disposition, 'pending');
  // A row another receipt already claimed is not evidence for this one.
  assert.equal((await evidence('claimed-row', [tabHuman('h', SPACED_TEXT)], { claims: o => [{ type: 'user', offset: o[0] }] })).ev.disposition, 'pending');
  // A discarded expanded attachment is still recognised, and only by the same exact-or-expanded text.
  const discard = text => ({ type: 'attachment', attachment: { type: 'queued_command_discarded', queued_command_id: 'q1', prompt: text } });
  assert.equal((await evidence('discard', [tabQueued('q1', SPACED_TEXT), discard(SPACED_TEXT)])).ev.reason, 'queued_discarded');
  assert.equal((await evidence('discard-ws', [tabQueued('q1', SPACED_TEXT), discard('a  b\nline')])).ev.disposition, 'queued');
  // The inline path from #364 settles an expanded attachment from the model request.
  const reminder = `The user sent a new message while you were working:\n${SPACED_TEXT}\n\nAddress the message above as you continue this turn.`;
  const inline = await evidence('inline', [
    tabHuman('origin-turn', 'Original task'),
    { type: 'attachment', uuid: 'att-inline', sessionId: TAB_SID, renderedRole: 'system', attachment: { type: 'queued_command', commandMode: 'prompt', origin: { kind: 'human' }, humanTurn: true, prompt: SPACED_TEXT }, rendered: [{ content: `<system-reminder>\n${reminder}\n</system-reminder>` }] },
    { type: 'api-request-blob', sessionId: TAB_SID, message: { role: 'user', content: [{ type: 'text', text: reminder }] } },
  ]);
  assert.equal(inline.ev.disposition, 'accepted');
  assert.equal(inline.ev.transcript_record.inline_request_offset, inline.offsets[2]);
  assert.equal(inline.ev.turn_id, 'origin-turn');
});

test('Claude receipt evidence treats exact and expanded candidates as competing, across queue and human phases', async () => {
  const root = await makeTemp('lead-input-tab-compete-');
  const evidence = tabEvidence(root);
  const queuedAt = (r, i) => { assert.equal(r.ev.disposition, 'queued'); assert.equal(r.ev.transcript_record.offset, r.offsets[i]); };
  const settled = (r, uuid) => { assert.equal(r.ev.disposition, 'accepted'); assert.equal(r.ev.transcript_record.uuid, uuid); };
  const pending = (r, label) => assert.equal(r.ev.disposition, 'pending', label);

  // Concurrent unclaimed attachments: an expansion-only one never wins or hides an exact one, in either order.
  pending(await evidence('qq-exp-first', [tabQueued('q1', SPACED_TEXT), tabQueued('q2', TAB_TEXT)]), 'expanded then exact');
  pending(await evidence('qq-exact-first', [tabQueued('q1', TAB_TEXT), tabQueued('q2', SPACED_TEXT)]), 'exact then expanded');
  // The exact attachment's own linked consumption does not make the expanded one go away.
  pending(await evidence('qq-linked', [tabQueued('q1', SPACED_TEXT), tabQueued('q2', TAB_TEXT), tabHuman('h2', TAB_TEXT, { queued_command_id: 'q2' })]), 'later exact consumed');
  pending(await evidence('qq-consumed-first', [tabQueued('q1', TAB_TEXT), tabHuman('h1', TAB_TEXT, { queued_command_id: 'q1' }), tabQueued('q2', SPACED_TEXT)]), 'earlier exact consumed');
  // Exact-only attachments keep their first-unclaimed order.
  queuedAt(await evidence('qq-exact', [tabQueued('q1', TAB_TEXT), tabQueued('q2', TAB_TEXT)]), 0);
  pending(await evidence('qq-spaced', [tabQueued('q1', SPACED_TEXT), tabQueued('q2', SPACED_TEXT)]), 'two distinct expanded attachments');
  queuedAt(await evidence('plain', [tabQueued('q1', 'plain'), tabQueued('q2', 'plain')], { text: 'plain' }), 0);

  // A claimed attachment is not a candidate, whichever kind it is, so the other one proceeds.
  const claimQueue = i => o => [{ type: 'queued_command', offset: o[i], queued_offset: o[i] }];
  queuedAt(await evidence('claim-exact', [tabQueued('q1', TAB_TEXT), tabQueued('q2', SPACED_TEXT)], { claims: claimQueue(0) }), 1);
  queuedAt(await evidence('claim-spaced', [tabQueued('q1', SPACED_TEXT), tabQueued('q2', TAB_TEXT)], { claims: claimQueue(0) }), 1);
  queuedAt(await evidence('claim-later', [tabQueued('q1', TAB_TEXT), tabQueued('q2', SPACED_TEXT)], { claims: claimQueue(1) }), 0);
  // A claim recorded as a consumed pair excludes the attachment and its human row together.
  queuedAt(await evidence('claim-pair', [tabQueued('q1', TAB_TEXT), tabHuman('h1', TAB_TEXT, { queued_command_id: 'q1' }), tabQueued('q2', SPACED_TEXT)],
    { claims: o => [{ type: 'user', offset: o[1], queued_offset: o[0] }] }), 2);

  // Across phases: expansion can add a competing human row or attachment.
  pending(await evidence('hq-exp-then-exact', [tabHuman('h1', SPACED_TEXT), tabQueued('q1', TAB_TEXT)]), 'expansion-only row before exact attachment');
  pending(await evidence('hq-exact-then-exp', [tabHuman('h1', TAB_TEXT), tabQueued('q1', SPACED_TEXT)]), 'exact row before expanded attachment');
  pending(await evidence('hh', [tabHuman('h1', SPACED_TEXT), tabHuman('h2', TAB_TEXT)]), 'expanded and exact human rows');
  settled(await evidence('hq-exact', [tabHuman('h1', TAB_TEXT), tabQueued('q1', TAB_TEXT)]), 'h1');
  pending(await evidence('hq-spaced', [tabHuman('h1', SPACED_TEXT), tabQueued('q1', SPACED_TEXT)]), 'distinct expanded human and attachment');
  settled(await evidence('other-session-queue', [tabQueued('foreign', SPACED_TEXT, { sessionId: 'other' }), tabHuman('h1', TAB_TEXT)]), 'h1');
  settled(await evidence('hq-claimed', [tabHuman('h1', SPACED_TEXT), tabQueued('q1', TAB_TEXT)], { claims: claimQueue(1) }), 'h1');
  queuedAt(await evidence('hq-row-claimed', [tabHuman('h1', SPACED_TEXT), tabQueued('q1', TAB_TEXT)], { claims: o => [{ type: 'user', offset: o[0] }] }), 1);

  // A follow-on consumption of an attachment is the same prompt, whatever kind its text is.
  for (const [name, queueText, humanText] of [['ss', SPACED_TEXT, SPACED_TEXT], ['es', TAB_TEXT, SPACED_TEXT], ['se', SPACED_TEXT, TAB_TEXT]]) {
    const linked = await evidence(`follow-${name}`, [tabQueued('q1', queueText), tabHuman('h1', humanText, { queued_command_id: 'q1' })]);
    settled(linked, 'h1');
    assert.equal(linked.ev.transcript_record.queued_offset, linked.offsets[0]);
  }
  settled(await evidence('follow-no-ids', [tabQueued('q1', SPACED_TEXT), tabHuman('h1', SPACED_TEXT)]), 'h1');
  // Its unique positive link still outranks unlinked rows that match by text; without one the rows stay ambiguous.
  settled(await evidence('link-wins', [tabQueued('q1', SPACED_TEXT), tabHuman('h-a', TAB_TEXT), tabHuman('h-b', SPACED_TEXT, { queued_command_id: 'q1' })]), 'h-b');
  queuedAt(await evidence('link-none', [tabQueued('q1', SPACED_TEXT), tabHuman('h-a', TAB_TEXT), tabHuman('h-b', SPACED_TEXT)]), 0);
  // A consumption linked to another attachment is not this attachment's consumption.
  queuedAt(await evidence('other-link', [tabQueued('q1', TAB_TEXT), tabHuman('h-o', SPACED_TEXT, { queued_command_id: 'q-other' })]), 0);

  // A linked same-run steer keeps its precedence over expanded and exact competitors.
  const steer = { intent: 'send_now', intended_turn_id: 'turn-x' };
  const linkedSteer = await evidence('steer', [tabHuman('p1', TAB_TEXT), tabHuman('p2', SPACED_TEXT, { steering: true })], steer);
  settled(linkedSteer, 'p2');
  assert.equal(linkedSteer.ev.turn_id, 'turn-x');
  assert.equal(linkedSteer.ev.same_turn, true);
  pending(await evidence('steer-ordinary', [tabHuman('p1', TAB_TEXT), tabHuman('p2', SPACED_TEXT, { steering: true })]), 'no link, two rows');
  settled(await evidence('steer-over-queue', [tabHuman('p2', SPACED_TEXT, { steering: true }), tabQueued('q1', TAB_TEXT)], steer), 'p2');
  pending(await evidence('unlinked-over-queue', [tabHuman('p2', SPACED_TEXT, { steering: true }), tabQueued('q1', TAB_TEXT)]), 'ordinary receipt has no link');
});

test('an enrolled Claude receipt left pending by a tab-expanded transcript settles on lookup without new pane input', async () => {
  const root = await makeTemp('lead-input-tab-http-');
  const acctDir = path.join(root, 'claude-acct');
  const transcript = path.join(acctDir, 'projects', 'proj', `${TAB_SID}.jsonl`);
  const append = (...rows) => fs.appendFile(transcript, rows.map(row => `${JSON.stringify(row)}\n`).join(''));
  await write(transcript, `${JSON.stringify(tabHuman('origin-turn', 'Original task'))}\n`);
  // The real Claude composer reads the placeholder in readyClaude as a draft, so this test uses an empty prompt.
  const emptyClaude = 'auto mode on\n❯ \n';
  const pastedClaude = '────────────────\n❯ [Pasted text #1 +1 lines]\n────────────────\nauto mode on\n';
  const env = await setupService(root, { paneText: emptyClaude });
  try {
    seedLead(env, { cli_session_id: TAB_SID, account_dir: acctDir });
    assert.equal((await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1' })).status, 200);
    const realTmux = env.instance.tmux;
    env.instance.tmux = (args, opts) => {
      if (args[0] === 'paste-buffer') env.setPane(pastedClaude);
      if (args[0] === 'send-keys' && args.includes('Enter')) env.setPane(emptyClaude);
      return realTmux(args, opts);
    };
    const inputCalls = () => env.tmuxCalls.filter(call => ['load-buffer', 'paste-buffer'].includes(call.args[0]) || (call.args[0] === 'send-keys' && call.args.includes('Enter'))).length;
    const submit = id => api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id, text: TAB_TEXT, kind: 'user', pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'ordinary',
    });
    const lookup = id => api(env, 'GET', `/v1/lead-input/wc-t-lead/receipts/${id}`);

    // The one send leaves the receipt pending: the transcript has nothing for it yet.
    const sent = await submit('r-tab');
    assert.equal(sent.status, 200);
    assert.equal(sent.body.disposition, 'pending', JSON.stringify(sent.body));
    assert.equal(sent.body.reason, 'evidence_pending');
    assert.equal(inputCalls(), 3);
    assert.equal(env.instance.sessions['wc-t-lead'].lead_input.receipts['r-tab'].text, TAB_TEXT);
    const callsAfterSend = env.tmuxCalls.length;

    // Evidence that differs only in whitespace leaves it pending.
    await append(tabHuman('h-wrong', 'a  b\nline'));
    assert.equal((await lookup('r-tab')).body.disposition, 'pending');
    // The four-space form of the sent text settles it through ordinary reconciliation.
    await append(tabHuman('h-spaced', SPACED_TEXT));
    const settled = await lookup('r-tab');
    assert.equal(settled.status, 200);
    assert.equal(settled.body.disposition, 'accepted');
    assert.equal(settled.body.turn_id, 'h-spaced');
    assert.equal(settled.body.transcript_record.uuid, 'h-spaced');
    assert.equal(env.instance.sessions['wc-t-lead'].lead_input.receipts['r-tab'].disposition, 'accepted');
    assert.equal((await lookup('r-tab')).body.disposition, 'accepted');
    // Reconciliation sent nothing: no paste or Enter beyond the original send, and no tmux call at all.
    assert.equal(inputCalls(), 3);
    assert.equal(env.tmuxCalls.length, callsAfterSend);

    // A second send of the same text whose evidence is an exact and an expanded attachment stays pending, still with no new input.
    const second = await submit('r-tab-2');
    assert.equal(second.body.disposition, 'pending');
    const callsAfterSecond = env.tmuxCalls.length;
    assert.equal(inputCalls(), 6);
    await append(tabQueued('q1', SPACED_TEXT), tabQueued('q2', TAB_TEXT));
    const competing = await lookup('r-tab-2');
    assert.equal(competing.body.disposition, 'pending');
    assert.equal(env.instance.sessions['wc-t-lead'].lead_input.receipts['r-tab-2'].transcript_record, null);
    assert.equal(inputCalls(), 6);
    assert.equal(env.tmuxCalls.length, callsAfterSecond);
  } finally { await env.close(); }
});

test('manual transfer waits for enrolled write but not its held verification, and fences later matching evidence', async () => {
  const root = await makeTemp('lead-input-transfer-');
  const env = await setupService(root, { serviceOptions: { submitVerifyTimeoutMs: 5000 } });
  const adapter = connectors.machine('claude');
  const old = { composer: adapter.leadInputComposer, boundary: adapter.leadInputBoundary, evidence: adapter.leadInputEvidence, turn: adapter.leadInputTurn };
  const leadInput = require('../lib/lead-input');
  let composer = { focused: true, empty: true };
  let manualActive = false;
  let takenOver = false;
  let unblockWrite, unblockEvidence, enteredWrite, enteredEvidence;
  const writeEntered = new Promise(resolve => { enteredWrite = resolve; });
  const writeRelease = new Promise(resolve => { unblockWrite = resolve; });
  const evidenceEntered = new Promise(resolve => { enteredEvidence = resolve; });
  const evidenceRelease = new Promise(resolve => { unblockEvidence = resolve; });
  const start = Date.now();
  const events = [];
  let holdWrite = false;
  const persist = env.instance.persistSessions.bind(env.instance);
  env.instance.persistSessions = async () => {
    if (holdWrite) { holdWrite = false; events.push(['write-held', Date.now() - start]); enteredWrite(); await writeRelease; }
    return persist();
  };
  env.instance.typing = {
    isActive: () => manualActive,
    hasTakenOver: () => takenOver,
    assertUnattended() { if (manualActive) throw Object.assign(new Error('typing active'), { status: 409, code: 'typing_paused' }); },
  };
  adapter.leadInputComposer = () => composer;
  adapter.leadInputBoundary = () => ({ file: 'log', offset: 0 });
  adapter.leadInputTurn = () => ({ turn_id: null, turn_state: 'ended' });
  adapter.leadInputEvidence = async (_session, rec) => {
    if (rec.id === 'old') { events.push(['verification-held', Date.now() - start]); enteredEvidence(); await evidenceRelease; }
    return { disposition: 'accepted', turn_id: `turn-${rec.id}`, turn_state: 'active' };
  };
  const tmux = env.instance.tmux;
  env.instance.tmux = (args, opts) => {
    if (args[0] === 'paste-buffer') { composer = { focused: true, empty: false, pasteIndicator: true, draft: 'same' }; holdWrite = true; }
    if (args[0] === 'send-keys' && args.includes('Enter')) composer = { focused: true, empty: true };
    return tmux(args, opts);
  };
  const payload = id => ({ id, text: 'same', kind: 'user', pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'ordinary' });
  try {
    const session = seedLead(env);
    await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'transfer' });
    const typing = env.instance.typing;
    env.instance.typing = undefined;
    await assert.rejects(leadInput.submitLeadInput(env.instance, session.name, payload('unavailable'),
      { adapters: { claude: adapter }, defaultAccount: () => 'default-claude' }), { code: 'typing_paused' });
    env.instance.typing = typing;
    const first = api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', payload('old'));
    await writeEntered;
    let manualDone = false;
    const manual = env.instance.withSessionLock(session.name, () => env.instance.withHookLock(session.name, async () => {
      manualActive = true;
      takenOver = true;
      await leadInput.transferForManualLocked(env.instance, session);
      env.instance.tmux(['send-keys', '-t', session.name, 'x']);
      manualDone = true;
      events.push(['manual-key', Date.now() - start]);
    }));
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(manualDone, false);
    unblockWrite();
    await Promise.all([manual, evidenceEntered]);
    assert.equal(env.tmuxCalls.filter(c => c.args.includes('Enter')).length, 1);
    const before = env.tmuxCalls.length;
    await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', payload('old'));
    assert.equal(env.tmuxCalls.length, before);
    const opts = { adapters: { claude: adapter }, defaultAccount: () => 'default-claude' };
    await assert.rejects(leadInput.submitLeadInput(env.instance, session.name, payload('paused'), opts), { code: 'typing_paused' });
    manualActive = false;
    composer = { focused: true, empty: false, draft: 'manual text' };
    await assert.rejects(leadInput.submitLeadInput(env.instance, session.name, payload('draft'), opts), { code: 'typing_draft' });
    assert.equal(env.tmuxCalls.length, before);
    composer = { focused: true, empty: true };
    const later = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', payload('later'));
    assert.equal(later.body.disposition, 'accepted');
    events.push(['later-accepted', Date.now() - start]);
    unblockEvidence();
    const original = await first;
    assert.equal(original.body.terminal_transferred, true);
    assert.notEqual(original.body.disposition, 'accepted');
    assert.equal(session.lead_input.receipts.old.text, 'same');
    const fetched = await api(env, 'GET', '/v1/lead-input/wc-t-lead/receipts/old');
    assert.equal(fetched.body.terminal_transferred, true);
    await api(env, 'POST', '/v1/lead-input/wc-t-lead/receipts/old/finalize', {});
    await leadInput.finalizeOnStop(env.instance, session);
    assert.equal(session.lead_input.receipts.old.text, 'same');

    let releaseRead, readEntered;
    const readHeld = new Promise(resolve => { readEntered = resolve; });
    const readRelease = new Promise(resolve => { releaseRead = resolve; });
    session.lead_input.receipts.lookup = { ...session.lead_input.receipts.old, id: 'lookup', terminal_transferred: false, attempt_id: 'lookup-attempt' };
    adapter.leadInputEvidence = async () => { readEntered(); await readRelease; return { disposition: 'accepted', turn_id: 'late', turn_state: 'active' }; };
    const read = api(env, 'GET', '/v1/lead-input/wc-t-lead/receipts/lookup');
    await readHeld;
    await env.instance.withSessionLock(session.name, () => env.instance.withHookLock(session.name, async () => {
      await leadInput.transferForManualLocked(env.instance, session);
      events.push(['manual-during-lookup', Date.now() - start]);
    }));
    releaseRead();
    const readResult = await read;
    assert.equal(readResult.body.terminal_transferred, true);
    assert.notEqual(readResult.body.disposition, 'accepted');
    console.log(`transfer evidence target ${session.name}: ${JSON.stringify(events)}`);
  } finally {
    unblockWrite(); unblockEvidence();
    adapter.leadInputComposer = old.composer; adapter.leadInputBoundary = old.boundary; adapter.leadInputEvidence = old.evidence; adapter.leadInputTurn = old.turn;
    await env.close();
  }
});

test('receipt turn and structured Stop observations release locks and discard retired attempts', async () => {
  const root = await makeTemp('lead-input-staged-observation-');
  const env = await setupService(root);
  const adapter = connectors.machine('claude');
  const old = { turn: adapter.leadInputTurn, verify: adapter.verifyStructuredStop };
  const leadInput = require('../lib/lead-input');
  const opts = { adapters: { claude: adapter }, defaultAccount: () => 'default-claude' };
  const wait = promise => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error('observation deadline')), 3000))]);
  try {
    const session = seedLead(env, { hook_transport: 'structured-stop', codex_thread_id: 'thread-1' });
    await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'staged' });
    const base = { id: 'r', kind: 'user', disposition: 'accepted', attempt_id: 'attempt-1',
      session_instance: 'inst-1', pane_generation: 1, account: 'default-claude',
      turn_id: 'turn-1', turn_state: 'active', boundary: { thread_id: 'thread-1' },
      transcript_record: { file: 'transcript', dev: 1, ino: 2, offset: 10 } };
    session.lead_input.receipts.r = { ...base };
    let entered, release;
    let held = new Promise(resolve => { entered = resolve; });
    let resume = new Promise(resolve => { release = resolve; });
    adapter.leadInputTurn = async () => { entered(); await resume; return { turn_id: 'turn-1', turn_state: 'ended' }; };
    const lookup = leadInput.getLeadInputReceipt(env.instance, session.name, 'r', opts);
    await wait(held);
    await wait(env.instance.withSessionLock(session.name, () => env.instance.withHookLock(session.name, async () => {
      session.lead_input.receipts.r = { ...base, attempt_id: 'attempt-2' };
    })));
    release();
    await wait(lookup);
    assert.equal(session.lead_input.receipts.r.turn_state, 'active');
    assert.equal(session.lead_input.receipts.r.attempt_id, 'attempt-2');

    session.lead_input.receipts.r.turn_state = 'ended';
    held = new Promise(resolve => { entered = resolve; });
    resume = new Promise(resolve => { release = resolve; });
    adapter.verifyStructuredStop = async () => { entered(); await resume; return { status: 'pending', cursor: 'late-cursor' }; };
    const lookupStop = leadInput.getLeadInputReceipt(env.instance, session.name, 'r', opts);
    await wait(held);
    await wait(env.instance.withSessionLock(session.name, () => env.instance.withHookLock(session.name, async () => {
      session.lead_input.receipts.r = { ...base, attempt_id: 'attempt-3', turn_state: 'ended' };
    })));
    release();
    await wait(lookupStop);
    assert.equal(session.lead_input.receipts.r.attempt_id, 'attempt-3');
    assert.equal(session.lead_input.receipts.r.structured_recovery_cursor, undefined);
    adapter.verifyStructuredStop = async () => ({ status: 'pending', cursor: 'current-cursor' });
    await leadInput.getLeadInputReceipt(env.instance, session.name, 'r', opts);
    assert.equal(session.lead_input.receipts.r.structured_recovery_cursor, 'current-cursor');
  } finally {
    adapter.leadInputTurn = old.turn;
    adapter.verifyStructuredStop = old.verify;
    await env.close();
  }
});

test('Codex first verified initialize Stop binds the rollout and completes the saved receipt', async t => {
  const cases = ['direct hook', 'raw spool', 'raw spool during Stop', 'live locked revisit', 'transfer during hook observation'];
  for (const delivery of cases) await t.test(delivery, { timeout: 5000 }, async () => {
    const root = await makeTemp('lead-input-codex-first-stop-');
    const env = await setupService(root, { paneText: '› Ask Codex to do anything\n' });
    const adapter = connectors.machine('codex');
    const leadInput = require('../lib/lead-input');
    const originalEvidence = adapter.leadInputEvidence;
    const account = 'default-codex';
    const threadId = 'codex-first-thread';
    const turnId = 'codex-first-turn';
    const sourceId = 'codex-first-stop';
    const accountDir = path.join(root, 'codex');
    const rollout = path.join(accountDir, 'sessions', '2026', '12', `rollout-2026-12-12-${threadId}.jsonl`);
    const thread = seedLead(env, { cli: 'codex', account, account_dir: accountDir, idle_start: true,
      restart_attempt: 'restart-first-stop', succession_activated: true, hook_transport: 'legacy' });
    const { name } = thread;
    const headers = { 'x-wheelchair-session-token': thread.token };
    const wait = promise => Promise.race([promise, new Promise((_, reject) => {
      const timer = setTimeout(() => reject(new Error('initialize observation deadline')), 2000);
      timer.unref();
    })]);
    let releaseObservation;
    let postingStop;
    try {
      const tmux = env.instance.tmux;
      env.instance.tmux = (args, opts) => {
        if (args[0] === 'paste-buffer') env.setPane('› [Pasted Content 1]\n');
        if (args[0] === 'send-keys' && args.includes('Enter')) env.setPane('› Ask Codex to do anything\n');
        return tmux(args, opts);
      };
      const enrolled = await api(env, 'POST', `/v1/lead-input/${name}/enroll`, { enrollment_id: 'codex-initialize' });
      assert.equal(enrolled.status, 200);
      const submitted = await api(env, 'POST', `/v1/lead-input/${name}/submit`, {
        id: 'init', kind: 'initialize', text: 'Initialize the replacement lead', intent: 'ordinary',
        account, session_instance: thread.session_instance, pane_generation: thread.pane_generation,
      });
      assert.equal(submitted.status, 200);
      assert.equal(submitted.body.disposition, 'pending');
      const init = thread.lead_input.receipts.init;
      assert.equal(init.enter_attempted, true);
      assert.equal(init.boundary.unbound, true);
      assert.equal(thread.codex_thread_id, undefined);
      assert.equal(thread.source_transcript, undefined);

      const timestamp = new Date(Date.parse(init.boundary.created_at) + 100).toISOString();
      const rows = [
        { type: 'session_meta', payload: { id: threadId, cwd: thread.worktree } },
        { type: 'event_msg', payload: { type: 'task_started', turn_id: turnId } },
        { type: 'event_msg', payload: { type: 'user_message', message: init.text } },
        { type: 'event_msg', payload: { type: 'task_complete', turn_id: turnId } },
      ];
      await write(rollout, rows.map(row => JSON.stringify({ timestamp, ...row })).join('\n') + '\n');
      const event = { type: 'turn-ended', 'thread-id': threadId, 'turn-id': turnId, 'input-messages': [init.text],
        source_id: sourceId, session_instance: thread.session_instance, origin: { account, generation: 1 } };

      const ignored = await api(env, 'POST', '/v1/agent/hooks', { ...event, 'input-messages': ['Generate a title'] }, headers);
      assert.equal(ignored.body.ignored, true);
      assert.equal(thread.codex_thread_id, undefined);
      assert.equal(init.disposition, 'pending');

      let raw;
      if (delivery === 'direct hook') {
        const response = await api(env, 'POST', '/v1/agent/hooks', event, headers);
        assert.deepEqual(response, { status: 202, body: { ok: true } });
      } else if (delivery === 'raw spool' || delivery === 'raw spool during Stop' || delivery === 'live locked revisit') {
        raw = await env.instance.spool('events', { ...event, session: name, prepared: false });
        if (delivery === 'raw spool') await env.instance.prepareOfflineHooks();
        if (delivery === 'raw spool during Stop') {
          const stopped = await api(env, 'DELETE', `/v1/sessions/${name}`);
          assert.equal(stopped.status, 200);
          assert.equal(thread.status, 'stopped');
        }
        if (delivery === 'live locked revisit') {
          await env.instance.withSessionLock(name, () => env.instance.withHookLock(name, () =>
            env.instance.prepareOfflineHooksForSession(name)));
          assert.equal(init.disposition, 'pending');
          assert.equal(thread.lead_input.pending_candidates[sourceId].event['thread-id'], threadId);
          await env.instance.pollReadiness();
          await env.instance.prepareOfflineHooks();
        }
      } else {
        let observed;
        const observationEntered = new Promise(resolve => { observed = resolve; });
        const observationHeld = new Promise(resolve => { releaseObservation = resolve; });
        adapter.leadInputEvidence = async (session, receipt, pane) => {
          assert.equal(session.codex_thread_id, threadId);
          assert.equal(session.source_transcript, rollout);
          const evidence = await originalEvidence.call(adapter, session, receipt, pane);
          assert.equal(evidence.disposition, 'accepted');
          observed();
          await observationHeld;
          return evidence;
        };
        postingStop = api(env, 'POST', '/v1/agent/hooks', event, headers);
        await wait(observationEntered);
        const saved = JSON.parse(await fs.readFile(path.join(env.state, 'sessions.json'), 'utf8'))[name];
        assert.equal(saved.codex_thread_id, threadId);
        assert.equal(saved.lead_input.pending_candidates[sourceId].event['thread-id'], threadId);
        await wait(env.instance.withSessionLock(name, () => env.instance.withHookLock(name, async () => {
          await leadInput.transferForManualLocked(env.instance, thread);
          env.instance.tmux(['send-keys', '-t', name, 'x']);
        })));
        releaseObservation();
        assert.deepEqual(await wait(postingStop), { status: 202, body: { ok: true } });
        assert.equal(init.terminal_transferred, true);
        assert.equal(init.boundary.unbound, true);
        assert.equal(init.disposition, 'pending');
        assert.equal(init.completion, null);
        assert.ok(thread.lead_input.prepared_completions[sourceId]);
        return;
      }

      assert.equal(thread.codex_thread_id, threadId);
      assert.equal(thread.source_transcript, rollout);
      assert.equal(init.disposition, 'accepted');
      assert.equal(init.boundary.unbound, false);
      assert.equal(init.transcript_record.file, rollout);
      assert.equal(init.turn_state, 'ended');
      assert.equal(init.completion.receipt_turn_id, turnId);
      assert.equal(init.completion_applied, true);
      assert.equal(thread.lead_input.pending_candidates[sourceId], undefined);
      assert.deepEqual(thread.lead_input.prepared_completions[sourceId].event, init.completion);
      const saved = JSON.parse(await fs.readFile(path.join(env.state, 'sessions.json'), 'utf8'))[name];
      assert.deepEqual(saved.lead_input.receipts.init.completion, init.completion);
      if (raw) {
        const prepared = JSON.parse(await fs.readFile(raw.file, 'utf8'));
        assert.equal(prepared.prepared, true);
        assert.equal(prepared.delivery_id, raw.payload.delivery_id);
        assert.equal(prepared.receipt_turn_id, turnId);
      }
    } finally {
      releaseObservation?.();
      await postingStop?.catch(() => {});
      adapter.leadInputEvidence = originalEvidence;
      await env.close();
    }
  });
});

test('targeted Kimi Stop polling reconciles the first initialize receipt under the caller lock', { timeout: 5000 }, async () => {
  const root = await makeTemp('lead-input-kimi-first-stop-');
  const idlePane = '│ >\nAsk When Needed\ncontext: 0%\n';
  const env = await setupService(root, { paneText: idlePane });
  clearInterval(env.instance.kimiTimer);
  try {
    const account = 'default-kimi';
    const accountDir = path.join(root, 'kimi');
    const session = seedLead(env, { cli: 'kimi', account, account_dir: accountDir, idle_start: true,
      ready_at: new Date().toISOString(), restart_attempt: 'kimi-stop', succession_activated: true });
    const { name } = session;
    const tmux = env.instance.tmux;
    env.instance.tmux = (args, opts) => {
      if (args[0] === 'paste-buffer') env.setPane('│ > [Pasted Content 2000 chars]\ncontext: 0%\n');
      if (args[0] === 'send-keys' && args.includes('Enter')) env.setPane(idlePane);
      return tmux(args, opts);
    };
    const enrolled = await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'kimi-initialize' });
    assert.equal(enrolled.status, 200);
    const submitted = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'init', kind: 'initialize', text: 'Initialize the replacement lead', intent: 'ordinary',
      account, session_instance: session.session_instance, pane_generation: session.pane_generation,
    });
    assert.equal(submitted.body.disposition, 'pending');
    const init = session.lead_input.receipts.init;
    assert.equal(init.boundary.unbound, true);
    assert.equal(init.enter_attempted, true);
    const wire = path.join(accountDir, 'sessions', 'work', 'first', 'agents', 'main', 'wire.jsonl');
    const rows = [
      { type: 'metadata', protocol_version: '1.5', min_protocol_version: '1.5' },
      { type: 'turn.prompt', agentId: 'main', turnId: 0, origin: { kind: 'user' }, input: [{ type: 'text', text: init.text }] },
      { type: 'turn.ended', agentId: 'main', turnId: 0, reason: 'completed' },
    ];
    await write(wire, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
    const response = await fetch(env.base + '/v1/sessions/' + name, {
      method: 'DELETE', headers: hubHeader, signal: AbortSignal.timeout(3000),
    });
    assert.equal(response.status, 200);
    assert.equal(session.status, 'stopped');
    assert.equal(session.kimi_last_turn, 0);
    assert.equal(init.transcript_record.file, wire);
    assert.equal(init.turn_state, 'ended');
    assert.equal(init.completion.receipt_turn_id, '0');
  } finally {
    env.instance.server.closeAllConnections();
    await env.close();
  }
});

test('enrolled follow_update on /submit enforces authority fence, normalizes receipt, and reopens after exact turn end', async () => {
  const root = await makeTemp('lead-input-follow-update-');
  const claudeIdlePane = '────────────────────────\n❯ \n────────────────────────\nauto mode on\n';
  const claudePastedPane = '────────────────────────\n❯ [Pasted text #1 +1 lines]\n────────────────────────\nauto mode on\n';
  const env = await setupService(root, { paneText: claudeIdlePane });
  const transcript = path.join(root, 'claude-transcript.jsonl');
  await write(transcript, '');
  const session = seedLead(env, {
    cli: 'claude',
    cli_session_id: 'cli-fu-1',
    account: 'default',
    project_lead: true,
    follow_update_protocol: 1,
    source_transcript: transcript,
    token: 'enrolled-pl-token',
  });
  const tmux = env.instance.tmux;
  env.instance.tmux = (args, opts) => {
    if (args[0] === 'paste-buffer') env.setPane(claudePastedPane);
    if (args[0] === 'send-keys' && args.includes('Enter')) env.setPane(claudeIdlePane);
    return tmux(args, opts);
  };
  try {
    const enrolled = await api(env, 'POST', `/v1/lead-input/${session.name}/enroll`, { enrollment_id: 'enr-fu-1' });
    assert.equal(enrolled.status, 200);

    // Unknown/missing receipt is uncertain.
    const missing = await api(env, 'GET', `/v1/lead-input/${session.name}/receipts/fu-missing`);
    assert.equal(missing.status, 200);
    assert.equal(missing.body.disposition, 'absent');
    assert.equal(Object.hasOwn(missing.body, 'follow_update'), false);

    const submitId = 'fu-enr-1';
    const text = `[wc:follow-update ${submitId}]\nThread t2 is blocked.`;
    // /consultation no longer accepts follow_update without consultation fields.
    const oldConsultation = await api(env, 'POST', `/v1/lead-input/${session.name}/consultation`, {
      submit_id: submitId,
      text,
      follow_update: true,
      session_instance: session.session_instance,
      pane_generation: session.pane_generation,
      account: 'default',
    });
    assert.equal(oldConsultation.status, 400);

    const postRes = await api(env, 'POST', `/v1/lead-input/${session.name}/submit`, {
      id: submitId,
      kind: 'follow_update',
      intent: 'ordinary',
      text,
      session_instance: session.session_instance,
      pane_generation: session.pane_generation,
      account: 'default',
    });
    assert.equal(postRes.status, 200, JSON.stringify(postRes.body));
    assert.equal(postRes.body.id, submitId);
    assert.equal(postRes.body.session_instance, session.session_instance);
    assert.equal(postRes.body.pane_generation, session.pane_generation);
    assert.equal(postRes.body.account, 'default');
    assert.equal(postRes.body.disposition, 'pending', JSON.stringify(postRes.body));
    assert.deepEqual(postRes.body.follow_update, { state: 'uncertain', turn_ended: false });

    // Authority fence is active while uncertain: cards and state-changing actions are denied, read-only actions allowed.
    const cardDenied = await api(env, 'POST', '/v1/agent/cards', { kind: 'needs', text: 'Nope' }, { 'x-wheelchair-session-token': 'enrolled-pl-token' });
    assert.equal(cardDenied.status, 403);
    const spoolFiles = await fs.readdir(path.join(env.state, 'spool', 'cards')).catch(() => []);
    assert.equal(spoolFiles.length, 0);

    const actionDenied = await api(env, 'POST', '/v1/agent/project-lead', { action: 'follow', thread: 't2' }, { 'x-wheelchair-session-token': 'enrolled-pl-token' });
    assert.equal(actionDenied.status, 403);

    // Ordinary user submit is blocked while follow_update is uncertain.
    const userBlocked = await api(env, 'POST', `/v1/lead-input/${session.name}/submit`, {
      id: 'usr-enr-1',
      kind: 'message',
      intent: 'ordinary',
      text: 'User message',
      session_instance: session.session_instance,
      pane_generation: session.pane_generation,
      account: 'default',
    });
    assert.equal(userBlocked.status, 200);
    assert.equal(userBlocked.body.disposition, 'no_effect');
    assert.equal(userBlocked.body.reason, 'pane_owned_by_receipt');

    // Claude may first take custody in its queue. That is not consumption.
    await fs.appendFile(transcript, JSON.stringify({
      type: 'attachment', uuid: 'q-fu', sessionId: 'cli-fu-1',
      attachment: { type: 'queued_command', id: 'queue-fu', commandMode: 'prompt', prompt: text, origin: { kind: 'human' } },
    }) + '\n');
    const queued = await api(env, 'GET', `/v1/lead-input/${session.name}/receipts/${submitId}`);
    assert.equal(queued.status, 200);
    assert.equal(queued.body.disposition, 'queued');
    assert.equal(queued.body.transcript_record.type, 'queued_command');
    assert.deepEqual(queued.body.follow_update, { state: 'uncertain', turn_ended: false });
    const queueDenied = await api(env, 'POST', '/v1/agent/cards', { kind: 'needs', text: 'Queued' }, { 'x-wheelchair-session-token': 'enrolled-pl-token' });
    assert.equal(queueDenied.status, 403);

    await fs.appendFile(transcript, JSON.stringify({
      type: 'user', uuid: 'unrelated', sessionId: 'cli-fu-1', origin: { kind: 'human' },
      message: { role: 'user', content: 'Unrelated input' },
    }) + '\n');
    const unrelated = await api(env, 'GET', `/v1/lead-input/${session.name}/receipts/${submitId}`);
    assert.equal(unrelated.body.disposition, 'queued');
    assert.deepEqual(unrelated.body.follow_update, { state: 'uncertain', turn_ended: false });

    // Even an already-positive receipt is not proof when it only names the queue.
    const rec = session.lead_input.receipts[submitId];
    rec.disposition = 'accepted';
    rec.turn_state = 'ended';
    const adapter = connectors.machine('claude');
    const originalEvidence = adapter.leadInputEvidence;
    const originalAssertUnattended = env.instance.typing.assertUnattended;
    let unproven;
    try {
      adapter.leadInputEvidence = async () => ({ disposition: 'accepted', turn_state: 'ended' });
      unproven = await api(env, 'GET', `/v1/lead-input/${session.name}/receipts/${submitId}`);
      env.instance.typing.assertUnattended = () => {
        throw Object.assign(new Error('test typing hold'), { status: 409 });
      };
      const heldStop = await api(env, 'DELETE', `/v1/sessions/${session.name}/follow-update-recovery`, {
        operation_id: 'resume-enrolled-1', thread_id: session.thread_id, submit_id: submitId,
        session_instance: session.session_instance, pane_generation: session.pane_generation, protocol: 'enrolled',
      });
      assert.equal(heldStop.status, 409);
      assert.equal(heldStop.body.error, 'test typing hold');
      assert.equal(session.follow_update_recovery_stop, undefined);
    } finally {
      adapter.leadInputEvidence = originalEvidence;
      env.instance.typing.assertUnattended = originalAssertUnattended;
    }
    assert.equal(unproven.body.disposition, 'accepted');
    assert.deepEqual(unproven.body.follow_update, { state: 'uncertain', turn_ended: false });
    const unprovenDenied = await api(env, 'POST', '/v1/agent/cards', { kind: 'needs', text: 'Unproven' }, { 'x-wheelchair-session-token': 'enrolled-pl-token' });
    assert.equal(unprovenDenied.status, 403);

    // Write exact Claude user input to transcript.
    await fs.appendFile(transcript, JSON.stringify({
      type: 'user',
      uuid: 'u-enr-1',
      queued_command_id: 'queue-fu',
      sessionId: 'cli-fu-1',
      origin: { kind: 'human' },
      message: { role: 'user', content: text },
    }) + '\n');

    const consumed = await api(env, 'GET', `/v1/lead-input/${session.name}/receipts/${submitId}`);
    assert.equal(consumed.status, 200);
    assert.equal(consumed.body.id, submitId);
    assert.equal(consumed.body.session_instance, session.session_instance);
    assert.equal(consumed.body.pane_generation, session.pane_generation);
    assert.equal(consumed.body.account, 'default');
    assert.equal(consumed.body.disposition, 'accepted');
    assert.deepEqual(consumed.body.follow_update, { state: 'consumed', turn_ended: false });
    // Later discard evidence must never replace a proven consumed receipt.
    adapter.leadInputEvidence = async () => ({ disposition: 'unsent', reason: 'queued_discarded', transcript_record: queued.body.transcript_record });
    try {
      const stillConsumed = await api(env, 'GET', `/v1/lead-input/${session.name}/receipts/${submitId}`);
      assert.deepEqual(stillConsumed.body.follow_update, { state: 'consumed', turn_ended: false });
    } finally { adapter.leadInputEvidence = originalEvidence; }

    // Still fenced while active; an unrelated earlier turn-ended does NOT close it.
    const unrelatedHook = await api(env, 'POST', '/v1/agent/hooks', {
      type: 'turn-ended',
      turn_id: 'u-ord-0',
      transcript_path: transcript,
    }, { 'x-wheelchair-session-token': 'enrolled-pl-token' });
    assert.equal(unrelatedHook.status, 202);
    const stillActive = await api(env, 'GET', `/v1/lead-input/${session.name}/receipts/${submitId}`);
    assert.deepEqual(stillActive.body.follow_update, { state: 'consumed', turn_ended: false });

    const activeCardDenied = await api(env, 'POST', '/v1/agent/cards', { kind: 'needs', text: 'Still active' }, { 'x-wheelchair-session-token': 'enrolled-pl-token' });
    assert.equal(activeCardDenied.status, 403);

    // Exact turn end arrives via hook.
    await fs.appendFile(transcript, [
      JSON.stringify({
        type: 'assistant',
        uuid: 'a-enr-1',
        parentUuid: 'u-enr-1',
        sessionId: 'cli-fu-1',
        message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: 'Noted.' }] },
      }),
      JSON.stringify({
        type: 'system',
        subtype: 'stop_hook_summary',
        preventedContinuation: false,
        sessionId: 'cli-fu-1',
      }),
    ].join('\n') + '\n');
    const hookRes = await api(env, 'POST', '/v1/agent/hooks', {
      type: 'turn-ended',
      turn_id: 'u-enr-1',
      transcript_path: transcript,
    }, { 'x-wheelchair-session-token': 'enrolled-pl-token' });
    assert.equal(hookRes.status, 202);

    const ended = await api(env, 'GET', `/v1/lead-input/${session.name}/receipts/${submitId}`);
    assert.equal(ended.status, 200);
    assert.deepEqual(ended.body.follow_update, { state: 'consumed', turn_ended: true });

    const cancelledStop = await api(env, 'DELETE', `/v1/sessions/${session.name}/follow-update-recovery`, {
      operation_id: 'resume-enrolled-1',
      thread_id: session.thread_id,
      session_instance: session.session_instance,
      pane_generation: session.pane_generation,
      submit_id: submitId,
      protocol: 'enrolled',
    });
    assert.equal(cancelledStop.status, 200);
    assert.equal(cancelledStop.body.state, 'settled');
    assert.equal(cancelledStop.body.outcome, 'consumed');
    assert.equal(session.follow_update_recovery_stop, undefined);

    // Fence reopened immediately for next actual user input, preserving ordinary receipt shape.
    const userAfter = await api(env, 'POST', `/v1/lead-input/${session.name}/submit`, {
      id: 'usr-enr-2',
      kind: 'message',
      intent: 'ordinary',
      text: 'User follow-up',
      session_instance: session.session_instance,
      pane_generation: session.pane_generation,
      account: 'default',
    });
    assert.equal(userAfter.status, 200);
    assert.equal(Object.hasOwn(userAfter.body, 'follow_update'), false);
    const userAfterLookup = await api(env, 'GET', `/v1/lead-input/${session.name}/receipts/usr-enr-2`);
    assert.equal(userAfterLookup.status, 200);
    assert.equal(Object.hasOwn(userAfterLookup.body, 'follow_update'), false);
  } finally {
    await env.close();
  }
});

test('enrolled follow_update rejects incompatible session and allows retry after no_effect', async () => {
  const root = await makeTemp('lead-input-follow-noeffect-');
  const claudeIdlePane = '────────────────────────\n❯ \n────────────────────────\nauto mode on\n';
  const claudePastedPane = '────────────────────────\n❯ [Pasted text #1 +1 lines]\n────────────────────────\nauto mode on\n';
  const env = await setupService(root, { paneText: claudeIdlePane });
  const transcript = path.join(root, 'claude-noeffect.jsonl');
  await write(transcript, '');
  const session = seedLead(env, {
    cli: 'claude',
    cli_session_id: 'cli-fu-2',
    account: 'default',
    project_lead: true,
    source_transcript: transcript,
    token: 'enr-incompat-token',
  });
  try {
    await api(env, 'POST', `/v1/lead-input/${session.name}/enroll`, { enrollment_id: 'enr-incompat' });
    const submitId = 'fu-incompat-1';
    const text = `[wc:follow-update ${submitId}]\nHello`;
    const incompat = await api(env, 'POST', `/v1/lead-input/${session.name}/submit`, {
      id: submitId,
      kind: 'follow_update',
      intent: 'ordinary',
      text,
      session_instance: session.session_instance,
      pane_generation: session.pane_generation,
      account: 'default',
    });
    assert.equal(incompat.status, 409);

    // Enable protocol and test pre-paste no_effect (prompt_open, paste fail) then retry.
    session.follow_update_protocol = 1;
    session.prompt_open = true;
    const blocked = await api(env, 'POST', `/v1/lead-input/${session.name}/submit`, {
      id: submitId,
      kind: 'follow_update',
      intent: 'ordinary',
      text,
      session_instance: session.session_instance,
      pane_generation: session.pane_generation,
      account: 'default',
    });
    assert.equal(blocked.status, 200);
    assert.equal(blocked.body.id, submitId);
    assert.equal(blocked.body.session_instance, session.session_instance);
    assert.equal(blocked.body.pane_generation, session.pane_generation);
    assert.equal(blocked.body.account, 'default');
    assert.equal(blocked.body.disposition, 'no_effect');
    assert.equal(blocked.body.reason, 'prompt_open');
    assert.deepEqual(blocked.body.follow_update, { state: 'no_effect', turn_ended: false });

    session.prompt_open = false;
    env.setPasteFail(true);
    const pasteFail = await api(env, 'POST', `/v1/lead-input/${session.name}/submit`, {
      id: submitId,
      kind: 'follow_update',
      intent: 'ordinary',
      text,
      session_instance: session.session_instance,
      pane_generation: session.pane_generation,
      account: 'default',
    });
    assert.equal(pasteFail.status, 200, JSON.stringify(pasteFail.body));
    assert.equal(pasteFail.body.id, submitId);
    assert.equal(pasteFail.body.session_instance, session.session_instance);
    assert.equal(pasteFail.body.pane_generation, session.pane_generation);
    assert.equal(pasteFail.body.account, 'default');
    assert.deepEqual(pasteFail.body.follow_update, { state: 'no_effect', turn_ended: false });

    // Retry with same id succeeds once paste & transcript work.
    env.setPasteFail(false);
    const origTmux = env.instance.tmux;
    env.instance.tmux = (args, opts) => {
      if (args[0] === 'paste-buffer') env.setPane(claudePastedPane);
      if (args[0] === 'send-keys' && args.includes('Enter')) {
        env.setPane(claudeIdlePane);
        require('node:fs').appendFileSync(transcript, JSON.stringify({
          type: 'user', uuid: 'u-retry', sessionId: 'cli-fu-2', origin: { kind: 'human' }, message: { role: 'user', content: text },
        }) + '\n');
      }
      return origTmux(args, opts);
    };
    const retried = await api(env, 'POST', `/v1/lead-input/${session.name}/submit`, {
      id: submitId,
      kind: 'follow_update',
      intent: 'ordinary',
      text,
      session_instance: session.session_instance,
      pane_generation: session.pane_generation,
      account: 'default',
    });
    assert.equal(retried.status, 200);
    assert.equal(retried.body.id, submitId);
    assert.equal(retried.body.session_instance, session.session_instance);
    assert.equal(retried.body.pane_generation, session.pane_generation);
    assert.equal(retried.body.account, 'default');
    assert.deepEqual(retried.body.follow_update, { state: 'consumed', turn_ended: false });
  } finally {
    await env.close();
  }
});

test('enrolled follow update settles only its bound discarded queue before recovery stop admission', async () => {
  const root = await makeTemp('lead-input-discard-');
  const idle = '────────────────────────\n❯ \n────────────────────────\nauto mode on\n';
  const pasted = '────────────────────────\n❯ [Pasted text #1 +1 lines]\n────────────────────────\nauto mode on\n';
  const env = await setupService(root, { paneText: idle });
  const transcript = path.join(root, 'transcript.jsonl');
  await write(transcript, '');
  const session = seedLead(env, { cli_session_id: 'cli-discard', account: 'default', project_lead: true,
    follow_update_protocol: 1, source_transcript: transcript });
  const tmux = env.instance.tmux;
  env.instance.tmux = (args, opts) => {
    if (args[0] === 'paste-buffer') env.setPane(pasted);
    if (args[0] === 'send-keys' && args.includes('Enter')) env.setPane(idle);
    return tmux(args, opts);
  };
  const adapter = connectors.machine('claude');
  const originalEvidence = adapter.leadInputEvidence;
  const originalAssert = env.instance.typing.assertUnattended;
  try {
    assert.equal((await api(env, 'POST', `/v1/lead-input/${session.name}/enroll`, { enrollment_id: 'discard-enrollment' })).status, 200);
    const id = 'discard-update';
    const text = `[wc:follow-update ${id}]\nPrivate update`;
    const posted = await api(env, 'POST', `/v1/lead-input/${session.name}/submit`, { id, kind: 'follow_update', intent: 'ordinary', text,
      session_instance: session.session_instance, pane_generation: 1, account: 'default' });
    assert.deepEqual(posted.body.follow_update, { state: 'uncertain', turn_ended: false });
    await fs.appendFile(transcript, JSON.stringify({ type: 'attachment', uuid: 'queue-row', sessionId: 'cli-discard',
      attachment: { type: 'queued_command', id: 'queue-one', commandMode: 'prompt', prompt: text, origin: { kind: 'human' } } }) + '\n');
    const endpoint = `/v1/lead-input/${session.name}/receipts/${id}`;
    const queued = await api(env, 'GET', endpoint);
    assert.equal(queued.body.disposition, 'queued');
    assert.equal(session.lead_input.receipts[id].enter_attempted, true);
    const bound = queued.body.transcript_record;
    const recovery = { operation_id: 'resume-discard', thread_id: session.thread_id, submit_id: id,
      session_instance: session.session_instance, pane_generation: 1, protocol: 'enrolled' };
    env.instance.typing.assertUnattended = () => { throw Object.assign(new Error('stop admission reached'), { status: 409 }); };
    for (const evidence of [
      { disposition: 'unsent', reason: 'queued_discarded' },
      { disposition: 'unsent', reason: 'queued_discarded', transcript_record: { ...bound, offset: bound.offset + 1 } },
      { disposition: 'unsent', reason: 'queued_discarded', transcript_record: { ...bound, queued_id: 'other' } },
      { disposition: 'unsent', reason: 'stopped_unconsumed', transcript_record: bound },
      { disposition: 'pending' },
    ]) {
      adapter.leadInputEvidence = async () => evidence;
      const lookup = await api(env, 'GET', endpoint);
      assert.equal(lookup.body.disposition, 'queued');
      assert.deepEqual(lookup.body.follow_update, { state: 'uncertain', turn_ended: false });
      const stop = await api(env, 'DELETE', `/v1/sessions/${session.name}/follow-update-recovery`, recovery);
      assert.equal(stop.status, 409);
      assert.equal(stop.body.error, 'stop admission reached');
      assert.equal(session.follow_update_recovery_stop, undefined);
    }
    // Ordinary receipts keep their existing provider semantics.
    const rec = session.lead_input.receipts[id];
    rec.kind = 'message';
    adapter.leadInputEvidence = async () => ({ disposition: 'unsent', reason: 'queued_discarded', transcript_record: bound });
    assert.equal((await api(env, 'GET', endpoint)).body.disposition, 'queued');
    rec.kind = 'follow_update';
    adapter.leadInputEvidence = originalEvidence;
    // A nonmatching discard is still uncertain through the real connector.
    await fs.appendFile(transcript, JSON.stringify({ type: 'attachment', attachment: { type: 'queued_command_discarded', queued_command_id: 'other', prompt: text } }) + '\n');
    assert.deepEqual((await api(env, 'GET', endpoint)).body.follow_update, { state: 'uncertain', turn_ended: false });
    await fs.appendFile(transcript, JSON.stringify({ type: 'attachment', attachment: { type: 'queued_command_discarded', queued_command_id: 'queue-one', prompt: text } }) + '\n');
    // Recovery itself refreshes evidence and settles before any stop is admitted.
    const stop = await api(env, 'DELETE', `/v1/sessions/${session.name}/follow-update-recovery`, recovery);
    assert.equal(stop.status, 200, JSON.stringify(stop.body));
    assert.equal(stop.body.state, 'settled');
    assert.equal(stop.body.outcome, 'no_effect');
    assert.equal(session.follow_update_recovery_stop, undefined);
    assert.equal(env.tmuxCalls.some(call => call.args[0] === 'kill-session'), false);
    const settled = await api(env, 'GET', endpoint);
    assert.equal(settled.body.disposition, 'unsent');
    assert.equal(settled.body.permanent, true);
    assert.equal(settled.body.reason, 'queued_discarded');
    assert.deepEqual(settled.body.follow_update, { state: 'no_effect', turn_ended: false });
    const persisted = JSON.parse(await fs.readFile(path.join(env.state, 'sessions.json'), 'utf8'));
    const saved = persisted[session.name].lead_input.receipts[id];
    assert.equal(saved.disposition, 'unsent');
    assert.equal(saved.permanent, true);
    assert.equal(saved.reason, 'queued_discarded');
    assert.equal(saved.text, undefined);
  } finally {
    adapter.leadInputEvidence = originalEvidence;
    env.instance.typing.assertUnattended = originalAssert;
    await env.close();
  }
});

test('first scan settles a linked discard and cancels Resume chat without stopping', async () => {
  const root = await makeTemp('lead-input-first-discard-');
  const idle = '────────────────────────\n❯ \n────────────────────────\nauto mode on\n';
  const pasted = '────────────────────────\n❯ [Pasted text #1 +1 lines]\n────────────────────────\nauto mode on\n';
  const env = await setupService(root, { paneText: idle });
  const transcript = path.join(root, 'transcript.jsonl');
  await write(transcript, '');
  const session = seedLead(env, { cli_session_id: 'cli-first-discard', account: 'default', project_lead: true,
    follow_update_protocol: 1, source_transcript: transcript });
  const tmux = env.instance.tmux;
  env.instance.tmux = (args, opts) => {
    if (args[0] === 'paste-buffer') env.setPane(pasted);
    if (args[0] === 'send-keys' && args.includes('Enter')) env.setPane(idle);
    return tmux(args, opts);
  };
  const adapter = connectors.machine('claude');
  const originalEvidence = adapter.leadInputEvidence;
  const originalFindTranscript = adapter.findTranscript;
  try {
    await api(env, 'POST', `/v1/lead-input/${session.name}/enroll`, { enrollment_id: 'first-discard' });
    const id = 'first-discard-update';
    const text = `[wc:follow-update ${id}]\nPrivate update`;
    const posted = await api(env, 'POST', `/v1/lead-input/${session.name}/submit`, { id, kind: 'follow_update', intent: 'ordinary', text,
      session_instance: session.session_instance, pane_generation: 1, account: 'default' });
    assert.deepEqual(posted.body.follow_update, { state: 'uncertain', turn_ended: false });
    const rec = session.lead_input.receipts[id];
    assert.equal(rec.transcript_record, null);
    const endpoint = `/v1/lead-input/${session.name}/receipts/${id}`;
    const queue = { type: 'attachment', uuid: 'queue-row', sessionId: 'cli-first-discard',
      attachment: { type: 'queued_command', id: 'queue-one', commandMode: 'prompt', prompt: text, origin: { kind: 'human' } } };
    const discard = queued_command_id => ({ type: 'attachment', attachment: { type: 'queued_command_discarded', queued_command_id, prompt: text } });
    await fs.appendFile(transcript, [queue, discard('other')].map(row => JSON.stringify(row) + '\n').join(''));
    const mismatch = await originalEvidence(session, rec, idle);
    assert.equal(mismatch.disposition, 'queued');
    // Malformed, pre-baseline, and missing proof cannot settle an unproven acceptance.
    rec.disposition = 'accepted';
    for (const record of [null, { ...mismatch.transcript_record, offset: -1 },
      { ...mismatch.transcript_record, end_offset: mismatch.transcript_record.offset },
      { ...mismatch.transcript_record, offset: Number.MAX_SAFE_INTEGER + 1 }]) {
      adapter.leadInputEvidence = async () => ({ disposition: 'unsent', reason: 'queued_discarded', transcript_record: record });
      const lookup = await api(env, 'GET', endpoint);
      assert.deepEqual(lookup.body.follow_update, { state: 'uncertain', turn_ended: false });
      assert.equal(rec.transcript_record, null);
    }
    adapter.leadInputEvidence = originalEvidence;
    rec.disposition = 'pending';
    rec.boundary = { kind: 'absent', cli: 'claude', cli_session_id: session.cli_session_id, account: rec.account };
    adapter.findTranscript = async ({ cli_session_id }) => {
      assert.equal(cli_session_id, session.cli_session_id);
      return transcript;
    };
    await fs.appendFile(transcript, JSON.stringify(discard('queue-one')) + '\n');
    const evidence = await originalEvidence(session, rec, idle);
    assert.equal(evidence.reason, 'queued_discarded');
    const recovery = { operation_id: 'resume-first-discard', thread_id: session.thread_id, submit_id: id,
      session_instance: session.session_instance, pane_generation: 1, protocol: 'enrolled' };
    const stop = await api(env, 'DELETE', `/v1/sessions/${session.name}/follow-update-recovery`, recovery);
    assert.equal(stop.status, 200, JSON.stringify(stop.body));
    assert.equal(stop.body.state, 'settled');
    assert.equal(stop.body.outcome, 'no_effect');
    assert.equal(session.follow_update_recovery_stop, undefined);
    assert.equal(env.tmuxCalls.some(call => call.args[0] === 'kill-session'), false);
    const saved = JSON.parse(await fs.readFile(path.join(env.state, 'sessions.json'), 'utf8'))[session.name].lead_input.receipts[id];
    assert.equal(saved.disposition, 'unsent');
    assert.equal(saved.reason, 'queued_discarded');
    assert.equal(saved.boundary.file, transcript);
    assert.deepEqual(saved.transcript_record, evidence.transcript_record);
    assert.equal(saved.text, undefined);
  } finally {
    adapter.leadInputEvidence = originalEvidence;
    adapter.findTranscript = originalFindTranscript;
    await env.close();
  }
});

test('initial follow update keeps malformed discard evidence uncertain until exact proof', async () => {
  const root = await makeTemp('lead-input-initial-discard-');
  const idle = '────────────────────────\n❯ \n────────────────────────\nauto mode on\n';
  const pasted = '────────────────────────\n❯ [Pasted text #1 +1 lines]\n────────────────────────\nauto mode on\n';
  const env = await setupService(root, { paneText: idle });
  const transcript = path.join(root, 'transcript.jsonl');
  await write(transcript, '');
  const session = seedLead(env, { cli_session_id: 'cli-initial-discard', account: 'default', project_lead: true,
    follow_update_protocol: 1, source_transcript: transcript });
  const tmux = env.instance.tmux;
  let currentText;
  env.instance.tmux = (args, opts) => {
    if (args[0] === 'paste-buffer') env.setPane(pasted);
    if (args[0] === 'send-keys' && args.includes('Enter')) {
      env.setPane(idle);
      const queue = { type: 'attachment', uuid: 'queue-row', sessionId: session.cli_session_id,
        attachment: { type: 'queued_command', id: 'queue-one', commandMode: 'prompt', prompt: currentText, origin: { kind: 'human' } } };
      const discard = { type: 'attachment', sessionId: session.cli_session_id,
        attachment: { type: 'queued_command_discarded', queued_command_id: 'queue-one', prompt: currentText } };
      require('node:fs').appendFileSync(transcript, [queue, discard].map(row => JSON.stringify(row) + '\n').join(''));
    }
    return tmux(args, opts);
  };
  const adapter = connectors.machine('claude');
  const originalEvidence = adapter.leadInputEvidence;
  let malformed = true;
  adapter.leadInputEvidence = async (...args) => {
    const evidence = await originalEvidence(...args);
    return malformed && evidence?.reason === 'queued_discarded'
      ? { ...evidence, transcript_record: { ...evidence.transcript_record, offset: -1 } } : evidence;
  };
  try {
    const base = `/v1/lead-input/${session.name}`;
    assert.equal((await api(env, 'POST', `${base}/enroll`, { enrollment_id: 'initial-discard' })).status, 200);
    const submit = async id => {
      currentText = `[wc:follow-update ${id}]\nPrivate update`;
      return api(env, 'POST', `${base}/submit`, { id, kind: 'follow_update', intent: 'ordinary', text: currentText,
        session_instance: session.session_instance, pane_generation: 1, account: 'default' });
    };
    const uncertain = result => {
      assert.equal(result.status, 200);
      assert.equal(result.body.disposition, 'pending');
      assert.deepEqual(result.body.follow_update, { state: 'uncertain', turn_ended: false });
      assert.notEqual(result.body.permanent, true);
      const rec = session.lead_input.receipts['malformed-discard'];
      assert.equal(rec.enter_attempted, true);
      assert.notEqual(rec.disposition, 'buffered');
    };
    uncertain(await submit('malformed-discard'));
    uncertain(await api(env, 'GET', `${base}/receipts/malformed-discard`));
    malformed = false;
    const settled = await api(env, 'GET', `${base}/receipts/malformed-discard`);
    assert.equal(settled.body.disposition, 'unsent');
    assert.equal(settled.body.permanent, true);
    assert.deepEqual(settled.body.follow_update, { state: 'no_effect', turn_ended: false });
    const valid = await submit('valid-discard');
    assert.equal(valid.status, 200);
    assert.equal(valid.body.disposition, 'unsent');
    assert.equal(valid.body.permanent, true);
    assert.deepEqual(valid.body.follow_update, { state: 'no_effect', turn_ended: false });
  } finally {
    adapter.leadInputEvidence = originalEvidence;
    await env.close();
  }
});

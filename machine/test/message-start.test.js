'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { MachineService } = require('../service');
const { makeTemp } = require('../../test-support/run-dir');

async function fixture({ cli = 'claude', emptyPane = 'auto mode on\n❯ \n', pastedPane = 'auto mode on\n❯ hello\n' } = {}) {
  const root = await makeTemp('message-start-route-');
  const state = path.join(root, 'state'), secret = path.join(root, 'secret');
  await fs.mkdir(state, { recursive: true });
  await fs.writeFile(secret, 'correct-secret\n');
  await fs.writeFile(path.join(state, 'machine.json'), JSON.stringify({ secret_file: secret, host: '127.0.0.1', port: 0 }));
  const transcript = path.join(root, 'transcript.jsonl');
  await fs.writeFile(transcript, JSON.stringify({ type: 'prior' }) + '\n');
  let clock = 0;
  const service = new MachineService({ stateDir: state, host: '127.0.0.1', port: 0, pasteSettleMs: 0, messageStartNow: () => clock, win: { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname } });
  const session = { name: 'wc-t-worker', role: 'worker', cli, account: `default-${cli}`, thread_id: 't', token: 'token', status: 'ready', pane_generation: 1, session_instance: 'instance-1', worktree: root, source_transcript: transcript, cli_session_id: 'session', created_at: new Date().toISOString() };
  if (cli === 'codex') session.codex_thread_id = 'session';
  let pane = emptyPane;
  const calls = [];
  service.liveTmux = () => new Set([session.name]);
  service.pane = () => pane;
  service.tmux = (args, opts) => {
    calls.push({ args, input: opts?.input });
    if (args[0] === 'paste-buffer') pane = pastedPane;
    const stdout = args[0] === 'display-message' ? `${session.name}\t1234\t@1\t%1\t0\n` : '';
    return { ok: true, status: 0, stdout, stderr: '' };
  };
  await service.listen();
  service.sessions[session.name] = session;
  const base = `http://127.0.0.1:${service.server.address().port}`;
  async function api(method, route, body, auth = true) {
    const response = await fetch(base + route, { method, headers: { 'content-type': 'application/json', ...(auth ? { 'x-wheelchair-machine-secret': 'correct-secret' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  }
  return { service, session, transcript, calls, api, setClock: value => { clock = value; }, setPane: value => { pane = value; }, close: async () => { service.server.closeAllConnections?.(); await new Promise(resolve => service.server.close(resolve)); } };
}
const prefix = '/v1/sessions/wc-t-worker/message-start/v1';
const input = { version: 1, session_instance: 'instance-1', chain_id: 'attempt-1', attempt_id: 'attempt-1', pane_generation: 1, text: 'hello', kind: 'initial', window_ms: 60000 };
const status = scan => `${prefix}/status?version=1&session_instance=instance-1&chain_id=attempt-1&attempt_id=attempt-1${scan ? '&scan=1' : ''}`;
const enters = h => h.calls.filter(c => c.args[0] === 'send-keys' && c.args.includes('Enter')).length;

test('Codex reconciles a completed turn from saved draft mismatches without sending keys', async () => {
  const h = await fixture({ cli: 'codex' });
  try {
    const adapter = require('../../connectors').machine('codex');
    const { cli, codex_thread_id, source_transcript, account, worktree, pane_generation } = h.session;
    const scope = { cli, codex_thread_id, source_transcript, account, worktree, pane_generation, turn_end_seq: 0 };
    const boundary = () => adapter.messageStartBoundary(scope, '');
    async function appendTurn(turn_id, message) {
      const rows = [{ type: 'task_started', turn_id }, { type: 'user_message', message },
        { type: 'task_complete', turn_id }];
      await fs.appendFile(h.transcript, rows.map(payload => JSON.stringify({ type: 'event_msg', payload }) + '\n').join(''));
    }

    const first = await boundary();
    await appendTurn('earlier', 'hello');
    const second = await boundary();
    await appendTurn('later', 'hello');
    const third = await boundary();
    await appendTurn('unrelated', 'different draft');
    assert.ok(first && second && third);
    const attempts = Object.fromEntries([first, second, third, null].map((saved, index) => {
      const id = `attempt-${index + 1}`;
      const payload = { ...input, attempt_id: id, kind: index ? 'user' : 'initial' };
      return [id, { id, payload, pane_generation: 1, scope, boundary: saved, state: 'blocked',
        reason: 'draft_mismatch', may_enter: false, no_keys: index === 3, verdicts: [] }];
    }));
    const file = h.service.messageStartFile('instance-1');
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify({ instance: 'instance-1', name: h.session.name, thread_id: 't',
      data: { chains: { 'attempt-1': { id: 'attempt-1', attempts } }, retired: {} } }));
    h.service.indexMessageStart(h.session.name, 'instance-1');
    const controller = h.service.messageStartController();

    h.session.pane_generation = 2;
    assert.deepEqual((await h.api('GET', status(true))).body.verdicts, []);
    h.session.pane_generation = 1;
    h.session.status = 'stopped';
    assert.deepEqual((await h.api('GET', status(true))).body.verdicts, []);
    h.session.status = 'ready';

    await controller.sample('instance-1');
    const opened = (await h.api('GET', status(true))).body;
    assert.deepEqual(opened.verdicts.map(v => [v.attempt_id, v.state, v.turn_id, v.turn_state]),
      [['attempt-2', 'started', 'later', 'ended']]);
    const retry = await h.api('POST', `${prefix}/submit`, { ...input, attempt_id: 'attempt-5', kind: 'user' });
    assert.equal(retry.body.reason, 'earlier_attempt_started');
    assert.deepEqual(retry.body.verdicts.filter(v => v.state === 'started'), opened.verdicts);
    assert.equal(enters(h), 0);
    assert.equal(h.calls.filter(c => c.args[0] === 'paste-buffer').length, 0);
  } finally { await h.close(); }
});

test('Codex retries a retained matching draft above the status line without pasting again', async () => {
  const footer = '  GPT-6.1 Terra medium · ~/.local/state/wheelchair/worktrees/example\n';
  const pastedPane = `› hello\n\n${footer}`;
  const h = await fixture({ cli: 'codex', emptyPane: `› Ask Codex to do anything\n\n${footer}`, pastedPane });
  try {
    assert.equal((await h.api('POST', `${prefix}/submit`, input)).body.state, 'watching');
    assert.equal(enters(h), 1);
    for (let time = 0; time <= 60_000; time += 10_000) {
      h.setClock(time);
      await h.service.messageStartController().sample('instance-1');
    }
    assert.equal((await h.api('GET', status(false))).body.state, 'unstarted');

    h.setPane(`› hello\n\n${footer}  unrelated draft text\n\n${footer}`);
    const blocked = await h.api('POST', `${prefix}/submit`, { ...input, attempt_id: 'attempt-2', kind: 'automatic' });
    assert.equal(blocked.body.reason, 'draft_mismatch');
    assert.equal(enters(h), 1);

    h.setPane(pastedPane);
    const retry = await h.api('POST', `${prefix}/submit`, { ...input, attempt_id: 'attempt-3', kind: 'user' });
    assert.equal(retry.body.state, 'watching');
    assert.equal(enters(h), 2);
    assert.equal(h.calls.filter(c => c.args[0] === 'paste-buffer').length, 1);
  } finally { await h.close(); }
});

test('Codex submits a freshly pasted designer message wrapped above a warning', async () => {
  const first = '[wc:from wc-t-lead] Please repost the finished mockups with artifact names without the extension.';
  const second = 'Publication rejected the previous result. Keep the mockup files as they are.';
  const footer = '  GPT-6.1 Terra medium · ~/.local/state/wheelchair/worktrees/example · Design review';
  const warning = '                                              ⚠ 1 warning · f2 to view';
  const h = await fixture({
    cli: 'codex',
    emptyPane: `› Ask Codex to do anything\n\n${footer}\n${warning}\n`,
    pastedPane: `› ${first}\n  ${second}\n\n${footer}\n${warning}\n`
  });
  h.session.role = 'designer';
  try {
    const message = { ...input, text: `${first} ${second}` };
    const send = async payload => (await h.api('POST', `${prefix}/submit`, payload)).body;
    h.setPane(`› ${first}\n  ${second}\n\n${footer}\n${warning}\n`);
    assert.equal((await send(message)).reason, 'draft_not_empty');
    assert.equal(enters(h), 0);
    h.setPane(`› Ask Codex to do anything\n\n${footer}\n${warning}\n`);
    const mismatched = await send({ ...message, chain_id: 'other', attempt_id: 'other', text: `${first} Different text.` });
    assert.equal(mismatched.reason, 'draft_mismatch');
    assert.equal(enters(h), 0);
    h.setPane(`› Ask Codex to do anything\n\n${footer}\n${warning}\n`);
    const sent = await send({ ...message, chain_id: 'matching', attempt_id: 'matching' });
    assert.equal(sent.state, 'watching');
    assert.equal(enters(h), 1);
    for (let time = 0; time <= 60_000; time += 10_000) {
      h.setClock(time);
      await h.service.messageStartController().sample('instance-1');
    }
    const retry = await send({ ...message, chain_id: 'matching', attempt_id: 'retry', kind: 'automatic' });
    assert.equal(retry.reason, 'draft_mismatch');
    assert.equal(enters(h), 1);
  } finally { await h.close(); }
});

test('authenticated watch opens matching evidence, survives transport receipts and retires idempotently', async () => {
  const h = await fixture();
  let hub;
  try {
    assert.equal((await h.api('GET', `${prefix}/capability`, undefined, false)).status, 401);
    assert.deepEqual((await h.api('GET', `${prefix}/capability`)).body, { version: 1, supported: true, session_instance: 'instance-1', pane_generation: 1 });
    const submitted = await h.api('POST', `${prefix}/submit`, input);
    assert.equal(submitted.status, 200);
    assert.equal(submitted.body.state, 'watching');
    assert.equal(enters(h), 1);
    assert.equal((await h.api('POST', `${prefix}/submit`, input)).body.state, 'watching');
    assert.equal(enters(h), 1);
    assert.equal((await h.api('POST', '/v1/sessions/wc-t-worker/submit', { text: 'hello', submit_id: 'attempt-1' })).status, 409);
    await fs.appendFile(h.transcript, JSON.stringify({ type: 'user', origin: { kind: 'human' }, sessionId: 'session', uuid: 'turn', message: { role: 'user', content: 'hello' } }) + '\n');
    const opened = await h.api('GET', status(true));
    assert.equal(opened.body.state, 'started');
    assert.equal(opened.body.verdicts.length, 1);
    const delivery = opened.body.verdicts[0].delivery_id;
    hub = http.createServer((req, res) => { req.resume(); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true, duplicate: true })); });
    await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
    h.service.config.hub_url = `http://127.0.0.1:${hub.address().port}`;
    await h.service.drainSpool('events');
    const retained = await h.api('GET', status(false));
    assert.equal(retained.body.state, 'started');
    assert.equal(retained.body.verdicts[0].delivery_id, delivery);
    const ack = { version: 1, session_instance: 'instance-1', chain_id: 'attempt-1' };
    assert.equal((await h.api('POST', `${prefix}/ack`, ack)).body.acknowledged, true);
    assert.equal((await h.api('POST', `${prefix}/ack`, ack)).body.acknowledged, true);
    assert.equal((await h.api('GET', status(false))).body.state, 'retired');
    assert.equal((await h.api('POST', '/v1/sessions/wc-t-worker/submit', { text: 'hello', submit_id: 'attempt-1' })).status, 409);
    assert.equal(enters(h), 1);
  } finally { if (hub) await new Promise(resolve => hub.close(resolve)); await h.close(); }
});

test('stopped instance lookup is read-only and a successor generation receives no keys', async () => {
  const h = await fixture();
  try {
    assert.equal((await h.api('POST', `${prefix}/submit`, input)).body.state, 'watching');
    await h.service.messageStartController().stop('instance-1');
    delete h.service.sessions[h.session.name];
    const before = await fs.readFile(h.service.messageStartFile('instance-1'), 'utf8');
    assert.equal((await h.api('GET', status(false))).body.state, 'stopped');
    assert.equal(await fs.readFile(h.service.messageStartFile('instance-1'), 'utf8'), before);
    h.service.sessions[h.session.name] = { ...h.session, session_instance: 'instance-2', pane_generation: 2 };
    assert.equal((await h.api('POST', `${prefix}/submit`, { ...input, chain_id: 'attempt-2', attempt_id: 'attempt-2' })).status, 409);
    assert.equal((await h.api('POST', '/v1/sessions/wc-t-worker/submit', { text: 'hello', submit_id: 'attempt-1' })).status, 409);
    assert.equal(enters(h), 1);
  } finally { await h.close(); }
});

test('manual typing pauses watched writes and a takeover requires a user retry', async () => {
  const h = await fixture();
  try {
    let typing = true;
    h.service.typing.isActive = () => typing;
    assert.equal((await h.api('POST', `${prefix}/submit`, input)).status, 409);
    assert.equal((await h.api('GET', status(false))).body.state, 'absent');
    assert.equal(enters(h), 0);
    typing = false;
    assert.equal((await h.api('POST', `${prefix}/submit`, input)).body.state, 'watching');
    assert.equal(enters(h), 1);
    const writes = h.calls.filter(({ args }) => ['paste-buffer', 'send-keys'].includes(args[0]));
    assert.equal(writes.length, 2);
    for (const { args } of writes) assert.equal(args[args.indexOf('-t') + 1], '=wc-t-worker:@1.%1');

    h.session.typing_takeover = { session_instance: 'instance-1', pane_generation: 1, stamp: 'manual' };
    for (let time = 0; time <= 60_000; time += 10_000) {
      h.setClock(time);
      await h.service.messageStartController().sample('instance-1');
    }
    assert.equal((await h.api('GET', status(false))).body.state, 'unstarted');
    const retry = await h.api('POST', `${prefix}/submit`, { ...input, attempt_id: 'attempt-2', kind: 'automatic' });
    assert.equal(retry.body.state, 'blocked');
    assert.equal(retry.body.reason, 'terminal_taken_over');
    assert.equal(enters(h), 1);
    const user = await h.api('POST', `${prefix}/submit`, { ...input, attempt_id: 'attempt-3', kind: 'user' });
    assert.equal(user.body.state, 'watching');
    assert.equal(enters(h), 2);
  } finally { await h.close(); }
});

test('a pending legacy write keeps its ID and pauses new watched keys', async () => {
  const h = await fixture();
  try {
    h.session.legacy_submit_attempts = [{ id: 'attempt-1', state: 'pending' }];
    assert.equal((await h.api('POST', `${prefix}/submit`, input)).status, 409);
    assert.equal((await h.api('GET', status(false))).body.state, 'absent');
    h.session.legacy_submit_attempts = [];
    h.service.legacySubmitClaims = new Map([[h.session.name, { session: h.session }]]);
    assert.equal((await h.api('POST', `${prefix}/submit`, input)).status, 503);
    assert.equal((await h.api('GET', status(false))).body.state, 'absent');
    assert.equal(enters(h), 0);
    h.service.legacySubmitClaims.clear();
    assert.equal((await h.api('POST', `${prefix}/submit`, input)).body.state, 'watching');
    assert.equal(enters(h), 1);
  } finally { await h.close(); }
});

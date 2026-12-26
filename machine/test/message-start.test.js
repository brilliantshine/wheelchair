'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { MachineService } = require('../service');
const { makeTemp } = require('../../test-support/run-dir');

async function fixture({ cli = 'claude', emptyPane = 'auto mode on\n❯ \n', pastedPane = 'auto mode on\n❯ hello\n', ignoreEnter = false, serviceOptions = {} } = {}) {
  const root = await makeTemp('message-start-route-');
  const state = path.join(root, 'state'), secret = path.join(root, 'secret');
  await fs.mkdir(state, { recursive: true });
  await fs.writeFile(secret, 'correct-secret\n');
  await fs.writeFile(path.join(state, 'machine.json'), JSON.stringify({ secret_file: secret, host: '127.0.0.1', port: 0 }));
  const transcript = path.join(root, 'transcript.jsonl');
  await fs.writeFile(transcript, JSON.stringify({ type: 'prior' }) + '\n');
  let clock = 0;
  const service = new MachineService({ stateDir: state, host: '127.0.0.1', port: 0, pasteSettleMs: 0, messageStartNow: () => clock, win: { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname }, ...serviceOptions });
  const session = { name: 'wc-t-worker', role: 'worker', cli, account: `default-${cli}`, thread_id: 't', token: 'token', status: 'ready', pane_generation: 1, session_instance: 'instance-1', worktree: root, source_transcript: transcript, cli_session_id: 'session', created_at: new Date().toISOString() };
  if (cli === 'codex') session.codex_thread_id = 'session';
  let pane = emptyPane;
  const calls = [];
  service.liveTmux = () => new Set([session.name]);
  service.pane = () => pane;
  service.tmux = (args, opts) => {
    calls.push({ args, input: opts?.input });
    if (!ignoreEnter && args[0] === 'send-keys' && args.includes('Enter')) pane = emptyPane;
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
  return { service, session, transcript, calls, api, setClock: value => { clock = value; }, setPane: value => { pane = value; }, setIgnoreEnter: value => { ignoreEnter = value; }, close: async () => { service.server.closeAllConnections?.(); await new Promise(resolve => service.server.close(resolve)); } };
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
  const h = await fixture({ cli: 'codex', emptyPane: `› Ask Codex to do anything\n\n${footer}`, pastedPane, ignoreEnter: true, serviceOptions: { messageStartEnterClearTimeoutMs: 0 } });
  try {
    const initial = await h.api('POST', `${prefix}/submit`, input);
    assert.equal(initial.body.reason, 'paste_pending');
    assert.equal(enters(h), 1);

    h.setIgnoreEnter(false);
    h.setPane(`› hello\n\n${footer}  unrelated draft text\n\n${footer}`);
    const retry = await h.api('POST', `${prefix}/submit`, { ...input, attempt_id: 'attempt-2', kind: 'automatic' });
    assert.equal(retry.body.state, 'watching');
    assert.equal(retry.body.action, 'enter_only');
    assert.equal(enters(h), 2);
    assert.equal(h.calls.filter(c => c.args[0] === 'paste-buffer').length, 1);
  } finally { await h.close(); }
});

test('Codex sends the owned draft once with an unknown footer row still visible', async () => {
  const footer = '  GPT-6.1 Terra medium · ~/example\n  Workspace indexing paused\n';
  const emptyPane = `› Ask Codex to do anything\n\n${footer}`;
  const pastedPane = `› hello\n\n${footer}`;
  const h = await fixture({ cli: 'codex', emptyPane, pastedPane });
  try {
    const codex = require('../../connectors').machine('codex');
    const composer = codex.observeTerminalState(h.session, pastedPane).composer;
    assert.equal(composer.focused, true);
    assert.equal(composer.empty, false);
    assert.match(composer.draft_text, /Workspace indexing paused/);

    const tmux = h.service.tmux;
    h.service.tmux = (args, opts) => {
      const result = tmux(args, opts);
      if (args[0] === 'paste-buffer') h.setPane(`• Working\n${pastedPane}`);
      return result;
    };
    const first = (await h.api('POST', `${prefix}/submit`, input)).body;
    assert.equal(first.reason, 'paste_pending');
    assert.equal(enters(h), 0);

    h.setPane(pastedPane);
    const retry = (await h.api('POST', `${prefix}/submit`, { ...input, attempt_id: 'next', kind: 'automatic' })).body;
    assert.equal(retry.state, 'watching');
    assert.equal(retry.action, 'enter_only');
    assert.equal(enters(h), 1);
    assert.equal(h.calls.filter(c => c.args[0] === 'paste-buffer').length, 1);
    const cleared = codex.observeTerminalState(h.session, h.service.pane()).composer;
    assert.equal(cleared.focused, true);
    assert.equal(cleared.empty, true);

    await fs.appendFile(h.transcript, [
      { type: 'task_started', turn_id: 'one-turn' },
      { type: 'user_message', message: input.text },
      { type: 'task_complete', turn_id: 'one-turn' },
    ].map(payload => JSON.stringify({ type: 'event_msg', payload }) + '\n').join(''));
    const result = (await h.api('GET', status(true))).body;
    assert.equal(result.verdicts.filter(v => v.state === 'started').length, 1);
    assert.equal(enters(h), 1);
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
    assert.equal(mismatched.state, 'watching');
    assert.equal(enters(h), 1);
    h.setPane(`› Ask Codex to do anything\n\n${footer}\n${warning}\n`);
    const sent = await send({ ...message, chain_id: 'matching', attempt_id: 'matching' });
    assert.equal(sent.state, 'watching');
    assert.equal(enters(h), 2);
    for (let time = 0; time <= 60_000; time += 10_000) {
      h.setClock(time);
      await h.service.messageStartController().sample('instance-1');
    }
    h.setPane(`› ${first}\n  ${second}\n\n${footer}\n${warning}\n`);
    const retry = await send({ ...message, chain_id: 'matching', attempt_id: 'retry', kind: 'automatic' });
    assert.equal(retry.state, 'watching');
    assert.equal(retry.action, 'enter_only');
    assert.equal(enters(h), 3);
    assert.equal(h.calls.filter(c => c.args[0] === 'paste-buffer').length, 2);
    await fs.appendFile(h.transcript, [
      { type: 'task_started', turn_id: 'turn-wrapped' },
      { type: 'user_message', message: `${first} ${second}` },
      { type: 'task_complete', turn_id: 'turn-wrapped' },
    ].map(payload => JSON.stringify({ type: 'event_msg', payload }) + '\n').join(''));
    const opened = (await h.api('GET', `${prefix}/status?version=1&session_instance=instance-1&chain_id=matching&attempt_id=matching&scan=1`)).body;
    assert.equal(opened.state, 'started');
    assert.equal(opened.verdicts.filter(v => v.state === 'started').length, 1);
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
    h.setPane('auto mode on\n❯ hello\n');
    const retry = await h.api('POST', `${prefix}/submit`, { ...input, attempt_id: 'attempt-2', kind: 'automatic' });
    assert.equal(retry.body.state, 'blocked');
    assert.equal(retry.body.reason, 'typed');
    assert.equal(enters(h), 1);
    h.setPane('auto mode on\n❯ \n');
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

test('Codex submits fresh paste with prompt wording inside focused composer and refuses genuine or post-paste prompts', async () => {
  const footer = '  GPT-6.1 Terra medium · ~/.local/state/wheelchair/worktrees/example';
  const promptText = 'Please tell the user: Press enter to confirm or [y/N] before continuing.';
  const h = await fixture({
    cli: 'codex',
    emptyPane: `› Ask Codex to do anything\n\n${footer}\n`,
    pastedPane: `› ${promptText}\n\n${footer}\n`,
  });
  try {
    const send = async payload => (await h.api('POST', `${prefix}/submit`, payload)).body;
    // 1. Fresh paste with ordinary prompt wording inside positively identified focused composer + footer -> paste + Enter.
    const okRes = await send({ ...input, chain_id: 'prompt-in-composer', attempt_id: 'prompt-in-composer', text: promptText });
    assert.equal(okRes.state, 'watching');
    assert.equal(h.calls.filter(c => c.args[0] === 'paste-buffer').length, 1);
    assert.equal(enters(h), 1);

    // 2. Genuine confirmation prompt (including drawn below an old composer) -> zero Enter keys.
    for (const [idx, genuine] of [
      `Would you like to run the following command?\n  ls\n› 1. Yes, proceed (y)\n  2. No\nPress enter to confirm or esc to cancel\n`,
      `› ${promptText}\n\n${footer}\n\nWould you like to run the following command?\n  ls\n› 1. Yes, proceed (y)\nPress enter to confirm or esc to cancel\n`,
      `› Ask Codex to do anything\nPress enter to confirm\n`,
      `› ${promptText}\n  ? for shortcuts\n  Press enter to confirm\n`,
      `› ${promptText}\n  ? for shortcuts\n  Press enter to confirm\n\n${footer}\n`,
    ].entries()) {
      h.setPane(genuine);
      const id = `genuine-${idx}`;
      const blocked = await send({ ...input, chain_id: id, attempt_id: id, text: 'hello' });
      assert.equal(blocked.state, 'blocked');
      assert.equal(blocked.reason, 'not_ready');
      assert.equal(enters(h), 1);
    }

    // 3. Check Once Built #2: after a verified fresh paste containing prompt wording,
    // replace the focused composer with a true or clipped confirmation prompt below the old composer -> zero Enter keys.
    h.service.tmux = (args, opts) => {
      h.calls.push({ args, input: opts?.input });
      if (args[0] === 'paste-buffer') {
        h.setPane(`› ${promptText}\n\n${footer}\n\nPress enter to confirm or esc to cancel\n`);
      }
      const stdout = args[0] === 'display-message' ? `${h.session.name}\t1234\t@1\t%1\t0\n` : '';
      return { ok: true, status: 0, stdout, stderr: '' };
    };
    h.setPane(`› Ask Codex to do anything\n\n${footer}\n`);
    const postPasteClipped = await send({ ...input, chain_id: 'cob-2', attempt_id: 'cob-2', text: promptText });
    assert.equal(postPasteClipped.state, 'blocked');
    assert.equal(postPasteClipped.reason, 'paste_unconfirmed');
    assert.equal(enters(h), 1);
    for (const [idx, suffix] of ['', `\n\n${footer}`].entries()) {
      h.service.tmux = (args, opts) => {
        h.calls.push({ args, input: opts?.input });
        if (args[0] === 'paste-buffer') h.setPane(`› ${promptText}\n  ? for shortcuts\n  Press enter to confirm${suffix}\n`);
        const stdout = args[0] === 'display-message' ? `${h.session.name}\t1234\t@1\t%1\t0\n` : '';
        return { ok: true, status: 0, stdout, stderr: '' };
      };
      h.setPane(`› Ask Codex to do anything\n\n${footer}\n`);
      const id = `clipped-footer-${idx}`;
      const blocked = await send({ ...input, chain_id: id, attempt_id: id, text: promptText });
      assert.equal(blocked.reason, 'paste_unconfirmed');
      assert.equal(enters(h), 1);
    }
  } finally { await h.close(); }
});

test('Check Once Built #1: Codex retained draft with box-drawing divider and suffix permits Enter with intact continuity', async () => {
  const footer = '  GPT-6.1 Terra medium · ~/.local/state/wheelchair/worktrees/example';
  const h = await fixture({
    cli: 'codex',
    emptyPane: `› Ask Codex to do anything\n\n${footer}\n`,
    pastedPane: `› hello\n\n${footer}\n`,
  });
  try {
    const send = async payload => (await h.api('POST', `${prefix}/submit`, payload)).body;
    assert.equal((await send(input)).state, 'watching');
    assert.equal(enters(h), 1);
    for (let time = 0; time <= 60_000; time += 10_000) {
      h.setClock(time);
      await h.service.messageStartController().sample('instance-1');
    }
    for (const [idx, divider] of ['───', '━━━', '═══', '───\ncontext: 80%', '───\n? for shortcuts', 'context: 80%'].entries()) {
      const retainedWithSuffix = `› hello\n${divider}\nextra user text\n\n${footer}\n`;
      h.setPane(retainedWithSuffix);
      const retry = await send({ ...input, attempt_id: `retry-${idx}`, kind: 'automatic' });
      assert.equal(retry.state, 'watching');
      assert.equal(retry.action, 'enter_only');
      assert.equal(enters(h), idx + 2);
      assert.equal(h.calls.filter(c => c.args[0] === 'paste-buffer').length, 1);
    }
  } finally { await h.close(); }
});

async function checkRetainedCodexRows(panes) {
  const footer = '  GPT-6.1 Terra medium · ~/.local/state/wheelchair/worktrees/example';
  const h = await fixture({ cli: 'codex', emptyPane: `› Ask Codex to do anything\n\n${footer}\n`, pastedPane: `› hello\n\n${footer}\n` });
  try {
    const send = async payload => (await h.api('POST', `${prefix}/submit`, payload)).body;
    assert.equal((await send(input)).state, 'watching');
    for (let time = 0; time <= 60_000; time += 10_000) {
      h.setClock(time);
      await h.service.messageStartController().sample('instance-1');
    }
    h.calls.length = 0;
    for (const [index, pane] of panes(footer).entries()) {
      h.setPane(pane);
      const retry = await send({ ...input, attempt_id: `authored-retry-${index}`, kind: 'user' });
      assert.equal(retry.state, 'watching');
      assert.equal(retry.action, 'enter_only');
      assert.equal(h.calls.filter(c => c.args[0] === 'paste-buffer').length, 0);
      assert.equal(enters(h), index + 1);
    }
  } finally { await h.close(); }
}

test('T7 case 1: retained divider and footer-like sentence remain draft with and without status', async () => {
  await checkRetainedCodexRows(footer => ['', `\n\n${footer}`].map(suffix =>
    `› hello\n───\n? for shortcuts in the editor, see the documentation.${suffix}\n`));
});

test('T7 case 2: retained warning above model status remains draft', async () => {
  await checkRetainedCodexRows(footer => [`› hello\n⚠ 1 warning · f2 to view\n\n${footer}\n`]);
});

test('T7 case 3: retained context row above model status remains draft', async () => {
  await checkRetainedCodexRows(footer => [`› hello\ncontext: 80%\n\n${footer}\n`]);
});

test('T7 case 4: retained bare divider without model status remains draft', async () => {
  await checkRetainedCodexRows(() => ['› hello\n───\n']);
});

test('Codex retained draft keeps an indented prompt glyph after a divider', async () => {
  await checkRetainedCodexRows(footer => [`› hello\n  ───\n  › hello\n\n${footer}\n`]);
});

test('Codex does not paste over a blank first composer row with text below it', async () => {
  const footer = '  GPT-6.1 Terra medium · ~/example';
  const occupied = `› \n  an existing draft\n\n${footer}\n`;
  const h = await fixture({ cli: 'codex', emptyPane: `› Ask Codex to do anything\n\n${footer}\n`, pastedPane: `› hello\n\n${footer}\n` });
  try {
    h.setPane(occupied);
    const { body } = await h.api('POST', `${prefix}/submit`, input);
    assert.equal(body.reason, 'draft_not_empty');
    assert.equal(enters(h), 0);
    assert.equal(h.calls.filter(c => c.args[0] === 'paste-buffer').length, 0);
    assert.equal(h.service.pane(), occupied);
    h.setPane('› \n  Ask Codex to do anything\n  an existing draft\n');
    const occupiedBelowPlaceholder = await h.api('POST', `${prefix}/submit`, {
      ...input, chain_id: 'occupied-placeholder', attempt_id: 'occupied-placeholder',
    });
    assert.equal(occupiedBelowPlaceholder.body.reason, 'draft_not_empty');
    assert.equal(h.calls.filter(c => c.args[0] === 'paste-buffer').length, 0);
    h.setPane('› \n  Ask Codex to do anything\n');
    const emptyPlaceholder = await h.api('POST', `${prefix}/submit`, {
      ...input, chain_id: 'empty-placeholder', attempt_id: 'empty-placeholder',
    });
    assert.equal(emptyPlaceholder.body.state, 'watching');
    assert.equal(enters(h), 1);
  } finally { await h.close(); }
});

test('Claude checks transcript proof after a paste with different rendering', async () => {
  for (const replaced of [false, true]) {
    const h = await fixture({ pastedPane: 'auto mode on\n❯ a different rendering\n' });
    try {
      const submit = payload => h.api('POST', `${prefix}/submit`, payload);
      assert.equal((await submit(input)).body.state, 'watching');
      assert.equal(enters(h), 1);
      await fs.appendFile(h.transcript, JSON.stringify({
        type: 'user', origin: { kind: 'human' }, sessionId: 'session', uuid: 'manual-turn',
        message: { role: 'user', content: 'hello' },
      }) + '\n');
      h.setPane('auto mode on\n❯ \n');
      h.session.pane_generation = replaced ? 2 : 1;
      const retry = await submit({
        ...input, attempt_id: 'manual-retry', kind: 'user', pane_generation: h.session.pane_generation,
      });
      assert.equal(retry.body.reason, 'earlier_attempt_started');
      assert.equal(enters(h), 1);
      assert.equal(h.calls.filter(c => c.args[0] === 'paste-buffer').length, 1);
    } finally { await h.close(); }
  }
});

test('Codex permits Enter for owned drafts and refuses prompts and pane changes', async () => {
  const footer = '  GPT-6.1 Terra medium · ~/.local/state/wheelchair/worktrees/example';
  const h = await fixture({
    cli: 'codex',
    emptyPane: `› Ask Codex to do anything\n\n${footer}\n`,
    pastedPane: `› hello\n\n${footer}\n`,
  });
  try {
    const send = async payload => (await h.api('POST', `${prefix}/submit`, payload)).body;
    // Similar-looking input on a prompt
    h.setPane(`Requesting permission\n› hello\nPress enter to confirm\n`);
    assert.equal((await send({ ...input, chain_id: 'neg-prompt', attempt_id: 'neg-prompt' })).reason, 'not_ready');

    // Different rendering with intact continuity after paste
    h.service.tmux = (args, opts) => {
      h.calls.push({ args, input: opts?.input });
      if (args[0] === 'send-keys' && args.includes('Enter')) h.setPane(`› Ask Codex to do anything\n\n${footer}\n`);
      if (args[0] === 'paste-buffer') h.setPane(`› something else entirely\n\n${footer}\n`);
      const stdout = args[0] === 'display-message' ? `${h.session.name}\t1234\t@1\t%1\t0\n` : '';
      return { ok: true, status: 0, stdout, stderr: '' };
    };
    h.setPane(`› Ask Codex to do anything\n\n${footer}\n`);
    assert.equal((await send({ ...input, chain_id: 'neg-unrelated', attempt_id: 'neg-unrelated' })).state, 'watching');

    // Truncated ellipsis-ended draft after paste submits under S1
    h.service.tmux = (args, opts) => {
      h.calls.push({ args, input: opts?.input });
      if (args[0] === 'send-keys' && args.includes('Enter')) h.setPane(`› Ask Codex to do anything\n\n${footer}\n`);
      if (args[0] === 'paste-buffer') h.setPane(`› hello clipped…\n\n${footer}\n`);
      const stdout = args[0] === 'display-message' ? `${h.session.name}\t1234\t@1\t%1\t0\n` : '';
      return { ok: true, status: 0, stdout, stderr: '' };
    };
    h.setPane(`› Ask Codex to do anything\n\n${footer}\n`);
    assert.equal((await send({ ...input, chain_id: 'neg-ellipsis', attempt_id: 'neg-ellipsis', text: 'hello clipped world' })).state, 'watching');

    // Multiline payload submits under S1 (whitespace-insensitive own paste)
    h.service.tmux = (args, opts) => {
      h.calls.push({ args, input: opts?.input });
      if (args[0] === 'send-keys' && args.includes('Enter')) h.setPane(`› Ask Codex to do anything\n\n${footer}\n`);
      if (args[0] === 'paste-buffer') h.setPane(`› line one\n  line two\n\n${footer}\n`);
      const stdout = args[0] === 'display-message' ? `${h.session.name}\t1234\t@1\t%1\t0\n` : '';
      return { ok: true, status: 0, stdout, stderr: '' };
    };
    h.setPane(`› Ask Codex to do anything\n\n${footer}\n`);
    assert.equal((await send({ ...input, chain_id: 'neg-multiline', attempt_id: 'neg-multiline', text: 'line one\nline two' })).state, 'watching');

    // Pane/ownership change after paste
    h.service.tmux = (args, opts) => {
      h.calls.push({ args, input: opts?.input });
      if (args[0] === 'send-keys' && args.includes('Enter')) h.setPane(`› Ask Codex to do anything\n\n${footer}\n`);
      if (args[0] === 'paste-buffer') {
        h.setPane(`› hello\n\n${footer}\n`);
        h.session.pane_generation = 2;
      }
      const stdout = args[0] === 'display-message' ? `${h.session.name}\t1234\t@1\t%1\t0\n` : '';
      return { ok: true, status: 0, stdout, stderr: '' };
    };
    h.setPane(`› Ask Codex to do anything\n\n${footer}\n`);
    assert.equal((await send({ ...input, chain_id: 'neg-pane', attempt_id: 'neg-pane' })).reason, 'screen_unavailable');
    h.session.pane_generation = 1;

    // Retained wrapped own draft continues with Enter-only under S1
    h.service.tmux = (args, opts) => {
      h.calls.push({ args, input: opts?.input });
      if (args[0] === 'send-keys' && args.includes('Enter')) h.setPane(`› Ask Codex to do anything\n\n${footer}\n`);
      if (args[0] === 'paste-buffer') h.setPane(`› alpha beta\n  gamma delta\n\n${footer}\n`);
      const stdout = args[0] === 'display-message' ? `${h.session.name}\t1234\t@1\t%1\t0\n` : '';
      return { ok: true, status: 0, stdout, stderr: '' };
    };
    h.setPane(`› Ask Codex to do anything\n\n${footer}\n`);
    const freshWrap = await send({ ...input, chain_id: 'neg-retained-wrap', attempt_id: 'neg-retained-wrap', text: 'alpha beta gamma delta' });
    assert.equal(freshWrap.state, 'watching');
    for (let time = 0; time <= 60_000; time += 10_000) {
      h.setClock(time);
      await h.service.messageStartController().sample('instance-1');
    }
    h.setPane(`› alpha beta\n  gamma delta\n\n${footer}\n`);
    const retainedWrap = await send({ ...input, chain_id: 'neg-retained-wrap', attempt_id: 'neg-retained-wrap-retry', kind: 'automatic', text: 'alpha beta gamma delta' });
    assert.equal(retainedWrap.state, 'watching');
    assert.equal(retainedWrap.action, 'enter_only');
    assert.equal(enters(h), 5);
  } finally { await h.close(); }
});

test('S1 watched-route provider matrix covers Codex, Claude, Agy, and Kimi layouts and transcript proof', async () => {
  const codexFooter = '  GPT-6.1 Terra medium · ~/.local/state/wheelchair/worktrees/example';
  const codexNarrowFooter = '  GPT-6.1 Terra medium · ~/.local/state/\n  wheelchair/worktrees/example';
  const claudeEmpty = '────────────────────────────────────────────────────────────\n❯ \n────────────────────────────────────────────────────────────\nauto mode on (shift+tab to cycle)\n';
  const agyEmpty = '────────────────────────────────────────────────────────────\n> \n────────────────────────────────────────────────────────────\n? for shortcuts\n';
  const kimiEmpty = '╭──────────────────────────────────────────────────────────╮\n│ >                                                        │\n╰──────────────────────────────────────────────────────────╯\nAsk When Needed\ncontext: 0%\n';

  const matrix = [
    { cli: 'codex', label: 'short', text: 'hello', emptyPane: `› Ask Codex to do anything\n\n${codexFooter}\n`, pastedPane: `› hello\n\n${codexFooter}\n`, expectEnter: 1 },
    { cli: 'codex', label: 'wrapped-narrow', text: 'alpha beta gamma delta', emptyPane: `› Ask Codex to do anything\n\n${codexNarrowFooter}\n`, pastedPane: `› alpha beta\n  gamma delta\n\n${codexNarrowFooter}\n`, expectEnter: 1 },
    { cli: 'codex', label: 'multiline', text: 'line one\n  indented line two', emptyPane: `› Ask Codex to do anything\n\n${codexFooter}\n`, pastedPane: `› line one\n    indented line two\n\n${codexFooter}\n`, expectEnter: 1 },
    { cli: 'codex', label: 'collapsed', text: 'x'.repeat(200), emptyPane: `› Ask Codex to do anything\n\n${codexFooter}\n`, pastedPane: `› [Pasted Content 200 chars]\n\n${codexFooter}\n`, expectEnter: 1 },
    { cli: 'codex', label: 'truncated', text: 'x'.repeat(200), emptyPane: `› Ask Codex to do anything\n\n${codexFooter}\n`, pastedPane: `› ${'x'.repeat(30)}…\n\n${codexFooter}\n`, expectEnter: 1 },

    { cli: 'claude', label: 'short', text: 'hello', emptyPane: claudeEmpty, pastedPane: claudeEmpty.replace('❯ ', '❯ hello'), expectEnter: 1 },
    { cli: 'claude', label: 'wrapped-standard', text: 'alpha beta gamma delta', emptyPane: claudeEmpty, pastedPane: claudeEmpty.replace('❯ ', '❯ alpha beta\n  gamma delta'), expectEnter: 1 },
    { cli: 'claude', label: 'wrapped-narrow', text: 'alpha beta gamma delta', emptyPane: '────────────────────\n❯ \n────────────────────\nauto mode on\n', pastedPane: '────────────────────\n❯ alpha beta\ngamma delta\n────────────────────\nauto mode on\n', expectEnter: 1 },
    { cli: 'claude', label: 'multiline', text: 'line one\n  indented line two', emptyPane: claudeEmpty, pastedPane: claudeEmpty.replace('❯ ', '❯ line one\n  indented line two'), expectEnter: 1 },
    { cli: 'claude', label: 'collapsed', text: 'x'.repeat(200), emptyPane: claudeEmpty, pastedPane: claudeEmpty.replace('❯ ', '❯ [Pasted text #1 +12 lines]'), expectEnter: 1 },

    { cli: 'agy', label: 'short', text: 'hello', emptyPane: agyEmpty, pastedPane: agyEmpty.replace('> ', '> hello'), expectEnter: 1 },
    { cli: 'agy', label: 'wrapped-standard', text: 'alpha beta gamma delta', emptyPane: agyEmpty, pastedPane: agyEmpty.replace('> ', '> alpha beta\n  gamma delta'), expectEnter: 1 },
    { cli: 'agy', label: 'wrapped-narrow', text: 'alpha beta gamma delta', emptyPane: '────────────────────\n> \n────────────────────\n? for shortcuts\n', pastedPane: '────────────────────\n> alpha beta\n  gamma delta\n────────────────────\n? for shortcuts\n', expectEnter: 1 },
    { cli: 'agy', label: 'multiline', text: 'line one\n  indented line two', emptyPane: agyEmpty, pastedPane: agyEmpty.replace('> ', '> line one\n    indented line two'), expectEnter: 1 },
    { cli: 'agy', label: 'collapsed', text: 'x'.repeat(200), emptyPane: agyEmpty, pastedPane: agyEmpty.replace('> ', '> [Pasted Content +12 lines]'), expectEnter: 1 },

    { cli: 'kimi', label: 'short', text: 'hello', emptyPane: kimiEmpty, pastedPane: '╭──────────────────────────────────────────────────────────╮\n│ > hello                                                  │\n╰──────────────────────────────────────────────────────────╯\nAsk When Needed\ncontext: 0%\n', expectEnter: 1 },
    { cli: 'kimi', label: 'wrapped-standard', text: 'alpha beta gamma delta', emptyPane: kimiEmpty, pastedPane: '╭──────────────────────────────────────────────────────────╮\n│ > alpha beta                                             │\n│   gamma delta                                            │\n╰──────────────────────────────────────────────────────────╯\nAsk When Needed\ncontext: 0%\n', expectEnter: 1 },
    { cli: 'kimi', label: 'wrapped-narrow', text: 'alpha beta gamma delta', emptyPane: '╭──────────────────╮\n│ >                │\n╰──────────────────╯\nAsk When Needed\ncontext: 0%\n', pastedPane: '╭──────────────────╮\n│ > alpha beta     │\n│   gamma delta    │\n╰──────────────────╯\nAsk When Needed\ncontext: 0%\n', expectEnter: 1 },
    { cli: 'kimi', label: 'multiline', text: 'line one\n  indented line two', emptyPane: kimiEmpty, pastedPane: '╭──────────────────────────────────────────────────────────╮\n│ > line one                                               │\n│     indented line two                                    │\n╰──────────────────────────────────────────────────────────╯\nAsk When Needed\ncontext: 0%\n', expectEnter: 1 },
    { cli: 'kimi', label: 'collapsed', text: 'x'.repeat(200), emptyPane: kimiEmpty, pastedPane: '╭──────────────────────────────────────────────────────────╮\n│ > [Pasted Content 200 chars]                             │\n╰──────────────────────────────────────────────────────────╯\nAsk When Needed\ncontext: 0%\n', expectEnter: 1 },
  ];

  for (const row of matrix) {
    const h = await fixture({ cli: row.cli, emptyPane: row.emptyPane, pastedPane: row.pastedPane });
    try {
      if (row.cli === 'agy') h.session.agy_conversation_id = 'session';
      if (row.cli === 'kimi') {
        await fs.writeFile(h.transcript, JSON.stringify({ type: 'metadata', protocol_version: '1.2' }) + '\n');
        const stat = await fs.stat(h.transcript);
        h.session.kimi_log_id = { dev: stat.dev, ino: stat.ino };
      }
      const id = `${row.cli}-${row.label}`;
      const res = (await h.api('POST', `${prefix}/submit`, { ...input, chain_id: id, attempt_id: id, text: row.text })).body;
      assert.equal(enters(h), row.expectEnter, `${id} enters`);
      if (row.expectReason) {
        assert.equal(res.state, 'blocked', id);
        assert.equal(res.reason, row.expectReason, id);
        continue;
      }
      assert.equal(res.state, 'watching', id);
      if (row.cli === 'codex') {
        await fs.appendFile(h.transcript, [
          { type: 'task_started', turn_id: `t-${id}` },
          { type: 'user_message', message: row.text },
          { type: 'task_complete', turn_id: `t-${id}` },
        ].map(payload => JSON.stringify({ type: 'event_msg', payload }) + '\n').join(''));
      } else if (row.cli === 'claude') {
        await fs.appendFile(h.transcript, JSON.stringify({ type: 'user', origin: { kind: 'human' }, sessionId: 'session', uuid: `t-${id}`, message: { role: 'user', content: row.text } }) + '\n');
      } else if (row.cli === 'agy') {
        await fs.appendFile(h.transcript, JSON.stringify({ type: 'USER_INPUT', content: row.text }) + '\n');
      } else if (row.cli === 'kimi') {
        await fs.appendFile(h.transcript, JSON.stringify({ type: 'turn.prompt', origin: { kind: 'user' }, input: row.text }) + '\n');
      }
      const opened = (await h.api('GET', `${prefix}/status?version=1&session_instance=instance-1&chain_id=${id}&attempt_id=${id}&scan=1`)).body;
      assert.equal(opened.state, 'started', `${id} started`);
    } finally { await h.close(); }
  }
});

function controlledWatcher({ boundary, evidence, afterPaste, afterEnter, ...options } = {}) {
  const { createMessageStart } = require('../lib/message-start');
  let data, clock = 0, pastes = 0, enters = 0;
  const screen = { text: '', focused: true, readable: true, overlay: false, working: false };
  const request = { ...input, session_instance: 's' };
  const controller = createMessageStart({
    now: () => clock, pollNow: () => clock, sleep: async ms => { clock += ms; },
    settleMs: 0, pasteLandStableMs: 0, cadenceMs: 10000, boundaryTimeoutMs: 0,
    load: async () => data, save: async (_, d) => { data = d; }, spool: async () => {},
    boundary: boundary ?? (async () => ({ offset: 1 })),
    evidence: evidence ?? (async () => ({ disposition: 'no_match' })),
    observe: async () => ({ ...screen, session_instance: 's', pane_generation: 1, eligible: true, empty: !screen.text }),
    paste: async (_, __, text) => { pastes++; screen.text = text; afterPaste?.(screen); },
    enter: async () => { enters++; screen.text = ''; afterEnter?.(screen); },
    ...options,
  });
  return {
    screen, request, controller, status: () => controller.status(request),
    retry: (attempt_id = 'retry') => controller.submit({ ...request, attempt_id, kind: 'automatic',
      allow: { enter_only: true, paste: true } }),
    get time() { return clock; },
    get pastes() { return pastes; },
    get enters() { return enters; },
    sample: async (ms = 0) => { clock += ms; await controller.sample('s'); },
  };
}

test('Owned draft gets one Enter and one delivery with unreadable evidence or a missing boundary', async () => {
  for (const missing of [false, true]) {
    let boundaryReads = 0, evidenceReads = 0;
    const h = controlledWatcher({
      boundary: async () => missing && ++boundaryReads === 1 ? null : { offset: 1 },
      evidence: async (_, attempt) => {
        evidenceReads++;
        return attempt.id === input.attempt_id
          ? { disposition: 'unavailable' }
          : { disposition: 'started', turn_id: 'one-turn' };
      },
      afterPaste: screen => { screen.working = true; },
      canRecoverDraft: () => true,
    });
    assert.equal((await h.controller.submit(h.request)).reason, 'paste_pending');
    assert.equal(h.enters, 0);
    h.screen.working = false;
    const retry = await h.retry();
    assert.equal(retry.action, 'enter_only');
    assert.equal(retry.state, 'started');
    assert.equal(retry.verdicts.filter(v => v.state === 'started').length, 1);
    assert.equal(evidenceReads, missing ? 1 : 3);
    assert.equal(h.pastes, 1);
    assert.equal(h.enters, 1);
    assert.equal((await h.retry('already-started')).reason, 'earlier_attempt_started');
    assert.equal(h.enters, 1);
  }
});

test('No boundary leaves an unreadable or overlaid composer watching until it is known empty', async () => {
  for (const obscured of [{ readable: false }, { overlay: true }, { focused: false }]) {
    const h = controlledWatcher({
      boundary: async () => null,
      afterEnter: screen => Object.assign(screen, obscured),
    });
    assert.equal((await h.controller.submit(h.request)).state, 'watching');
    for (let i = 0; i <= 7; i++) await h.sample(10000);
    assert.equal((await h.status()).state, 'watching');
    assert.equal((await h.retry()).pasted, false);
    assert.equal(h.pastes, 1);
    assert.equal(h.enters, 1);
    Object.assign(h.screen, { readable: true, overlay: false, focused: true });
    await h.sample();
    const result = await h.status();
    assert.equal(result.state, 'unverified');
    assert.equal(result.reason, 'boundary_unavailable');
    assert.equal(result.pasted, true);
    assert.equal(result.no_keys, undefined);
    assert.equal((await h.retry('empty')).reason, 'evidence_unavailable');
    assert.equal(h.pastes, 1);
  }
  const h = controlledWatcher({ boundary: async () => null });
  assert.equal((await h.controller.submit(h.request)).state, 'unverified');
  assert.equal(h.enters, 1);
});

test('Unreadable evidence with an empty box blocks re-paste and expires only after the watch window', async () => {
  const h = controlledWatcher({ evidence: async () => ({ disposition: 'unavailable' }) });
  assert.equal((await h.controller.submit(h.request)).state, 'watching');
  assert.equal(h.screen.text, '');
  assert.equal((await h.retry()).reason, 'evidence_unavailable');
  for (let i = 0; i <= 5; i++) await h.sample(10000);
  assert.equal((await h.status()).state, 'watching');
  await h.sample(10000);
  const result = await h.status();
  assert.equal(result.state, 'unavailable');
  assert.equal(result.reason, 'evidence_unavailable');
  assert.equal(result.pasted, true);
  assert.equal((await h.retry('after-window')).reason, 'evidence_unavailable');
  assert.equal(h.pastes, 1);
  assert.equal(h.enters, 1);
});

test('A proven start wins over an apparently retained owned draft', async () => {
  let started = false;
  const h = controlledWatcher({
    evidence: async () => started ? { disposition: 'started', turn_id: 'one-turn' } : { disposition: 'no_match' },
    afterEnter: screen => { screen.text = 'hello'; screen.working = true; },
  });
  assert.equal((await h.controller.submit(h.request)).state, 'watching');
  h.screen.working = false;
  started = true;
  const result = await h.retry();
  assert.equal(result.state, 'started');
  assert.equal(result.reason, 'earlier_attempt_started');
  assert.equal(result.verdicts.filter(v => v.state === 'started').length, 1);
  assert.equal(h.screen.text, 'hello');
  assert.equal(h.enters, 1);
  assert.equal(h.pastes, 1);
});

test('paste refusal reports custody on the reply, verdict and recovery', async () => {
  const { createMessageStart } = require('../lib/message-start');
  let data, draft = '', busy = false;
  const controller = createMessageStart({
    now: () => 0, pollNow: () => 0, sleep: async () => {}, settleMs: 0, pasteLandStableMs: 0,
    load: async () => data, save: async (_, d) => { data = d; }, spool: async () => {},
    boundary: async () => ({}), observe: async () => ({ session_instance: 's', pane_generation: 1,
      eligible: true, readable: true, focused: true, empty: !draft, text: draft, working: busy }),
    paste: async (_, __, text) => { draft = text; busy = true; }, enter: async () => assert.fail('unexpected Enter'),
  });
  const request = { version: 1, session_instance: 's', chain_id: 'a', attempt_id: 'a', pane_generation: 1, text: 'hello', kind: 'initial', window_ms: 60000 };
  const result = await controller.submit(request);
  assert.equal(result.reason, 'paste_pending');
  assert.equal(result.pasted, true);
  assert.equal(result.verdicts[0].pasted, true);
  busy = false;
  const attempt = data.chains.a.attempts.a;
  attempt.state = 'watching'; attempt.reason = undefined; attempt.verdicts = [];
  await controller.recover('s');
  assert.equal(data.chains.a.attempts.a.reason, 'paste_pending');
  assert.equal((await controller.status({ session_instance: 's', chain_id: 'a', attempt_id: 'a' })).pasted, true);
});

test('Recovery locates the paste after interruption before the landed observation', async () => {
  const { createMessageStart } = require('../lib/message-start');
  let data, draft = '';
  const controller = createMessageStart({
    now: () => 0, pollNow: () => 0, sleep: async () => {}, settleMs: 0, pasteLandStableMs: 0,
    load: async () => data, save: async (_, d) => { data = d; }, spool: async () => {},
    boundary: async () => ({}),
    observe: async () => ({ session_instance: 's', pane_generation: 1, eligible: true,
      readable: true, focused: true, empty: !draft, text: draft }),
    paste: async (_, __, text) => { draft = text; },
    pasteDelay: async () => { throw new Error('interrupted'); },
    enter: async () => assert.fail('unexpected Enter'),
  });
  const req = { ...input, session_instance: 's' };
  await assert.rejects(controller.submit(req), /interrupted/);
  const before = await controller.status(req);
  assert.equal(before.state, 'watching');
  assert.equal(before.verdicts.length, 0);
  await controller.recover('s');
  const after = await controller.status(req);
  assert.equal(after.state, 'blocked');
  assert.equal(after.reason, 'paste_pending');
  assert.equal(after.pasted, true);
  assert.equal(after.verdicts[0].pasted, true);
  assert.equal(after.no_keys, undefined);
});

test('A typing lease acquired after client activity holds Enter until release', async () => {
  const { createMessageStart } = require('../lib/message-start');
  let data, draft = '', activity = 100, lease = false, leaseReads = 0, pastes = 0, enters = 0;
  const controller = createMessageStart({
    now: () => 0, pollNow: () => 0, sleep: async () => {}, settleMs: 0, pasteLandStableMs: 0,
    load: async () => data, save: async (_, d) => { data = d; }, spool: async () => {},
    boundary: async () => ({}), evidence: async () => ({ disposition: 'no_match' }),
    isTakeoverLive: () => lease && ++leaseReads >= 2,
    observe: async () => ({ session_instance: 's', pane_generation: 1, eligible: true,
      readable: true, focused: true, empty: !draft, text: draft,
      continuityNow: { session_instance: 's', pane_generation: 1, physical: { server: 'server', target: 'pane' }, client_activity: activity } }),
    paste: async (_, __, text) => { pastes++; draft = text; activity++; lease = true; },
    enter: async () => { enters++; draft = ''; },
  });
  const req = { ...input, session_instance: 's' };
  const first = await controller.submit(req);
  assert.equal(first.state, 'blocked');
  assert.equal(first.reason, 'client_keys');
  assert.equal(first.pasted, true);
  assert.equal(enters, 0);
  lease = false;
  const retry = await controller.submit({ ...req, kind: 'automatic', attempt_id: 'next' });
  assert.equal(retry.action, 'enter_only');
  assert.equal(enters, 1);
  assert.equal(pastes, 1);
});

test('After Enter a delayed redraw clears at 450 ms without a second Enter', async () => {
  const { createMessageStart } = require('../lib/message-start');
  let data, draft = '', clock = 0, enteredAt = null, enters = 0;
  const controller = createMessageStart({
    now: () => clock, pollNow: () => clock, sleep: async ms => { clock += ms; },
    settleMs: 0, pasteLandStableMs: 0, pasteLandPollMs: 0,
    load: async () => data, save: async (_, d) => { data = d; }, spool: async () => {},
    boundary: async () => ({}), evidence: async () => ({ disposition: 'no_match' }),
    observe: async () => {
      if (enteredAt !== null && clock - enteredAt >= 450) draft = '';
      return { session_instance: 's', pane_generation: 1, eligible: true, readable: true,
        focused: true, empty: !draft, text: draft };
    },
    paste: async (_, __, text) => { draft = text; },
    enter: async () => { enters++; enteredAt = clock; },
  });
  const request = { ...input, session_instance: 's' };
  const result = await controller.submit(request);
  assert.equal(result.state, 'watching');
  assert.equal(clock - enteredAt, 450);
  assert.equal(draft, '');
  assert.equal(enters, 1);
});

test('ignored Enter is pending immediately, while a working agent suppresses it', async () => {
  const { createMessageStart } = require('../lib/message-start');
  let data, draft = '', working = false, calls = 0;
  const controller = createMessageStart({ now: () => 0, pollNow: () => 0, sleep: async () => {}, settleMs: 0,
    pasteLandStableMs: 0, cadenceMs: 10000, load: async () => data, save: async (_, d) => { data = d; },
    spool: async () => {}, boundary: async () => ({}), evidence: async () => ({ disposition: 'no_match' }),
    observe: async () => ({ session_instance: 's', pane_generation: 1, eligible: true, readable: true,
      focused: true, empty: !draft, text: draft, working }),
    paste: async (_, __, text) => { draft = text; }, enter: async () => { calls++; working = true; },
  });
  const input = { version: 1, session_instance: 's', chain_id: 'a', attempt_id: 'a', pane_generation: 1, text: 'hello', kind: 'initial', window_ms: 60000 };
  assert.equal((await controller.submit(input)).state, 'watching');
  await controller.sample('s');
  assert.equal((await controller.status({ session_instance: 's', chain_id: 'a', attempt_id: 'a' })).state, 'watching');
  working = false;
  await controller.sample('s');
  assert.equal((await controller.status({ session_instance: 's', chain_id: 'a', attempt_id: 'a' })).reason, 'paste_pending');
  assert.equal(calls, 1);

  const h = controlledWatcher({ afterEnter: screen => { screen.text = 'hello'; }, pasteLandPollMs: 0, enterClearTimeoutMs: 300 });
  const pending = await h.controller.submit(h.request);
  assert.equal(pending.reason, 'paste_pending');
  assert.equal(h.time, 300);
  assert.equal(h.enters, 1);
  assert.equal(h.pastes, 1);

  const defaultLimit = controlledWatcher({ afterEnter: screen => { screen.text = 'hello'; }, pasteLandPollMs: 0 });
  assert.equal((await defaultLimit.controller.submit(defaultLimit.request)).reason, 'paste_pending');
  assert.equal(defaultLimit.time, 1000);
  assert.equal(defaultLimit.enters, 1);
});

test('boundary retries use a transiently available boundary', async () => {
  const { createMessageStart } = require('../lib/message-start');
  let data, draft = '', clock = 0, reads = 0;
  const controller = createMessageStart({ now: () => clock, pollNow: () => clock,
    sleep: async ms => { clock += ms; }, settleMs: 0, pasteLandStableMs: 0, boundaryPollMs: 100,
    load: async () => data, save: async (_, d) => { data = d; }, spool: async () => {},
    boundary: async () => ++reads < 3 ? null : { offset: 3 },
    evidence: async () => ({ disposition: 'no_match' }),
    observe: async () => ({ session_instance: 's', pane_generation: 1, eligible: true,
      readable: true, focused: true, empty: !draft, text: draft }),
    paste: async (_, __, text) => { draft = text; }, enter: async () => { draft = ''; },
  });
  const input = { version: 1, session_instance: 's', chain_id: 'a', attempt_id: 'a', pane_generation: 1, text: 'hello', kind: 'initial', window_ms: 60000 };
  await controller.submit(input);
  assert.equal(reads, 3);
  assert.deepEqual(data.chains.a.attempts.a.boundary, { offset: 3 });
});

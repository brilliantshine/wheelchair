'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { MachineService } = require('../service');
const { makeTemp } = require('../../test-support/run-dir');

async function fixture({ cli = 'claude', emptyPane = 'auto mode on\n❯ \n', pastedPane = 'auto mode on\n❯ hello\n', ignoreEnter = false, serviceOptions = {} } = {}) {
  const root = await makeTemp('message-start-own-paste-');
  const state = path.join(root, 'state');
  const secret = path.join(root, 'secret');
  await fs.mkdir(state, { recursive: true });
  await fs.writeFile(secret, 'correct-secret\n');
  await fs.writeFile(path.join(state, 'machine.json'), JSON.stringify({ secret_file: secret, host: '127.0.0.1', port: 0 }));
  const transcript = path.join(root, 'transcript.jsonl');
  await fs.writeFile(transcript, JSON.stringify({ type: 'prior' }) + '\n');
  let clock = 0;
  let clientActivity = 100;
  const service = new MachineService({
    stateDir: state,
    host: '127.0.0.1',
    port: 0,
    pasteSettleMs: 0,
    messageStartNow: () => clock,
    win: { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname },
    ...serviceOptions,
  });
  const session = {
    name: 'wc-t-worker',
    role: 'worker',
    cli,
    account: `default-${cli}`,
    thread_id: 't',
    token: 'token',
    status: 'ready',
    pane_generation: 1,
    session_instance: 'instance-1',
    worktree: root,
    source_transcript: transcript,
    cli_session_id: 'session',
    created_at: new Date().toISOString(),
  };
  if (cli === 'codex') session.codex_thread_id = 'session';
  let pane = emptyPane;
  let onPaste = null;
  const calls = [];
  service.liveTmux = () => new Set([session.name]);
  service.pane = () => pane;
  service.tmux = (args, opts) => {
    calls.push({ args, input: opts?.input });
    if (!ignoreEnter && args[0] === 'send-keys' && args.includes('Enter')) pane = emptyPane;
    if (args[0] === 'paste-buffer') {
      if (onPaste) onPaste();
      else pane = pastedPane;
    }
    if (args[0] === 'display-message') {
      const fmt = args[args.length - 1];
      if (fmt === '#{session_activity}') {
        return { ok: true, status: 0, stdout: `${clientActivity}\n`, stderr: '' };
      }
      return { ok: true, status: 0, stdout: `${session.name}\t1234\t@1\t%1\t0\n`, stderr: '' };
    }
    return { ok: true, status: 0, stdout: '', stderr: '' };
  };
  await service.listen();
  service.sessions[session.name] = session;
  const base = `http://127.0.0.1:${service.server.address().port}`;
  async function api(method, route, body) {
    const response = await fetch(base + route, {
      method,
      headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': 'correct-secret' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }
  return {
    service,
    session,
    transcript,
    calls,
    api,
    setClock: v => { clock = v; },
    setPane: v => { pane = v; },
    setIgnoreEnter: v => { ignoreEnter = v; },
    setOnPaste: fn => { onPaste = fn; },
    setClientActivity: v => { clientActivity = v; },
    close: async () => {
      service.server.closeAllConnections?.();
      await new Promise(resolve => service.server.close(resolve));
    },
  };
}

const prefix = '/v1/sessions/wc-t-worker/message-start/v1';
const baseInput = { version: 1, session_instance: 'instance-1', chain_id: 'a1', attempt_id: 'a1', pane_generation: 1, text: 'hello', kind: 'initial', window_ms: 60000 };
const enters = h => h.calls.filter(c => c.args[0] === 'send-keys' && c.args.includes('Enter')).length;
const pastes = h => h.calls.filter(c => c.args[0] === 'paste-buffer').length;

test('1. Multiline + soft-wrapped payload whose box text matches neither draft nor wrappedPaste -> Enter sent, started', async () => {
  const footer = '  GPT-6.1 Terra medium · ~/.local/state/wheelchair/worktrees/example';
  const payloadText = 'Paragraph one wraps across lines cleanly.\n\nParagraph two also wraps across lines.';
  const h = await fixture({
    cli: 'codex',
    emptyPane: `› Ask Codex to do anything\n\n${footer}\n`,
    pastedPane: `› Paragraph one wraps across\n  lines cleanly.\n\n  Paragraph two also wraps\n  across lines.\n\n${footer}\n`,
  });
  try {
    const res = await h.api('POST', `${prefix}/submit`, { ...baseInput, text: payloadText });
    assert.equal(res.body.state, 'watching');
    assert.equal(res.body.action, 'paste');
    assert.equal(enters(h), 1);

    await fs.appendFile(h.transcript, [
      { type: 'task_started', turn_id: 't1' },
      { type: 'user_message', message: payloadText },
      { type: 'task_complete', turn_id: 't1' },
    ].map(payload => JSON.stringify({ type: 'event_msg', payload }) + '\n').join(''));

    const status = await h.api('GET', `${prefix}/status?version=1&session_instance=instance-1&chain_id=a1&attempt_id=a1&scan=1`);
    assert.equal(status.body.state, 'started');
  } finally { await h.close(); }
});

test('2. Truncated ellipsis box -> Enter sent', async () => {
  const footer = '  GPT-6.1 Terra medium · ~/.local/state/wheelchair/worktrees/example';
  const longText = 'word '.repeat(60).trim();
  const h = await fixture({
    cli: 'codex',
    emptyPane: `› Ask Codex to do anything\n\n${footer}\n`,
    pastedPane: `› ${longText.slice(0, 35)}…\n\n${footer}\n`,
  });
  try {
    const res = await h.api('POST', `${prefix}/submit`, { ...baseInput, text: longText });
    assert.equal(res.body.state, 'watching');
    assert.equal(res.body.action, 'paste');
    assert.equal(enters(h), 1);
  } finally { await h.close(); }
});

test('3. Slow echo (400 ms) -> Enter sent after landed; never echoes -> paste_unconfirmed, no Enter, no_keys false, action paste', async () => {
  const emptyPane = 'auto mode on\n❯ \n';
  const pastedPane = 'auto mode on\n❯ hello\n';
  const h = await fixture({
    emptyPane,
    pastedPane,
    serviceOptions: {
      pasteLandTimeoutMs: 1500,
      pasteStableMs: 50,
      pastePollMs: 50,
    },
  });
  try {
    h.setOnPaste(() => {
      setTimeout(() => h.setPane(pastedPane), 400);
    });
    const slowRes = await h.api('POST', `${prefix}/submit`, baseInput);
    assert.equal(slowRes.body.state, 'watching');
    assert.equal(slowRes.body.action, 'paste');
    assert.equal(enters(h), 1);

    h.setPane(emptyPane);
    h.setOnPaste(() => { /* never echoes */ });
    const failRes = await h.api('POST', `${prefix}/submit`, {
      ...baseInput,
      chain_id: 'a2',
      attempt_id: 'a2',
    });
    assert.equal(failRes.body.state, 'blocked');
    assert.equal(failRes.body.reason, 'paste_unconfirmed');
    assert.equal(failRes.body.no_keys, undefined);
    assert.equal(failRes.body.action, 'paste');
    assert.equal(enters(h), 1);
  } finally { await h.close(); }
});

test('4. Busy screen before paste -> not_ready, no keys, then a fresh attempt pastes', async () => {
  const busyPane = 'esc to interrupt\nauto mode on\n❯ \n';
  const h = await fixture();
  try {
    h.setPane(busyPane);
    const res = await h.api('POST', `${prefix}/submit`, baseInput);
    assert.equal(res.body.state, 'blocked');
    assert.equal(res.body.reason, 'not_ready');
    assert.equal(res.body.no_keys, true);
    assert.equal(res.body.pasted, false);
    assert.equal(res.body.verdicts[0].pasted, false);
    assert.equal(res.body.action, 'none');
    assert.equal(pastes(h), 0);
    assert.equal(enters(h), 0);

    h.setPane('auto mode on\n❯ \n');
    const next = await h.api('POST', `${prefix}/submit`, { ...baseInput, kind: 'automatic', attempt_id: 'ready' });
    assert.equal(next.body.state, 'watching');
    assert.equal(next.body.pasted, true);
    assert.equal(pastes(h), 1);
    assert.equal(enters(h), 1);
  } finally { await h.close(); }
});

test('5. Typing stamp changed between paste and Enter -> typed, no Enter', async () => {
  const h = await fixture();
  try {
    h.setOnPaste(() => {
      h.setPane('auto mode on\n❯ hello\n');
      h.session.typing_takeover = { session_instance: 'instance-1', pane_generation: 1, stamp: 'user-typed' };
    });
    const res = await h.api('POST', `${prefix}/submit`, baseInput);
    assert.equal(res.body.state, 'blocked');
    assert.equal(res.body.reason, 'typed');
    assert.equal(res.body.no_keys, undefined);
    assert.equal(res.body.action, 'paste');
    assert.equal(enters(h), 0);
  } finally { await h.close(); }
});

test('6. Client activity increased after paste with matching text -> Enter', async () => {
  const h = await fixture();
  try {
    h.setOnPaste(() => {
      h.setPane('auto mode on\n❯ hello\n');
      h.setClientActivity(105);
    });
    const res = await h.api('POST', `${prefix}/submit`, baseInput);
    assert.equal(res.body.state, 'watching');
    assert.equal(res.body.no_keys, undefined);
    assert.equal(res.body.action, 'paste');
    assert.equal(enters(h), 1);
  } finally { await h.close(); }
});

test('7. Different rendering after paste with intact continuity -> Enter', async () => {
  const h = await fixture({ pastedPane: 'auto mode on\n❯ completely different text\n' });
  try {
    const res = await h.api('POST', `${prefix}/submit`, baseInput);
    assert.equal(res.body.state, 'watching');
    assert.equal(res.body.no_keys, undefined);
    assert.equal(res.body.action, 'paste');
    assert.equal(enters(h), 1);
  } finally { await h.close(); }
});

test('8. Automatic attempt with box holding paste and continuity -> Enter-only (action enter_only); allow.enter_only false -> budget_exhausted', async () => {
  const h = await fixture();
  try {
    assert.equal((await h.api('POST', `${prefix}/submit`, baseInput)).body.state, 'watching');
    for (let t = 0; t <= 60_000; t += 10_000) {
      h.setClock(t);
      await h.service.messageStartController().sample('instance-1');
    }
    h.setPane('auto mode on\n❯ hello\n');

    const denied = await h.api('POST', `${prefix}/submit`, {
      ...baseInput,
      attempt_id: 'a2',
      kind: 'automatic',
      allow: { enter_only: false, paste: true },
    });
    assert.equal(denied.body.state, 'blocked');
    assert.equal(denied.body.reason, 'budget_exhausted');
    assert.equal(denied.body.no_keys, true);
    assert.equal(denied.body.action, 'none');
    assert.equal(enters(h), 1);

    const allowed = await h.api('POST', `${prefix}/submit`, {
      ...baseInput,
      attempt_id: 'a3',
      kind: 'automatic',
      allow: { enter_only: true, paste: false },
    });
    assert.equal(allowed.body.state, 'watching');
    assert.equal(allowed.body.action, 'enter_only');
    assert.equal(enters(h), 2);
    assert.equal(pastes(h), 1);
  } finally { await h.close(); }
});

test('9. Automatic attempt with box empty and no start -> re-paste (action paste); allow.paste false -> budget_exhausted', async () => {
  const h = await fixture();
  try {
    assert.equal((await h.api('POST', `${prefix}/submit`, baseInput)).body.state, 'watching');
    for (let t = 0; t <= 60_000; t += 10_000) {
      h.setClock(t);
      await h.service.messageStartController().sample('instance-1');
    }
    h.setPane('auto mode on\n❯ \n');

    const denied = await h.api('POST', `${prefix}/submit`, {
      ...baseInput,
      attempt_id: 'a2',
      kind: 'automatic',
      allow: { enter_only: true, paste: false },
    });
    assert.equal(denied.body.state, 'blocked');
    assert.equal(denied.body.reason, 'budget_exhausted');
    assert.equal(denied.body.no_keys, true);
    assert.equal(denied.body.action, 'none');
    assert.equal(pastes(h), 1);

    const allowed = await h.api('POST', `${prefix}/submit`, {
      ...baseInput,
      attempt_id: 'a3',
      kind: 'automatic',
      allow: { enter_only: false, paste: true },
    });
    assert.equal(allowed.body.state, 'watching');
    assert.equal(allowed.body.action, 'paste');
    assert.equal(pastes(h), 2);
    assert.equal(enters(h), 2);
  } finally { await h.close(); }
});

test('10. Automatic attempt after client activity with different text -> foreign_text, no keys', async () => {
  const h = await fixture();
  try {
    assert.equal((await h.api('POST', `${prefix}/submit`, baseInput)).body.state, 'watching');
    for (let t = 0; t <= 60_000; t += 10_000) {
      h.setClock(t);
      await h.service.messageStartController().sample('instance-1');
    }
    h.setPane('auto mode on\n❯ different text\n');
    h.setClientActivity(200);

    const res = await h.api('POST', `${prefix}/submit`, {
      ...baseInput,
      attempt_id: 'a2',
      kind: 'automatic',
    });
    assert.equal(res.body.state, 'blocked');
    assert.equal(res.body.reason, 'foreign_text');
    assert.equal(res.body.no_keys, true);
    assert.equal(res.body.action, 'none');
    assert.equal(enters(h), 1);
  } finally { await h.close(); }
});

test('Client activity permits only the same recorded paste chip', async () => {
  const chip = '[Pasted text #1 +3 lines]';
  const withDraft = draft => `auto mode on\n❯ ${draft}\n`;
  const h = await fixture({ pastedPane: withDraft(chip), ignoreEnter: true, serviceOptions: { messageStartEnterClearTimeoutMs: 0 } });
  try {
    const submit = async payload => (await h.api('POST', `${prefix}/submit`, payload)).body;
    assert.equal((await submit(baseInput)).reason, 'paste_pending');
    assert.equal(enters(h), 1);
    const enterIndex = h.calls.findIndex(c => c.args[0] === 'send-keys' && c.args.includes('Enter'));
    assert.equal(h.calls.slice(enterIndex + 1).filter(c => c.args.at(-1) === '#{session_activity}').length, 1);
    h.setClientActivity(200);
    h.setIgnoreEnter(false);
    for (const [index, text] of [`${chip} extra words`, '[Pasted text #2 +3 lines]', '[Pasted text #1  +3 lines]'].entries()) {
      h.setPane(withDraft(text));
      const refused = await submit({ ...baseInput, kind: 'automatic', attempt_id: `chip-${index}` });
      assert.equal(refused.reason, 'foreign_text');
      assert.equal(refused.no_keys, true);
      assert.equal(enters(h), 1);
    }
    h.setPane(withDraft(chip));
    const retry = await submit({ ...baseInput, kind: 'automatic', attempt_id: 'same-chip' });
    assert.equal(retry.state, 'watching');
    assert.equal(retry.action, 'enter_only');
    assert.equal(retry.pasted, false);
    assert.equal(retry.no_keys, undefined);
    assert.equal(enters(h), 2);
    assert.equal(pastes(h), 1);
  } finally { await h.close(); }
});

test('Authored ellipsis and paste chip strings submit after client activity', async () => {
  for (const marker of ['…', '[Pasted text #1 +3 lines]', '[+4 lines]']) {
    const h = await fixture();
    try {
      const text = `status ${marker} report`;
      h.setOnPaste(() => {
        h.setPane(`auto mode on\n❯ ${text}\n`);
        h.setClientActivity(105);
      });
      const res = await h.api('POST', `${prefix}/submit`, { ...baseInput, text });
      assert.equal(res.body.state, 'watching', marker);
      assert.equal(res.body.pasted, true, marker);
      assert.equal(enters(h), 1, marker);
      await fs.appendFile(h.transcript, JSON.stringify({
        type: 'user', origin: { kind: 'human' }, sessionId: 'session', uuid: 'literal-turn',
        message: { role: 'user', content: text },
      }) + '\n');
      const opened = await h.api('GET', `${prefix}/status?version=1&session_instance=instance-1&chain_id=a1&attempt_id=a1&scan=1`);
      assert.equal(opened.body.verdicts.filter(v => v.state === 'started').length, 1, marker);
    } finally { await h.close(); }
  }
});

test('11. Takeover lease live at Enter -> held_takeover; later scan finds start -> started; lease gone with no start -> takeover_ended', async () => {
  const h = await fixture();
  try {
    let active = false;
    h.service.typing.isActive = () => active;
    h.setOnPaste(() => {
      h.setPane('auto mode on\n❯ hello\n');
      active = true;
    });
    const held = await h.api('POST', `${prefix}/submit`, baseInput);
    assert.equal(held.body.state, 'blocked');
    assert.equal(held.body.reason, 'held_takeover');
    assert.equal(held.body.action, 'paste');
    assert.equal(enters(h), 0);

    // Lease gone with no start -> takeover_ended
    active = false;
    const ended = await h.api('GET', `${prefix}/status?version=1&session_instance=instance-1&chain_id=a1&attempt_id=a1&scan=1`);
    assert.equal(ended.body.state, 'blocked');
    assert.equal(ended.body.reason, 'takeover_ended');

    // Second chain: held_takeover -> user presses Enter -> status scan finds start -> started
    h.setPane('auto mode on\n❯ \n');
    const held2 = await h.api('POST', `${prefix}/submit`, { ...baseInput, chain_id: 'a2', attempt_id: 'a2' });
    assert.equal(held2.body.reason, 'held_takeover');
    await fs.appendFile(h.transcript, JSON.stringify({
      type: 'user',
      origin: { kind: 'human' },
      sessionId: 'session',
      uuid: 'turn-takeover',
      message: { role: 'user', content: 'hello' },
    }) + '\n');
    const started = await h.api('GET', `${prefix}/status?version=1&session_instance=instance-1&chain_id=a2&attempt_id=a2&scan=1`);
    assert.equal(started.body.state, 'started');
  } finally { await h.close(); }
});

test('12. recover() on pasted-not-entered attempt: continuity holds -> paste_pending; pane changed -> interrupted_before_enter', async () => {
  const h = await fixture();
  try {
    const controller = h.service.messageStartController();
    // Simulate crash right after paste_record was persisted (before may_enter = true)
    const file = h.service.messageStartFile('instance-1');
    await fs.mkdir(path.dirname(file), { recursive: true });
    const record = {
      instance: 'instance-1',
      name: h.session.name,
      thread_id: 't',
      data: {
        chains: {
          a1: {
            id: 'a1',
            attempts: {
              a1: {
                id: 'a1',
                payload: baseInput,
                pane_generation: 1,
                boundary: { path: h.transcript },
                state: 'watching',
                may_enter: false,
                no_keys: false,
                action: 'paste',
                paste_record: {
                  pasted_at: 1000,
                  session_instance: 'instance-1',
                  pane_generation: 1,
                  physical: { server: '1234', target: '=wc-t-worker:@1.%1' },
                  typing_stamp: null,
                  client_activity_at_paste: 100,
                  landed_observation: { focused: true, empty: false },
                },
                elapsed: 0,
                last_sample: null,
                verdicts: [],
              },
            },
          },
        },
        retired: {},
      },
    };
    await fs.writeFile(file, JSON.stringify(record));
    h.service.indexMessageStart(h.session.name, 'instance-1');

    h.setPane('auto mode on\n❯ hello\n');
    h.setClientActivity(200);
    await controller.recover('instance-1');
    const pending = await h.api('GET', `${prefix}/status?version=1&session_instance=instance-1&chain_id=a1&attempt_id=a1`);
    assert.equal(pending.body.state, 'blocked');
    assert.equal(pending.body.reason, 'paste_pending');
    assert.equal(pending.body.pasted, true);

    // Now pane changed -> interrupted_before_enter
    await fs.writeFile(file, JSON.stringify(record));
    h.session.pane_generation = 2;
    await controller.recover('instance-1');
    const broken = await h.api('GET', `${prefix}/status?version=1&session_instance=instance-1&chain_id=a1&attempt_id=a1`);
    assert.equal(broken.body.state, 'blocked');
    assert.equal(broken.body.reason, 'interrupted_before_enter');
    assert.equal(broken.body.pasted, true);
    assert.equal(broken.body.no_keys, undefined);
  } finally { await h.close(); }
});

test('14. Replay of an attempt with a different allow -> identity conflict', async () => {
  const h = await fixture();
  try {
    assert.equal((await h.api('POST', `${prefix}/submit`, baseInput)).body.state, 'watching');
    for (let t = 0; t <= 60_000; t += 10_000) {
      h.setClock(t);
      await h.service.messageStartController().sample('instance-1');
    }
    const first = await h.api('POST', `${prefix}/submit`, {
      ...baseInput,
      attempt_id: 'a2',
      kind: 'automatic',
      allow: { enter_only: true, paste: false },
    });
    assert.equal(first.status, 200);

    const replaySame = await h.api('POST', `${prefix}/submit`, {
      ...baseInput,
      attempt_id: 'a2',
      kind: 'automatic',
      allow: { enter_only: true, paste: false },
    });
    assert.equal(replaySame.status, 200);

    const conflict = await h.api('POST', `${prefix}/submit`, {
      ...baseInput,
      attempt_id: 'a2',
      kind: 'automatic',
      allow: { enter_only: false, paste: true },
    });
    assert.equal(conflict.status, 409);
  } finally { await h.close(); }
});

test('15. Paste lands after land timeout -> paste_unconfirmed; next automatic attempt -> enter_only continuation', async () => {
  const emptyPane = 'auto mode on\n❯ \n';
  const pastedPane = 'auto mode on\n❯ hello\n';
  const h = await fixture({
    emptyPane,
    pastedPane,
    serviceOptions: {
      handoffSettleMs: 0,
      pasteLandTimeoutMs: 30,
      pasteStableMs: 0,
      pastePollMs: 10,
    },
  });
  try {
    h.setOnPaste(() => { /* lands late, after timeout */ });
    const first = await h.api('POST', `${prefix}/submit`, baseInput);
    assert.equal(first.body.state, 'blocked');
    assert.equal(first.body.reason, 'paste_unconfirmed');
    assert.equal(first.body.action, 'paste');
    assert.equal(enters(h), 0);

    // Now the late paste appears in the box.
    h.setPane(pastedPane);
    const retry = await h.api('POST', `${prefix}/submit`, {
      ...baseInput,
      attempt_id: 'a2',
      kind: 'automatic',
      allow: { enter_only: true, paste: false },
    });
    assert.equal(retry.body.state, 'watching');
    assert.equal(retry.body.action, 'enter_only');
    assert.equal(pastes(h), 1);
    assert.equal(enters(h), 1);
  } finally { await h.close(); }
});

test('16. Retry mid-submit typing_paused error -> held_takeover (never screen_unavailable); later scan finds start or takeover_ended', async () => {
  const h = await fixture();
  try {
    assert.equal((await h.api('POST', `${prefix}/submit`, baseInput)).body.state, 'watching');
    for (let t = 0; t <= 60_000; t += 10_000) {
      h.setClock(t);
      await h.service.messageStartController().sample('instance-1');
    }

    // Simulate writablePane/assertUnattended throwing typing_paused during a retry
    let takeoverActive = true;
    h.service.typing.isActive = () => takeoverActive;
    const origAssert = h.service.typing.assertUnattended.bind(h.service.typing);
    h.service.typing.assertUnattended = s => {
      if (takeoverActive) {
        const err = new Error('terminal typing paused');
        err.code = 'typing_paused';
        throw err;
      }
      return origAssert(s);
    };
    // Make isTakeoverLive false during initial check so we hit the mid-submit boundary/paste/enter path,
    // or test observe throwing typing_paused directly.
    h.service.typing.isActive = () => false;
    const retry = await h.api('POST', `${prefix}/submit`, {
      ...baseInput,
      attempt_id: 'a2',
      kind: 'automatic',
    });
    assert.equal(retry.body.state, 'blocked');
    assert.equal(retry.body.reason, 'held_takeover');

    // Takeover ends with no start -> takeover_ended on status scan
    takeoverActive = false;
    const ended = await h.api('GET', `${prefix}/status?version=1&session_instance=instance-1&chain_id=a1&attempt_id=a2&scan=1`);
    assert.equal(ended.body.state, 'blocked');
    assert.equal(ended.body.reason, 'takeover_ended');

    // Second chain: retry hits typing_paused, then user starts turn -> status scan finds start
    h.setPane('auto mode on\n❯ \n');
    assert.equal((await h.api('POST', `${prefix}/submit`, { ...baseInput, chain_id: 'b1', attempt_id: 'b1' })).body.state, 'watching');
    for (let t = 70_000; t <= 130_000; t += 10_000) {
      h.setClock(t);
      await h.service.messageStartController().sample('instance-1');
    }
    takeoverActive = true;
    const retry2 = await h.api('POST', `${prefix}/submit`, {
      ...baseInput,
      chain_id: 'b1',
      attempt_id: 'b2',
      kind: 'automatic',
    });
    assert.equal(retry2.body.state, 'blocked');
    assert.equal(retry2.body.reason, 'held_takeover');

    await fs.appendFile(h.transcript, JSON.stringify({
      type: 'user',
      origin: { kind: 'human' },
      sessionId: 'session',
      uuid: 'turn-retry-takeover',
      message: { role: 'user', content: 'hello' },
    }) + '\n');
    const started = await h.api('GET', `${prefix}/status?version=1&session_instance=instance-1&chain_id=b1&attempt_id=b1&scan=1`);
    assert.equal(started.body.state, 'started');
  } finally { await h.close(); }
});

test('17. Idle non-empty user draft before paste returns draft_not_empty (no_keys), while busy pane returns not_ready', async () => {
  const h = await fixture();
  try {
    h.setPane('auto mode on\n❯ user draft here\n');
    const draft = await h.api('POST', `${prefix}/submit`, {
      ...baseInput,
      chain_id: 'draft-1',
      attempt_id: 'draft-1',
    });
    assert.equal(draft.status, 200, JSON.stringify(draft.body));
    assert.equal(draft.body.state, 'blocked');
    assert.equal(draft.body.reason, 'draft_not_empty');
    assert.equal(draft.body.no_keys, true);
    assert.equal(pastes(h), 0);
    assert.equal(enters(h), 0);

    h.setPane('auto mode on\n* Thinking… (esc to interrupt)\n❯ user draft here\n');
    const busy = await h.api('POST', `${prefix}/submit`, {
      ...baseInput,
      chain_id: 'busy-1',
      attempt_id: 'busy-1',
    });
    assert.equal(busy.body.state, 'blocked');
    assert.equal(busy.body.reason, 'not_ready');
    assert.equal(busy.body.no_keys, true);
    assert.equal(pastes(h), 0);
    assert.equal(enters(h), 0);
  } finally { await h.close(); }
});

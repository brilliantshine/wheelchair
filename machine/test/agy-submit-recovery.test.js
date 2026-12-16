'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { MachineService } = require('../service');
const { makeTemp } = require('../../test-support/run-dir');
const fixture = name => fs.readFileSync(path.join(__dirname, 'fixtures/agy', name + '.txt'), 'utf8');
const idle = fixture('idle'), working = fixture('working'), pending = fixture('pasted-pending');
async function setup(options = {}) {
  const root = await makeTemp('agy-recovery-');
  const service = new MachineService({ stateDir: root, pasteSettleMs: 0, submitVerifyTimeoutMs: 0, submitMaxRetries: 1, idleTurnGraceMs: 0, ...options });
  const session = { name: 'wc-test', cli: 'agy', status: 'ready', thread_id: 't', created_at: new Date().toISOString() };
  service.sessions[session.name] = session;
  service.persistSessions = async () => {}; service.emitEvent = async event => events.push(event);
  let pane = idle, handler = () => ({ ok: true }); const calls = [], events = [], buffers = new Map();
  const echoIntoPane = (currentPane, text) => {
    const firstLine = String(text ?? '').split('\n')[0] || 'pasted';
    const lines = currentPane.split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      if (lines[i].startsWith('> ')) {
        lines[i] = `> ${firstLine}`;
        return lines.join('\n');
      }
    }
    return currentPane;
  };
  service.pane = () => pane;
  service.tmux = (args, opts) => {
    calls.push(args);
    const res = handler(args, opts);
    if (res?.ok && args[0] === 'load-buffer') {
      const idx = args.indexOf('-b');
      if (idx !== -1 && args[idx + 1]) buffers.set(args[idx + 1], opts?.input ?? '');
    } else if (res?.ok && args[0] === 'paste-buffer') {
      const idx = args.indexOf('-b');
      const text = idx !== -1 ? buffers.get(args[idx + 1]) : '';
      pane = echoIntoPane(pane, text);
    }
    return res;
  };
  return { root, service, session, calls, events, pane: value => { pane = value; }, handler: value => { handler = value; } };
}
const count = (e, cmd) => e.calls.filter(c => c[0] === cmd).length;
test('paste cleanup and failed Enter preserve ownership', async () => {
  const e = await setup(); e.pane(working); e.handler(a => { if (a[0] === 'send-keys') e.pane(working); return { ok: true }; });
  await e.service.submit('wc-test', 'x', { midTurn: true });
  assert.deepEqual(e.calls.find(c => c[0] === 'paste-buffer').slice(0, 4), ['paste-buffer', '-p', '-d', '-b']);
  e.calls.length = 0; e.handler(a => ({ ok: a[0] !== 'paste-buffer' }));
  await assert.rejects(e.service.submit('wc-test', 'x', { midTurn: true }), { status: 409 });
  assert.equal(count(e, 'delete-buffer'), 1); assert.equal(count(e, 'send-keys'), 0);
  e.handler(a => ({ ok: a[0] !== 'send-keys' }));
  await assert.rejects(e.service.submit('wc-test', 'x', { midTurn: true }), { status: 409 }); assert.equal(e.service.pendingPastes.get('wc-test'), 'x');
});
test('working footer, transcript and turn hook confirm acceptance', async () => {
  const e = await setup(); e.handler(a => { if (a[0] === 'send-keys') e.pane(working); return { ok: true }; });
  await e.service.submit('wc-test', 'a'); assert.equal(e.session.turn_active, true);
  const transcript = path.join(e.root, 'transcript'); fs.writeFileSync(transcript, ''); e.session.source_transcript = transcript; e.pane(idle);
  e.handler(a => { if (a[0] === 'send-keys') fs.appendFileSync(transcript, '{"type":"USER_INPUT"}\n'); return { ok: true }; });
  await e.service.submit('wc-test', 'b'); assert.equal(e.session.turn_transcript_offset, 0);
  e.session.agy_conversation_id = 'c'; e.pane(idle); let hook;
  e.handler(a => { if (a[0] === 'send-keys') hook = e.service.hook('wc-test', { type: 'turn-ended', conversation_id: 'c' }); return { ok: true }; });
  await e.service.submit('wc-test', 'c'); await hook; assert.equal(e.session.turn_active, false);
});
test('pending paste retries Enter and resumes only matching text', async () => {
  const e = await setup(); e.handler(a => { if (a[0] === 'send-keys') e.pane(pending); return { ok: true }; });
  await assert.rejects(e.service.submit('wc-test', 'a'), { status: 503 }); assert.equal(count(e, 'paste-buffer'), 1); assert.equal(count(e, 'send-keys'), 2);
  e.calls.length = 0; e.handler(a => { if (a[0] === 'send-keys') e.pane(working); return { ok: true }; });
  await e.service.submit('wc-test', 'a'); assert.equal(count(e, 'paste-buffer'), 0);
  e.pane(pending); e.calls.length = 0; await assert.rejects(e.service.submit('wc-test', 'different'), { status: 409, reason: 'not_ready' }); assert.equal(count(e, 'paste-buffer'), 0);
  e.pane(idle); e.calls.length = 0; await e.service.submit('wc-test', 'different'); assert.equal(count(e, 'paste-buffer'), 1);
});
test('dropped retry, exhaustion, inconclusive and idempotency', async () => {
  const e = await setup(); let pastes = 0; e.handler(a => { if (a[0] === 'paste-buffer' && ++pastes === 2) e.pane(working); else if (a[0] === 'send-keys' && pastes < 2) e.pane(idle); return { ok: true }; });
  await e.service.submit('wc-test', 'x', { submitId: 'id' }); assert.equal(pastes, 2);
  const before = e.calls.length; assert.deepEqual(await e.service.submit('wc-test', 'x', { submitId: 'id' }), { ok: true, duplicate: true }); assert.equal(e.calls.length, before);
  e.pane(idle); e.handler(a => { if (a[0] === 'send-keys') e.pane(idle); return { ok: true }; }); await assert.rejects(e.service.submit('wc-test', 'y'), { status: 503 });
  e.pane('unreadable'); e.calls.length = 0; await assert.rejects(e.service.submit('wc-test', 'z'), { status: 409, reason: 'not_ready' }); assert.equal(count(e, 'paste-buffer'), 0);
  e.pane(idle); e.handler(a => { if (a[0] === 'send-keys') e.pane('unreadable'); return { ok: true }; }); e.calls.length = 0; await e.service.submit('wc-test', 'z'); assert.equal(count(e, 'paste-buffer'), 1);
});
test('readiness serializes, retains startup prompt and recovers from stuck', async () => {
  const e = await setup(); e.session.status = 'starting'; e.session.pending_initial = 'initial'; e.session.created_at = new Date(Date.now() - 31_000).toISOString();
  e.handler(a => { if (a[0] === 'send-keys') e.pane(idle); return { ok: true }; });
  await e.service.checkReady(e.session); assert.equal(e.session.status, 'stuck'); assert.equal(e.session.pending_initial, 'initial');
  e.service.pendingPastes.set('wc-test', 'initial'); e.pane(pending);
  e.handler(a => { if (a[0] === 'send-keys') e.pane(working); return { ok: true }; });
  const [one, two] = await Promise.all([e.service.checkReady(e.session), e.service.checkReady(e.session)]);
  assert.equal(one, true); assert.equal(two, false); assert.equal(e.session.status, 'ready'); assert.equal(e.session.pending_initial, '');
});
test('a turn that starts after a dropped verdict counts as delivered and is never pasted twice', async () => {
  for (const starting of [true, false]) {
    const e = await setup({ handoffSettleMs: 300, pastePollMs: 10 }); const text = '[wc:role] Role: worker\nbrief';
    // Working footer first appears while the re-paste waits for a settled, idle screen.
    let sent = false, looks = 0; const pane = e.service.pane;
    e.service.pane = () => { if (sent && ++looks === 4) e.pane(working); return pane(); };
    e.handler(a => { if (a[0] === 'send-keys') { sent = true; e.pane(idle); } return { ok: true }; });
    if (starting) {
      Object.assign(e.session, { status: 'starting', pending_initial: text, created_at: new Date(Date.now() - 31_000).toISOString() });
      assert.equal(await e.service.checkReady(e.session), true); assert.equal(e.session.pending_initial, '');
      assert.deepEqual(e.events.map(event => event.type), ['ready']);
    } else await e.service.submit('wc-test', text, { submitId: 'id' });
    assert.ok(looks >= 4); assert.equal(e.session.status, 'ready'); assert.equal(e.session.turn_active, true);
    e.pane(idle); await e.service.checkReady(e.session);
    assert.equal(count(e, 'paste-buffer'), 1); assert.equal(count(e, 'send-keys'), 1);
  }
});
test('busy shortcut and serialized queue survive failures', async () => {
  const e = await setup(); e.pane(working); e.handler(a => { if (a[0] === 'send-keys') e.pane(working); return { ok: true }; });
  await e.service.submit('wc-test', 'x', { midTurn: true }); assert.equal(count(e, 'paste-buffer'), 1);
  let first = true; e.handler(a => { if (a[0] === 'load-buffer' && first) { first = false; return { ok: false }; } if (a[0] === 'send-keys') e.pane(working); return { ok: true }; });
  const [a, b] = await Promise.allSettled([e.service.submit('wc-test', 'a', { midTurn: true }), e.service.submit('wc-test', 'b', { midTurn: true })]); assert.equal(a.status, 'rejected'); assert.equal(b.status, 'fulfilled');
});
test('raw Enter tracks only a nonempty input', async () => {
  const e = await setup(); e.service.raw('wc-test', 'Enter'); assert.equal(e.session.turn_active, undefined);
  e.pane(pending); e.service.raw('wc-test', 'C-m'); assert.equal(e.session.turn_active, true);
});
test('idle recovery claims a finished turn and ignores duplicate stop', async () => {
  const e = await setup(); const transcript = path.join(e.root, 'transcript');
  fs.writeFileSync(transcript, JSON.stringify({ type: 'USER_INPUT' }) + '\n' + JSON.stringify({ type: 'PLANNER_RESPONSE', text: 'a'.repeat(70000) }) + '\n');
  Object.assign(e.session, { source_transcript: transcript, agy_conversation_id: 'c', turn_active: true, turn_transcript_offset: 0 });
  await e.service.pollReadiness(); assert.equal(e.events.length, 0); await e.service.pollReadiness(); assert.equal(e.events.length, 1); assert.equal(e.session.turn_active, false);
  assert.deepEqual(await e.service.hook('wc-test', { type: 'turn-ended', conversation_id: 'c' }), { ignored: true });
});
test('idle timer resets for busy, drafts, prompts, submits and incomplete turns', async () => {
  const e = await setup({ idleTurnGraceMs: 60_000 }); const transcript = path.join(e.root, 'transcript');
  const user = JSON.stringify({ type: 'USER_INPUT' }) + '\n', reply = JSON.stringify({ type: 'PLANNER_RESPONSE' }) + '\n';
  fs.writeFileSync(transcript, user + reply);
  Object.assign(e.session, { source_transcript: transcript, agy_conversation_id: 'c', turn_active: true, turn_transcript_offset: 0 });
  await e.service.pollReadiness(); await e.service.pollReadiness(); assert.equal(e.events.length, 0);
  for (const change of [
    () => e.pane(working), () => e.pane(pending),
    () => { e.pane(idle); e.session.prompt_open = true; },
    () => { e.session.prompt_open = false; e.service.submitting.add('wc-test'); },
    () => { e.service.submitting.clear(); fs.writeFileSync(transcript, reply + user); },
    () => { fs.writeFileSync(transcript, user + reply); e.session.turn_transcript_offset = Buffer.byteLength(user + reply); },
  ]) {
    e.service.idleSince.set('wc-test', Date.now() - 100_000); change(); await e.service.pollReadiness();
    assert.equal(e.events.filter(event => event.type === 'turn-ended').length, 0); assert.equal(e.service.idleSince.has('wc-test'), false);
  }
});
test('scrollback working text and unrecognized baselines do not imply acceptance', async () => {
  const e = await setup(); e.pane('esc to cancel\n' + idle);
  e.handler(a => { if (a[0] === 'send-keys') e.pane('esc to cancel\n' + idle); return { ok: true }; });
  await assert.rejects(e.service.submit('wc-test', 'x'), { status: 503 }); assert.equal(count(e, 'paste-buffer'), 2);
  const unrecognized = await setup(); unrecognized.pane('unrecognized screen');
  await assert.rejects(unrecognized.service.submit('wc-test', 'x'), { status: 409, reason: 'not_ready' });
  unrecognized.pane(idle);
  unrecognized.handler(a => { if (a[0] === 'send-keys') unrecognized.pane(idle); return { ok: true }; });
  await assert.rejects(unrecognized.service.submit('wc-test', 'x'), { status: 503 }); assert.equal(count(unrecognized, 'paste-buffer'), 2);
});
test('unreadable and shrinking bound transcripts return inconclusive', async () => {
  const e = await setup(); const transcript = path.join(e.root, 'transcript'); e.session.source_transcript = transcript;
  e.handler(a => { if (a[0] === 'send-keys') e.pane(idle); return { ok: true }; });
  await e.service.submit('wc-test', 'missing'); assert.equal(count(e, 'paste-buffer'), 1);
  e.pane(idle); fs.writeFileSync(transcript, 'old contents'); e.calls.length = 0;
  e.handler(a => { if (a[0] === 'send-keys') { e.pane(idle); fs.truncateSync(transcript, 0); } return { ok: true }; });
  await e.service.submit('wc-test', 'shrunk'); assert.equal(count(e, 'paste-buffer'), 1);
  e.pane(idle); fs.writeFileSync(transcript, 'baseline'); e.calls.length = 0;
  e.handler(a => { if (a[0] === 'send-keys') { e.pane(idle); fs.appendFileSync(transcript, 'new bytes'); } return { ok: true }; });
  const openSync = fs.openSync;
  fs.openSync = function(file, ...args) { if (file === transcript) throw Object.assign(new Error('denied'), { code: 'EACCES' }); return openSync.call(this, file, ...args); };
  try { assert.deepEqual(await e.service.submit('wc-test', 'denied'), { ok: true }); }
  finally { fs.openSync = openSync; }
  assert.equal(count(e, 'paste-buffer'), 1);
});

test('unbound role scrollback accepts and submit HTTP route resumes pending Enter', async () => {
  const unbound = await setup();
  unbound.handler(a => { if (a[0] === 'send-keys') unbound.pane('> [wc:role] hello\n' + idle); return { ok: true }; });
  assert.deepEqual(await unbound.service.submit('wc-test', '[wc:role] hello'), { ok: true });
  assert.equal(count(unbound, 'paste-buffer'), 1);

  const e = await setup(), secretFile = path.join(e.root, 'machine-secret');
  fs.writeFileSync(secretFile, 'test-secret'); e.service.config.secret_file = secretFile;
  const server = http.createServer((req, res) => e.service.handle(req, res));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = async () => {
    const response = await fetch(`${base}/v1/sessions/wc-test/submit`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': 'test-secret' }, body: JSON.stringify({ text: 'hello', submit_id: 'route-id' }) });
    return { status: response.status, body: await response.json() };
  };
  try {
    e.handler(a => { if (a[0] === 'send-keys') e.pane(pending); return { ok: true }; });
    assert.deepEqual(await post(), { status: 503, body: { error: 'session did not accept submitted message' } });
    e.calls.length = 0;
    e.handler(a => { if (a[0] === 'send-keys') e.pane(working); return { ok: true }; });
    assert.deepEqual(await post(), { status: 200, body: { ok: true } });
    assert.equal(count(e, 'paste-buffer'), 0);
    const before = e.calls.length;
    assert.deepEqual(await post(), { status: 200, body: { ok: true, duplicate: true } });
    assert.equal(e.calls.length, before);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('mid-turn busy pending text retries Enter without another paste', async () => {
  const e = await setup(); e.pane(working); let enters = 0;
  const busyPending = working.replace('>                                                                                                   ', '> steering                                                                                          ');
  e.handler(a => { if (a[0] === 'send-keys') e.pane(++enters === 1 ? busyPending : working); return { ok: true }; });
  assert.deepEqual(await e.service.submit('wc-test', 'steering', { midTurn: true }), { ok: true, turn_end_seq: 0 });
  assert.equal(count(e, 'paste-buffer'), 1); assert.equal(enters, 2);
});
for (const bound of [true, false]) test(`mid-turn Stop with pending composer retries Enter (${bound ? 'bound' : 'unbound'})`, async () => {
  const e = await setup(); const transcript = path.join(e.root, 'transcript');
  fs.writeFileSync(transcript, JSON.stringify({ type: 'USER_INPUT', content: '[wc:role] first' }) + '\n');
  if (bound) Object.assign(e.session, { source_transcript: transcript, agy_conversation_id: 'c' });
  e.pane(working); let enters = 0, hook;
  e.handler(a => { if (a[0] === 'send-keys' && ++enters === 1) { e.pane(pending); hook = e.service.hook('wc-test', { type: 'turn-ended', conversation_id: 'c', agy_transcript: transcript, last_user_input: 'steering' }); } else if (a[0] === 'send-keys') e.pane(working); return { ok: true }; });
  assert.deepEqual(await e.service.submit('wc-test', 'steering', { midTurn: true }), { ok: true, turn_end_seq: 1 });
  await hook; assert.equal(enters, 2); assert.equal(count(e, 'paste-buffer'), 1); assert.equal(e.session.turn_active, true);
  assert.equal(e.session.agy_conversation_id, 'c'); assert.equal(e.session.source_transcript, transcript);
});
test('mid-turn Stop with dropped composer re-pastes', async () => {
  const e = await setup(); e.pane(working); Object.assign(e.session, { agy_conversation_id: 'c' }); let hook, enters = 0;
  e.handler(a => { if (a[0] === 'send-keys' && ++enters === 1) { e.pane(idle); hook = e.service.hook('wc-test', { type: 'turn-ended', conversation_id: 'c' }); } else if (a[0] === 'send-keys') e.pane(working); return { ok: true }; });
  assert.deepEqual(await e.service.submit('wc-test', 'x', { midTurn: true }), { ok: true, turn_end_seq: 1 }); await hook;
  assert.equal(count(e, 'paste-buffer'), 2); assert.equal(enters, 2);
});
test('failed retry Enter retains ownership for the next mid-turn submit', async () => {
  const e = await setup(); e.pane(working); let enters = 0;
  e.handler(a => { if (a[0] === 'send-keys') { if (++enters === 1) e.pane(pending); else return { ok: false }; } return { ok: true }; });
  await assert.rejects(e.service.submit('wc-test', 'x', { midTurn: true }), { status: 409 }); assert.equal(e.service.pendingPastes.get('wc-test'), 'x');
  e.calls.length = 0; e.handler(a => { if (a[0] === 'send-keys') e.pane(working); return { ok: true }; });
  assert.deepEqual(await e.service.submit('wc-test', 'x', { midTurn: true }), { ok: true, turn_end_seq: 0 }); assert.equal(count(e, 'paste-buffer'), 0);
});
test('busy normal submit and raw Enter preserve existing behavior', async () => {
  const e = await setup(); const busyPending = working.replace('>                                                                                                   ', '> draft                                                                                             ');
  e.pane(busyPending); e.session.turn_transcript_offset = 42; e.service.raw('wc-test', 'Enter'); assert.equal(e.session.turn_transcript_offset, 42);
  e.calls.length = 0;
  await assert.rejects(e.service.submit('wc-test', 'x', { midTurn: false }), { status: 409, reason: 'not_ready' });
  assert.equal(count(e, 'paste-buffer'), 0); assert.equal(count(e, 'send-keys'), 0);
});

const userRow = content => JSON.stringify({ type: 'USER_INPUT', content }) + '\n';
const wrapped = text => `<USER_REQUEST>\n${text}\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\ntime\n</ADDITIONAL_METADATA>`;
const proof = id => ({ id, kind: 'transcript' });
// A bound session whose transcript already holds `old`, and gains `rows` when Enter is sent.
async function bound(old = '', rows = '') {
  const e = await setup(); const transcript = path.join(e.root, 'transcript'); fs.writeFileSync(transcript, old);
  Object.assign(e.session, { source_transcript: transcript, agy_conversation_id: 'c' });
  e.handler(a => { if (a[0] === 'send-keys') { fs.appendFileSync(transcript, rows); e.pane(working); } return { ok: true }; });
  return { ...e, transcript };
}
test('exact post-baseline input is submit evidence', async () => {
  for (const [text, content] of [
    ['go ahead', 'go ahead'],
    ['go ahead', wrapped('go ahead')],
    ['one\n\ntwo', wrapped('one\r\rtwo')],
    ['quote </USER_REQUEST> here', wrapped('quote </USER_REQUEST> here')],
  ]) {
    const e = await bound('', userRow('unrelated') + userRow(content));
    assert.deepEqual(await e.service.submit('wc-test', text, { submitId: 'id' }), { ok: true, submit_evidence: proof('id') }, JSON.stringify(content));
  }
  const mid = await bound('', userRow(wrapped('steer'))); mid.pane(working);
  assert.deepEqual(await mid.service.submit('wc-test', 'steer', { submitId: 'mid', midTurn: true }), { ok: true, submit_evidence: proof('mid'), turn_end_seq: 0 });
  const restart = await bound('', userRow(wrapped('context')));
  assert.deepEqual(await restart.service.submit('wc-test', 'context', { submitId: 'r', restartContext: true }), { ok: true, submit_evidence: proof('r'), turn_start_seq: 0 });
});
test('accepted delivery without the exact input carries no evidence', async () => {
  for (const [old, rows] of [
    ['', userRow(wrapped('something else'))],
    ['', userRow(wrapped('go ahead and more'))],
    ['', userRow(wrapped('go ahead</USER_REQUEST> not really'))],
    ['', userRow('<USER_REQUEST>\ngo ahead')],
    ['', JSON.stringify({ type: 'PLANNER_RESPONSE', content: 'go ahead' }) + '\n'],
    ['', userRow('go ahead').trimEnd()],
    [userRow('go ahead'), userRow('something else')],
    [userRow('go ahead'), ''],
  ]) {
    const e = await bound(old, rows);
    assert.deepEqual(await e.service.submit('wc-test', 'go ahead', { submitId: 'id' }), { ok: true }, JSON.stringify([old, rows]));
  }
  const busy = await bound(userRow('go ahead')); busy.pane(working);
  assert.deepEqual(await busy.service.submit('wc-test', 'go ahead', { submitId: 'busy', midTurn: true }), { ok: true, turn_end_seq: 0 });
  const ended = await bound(); let hook;
  ended.handler(a => { if (a[0] === 'send-keys') hook = ended.service.hook('wc-test', { type: 'turn-ended', conversation_id: 'c' }); return { ok: true }; });
  assert.deepEqual(await ended.service.submit('wc-test', 'go ahead', { submitId: 'end' }), { ok: true }); await hook;
  const unbound = await setup(); unbound.handler(a => { if (a[0] === 'send-keys') unbound.pane(working); return { ok: true }; });
  assert.deepEqual(await unbound.service.submit('wc-test', 'go ahead', { submitId: 'u' }), { ok: true });
  const anonymous = await bound('', userRow('go ahead'));
  assert.deepEqual(await anonymous.service.submit('wc-test', 'go ahead'), { ok: true });
});
test('duplicate replays evidence only for the same id and text', async () => {
  const e = await bound('', userRow(wrapped('go ahead')));
  await e.service.submit('wc-test', 'go ahead', { submitId: 'id' });
  const before = e.calls.length;
  assert.deepEqual(await e.service.submit('wc-test', 'go ahead', { submitId: 'id' }), { ok: true, duplicate: true, submit_evidence: proof('id') });
  assert.deepEqual(await e.service.submit('wc-test', 'drop it', { submitId: 'id' }), { ok: true, duplicate: true });
  assert.equal(e.calls.length, before);
  // A row that shows up after an unproven receipt does not upgrade its replay.
  const late = await bound(); await late.service.submit('wc-test', 'go ahead', { submitId: 'late' });
  fs.appendFileSync(late.transcript, userRow('go ahead'));
  assert.deepEqual(await late.service.submit('wc-test', 'go ahead', { submitId: 'late' }), { ok: true, duplicate: true });
});

test('legacy proof remains separate from enrolled lead input', async () => {
  const e = await bound('', userRow(wrapped('go ahead')));
  assert.deepEqual(await e.service.submit('wc-test', 'go ahead', { submitId: 'legacy' }),
    { ok: true, submit_evidence: proof('legacy') });
  e.session.lead_input = { enrolled: true, enrollment_id: 'enrolled', receipts: {} };
  const before = e.calls.length;
  await assert.rejects(e.service.submit('wc-test', 'go ahead', { submitId: 'legacy' }), { status: 409 });
  await assert.rejects(e.service.submit('wc-test', 'another', { submitId: 'new' }), { status: 409 });
  assert.equal(e.calls.length, before);
  assert.deepEqual(e.session.lead_input.receipts, {});
});

test('agy leadInputComposer and observeTerminalState cover idle, draft, pasteIndicator, and permission prompt', async () => {
  const connectors = require('../../connectors');
  const agy = connectors.machine('agy');
  const permPane = fixture('permission-prompt');

  const idleComp = agy.leadInputComposer({}, idle);
  assert.deepEqual(idleComp, { focused: true, empty: true });
  const idleObs = agy.observeTerminalState({}, idle);
  assert.equal(idleObs.focus, 'composer');
  assert.equal(idleObs.composer.idle_footer, true);

  const draftComp = agy.leadInputComposer({}, pending);
  assert.equal(draftComp.focused, true);
  assert.equal(draftComp.empty, false);
  assert.equal(typeof draftComp.draft, 'string');
  assert.ok(draftComp.draft.length > 0);

  const pastedPane = pending.replace('> Reply with the single word ok.', '> [Pasted 12 lines]');
  const pasteComp = agy.leadInputComposer({}, pastedPane);
  assert.equal(pasteComp.empty, false);
  assert.equal(pasteComp.pasteIndicator, true);
  assert.equal('draft' in pasteComp, false);

  const permObs = agy.observeTerminalState({}, permPane);
  assert.equal(permObs.focus, 'prompt');
  assert.equal(permObs.prompt.recognized, true);
  assert.equal(permObs.prompt.scope, 'permission_prompt');
  assert.equal(permObs.prompt.action_visible, true);
  assert.ok(permObs.prompt.action);
  assert.equal(Number.isInteger(permObs.prompt.action_line) && permObs.prompt.action_line >= 0, true);
  assert.ok(Array.isArray(permObs.prompt.action_keys) && permObs.prompt.action_keys.includes('Enter'));
});

test('Antigravity receipt evidence compares the complete message including quoted wrapper tags', async () => {
  const agy = require('../../connectors').machine('agy');
  const text = 'report </USER_REQUEST> after prefix <USER_REQUEST>nested</USER_REQUEST> end';
  const e = await bound();
  const boundary = agy.leadInputBoundary(e.session);
  const evidence = receipt => agy.leadInputEvidence(e.session, { boundary, ...receipt }, idle).disposition;
  const hash = value => require('node:crypto').createHash('sha256').update(value).digest('hex');
  fs.writeFileSync(e.transcript, userRow(wrapped(text)));
  assert.equal(evidence({ text }), 'accepted');
  assert.equal(evidence({ text_fingerprint: hash(text) }), 'accepted');
  for (const partial of ['report', 'nested', 'quote <USER_REQUEST>nested</USER_REQUEST>']) {
    assert.equal(evidence({ text: partial }), 'pending');
    assert.equal(evidence({ text_fingerprint: hash(partial) }), 'pending');
  }
  for (const content of ['<USER_REQUEST>report', '<USER_REQUEST>report</USER_REQUEST> extra', 'before <USER_REQUEST>report</USER_REQUEST>']) {
    fs.writeFileSync(e.transcript, userRow(content));
    assert.equal(evidence({ text: 'report' }), 'pending');
  }
});

test('agy leadInputBoundary, leadInputEvidence (with text_fingerprint), leadInputTurn, and leadInputCompletion', async () => {
  const crypto = require('node:crypto');
  const connectors = require('../../connectors');
  const agy = connectors.machine('agy');
  const root = await makeTemp('agy-contract-');
  const transcript = path.join(root, 'agy.jsonl');
  const promptText = 'implement step 1';
  const wrapped = `<USER_REQUEST>\n${promptText}\n</USER_REQUEST>`;
  fs.writeFileSync(transcript, [
    JSON.stringify({ type: 'USER_INPUT', content: wrapped, step_index: 1, created_at: '2026-12-06T00:00:00Z' }),
    JSON.stringify({ type: 'PLANNER_RESPONSE', status: 'DONE', tool_calls: [{ name: 'read_file' }] }),
  ].join('\n') + '\n');

  const session = { name: 'wc-agy', cli: 'agy', source_transcript: transcript, agy_conversation_id: 'conv-1', account: 'acct-a' };
  assert.equal(agy.leadInputBoundary({ name: 'wc-agy' }), null);
  const boundary = agy.leadInputBoundary(session);
  assert.equal(boundary.cli, 'agy');
  assert.equal(boundary.conversation_id, 'conv-1');

  const fp = crypto.createHash('sha256').update(promptText).digest('hex');
  const boundary0 = { ...boundary, offset: 0 };
  const evActive = agy.leadInputEvidence(session, { text_fingerprint: fp, boundary: boundary0 }, working);
  assert.equal(evActive.disposition, 'accepted');
  assert.equal(evActive.turn_state, 'active');

  const turnActive = agy.leadInputTurn(session, working, { turn_id: evActive.turn_id, offset: 0 });
  assert.equal(turnActive.turn_state, 'active');

  fs.appendFileSync(transcript, JSON.stringify({ type: 'PLANNER_RESPONSE', status: 'DONE', input_tokens: 100, cache_read_tokens: 50 }) + '\n');
  const evEnded = agy.leadInputEvidence(session, { text: promptText, boundary: boundary0 }, idle);
  assert.equal(evEnded.disposition, 'accepted');
  assert.equal(evEnded.turn_state, 'ended');
  const turnEnded = agy.leadInputTurn(session, idle, { turn_id: evEnded.turn_id, offset: 0 });
  assert.equal(turnEnded.turn_state, 'ended');

  const stat = fs.statSync(transcript);
  const srcEvidence = {
    observed_at: '2026-12-06T00:00:01.000Z',
    provider: 'agy',
    session: 'wc-agy',
    account: 'acct-a',
    provider_ids: { conversation_id: 'conv-1' },
    transcript: { path: transcript, dev: stat.dev, ino: stat.ino, size: stat.size, complete_offset: stat.size, last_user_offset: 0 },
  };
  const hookCont = {
    ...agy.hookEvent({ hookEventName: 'Stop', conversationId: 'conv-1', transcriptPath: transcript, lastUserInput: promptText, continuationActive: true }),
    source_evidence: srcEvidence,
  };
  assert.equal(agy.leadInputCompletion(session, hookCont, { turn_id: evEnded.turn_id }, working).disposition, 'continued');
  assert.equal(agy.leadInputCompletion(session, agy.hookEvent({ hookEventName: 'Stop', conversationId: 'conv-1', transcriptPath: transcript }), { turn_id: evEnded.turn_id }, working).disposition, 'pending');

  const hookLimit = {
    ...agy.hookEvent({ hookEventName: 'Stop', conversationId: 'conv-2', transcriptPath: transcript, lastUserInput: '[wc:role] Role: worker\n' + promptText, terminationReason: 'error', error: 'rate limit 429' }),
    source_evidence: { ...srcEvidence, account: undefined, session: 'wc-fresh', provider_ids: { conversation_id: 'conv-2' } },
  };
  assert.equal(hookLimit.type, 'limit-hit');
  assert.equal(hookLimit.conversation_id, 'conv-2');
  assert.equal(hookLimit.agy_transcript, transcript);
  const nonRoleStop = {
    ...agy.hookEvent({ hookEventName: 'Stop', conversationId: 'conv-other', transcriptPath: transcript, lastUserInput: 'unrelated prompt', terminationReason: 'error', error: 'rate limit 429' }),
    source_evidence: { ...srcEvidence, account: undefined, session: 'wc-fresh', provider_ids: { conversation_id: 'conv-other' } },
  };
  const freshSession = { name: 'wc-fresh' };
  assert.equal(agy.leadInputCompletion(freshSession, nonRoleStop, { turn_id: 't-other' }, idle).disposition, 'pending');
  assert.equal(freshSession.agy_conversation_id, undefined);
  const compLimit = agy.leadInputCompletion(freshSession, hookLimit, { turn_id: 't-limit' }, idle);
  assert.equal(compLimit.disposition, 'terminal');
  assert.equal(freshSession.agy_conversation_id, 'conv-2');
  assert.equal(freshSession.source_transcript, transcript);
});

test('idle initialize correlates Antigravity after launch binding', async () => {
  const agy = require('../../connectors').machine('agy');
  const root = await makeTemp('agy-init-');
  const session = { name: 'wc-t-lead', idle_start: true, pane_generation: 1, account: 'default-agy' };
  assert.equal(agy.leadInputBoundary(session, '', { kind: 'ordinary' }), null);
  const boundary = agy.leadInputBoundary(session, '', { kind: 'initialize' });
  const text = agy.firstMessage({ role: 'lead', brief: '[wc:init]\ncontext' }, '/role.md');
  const receipt = { text, boundary };
  assert.deepEqual(agy.leadInputEvidence(session, receipt, idle), { disposition: 'pending' });
  const file = path.join(root, 'transcript.jsonl');
  fs.writeFileSync(file, JSON.stringify({ type: 'USER_INPUT', content: `<USER_REQUEST>\n${text}\n</USER_REQUEST>` }) + '\n');
  agy.onTurnEnded(session, { conversation_id: 'conv-1', agy_transcript: file, last_user_input: text });
  assert.equal(session.source_transcript, file);
  assert.equal(session.agy_conversation_id, 'conv-1');
  const evidence = agy.leadInputEvidence(session, receipt, working);
  assert.equal(evidence.disposition, 'accepted');
  assert.equal(boundary.offset, 0);
  assert.equal(boundary.was_unbound, true);
});

test('agy leadInputCompletion defers Stop with continuationActive false while pane is working and completes once idle footer is shown', async () => {
  const agy = require('../../connectors').machine('agy');
  const root = await makeTemp('agy-stop-idle-');
  const transcript = path.join(root, 'transcript.jsonl');
  fs.writeFileSync(transcript, [
    JSON.stringify({ type: 'USER_INPUT', content: 'run task', step_index: 1 }),
    JSON.stringify({ type: 'PLANNER_RESPONSE', status: 'DONE', step_index: 2 }),
  ].join('\n') + '\n');
  const stat = fs.statSync(transcript);
  const session = {
    name: 'wc-agy-lead',
    cli: 'agy',
    account: 'acct-a',
    pane_generation: 1,
    session_instance: 'inst-1',
    agy_conversation_id: 'conv-idle',
    source_transcript: transcript,
  };
  const stopEv = {
    ...agy.hookEvent({
      hookEventName: 'Stop',
      conversationId: 'conv-idle',
      transcriptPath: transcript,
      continuationActive: false,
    }),
    source_evidence: {
      provider: 'agy',
      session: 'wc-agy-lead',
      session_instance: 'inst-1',
      account: 'acct-a',
      pane_generation: 1,
      provider_ids: { conversation_id: 'conv-idle' },
      transcript: { path: transcript, dev: stat.dev, ino: stat.ino, size: stat.size, complete_offset: stat.size, last_user_offset: 0 },
    },
  };
  const deferred = agy.leadInputCompletion(session, stopEv, { turn_id: 'agy:conv-idle:0' }, working);
  assert.equal(deferred.disposition, 'pending');
  assert.ok(deferred.reason);
  const completed = agy.leadInputCompletion(session, stopEv, { turn_id: 'agy:conv-idle:0' }, idle);
  assert.equal(completed.disposition, 'terminal');
  assert.equal(completed.turn_id, 'agy:conv-idle:0');
  for (const unreadable of [null, '', '   \n']) {
    const fallback = agy.leadInputCompletion(session, stopEv, { turn_id: 'agy:conv-idle:0' }, unreadable);
    assert.equal(fallback.disposition, 'terminal');
    assert.equal(fallback.turn_id, 'agy:conv-idle:0');
  }
});

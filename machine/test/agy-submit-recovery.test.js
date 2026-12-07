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
  let pane = idle, handler = () => ({ ok: true }); const calls = [], events = [];
  service.pane = () => pane;
  service.tmux = args => { calls.push(args); return handler(args); };
  return { root, service, session, calls, events, pane: value => { pane = value; }, handler: value => { handler = value; } };
}
const count = (e, cmd) => e.calls.filter(c => c[0] === cmd).length;
test('paste cleanup and failed Enter preserve ownership', async () => {
  const e = await setup(); e.pane(working); await e.service.submit('wc-test', 'x');
  assert.deepEqual(e.calls.find(c => c[0] === 'paste-buffer').slice(0, 4), ['paste-buffer', '-p', '-d', '-b']);
  e.calls.length = 0; e.handler(a => ({ ok: a[0] !== 'paste-buffer' }));
  await assert.rejects(e.service.submit('wc-test', 'x'), { status: 409 });
  assert.equal(count(e, 'delete-buffer'), 1); assert.equal(count(e, 'send-keys'), 0);
  e.handler(a => ({ ok: a[0] !== 'send-keys' }));
  await assert.rejects(e.service.submit('wc-test', 'x'), { status: 409 }); assert.equal(e.service.pendingPastes.get('wc-test'), 'x');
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
  e.pane(pending); e.calls.length = 0; await e.service.submit('wc-test', 'different'); assert.equal(count(e, 'paste-buffer'), 1);
});
test('dropped retry, exhaustion, inconclusive and idempotency', async () => {
  const e = await setup(); let pastes = 0; e.handler(a => { if (a[0] === 'paste-buffer' && ++pastes === 2) e.pane(working); return { ok: true }; });
  await e.service.submit('wc-test', 'x', { submitId: 'id' }); assert.equal(pastes, 2);
  const before = e.calls.length; assert.deepEqual(await e.service.submit('wc-test', 'x', { submitId: 'id' }), { ok: true, duplicate: true }); assert.equal(e.calls.length, before);
  e.pane(idle); e.handler(() => ({ ok: true })); await assert.rejects(e.service.submit('wc-test', 'y'), { status: 503 });
  e.pane('unreadable'); e.calls.length = 0; await e.service.submit('wc-test', 'z'); assert.equal(count(e, 'paste-buffer'), 1);
});
test('readiness serializes, retains startup prompt and recovers from stuck', async () => {
  const e = await setup(); e.session.status = 'starting'; e.session.pending_initial = 'initial'; e.session.created_at = new Date(Date.now() - 31_000).toISOString();
  await e.service.checkReady(e.session); assert.equal(e.session.status, 'stuck'); assert.equal(e.session.pending_initial, 'initial');
  e.service.pendingPastes.set('wc-test', 'initial'); e.pane(pending);
  e.handler(a => { if (a[0] === 'send-keys') e.pane(working); return { ok: true }; });
  const [one, two] = await Promise.all([e.service.checkReady(e.session), e.service.checkReady(e.session)]);
  assert.equal(one, true); assert.equal(two, false); assert.equal(e.session.status, 'ready'); assert.equal(e.session.pending_initial, '');
});
test('busy shortcut and serialized queue survive failures', async () => {
  const e = await setup(); e.pane(working); await e.service.submit('wc-test', 'x'); assert.equal(count(e, 'paste-buffer'), 1);
  let first = true; e.handler(a => { if (a[0] === 'load-buffer' && first) { first = false; return { ok: false }; } return { ok: true }; });
  const [a, b] = await Promise.allSettled([e.service.submit('wc-test', 'a'), e.service.submit('wc-test', 'b')]); assert.equal(a.status, 'rejected'); assert.equal(b.status, 'fulfilled');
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
  await assert.rejects(e.service.submit('wc-test', 'x'), { status: 503 }); assert.equal(count(e, 'paste-buffer'), 2);
  const unrecognized = await setup(); unrecognized.pane('unrecognized screen');
  unrecognized.handler(a => { if (a[0] === 'send-keys') unrecognized.pane(idle); return { ok: true }; });
  await assert.rejects(unrecognized.service.submit('wc-test', 'x'), { status: 503 }); assert.equal(count(unrecognized, 'paste-buffer'), 2);
});
test('unreadable and shrinking bound transcripts return inconclusive', async () => {
  const e = await setup(); const transcript = path.join(e.root, 'transcript'); e.session.source_transcript = transcript;
  await e.service.submit('wc-test', 'missing'); assert.equal(count(e, 'paste-buffer'), 1);
  fs.writeFileSync(transcript, 'old contents'); e.calls.length = 0;
  e.handler(a => { if (a[0] === 'send-keys') fs.truncateSync(transcript, 0); return { ok: true }; });
  await e.service.submit('wc-test', 'shrunk'); assert.equal(count(e, 'paste-buffer'), 1);
  fs.writeFileSync(transcript, 'baseline'); e.calls.length = 0;
  e.handler(a => { if (a[0] === 'send-keys') fs.appendFileSync(transcript, 'new bytes'); return { ok: true }; });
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
  assert.deepEqual(await e.service.submit('wc-test', 'x', { midTurn: false }), { ok: true });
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
  const busy = await bound(userRow('go ahead')); busy.pane(working); busy.handler(() => ({ ok: true }));
  assert.deepEqual(await busy.service.submit('wc-test', 'go ahead', { submitId: 'busy' }), { ok: true });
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

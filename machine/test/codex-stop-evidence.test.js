'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { makeTempSync } = require('../../test-support/run-dir');
const path = require('node:path');
const codex = require('../../connectors/codex/machine');
const observed_at = '2026-01-01T00:00:00.000Z';
const after = 1767229200, later = 1767232800;
const ev = (type, more = {}) => ({ type: 'event_msg', payload: { type, ...more } });
const token = (id, reached, primary, secondary, name = null) => ev('token_count', { rate_limits: { limit_id: id, limit_name: name, rate_limit_reached_type: reached, primary, secondary } });
const win = (minutes, used, reset) => ({ window_minutes: minutes, used_percent: used, resets_at: reset });
function fixture(t, opts = {}) {
  const dir = makeTempSync('codex-stop-');
  const root = path.join(dir, 'sessions', '2026', '01', '01'); fs.mkdirSync(root, { recursive: true });
  const file = path.join(root, 'rollout-2026-01-01T00-00-00-session.jsonl');
  const write = rows => fs.appendFileSync(file, rows.map(r => JSON.stringify(r) + '\n').join(''));
  write([{ type: 'session_meta', payload: { id: 'session', cwd: '/work' } }, ev('task_started', { turn_id: 't1' }), ev('user_message', { message: '[wc:role] Role: worker\nstart' }), { type: 'turn_context', payload: { turn_id: 't1', model: 'gpt-6', effort: 'high' } }]);
  return { file, write, pane: { account_dir: dir, worktree: '/work', startup_role_marker: '[wc:role] Role: worker', ...opts }, obs: { session_id: 'session', turn_id: 't1', observed_at } };
}
async function verify(f, cursor) { return codex.verifyStructuredStop(f.pane, f.obs, cursor); }
test('validates IDs and first binding, claimed paths and pane identity', async t => {
  assert.deepEqual(codex.structuredStopObservation({ session_id: 42, turn_id: 'A', answer: 'forged' }), { session_id: '42', turn_id: 'A' });
  assert.equal(codex.structuredStopObservation({ session_id: Number.MAX_SAFE_INTEGER + 1, turn_id: 'x' }), null);
  assert.equal(codex.structuredStopObservation({ session_id: '../bad', turn_id: 'x' }), null);
  const f = fixture(t); f.write([ev('task_complete', { turn_id: 't1', last_agent_message: 'ok' })]);
  assert.equal((await verify(f)).answer, 'ok');
  assert.equal((await verify({ ...f, pane: { ...f.pane, startup_role_marker: 'wrong' } })).status, 'discard');
  assert.equal((await verify({ ...f, pane: { ...f.pane, worktree: '/wrong' } })).status, 'discard');
  assert.equal((await verify({ ...f, obs: { ...f.obs, transcript_path: '/etc/passwd' } })).status, 'discard');
  assert.equal((await verify({ ...f, pane: { ...f.pane, codex_thread_id: 'other', source_transcript: f.file } })).status, 'discard');
});
test('pending continuation, partial row, terminal errors, interruption and adjacent turn', async t => {
  const f = fixture(t); f.write([{ type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'provisional' }] } }]); let r = await verify(f); assert.equal(r.status, 'pending');
  fs.appendFileSync(f.file, '{"type":"event_msg"'); r = await verify(f, r.cursor); assert.equal(r.status, 'pending');
  fs.appendFileSync(f.file, ',"payload":{"type":"task_complete","turn_id":"t1","last_agent_message":"final"}}\n');
  f.write([ev('task_started', { turn_id: 't2' }), ev('task_complete', { turn_id: 't2', last_agent_message: 'adjacent' })]);
  r = await verify(f, r.cursor); assert.equal(r.answer, 'final'); assert.equal(r.latest_turn_id, 't2'); assert.equal(r.model_evidence.model, 'gpt-6');
  const g = fixture(t); g.write([ev('task_complete', { turn_id: 't1', last_agent_message: 'old text', error: { message: 'failed' } })]);
  r = await verify(g); assert.equal(r.outcome, 'failure'); assert.equal(r.answer, null);
  const h = fixture(t); h.write([ev('turn_aborted', { turn_id: 't1' })]); assert.equal((await verify(h)).outcome, 'interrupted');
});
test('ordinary exhaustion selects correct reset and ignores other turns and buckets', async t => {
  const cases = [
    { rows: [token('codex', null, win(300, 100, after), win(10080, 100, later)), token('gpt-reserve', null, win(300, 0, after))], until: '2026-01-01T02:00:00.000Z' },
    { rows: [token('codex', null, win(300, 97, after), win(10080, 100, later))], until: '2026-01-01T02:00:00.000Z' },
    { rows: [token('codex', 'rate_limit_reached', null, null)], until: '2026-01-01T01:00:00.000Z' },
    { rows: [token(null, 'rate_limit_reached', null, null)], until: '2026-01-01T01:00:00.000Z' },
  ];
  for (const c of cases) {
    const f = fixture(t); f.write([...c.rows, ev('task_complete', { turn_id: 't1', last_agent_message: 'report' }), ev('task_started', { turn_id: 't2' }), token('codex', null, win(300, 0, after))]);
    const r = await verify(f); assert.equal(r.outcome, 'success'); assert.equal(r.reading.limited_until, c.until); assert.equal(r.reading.at, observed_at);
  }
});
test('only exact ordinary or truly bucketless quota evidence reaches placement', async t => {
  const cases = [
    [token('codex', 'workspace_owner_credits_depleted', win(300, 20, after))],
    [token('gpt-reserve', 'rate_limit_reached', win(300, 100, after))],
    [token(null, null, win(300, 100, after))],
    [token('mystery', 'rate_limit_reached', win(300, 100, after))],
    [token(null, 'rate_limit_reached', null, null), token('gpt-reserve', null, null, null)],
    [token(null, 'rate_limit_reached', null, null), token('mystery', null, null, null)],
    [],
  ];
  for (const rows of cases) {
    const f = fixture(t); f.write([...rows, ev('task_complete', { turn_id: 't1', error: { message: 'quota error' } })]);
    const r = await verify(f); assert.equal(r.outcome, 'failure'); assert.ok(!r.reading?.reached); assert.ok(!r.reading?.limited_until);
  }
});

test('empty reached answer and interrupted limit resume; cursor cannot change turns', async t => {
  const f = fixture(t); const first = await verify(f);
  assert.equal((await codex.verifyStructuredStop(f.pane, { ...f.obs, turn_id: 't2' }, first.cursor)).status, 'discard');
  f.write([token('codex', 'rate_limit_reached', null, null), ev('task_complete', { turn_id: 't1', last_agent_message: null })]);
  const r = await verify(f, first.cursor); assert.equal(r.outcome, 'limited'); assert.equal(r.quota_interrupted, true);
  const g = fixture(t); g.write([token('codex', null, win(300, 100, after)), ev('turn_aborted', { turn_id: 't1' })]);
  assert.equal((await verify(g)).outcome, 'limited');
  const h = fixture(t); h.write([token('codex', null, win(300, 100, after)), ev('task_complete', { turn_id: 't1', last_agent_message: null })]);
  const completed = await verify(h);
  assert.equal(completed.outcome, 'success');
  assert.equal(completed.quota_interrupted, undefined);
  assert.equal(completed.reading.limited_until, '2026-01-01T01:00:00.000Z');
});

test('continued turn uses the rollout reading time after the first Stop', async t => {
  const f = fixture(t);
  const row = token('codex', 'rate_limit_reached', null, null);
  row.timestamp = '2026-01-01T00:17:00.000Z';
  const first = await verify(f);
  f.write([row, ev('task_complete', { turn_id: 't1', last_agent_message: 'final' })]);
  const completed = await verify(f, first.cursor);
  assert.equal(completed.reading.at, row.timestamp);
  assert.equal(completed.reading.limited_until, '2026-01-01T01:17:00.000Z');
});

test('large complete rows advance in bounded passes and escaped paths are rejected', async t => {
  const f = fixture(t); f.write([{ type: 'response_item', payload: { type: 'message', role: 'assistant', content: 'x'.repeat(300000) } }, ev('task_complete', { turn_id: 't1', last_agent_message: 'complete' })]);
  let r = await verify(f); assert.equal(r.status, 'pending'); r = await verify(f, r.cursor); assert.equal(r.answer, 'complete');
  const outside = path.join(f.pane.account_dir, 'rollout-2026-01-01T00-00-00-session.jsonl'); fs.copyFileSync(f.file, outside);
  const link = path.join(path.dirname(f.file), 'rollout-link-session.jsonl'); fs.symlinkSync(outside, link);
  assert.equal((await verify({ ...f, obs: { ...f.obs, transcript_path: link } })).status, 'discard');
});

test('successive Stops reuse the verified log boundary and still read the latest turn', async t => {
  const f = fixture(t, { codex_thread_id: 'session', model: 'gpt-6', pane_generation: 1 });
  const verifyStop = (turn_id, cursor) => codex.verifyStructuredStop(f.pane, { ...f.obs, turn_id }, cursor, f.pane);
  f.write([{ type: 'response_item', payload: { content: 'x'.repeat(300000) } }, ev('task_complete', { turn_id: 't1', last_agent_message: 'first' })]);
  const first = await verifyStop('t1');
  assert.equal(first.status, 'pending');
  assert.equal((await verifyStop('t1', first.cursor)).answer, 'first');

  f.write([
    ev('task_started', { turn_id: 't2' }),
    { type: 'turn_context', payload: { turn_id: 't2', model: 'gpt-6-luna', effort: 'medium' } },
    token('codex', null, win(300, 25, after)),
    ev('task_complete', { turn_id: 't2', last_agent_message: 'second' }),
    ev('task_started', { turn_id: 't3' }),
  ]);
  const second = await verifyStop('t2');
  assert.equal(second.answer, 'second');
  assert.equal(second.latest_turn_id, 't3');
  assert.equal(second.model_evidence.source_effort, 'high');
  assert.equal(second.reading.five_hour.used, 25);

  f.write([ev('task_complete', { turn_id: 't3', last_agent_message: 'third' })]);
  assert.equal((await verifyStop('t3')).answer, 'third');
  const old = await verifyStop('t1');
  assert.equal(old.status, 'pending');
  const replay = await verifyStop('t1', old.cursor);
  assert.equal(replay.answer, 'first');
  assert.equal(replay.latest_turn_id, 't3');
});

test('a rewritten log with the same inode does not reuse its old Stop boundary', async t => {
  const f = fixture(t, { codex_thread_id: 'session', pane_generation: 1 });
  const verifyStop = (turn_id, cursor) => codex.verifyStructuredStop(f.pane, { ...f.obs, turn_id }, cursor, f.pane);
  const filler = { type: 'response_item', payload: { content: 'x'.repeat(300000) } };
  f.write([filler, ev('task_complete', { turn_id: 't1', last_agent_message: 'first' })]);
  const first = await verifyStop('t1');
  assert.equal((await verifyStop('t1', first.cursor)).answer, 'first');

  const ino = fs.statSync(f.file).ino;
  fs.truncateSync(f.file, 0);
  f.write([
    { type: 'session_meta', payload: { id: 'session', cwd: '/work' } },
    ev('task_started', { turn_id: 't2' }),
    filler,
    ev('task_complete', { turn_id: 't2', last_agent_message: 'replacement' }),
  ]);
  assert.equal(fs.statSync(f.file).ino, ino);
  const replacement = await verifyStop('t2');
  assert.equal(replacement.status, 'pending');
  assert.equal((await verifyStop('t2', replacement.cursor)).answer, 'replacement');

  f.write([ev('task_started', { turn_id: 't3' }), ev('task_complete', { turn_id: 't3', last_agent_message: 'next' })]);
  assert.equal((await verifyStop('t3')).answer, 'next');
});

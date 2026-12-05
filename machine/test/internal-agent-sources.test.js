'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const codex = require('../../connectors/codex/machine');
const kimi = require('../../connectors/kimi/machine');
const fixture = name => fs.readFileSync(path.join(__dirname, 'fixtures/internal-agents', name + '.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);

test('Codex source binds direct spawned children and replays their runs', () => {
  assert.equal(codex.internalAgentSource({}), null);
  const source = codex.internalAgentSource({ account_dir: '/account', codex_thread_id: 'parent-1' });
  assert.equal(source.root, '/account/sessions'); assert.equal(source.scope, '/account'); assert.equal(source.key, 'parent-1'); assert.notEqual(source.key, codex.internalAgentSource({ codex_thread_id: 'other' }).key); assert.equal(source.depth, 4);
  const parts = ['2026', '01', '01', 'rollout-2026-01-01T00-00-00-child-123.jsonl'];
  const rows = fixture('codex');
  assert.equal(source.candidate(parts), true);
  for (const bad of [['..', '01', '01', parts[3]], ['2026', '01', parts[3]], [...parts, 'x']]) assert.equal(source.candidate(bad), false);
  const child = source.identify(rows[0], parts);
  assert.deepEqual(child, { child_id: 'child-123', label: 'Scout', at: '2026-01-01T00:00:00.000Z' });
  assert.equal(source.identify(rows[0], ['2026', '01', '01', 'rollout-other.jsonl']), null);
  assert.equal(source.identify(rows[0], ['2026', '01', '01', 'rollout-2026-01-01T00-00-00-other-child-123.jsonl']), null);
  assert.equal(source.identify({ ...rows[0], payload: { ...rows[0].payload, source: 'cli' } }, parts), null);
  assert.equal(codex.internalAgentSource({ codex_thread_id: 'other' }).identify(rows[0], parts), null);
  assert.deepEqual(rows.slice(1).map(row => source.evidence(row, child)), [
    { state: 'working', at: '2026-01-01T00:00:01.000Z', run_id: 'turn-1' },
    { state: 'finished', at: '2026-01-01T00:00:02.000Z', run_id: 'turn-1' },
    { state: 'working', at: '2026-01-01T00:00:03.000Z', run_id: 'turn-2' },
    { state: 'finished', at: '2026-01-01T00:00:04.000Z', run_id: 'turn-2' }
  ]);
  assert.equal(source.evidence({ type: 'event_msg', timestamp: 'bad', payload: { type: 'task_started', turn_id: 'x' } }, child), null);
});

test('Codex prunes invalid and old date directories with a one-day allowance', () => {
  const source = codex.internalAgentSource({ codex_thread_id: 'parent', created_at: '2026-03-01T12:00:00Z' });
  for (const parts of [['2026'], ['2026', '02'], ['2026', '02', '28'], ['2026', '03', '01'], ['2027']]) assert.equal(source.descend(parts), true, JSON.stringify(parts));
  for (const parts of [[], ['2025'], ['2026', '01'], ['2026', '02', '27'], ['2026', '02', '30'], ['2026', '13'], ['abc'], ['2026', '03', '01', 'x']]) assert.equal(source.descend(parts), false, JSON.stringify(parts));
  for (const created_at of [undefined, 'invalid']) {
    const unbounded = codex.internalAgentSource({ codex_thread_id: 'parent', created_at });
    assert.equal(unbounded.descend(['2020', '02', '29']), true);
    assert.equal(unbounded.descend(['2021', '02', '29']), false);
  }
});

test('Kimi source anchors its bound main wire and accepts compatible child lifecycle', () => {
  const session = { account_dir: '/account', source_transcript: '/account/sessions/work/session/agents/main/wire.jsonl', kimi_session_id: 'session', kimi_log_id: { dev: 1, ino: 2 } };
  assert.equal(kimi.internalAgentSource({ ...session, source_transcript: '/elsewhere/wire.jsonl' }), null);
  const source = kimi.internalAgentSource(session), parts = ['child-1', 'wire.jsonl'], rows = fixture('kimi');
  assert.equal(source.root, '/account/sessions/work/session/agents'); assert.equal(source.scope, '/account'); assert.equal(source.depth, 2);
  assert.notEqual(source.key, kimi.internalAgentSource({ ...session, kimi_log_id: { dev: 1, ino: 3 } }).key);
  assert.deepEqual(source.anchor, { file: session.source_transcript, dev: 1, ino: 2 });
  for (const bad of [['main', 'wire.jsonl'], ['..', 'wire.jsonl'], ['child-1', 'nested', 'wire.jsonl']]) assert.equal(source.candidate(bad), false);
  const child = source.identify(rows[0], parts); assert.deepEqual(child, { child_id: 'child-1' });
  for (const header of [{ type:'metadata', protocol_version:'2.0' }, { type:'metadata', protocol_version:'1.5', min_protocol_version:'1.5.1' }, { type:'other', protocol_version:'1.5' }]) assert.equal(source.identify(header, parts), null);
  assert.deepEqual(rows.slice(1).map(row => source.evidence(row, child)), [
    { state:'working', at:'2026-01-01T00:00:01.000Z', run_id:'0' },
    { state:'finished', at:'2026-01-01T00:00:02.000Z', run_id:'0' },
    { state:'working', at:'2026-01-01T00:00:03.000Z', run_id:'1' },
    { state:'finished', at:'2026-01-01T00:00:04.000Z', run_id:'1' }
  ]);
  assert.equal(source.evidence({ ...rows[1], agentId:'main' }, child), null);
  assert.equal(source.evidence({ ...rows[1], agentId:'other' }, child), null);
  assert.equal(source.evidence({ ...rows[1], origin:{ kind:'agent', name:'other' } }, child).state, 'working');
  assert.equal(source.evidence({ ...rows[1], origin: undefined }, child).state, 'working');
  assert.deepEqual(source.evidence({ ...rows[2], reason:'unknown' }, child),
    { state:'unknown', at:'2026-01-01T00:00:02.000Z', run_id:'0' });
  assert.equal(source.evidence({ ...rows[2], reason:'failed' }, child).state, 'finished');
});

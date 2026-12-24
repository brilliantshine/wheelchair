'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { threadDetails } = require('../app/problem-report.js');

test('1: thread details allowlist excludes private fields', () => {
  const privateValue = 'privatefixturevalue';
  const thread = { id: 'abc123abc123', stub: false, archived: true, verification: 'quick', created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-02T00:00:00.000Z', project: privateValue, title: privateValue, context: privateValue, branch: privateValue, cards: [{ kind: 'question', created_at: '2026-01-01T00:00:00.000Z', answered: true, title: privateValue, text: privateValue }], sessions: [{ name: 'wc-abc123abc123-lead', role: 'lead', provider: 'gpt', model: 'gpt-6', effort: 'high', transport: 'native', status: 'stopped', live: false, ready: false, turn_ended: true, created_at: '2026-01-01T00:00:00.000Z', ended_at: '2026-01-02T00:00:00.000Z', queue: [{ text: privateValue }], account: privateValue, brief: privateValue, error: privateValue }] };
  const result = threadDetails(thread);
  assert.doesNotMatch(result, new RegExp(privateValue));
  for (const label of ['id:', 'stub:', 'archived:', 'repository:', 'created:', 'updated:', 'verification:', 'status:', 'name:', 'role:', 'provider:', 'model:', 'effort:', 'transport:', 'live:', 'ready:', 'turn_ended:', 'ended:', 'queue length:', 'delivery state:', 'kind:', 'answered:']) assert.ok(result.includes(label), label);
});

test('2: app details count shown statuses and compare machine versions', () => {
  const { appDetails } = require('../app/problem-report.js');
  const result = appDetails([{ status: { key: 'building' } }, { status: { key: 'building' } }, { status: { key: 'done' } }], [{ number: 1, status: { version: 'abcdef1', codex: { version: '1.2.3' } } }, { number: 2, status: { version: 'abcdef2', claude: { version: '2.3.4' } } }], 'abcdef1');
  for (const expected of ['building: 2', 'done: 1', 'machine 1 (hub)', 'machine 2', 'abcdef1', 'abcdef2', 'matches app: true', 'matches app: false', '1.2.3', '2.3.4']) assert.ok(result.includes(expected), expected);
});

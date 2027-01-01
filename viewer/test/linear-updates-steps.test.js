'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { stepOf, packageStep, statusBody, readyBody, blockedBody, mergedBody, describe, followsSuffix, partOfSuffix } = require('../app/linear-updates/steps');

test('thread steps cover the table and first match wins', () => {
  for (const [stage, expected] of Object.entries({ merged: 'Merged', done: 'Pull request ready', verifying: 'Checking', verified: 'Checking', building: 'Building', awaiting_done: 'Building', ready: 'Approved', planning: 'Planning', idea: 'Planning', review: 'Planning' })) assert.equal(stepOf({ stage }), expected);
  assert.equal(stepOf({ stage: null }), null);
  assert.equal(stepOf({ stage: 'unknown' }), null);
  assert.equal(stepOf({ stage: 'toString' }), null);
  assert.equal(stepOf({ stage: 'merged', archived: true, blocked: 'reason' }), 'Merged');
  assert.equal(stepOf({ stage: 'building', archived: true, blocked: 'reason' }), 'Stopped');
  assert.equal(stepOf({ stage: 'done', blocked: 'reason' }), 'Blocked');
});

test('package steps follow precedence including finished then archived and abandoned', () => {
  assert.equal(packageStep({ finished: true, archived: true, blocked: true }), 'Finished');
  assert.equal(packageStep({ finished: true, abandoned: true }), 'Stopped');
  assert.equal(packageStep({ stopped: true, blocked: true }), 'Stopped');
  assert.equal(packageStep({ archived: true }), 'Stopped');
  assert.equal(packageStep({ blocked: true, confirmed: false }), 'Blocked');
  assert.equal(packageStep({ confirmed: false }), 'Planning');
  assert.equal(packageStep({ confirmed: true }), 'Building');
});

test('status and moment comments omit absent data and use the blocked reason', () => {
  assert.equal(statusBody({ step: 'Building', summary: 'Summary', prs: ['a', 'b'], parts: { merged: 3, total: 8 } }), '**Building**\n\nSummary\n\na\nb\n3 of 8 parts merged');
  assert.equal(statusBody({ step: 'Building' }), '**Building**');
  assert.equal(statusBody({ step: 'Blocked', blocked: 'Reason', summary: 'Secret summary' }), '**Blocked**\n\nReason');
  assert.equal(statusBody({ step: 'Blocked', parts: { merged: 0, total: 2 } }), '**Blocked**\n\n0 of 2 parts merged');
  assert.equal(readyBody({ prs: ['a'], summary: 'Summary' }), 'The pull request is ready for review.\n\na\n\nSummary');
  assert.equal(readyBody({ prs: ['a', 'b'] }), 'The pull requests are ready for review.\n\na\nb');
  assert.equal(readyBody({}), 'The pull requests are ready for review.');
  assert.equal(blockedBody({ reason: 'Reason' }), 'The work is blocked.\n\nReason');
  assert.equal(blockedBody({}), 'The work is blocked.');
  assert.equal(mergedBody({ prs: ['a'] }), 'The pull request was merged.\n\na');
  assert.equal(mergedBody({ prs: ['a', 'b'] }), 'The pull requests were merged.\n\na\nb');
  assert.equal(mergedBody({}), 'The pull requests were merged.');
});

test('descriptions and suffixes use only available fields', () => {
  assert.equal(describe({ description: 'Description', summary: 'Summary', suffix: 'Suffix' }), 'Description\n\nSuffix');
  assert.equal(describe({ description: 'Description' }), 'Description');
  assert.equal(describe({ summary: 'Summary', suffix: 'Suffix' }), 'Summary\n\nSuffix');
  assert.equal(describe({ summary: 'Summary' }), 'Summary');
  assert.equal(describe({}), '');
  assert.equal(followsSuffix('url'), 'Follows url');
  assert.equal(partOfSuffix('url'), 'Part of url');
  assert.equal(followsSuffix(null), null);
  assert.equal(partOfSuffix(), null);
});

test('run step uses the current stage and the frozen earlier round', () => {
  const { runStep } = require('../app/linear-updates/steps');
  const thread = { id: 't', sessions: [], cards: [], round: { n: 2, work: 'fix' },
    rounds: [{ n: 1, prs: [{ pr_url: 'https://example.invalid/pr/1' }] }] };
  assert.deepEqual(runStep(thread, 1, null, {}), { step: 'Merged', prs: ['https://example.invalid/pr/1'] });
  assert.deepEqual(runStep(thread, 2, null, {}), { step: 'Building', prs: [] });
  assert.equal(runStep(thread, 2, null, { blocked: 'Waiting' }).step, 'Blocked');
  assert.equal(runStep(thread, 0, null, {}), null);
});


test('run step resolves current pull requests and package state from its inputs', () => {
  const { runStep } = require('../app/linear-updates/steps');
  const pr = 'https://github.com/o/r/pull/1';
  const thread = { id: 't', sessions: [], cards: [{ id: 'done', kind: 'done', pr_url: pr, at: '2026-01-01T00:00:01Z' }] };
  assert.deepEqual(runStep(thread, 1, null, {}), { step: 'Pull request ready', prs: [pr] });
  const pkg = { id: 'p', sessions: [], cards: [], package: { rev: 1, confirmed_rev: 1, items: [{ id: 'a', needs: [] }] } };
  assert.deepEqual(runStep(pkg, 1, null, {}), { step: 'Building', prs: [], parts: { merged: 0, total: 1 } });
});

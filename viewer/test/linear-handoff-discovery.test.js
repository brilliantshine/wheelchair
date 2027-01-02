'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Recipients } = require('../app/linear-handoff-recipient');
const { LinearError } = require('../app/linear/client');

const BOARD_POLL = 5_000;
const HUB_TICK = 10_000;
const START = Date.parse('2027-01-01');
const item = { key: 'board', machine: 'hub', path: '/synthetic' };

function scheduler(count) {
  const identity = { workspace: { id: 'workspace' }, person: { id: 'recipient' } };
  const entry = {
    rev: 1, follow: { kind: 'team', id: 'team' }, read_workspace: 'workspace', read_person: 'recipient',
    states: [], issues: {}
  };
  const rows = Array.from({ length: count }, (_, index) => {
    const id = `issue-${index}`;
    entry.issues[id] = { record: { id, team_id: 'team', assignee_id: 'recipient', updated_at: 'initial' } };
    return { id: `linear:${id}`, is_issue: true, issue: { id, status: 'open' } };
  });
  const checks = [];
  const attachments = new Set(rows.map(row => row.issue.id));
  let readGate;
  let errorKind;
  let now = START;
  const linear = {
    identity: () => identity,
    status: () => ({ state: 'connected' }),
    issue: async id => entry.issues[id].record,
    files: { list: async ({ issueId }) => {
      checks.push(issueId);
      await readGate;
      if (errorKind) throw new LinearError(errorKind);
      return { attachments: attachments.has(issueId) ? [{
        id: `attachment-${issueId}`, issue_id: issueId, metadata: {
          wheelchair_handoff: 1, workspace_id: identity.workspace.id, issue_id: issueId,
          assignee_id: identity.person.id, sender_id: 'sender', export_id: `export-${issueId}`,
          thread_id: 'abcdef123456', repository: 'github.com/synthetic/repository',
          branch: 'wc/abcdef123456', head: 'a'.repeat(40), sha256: 'b'.repeat(64)
        }
      }] : [] };
    } }
  };
  const recipients = new Recipients({ hub: {
    now: () => now,
    linear: { projects: { current: () => identity.workspace.id }, forProject: async () => linear },
    linearBoard: { store: { get: async () => entry }, on: async () => true, sync: { fresh: new Set() } }
  } });
  // The scheduler fixture replaces byte/Git proof. The route suite exercises those live checks.
  recipients.latest = async (_item, _linear, [row]) => ({ row });
  recipients.check = async (_item, _entry, { row }) => ({ pickup_id: row.id, state: 'ready' });

  function poll() {
    const items = rows.map(row => ({
      ...row, issue: { ...row.issue, seen: { assignee_id: entry.issues[row.issue.id].record.assignee_id } }
    }));
    recipients.project(item, entry, identity, items);
    return items.map(row => row.issue.handoff?.pickup_id);
  }

  async function step(elapsed) {
    now = START + elapsed;
    const before = checks.length;
    if (elapsed % HUB_TICK === 0) recipients.kick();
    const views = poll();
    await recipients.running;
    assert.ok(checks.length - before <= 4, 'one refresh batch per cadence step');
    return views;
  }

  return {
    recipients, checks, poll, step, rows, entry, identity, attachments,
    setTime: elapsed => { now = START + elapsed; },
    failWith: kind => { errorKind = kind; },
    holdReads() {
      const { promise, resolve } = Promise.withResolvers();
      readGate = promise;
      return resolve;
    }
  };
}

test('verified pickup survives the due poll and an in-flight refresh, then clears on confirmed removal', async () => {
  const ctx = scheduler(1);
  assert.deepEqual(await ctx.step(0), [undefined]);
  assert.deepEqual(await ctx.step(BOARD_POLL), ['attachment-issue-0']);
  for (let time = 10_000; time < 30_000; time += BOARD_POLL) {
    assert.deepEqual(await ctx.step(time), ['attachment-issue-0']);
  }
  assert.equal(ctx.checks.length, 1);

  ctx.setTime(30_000);
  const release = ctx.holdReads();
  const due = ctx.recipients.kick();
  try {
    assert.deepEqual(ctx.poll(), ['attachment-issue-0']);
    ctx.setTime(35_000);
    assert.deepEqual(ctx.poll(), ['attachment-issue-0']);
    assert.equal(ctx.recipients.running, due);
  } finally {
    release();
    await due;
  }
  assert.equal(ctx.checks.length, 2);

  ctx.failWith('busy');
  await ctx.step(65_000);
  assert.deepEqual(await ctx.step(70_000), ['attachment-issue-0']);
  ctx.failWith(undefined);
  ctx.attachments.delete('issue-0');
  await ctx.step(95_000);
  assert.deepEqual(await ctx.step(100_000), [undefined]);
  assert.equal(ctx.checks.length, 4);
});

test('60 eligible issues keep their verified pickups while four at a time are refreshed', async () => {
  const ctx = scheduler(60);
  const expected = ctx.rows.map(row => `attachment-${row.issue.id}`);
  const seen = new Set();
  for (let time = 0; time <= 220_000; time += BOARD_POLL) {
    const views = await ctx.step(time);
    for (const [index, view] of views.entries()) {
      if (seen.has(index)) assert.equal(view, expected[index], `pickup ${index} at ${time} ms`);
      if (view) seen.add(index);
    }
    if (time === 75_000) assert.deepEqual(views, expected);
  }
  const attempts = new Map();
  for (const id of ctx.checks) attempts.set(id, (attempts.get(id) || 0) + 1);
  assert.equal(attempts.size, 60);
  assert.ok([...attempts.values()].every(count => count >= 2));
});

const contextFences = {
  'board scope': ({ entry }) => { entry.follow = { kind: 'project', id: 'next' }; },
  'board settings revision': ({ entry }) => { entry.rev++; },
  'account': ({ identity }) => { identity.person = { id: 'other' }; },
  'workspace': ({ identity }) => { identity.workspace = { id: 'other' }; },
  'assignment': ({ entry }) => { entry.issues['issue-0'].record.assignee_id = 'other'; },
  'issue revision': ({ entry }) => { entry.issues['issue-0'].record.updated_at = 'new'; },
  'linked row': ({ rows }) => { rows[0].id = '123456abcdef'; },
  'linked row revision': ({ rows }) => { rows[0].updated_at = 'new'; },
  'board change waiting': ({ rows }) => { rows[0].issue.waiting = true; }
};

for (const [context, change] of Object.entries(contextFences)) {
  test(`pickup is fenced immediately on a change to ${context}`, async () => {
    const ctx = scheduler(1);
    Object.assign(ctx.rows[0], { id: 'abcdef123456', is_issue: false, updated_at: 'initial' });
    await ctx.step(0);
    assert.deepEqual(ctx.poll(), ['attachment-issue-0']);
    change(ctx);
    assert.deepEqual(ctx.poll(), [undefined]);
    await ctx.recipients.running;
  });
}

test('a completed refresh cannot publish evidence under an issue revision replaced during the read', async () => {
  const ctx = scheduler(1);
  await ctx.step(0);
  ctx.setTime(30_000);
  const release = ctx.holdReads();
  const oldRead = ctx.recipients.kick();
  try {
    ctx.entry.issues['issue-0'].record.updated_at = 'new';
    assert.deepEqual(ctx.poll(), [undefined]);
  } finally {
    release();
    await oldRead;
  }
  assert.deepEqual(await ctx.step(35_000), [undefined]);
  assert.deepEqual(await ctx.step(40_000), ['attachment-issue-0']);
});

test('reopening after the board watch expires requires fresh evidence', async () => {
  const ctx = scheduler(1);
  await ctx.step(0);
  assert.deepEqual(ctx.poll(), ['attachment-issue-0']);
  // No polls or kicks while this board is closed.
  ctx.setTime(60_000);
  assert.deepEqual(ctx.poll(), [undefined]);
  await ctx.recipients.running;
  assert.deepEqual(ctx.poll(), ['attachment-issue-0']);
});

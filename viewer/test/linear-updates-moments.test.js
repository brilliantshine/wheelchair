'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { machineRoute, liveThread, postIssue, enabled } = require('./helpers/linear-updates');
const { boardRoute, project, until } = require('./helpers/linear-board');

const url = 'https://github.com/o/r/pull/1';

test('a late link does not announce a pull request when work has resumed', async t => {
  const { ctx, owner, item } = await enabled(t);
  await liveThread(ctx, 'late', { cards: [
    { id: 'done', kind: 'done', pr_url: url, at: '2026-01-01T00:00:01Z' },
    { id: 'progress', kind: 'progress', done: 0, total: 1, machines: [], choice_waiting: false, at: '2026-01-01T00:00:02Z' }
  ] });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'late', issue: 'first' });
  await postIssue(ctx, 'late', { summary: 'Summary' });
  await until(async () => { await ctx.hub.linearUpdates.tick(); const entry = await owner.store.get(item.key); return entry.updates.runs.late?.[1]?.status.body?.startsWith('**Building**') && !entry.updates.outbox.length; });
  assert.deepEqual(ctx.fake.data.comments.filter(row => /ready for review|was merged|The work is blocked/.test(row.body)).map(row => row.body), []);
});

const { signOut, signIn } = require('./helpers/linear-updates');
const two = 'https://github.com/o/r/pull/2';
const cases = [
  ['ready stays ready', ['ready1'], ['ready1'], ['ready1'], 'Pull request ready'],
  ['ready then fix', ['ready1', 'fix'], ['ready1'], [], 'Building'],
  ['ready then same PR again', ['ready1', 'fix', 'ready1'], ['ready1'], ['ready1'], 'Pull request ready'],
  ['ready then another PR', ['ready1', 'ready2'], ['ready1', 'ready2'], ['ready2'], 'Pull request ready'],
  ['ready retracted', ['ready1', 'retract'], ['ready1'], [], 'Building'],
  ['ready archived', ['ready1', 'archive'], ['ready1'], [], 'Stopped'],
  ['ready then blocked', ['ready1', 'block1'], ['ready1', 'block1'], ['block1'], 'Blocked'],
  ['ready blocked then cleared', ['ready1', 'block1', 'clear'], ['ready1', 'block1'], ['ready1'], 'Pull request ready'],
  ['ready then merged', ['ready1', 'merge1'], ['ready1', 'merged1'], ['merged1'], 'Merged'],
  ['blocked reworded', ['block1', 'block2'], ['block1'], ['block2'], 'Blocked'],
  ['blocked cleared', ['block1', 'clear'], ['block1'], [], 'Building'],
  ['blocked twice', ['block1', 'clear', 'block2'], ['block1', 'block2'], ['block2'], 'Blocked'],
  ['blocked archived', ['block1', 'archive'], ['block1'], [], 'Stopped'],
  ['blocked then ready', ['block1', 'ready1', 'clear'], ['block1', 'ready1'], ['ready1'], 'Pull request ready'],
  ['blocked then merged', ['block1', 'ready1', 'merge1'], ['block1', 'ready1', 'merged1'], ['merged1'], 'Merged'],
  ['merged then fix', ['ready1', 'merge1', 'fix'], ['ready1', 'merged1'], [], 'Building'],
  ['merged then another PR', ['ready1', 'merge1', 'fix', 'ready2'], ['ready1', 'merged1', 'ready2'], ['ready2'], 'Pull request ready'],
  ['merged twice', ['ready1', 'merge1', 'fix', 'ready2', 'merge2'], ['ready1', 'merged1', 'ready2'], ['merged2'], 'Merged'],
  ['merged archived', ['ready1', 'merge1', 'archive'], ['ready1', 'merged1'], ['merged1'], 'Merged'],
  ['package finishes', ['block1', 'clear', 'finish'], ['block1'], [], 'Finished'],
  ['merged then next round', ['ready1', 'merge1', 'round'], ['ready1', 'merged1'], ['merged1'], 'Merged']
];

function moment(body) {
  const pr = body.includes(two) ? '2' : '1';
  if (body.includes('ready for review')) return `ready${pr}`;
  if (body.includes('was merged')) return `merged${pr}`;
  if (body.includes('The work is blocked.')) return body.includes('Second reason') ? 'block2' : 'block1';
  return null;
}

async function setSwitch(ctx, value) {
  const settings = await boardRoute(ctx, 'GET', 'settings');
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: true, follow: { kind: 'team', id: 'team-a' }, new_issues: value });
}

async function action(ctx, id, name, seq) {
  if (name.startsWith('block') || name === 'clear') {
    await postIssue(ctx, id, { blocked: name === 'clear' ? null : name === 'block1' ? 'First reason' : 'Second reason' });
    return;
  }
  if (name.startsWith('ready')) await postIssue(ctx, id, { blocked: null });
  await ctx.hub.withThread(id, () => ctx.hub.updateThread(id, thread => {
    const at = new Date(Date.parse('2026-02-01T00:00:00Z') + seq * 1000).toISOString();
    if (name.startsWith('ready')) thread.cards.push({ id: `done-${seq}`, kind: 'done', pr_url: name === 'ready1' ? url : two, at });
    if (name.startsWith('merge')) thread.cards.push({ id: `merged-${seq}`, kind: 'merged', pr_url: name === 'merge1' ? url : two, at });
    if (name === 'fix') thread.cards.push({ id: `fix-${seq}`, kind: 'progress', done: 0, total: 1, machines: [], choice_waiting: false, at });
    if (name === 'retract') thread.cards.findLast(card => card.kind === 'done').retracted_at = at;
    if (name === 'archive') thread.archived = true;
    if (name === 'finish') {
      thread.package.finished_at = at;
      thread.cards.push({ id: `finished-${seq}`, kind: 'package_done', title: 'Done', shipped: ['Part'], finished_at: at, at });
    }
    if (name === 'round') {
      thread.rounds = [{ n: 1, prs: [{ pr_url: url }] }];
      thread.round = { n: 2, card: `round-${seq}`, work: 'fix', started_at: '2030-01-01T00:00:00Z' };
      thread.cards.push({ id: `round-${seq}`, kind: 'round', at });
    }
  }));
}

async function acceptDone(ctx, id) {
  const gate = require('../app/pr-gate'), check = gate.checkPr;
  gate.checkPr = async () => ({ ok: true });
  try {
    const result = await machineRoute(ctx, 'cards', { thread_id: id, session: `${id}-lead`, kind: 'done', title: 'Done',
      can_do: ['Use it'], left_as_is: [], pr_url: url, head: 'a'.repeat(40), verified: true });
    assert.equal(result.status, 202);
  } finally { gate.checkPr = check; }
}

async function flush(ctx, owner, item, id, step, round = 1) {
  await until(async () => {
    await ctx.hub.linear.tick();
    await ctx.hub.linearUpdates.tick();
    const entry = await owner.store.get(item.key);
    return entry.updates.runs[id]?.[round]?.status.body?.startsWith(`**${step}**`) && !entry.updates.outbox.length;
  });
}

test('key moments follow the current step through reachable lifecycle changes', async t => {
  for (const condition of ['seen', 'linked late', 'signed out', 'switch off']) await t.test(condition, async t => {
    const { ctx, owner, item } = await enabled(t);
    ctx.hub.linearUpdates.soon = () => {};
    let previous = null;
    for (const [index, [label, actions, seen, delayed, final]] of cases.entries()) {
      // An archived thread cannot be linked on the board.
      if (condition === 'linked late' && actions.includes('archive')) continue;
      // Cards cannot raise, reword, or clear a blocker while the switch is off; three transitions below start blocked before switch-off.
      const offBlocked = {
        'ready blocked then cleared': { before: ['ready1', 'block1'], after: ['accepted-done'] },
        'blocked archived': { before: ['block1'], after: ['archive'] },
        'blocked then ready': { before: ['block1'], after: ['accepted-done'] },
        'blocked then merged': { before: ['ready1', 'block1'], after: ['merge1'] }
      }[label];
      if (condition === 'switch off' && !offBlocked && actions.some(value => value.startsWith('block') || value === 'clear')) continue;
      if (previous && !previous.archived) await boardRoute(ctx, 'POST', 'unlink', { ...project, thread: previous.id });
      const id = `${condition.replaceAll(' ', '-')}-${index}`;
      await liveThread(ctx, id, { sessions: [{ name: `${id}-lead`, role: 'lead', created_at: '2030-01-01T00:00:00Z', live: true }],
        ...(label === 'package finishes' ? { package: { rev: 1, confirmed_rev: 1, items: [] } } : {}),
        cards: [{ id: 'initial', kind: 'progress', done: 0, total: 1, machines: [], choice_waiting: false, at: '2026-01-01T00:00:00Z' }] });
      if (condition !== 'linked late') await boardRoute(ctx, 'POST', 'link', { ...project, thread: id, issue: 'first' });
      await postIssue(ctx, id, { summary: 'Summary' });
      if (condition !== 'linked late') await flush(ctx, owner, item, id, 'Building');
      const before = ctx.fake.data.comments.length;
      if (condition === 'signed out') await signOut(ctx, item);
      if (condition === 'switch off' && offBlocked) {
        for (const [seq, name] of offBlocked.before.entries()) await action(ctx, id, name, seq + 1);
      }
      if (condition === 'switch off') await setSwitch(ctx, false);
      const steps = condition === 'switch off' && offBlocked ? offBlocked.after : actions;
      for (const [seq, name] of steps.entries()) {
        if (name === 'accepted-done') await acceptDone(ctx, id);
        else await action(ctx, id, name, seq + (condition === 'switch off' ? offBlocked?.before.length || 0 : 0) + 1);
        if (condition === 'seen') {
          if (name === 'round') { await flush(ctx, owner, item, id, 'Merged'); continue; }
          const step = name.startsWith('ready') ? 'Pull request ready'
            : name.startsWith('merge') ? 'Merged' : name === 'finish' ? 'Finished' : name.startsWith('block') ? 'Blocked'
              : name === 'archive' ? (actions.includes('merge1') ? 'Merged' : 'Stopped')
                : name === 'clear' && actions.includes('ready1') ? 'Pull request ready' : 'Building';
          await flush(ctx, owner, item, id, step);
        } else if (condition === 'signed out') await ctx.hub.linearUpdates.tick();
      }
      if (condition === 'linked late') await boardRoute(ctx, 'POST', 'link', { ...project, thread: id, issue: 'first' });
      if (condition === 'signed out') await signIn(ctx);
      if (condition === 'switch off') await setSwitch(ctx, true);
      const lateRound = condition === 'linked late' && actions.includes('round');
      await flush(ctx, owner, item, id, lateRound ? 'Building' : final, lateRound ? 2 : 1);
      assert.deepEqual(ctx.fake.data.comments.slice(before).map(row => moment(row.body)).filter(Boolean), lateRound ? [] : condition === 'seen' ? seen : delayed, label);
      previous = { id, archived: actions.includes('archive') };
    }
  });
});

async function linked(t, id) {
  const value = await enabled(t), { ctx, owner, item } = value;
  ctx.hub.linearUpdates.soon = () => {};
  await liveThread(ctx, id, { cards: [{ id: 'initial', kind: 'progress', done: 0, total: 1, machines: [], choice_waiting: false, at: '2026-01-01T00:00:00Z' }] });
  await boardRoute(ctx, 'POST', 'link', { ...project, thread: id, issue: 'first' });
  await postIssue(ctx, id, { summary: 'Summary' });
  await flush(ctx, owner, item, id, 'Building');
  return value;
}

test('a handed moment goes out once after its step changes', async t => {
  const { deadline } = require('./helpers/linear-board');
  for (const kind of ['ready', 'blocked', 'merged']) await t.test(kind, async t => {
    const id = `held-${kind}`, { ctx, owner, item } = await linked(t, id);
    if (kind === 'merged') {
      await action(ctx, id, 'ready1', 1);
      await flush(ctx, owner, item, id, 'Pull request ready');
    }
    const before = ctx.fake.data.comments.length;
    const hold = ctx.fake.hold('CreateComment');
    await action(ctx, id, kind === 'ready' ? 'ready1' : kind === 'blocked' ? 'block1' : 'merge1', 2);
    await ctx.hub.linearUpdates.tick();
    await deadline(hold.waitUntilHeld);
    const state = (await owner.store.get(item.key)).updates.runs[id][1];
    assert.equal(kind === 'ready' ? state.told.ready.includes(url) : state.told[kind], true);
    await action(ctx, id, kind === 'blocked' ? 'clear' : 'fix', 3);
    await ctx.hub.linearUpdates.tick();
    hold.release();
    await flush(ctx, owner, item, id, 'Building');
    await ctx.hub.linearUpdates.tick();
    assert.deepEqual(ctx.fake.data.comments.slice(before).map(row => moment(row.body)).filter(Boolean), [kind === 'ready' ? 'ready1' : kind === 'blocked' ? 'block1' : 'merged1']);
  });
});

test('a refused handover undoes told and rechecks whether the moment remains true', async t => {
  for (const failure of ['ended', 'signed-out']) for (const stillTrue of [true, false]) await t.test(`${failure}, ${stillTrue ? 'still blocked' : 'cleared'}`, async t => {
    const id = `refusal-${failure}-${stillTrue}`, { ctx, owner, item } = await linked(t, id);
    const handle = owner.handle;
    owner.handle = async (...args) => {
      const current = await handle.apply(owner, args);
      current.writes.add = async () => { throw Object.assign(new Error('ended'), { kind: failure }); };
      return current;
    };
    try {
      await action(ctx, id, 'block1', 1);
      await ctx.hub.linearUpdates.tick();
      const entry = await owner.store.get(item.key), row = entry.updates.outbox.find(value => value.slot === 'moment');
      assert.equal(row.handed, false);
      assert.equal(entry.updates.runs[id][1].told.blocked, false);
    } finally { owner.handle = handle; }
    if (!stillTrue) await action(ctx, id, 'clear', 2);
    await flush(ctx, owner, item, id, stillTrue ? 'Blocked' : 'Building');
    assert.deepEqual(ctx.fake.data.comments.map(row => moment(row.body)).filter(Boolean), stillTrue ? ['block1'] : []);
  });
});

test('a saved moment is rechecked after the switch was off', async t => {
  const id = 'switch-pending', { ctx, owner, item } = await linked(t, id), handle = owner.handle;
  owner.handle = async () => null;
  try {
    await action(ctx, id, 'ready1', 1);
    await ctx.hub.linearUpdates.tick();
    assert.equal((await owner.store.get(item.key)).updates.outbox.find(row => row.slot === 'moment').handed, false);
  } finally { owner.handle = handle; }
  await setSwitch(ctx, false);
  await action(ctx, id, 'fix', 2);
  await setSwitch(ctx, true);
  await flush(ctx, owner, item, id, 'Building');
  assert.deepEqual(ctx.fake.data.comments.map(row => moment(row.body)).filter(Boolean), []);
});

test('another thread cannot send a moment that has not been revisited', async t => {
  const id = 'other-pending', { ctx, owner, item } = await linked(t, id), handle = owner.handle;
  await liveThread(ctx, 'other-thread');
  owner.handle = async () => null;
  try {
    await action(ctx, id, 'ready1', 1);
    await ctx.hub.linearUpdates.tick();
    assert.equal((await owner.store.get(item.key)).updates.outbox.find(row => row.slot === 'moment').handed, false);
  } finally { owner.handle = handle; }
  await action(ctx, id, 'fix', 2);
  await ctx.hub.linearUpdates.pass(['other-thread'], new Set(['other-thread']));
  assert.deepEqual(ctx.fake.data.comments.map(row => moment(row.body)).filter(Boolean), []);
  await flush(ctx, owner, item, id, 'Building');
  assert.deepEqual(ctx.fake.data.comments.map(row => moment(row.body)).filter(Boolean), []);
});

test('another thread cannot send an obsolete unsent status first', async t => {
  const id = 'status-pending', { ctx, owner, item } = await linked(t, id), handle = owner.handle;
  await liveThread(ctx, 'status-other');
  const before = ctx.fake.requests('UpdateComment').length;
  owner.handle = async () => null;
  try {
    await action(ctx, id, 'block1', 1);
    await ctx.hub.linearUpdates.tick();
    assert.equal((await owner.store.get(item.key)).updates.outbox.find(row => row.slot === 'status').handed, false);
  } finally { owner.handle = handle; }
  await action(ctx, id, 'clear', 2);
  await ctx.hub.linearUpdates.pass(['status-other'], new Set(['status-other']));
  await flush(ctx, owner, item, id, 'Building');
  assert.equal(ctx.fake.requests('UpdateComment').length, before);
  assert.deepEqual(ctx.fake.data.comments.map(row => moment(row.body)).filter(Boolean), []);
});

test('restart recovers a moment saved before and after marking it handed', async t => {
  for (const boundary of ['saved', 'handed']) await t.test(boundary, async t => {
    const id = `restart-${boundary}`, { ctx, owner, item } = await linked(t, id), handle = owner.handle;
    owner.handle = async (...args) => {
      if (boundary === 'saved') return null;
      const current = await handle.apply(owner, args);
      current.writes.add = async () => { throw new Error('simulated stop before queue'); };
      return current;
    };
    try {
      await action(ctx, id, 'block1', 1);
      await ctx.hub.linearUpdates.tick();
    } finally { owner.handle = handle; }
    const entry = await owner.store.get(item.key), row = entry.updates.outbox.find(value => value.slot === 'moment');
    assert.equal(row.handed, boundary === 'handed');
    assert.equal(entry.updates.runs[id][1].told.blocked, boundary === 'handed');
    const dir = ctx.hub.stateDir;
    await ctx.hub.close();
    const { Hub } = require('../app/hub');
    const hub = new Hub({ stateDir: dir, origins: { loopback: 'http://127.0.0.1:4567' }, codeVersion: 'test', linearTickInterval: 10 });
    hub.linear.baseUrl = ctx.fake.url;
    hub.linear.attempts.client.baseUrl = ctx.fake.url;
    ctx.hub = hub;
    t.after(() => hub.close());
    await hub.init();
    await flush(ctx, hub.linearBoard, item, id, 'Blocked');
    assert.deepEqual(ctx.fake.data.comments.map(value => moment(value.body)).filter(Boolean), ['block1']);
  });
});

test('an issue card sent with the switch off leaves an existing run unchanged', async t => {
  const id = 'off-card', { ctx, owner, item } = await linked(t, id);
  await postIssue(ctx, id, { blocked: 'Waiting' });
  await setSwitch(ctx, false);
  const before = (await owner.store.get(item.key)).updates.runs[id][1];
  const receipt = await postIssue(ctx, id, { summary: 'Changed', blocked: null });
  assert.equal(receipt.body.linear, 'off');
  assert.deepEqual((await owner.store.get(item.key)).updates.runs[id][1], before);
});

test('a blocker followed by a merge and next round while off is reconciled on the earlier issue', async t => {
  const id = 'off-blocked-round', { ctx, owner, item } = await linked(t, id);
  await action(ctx, id, 'ready1', 1);
  await action(ctx, id, 'block1', 2);
  await setSwitch(ctx, false);
  await action(ctx, id, 'merge1', 3);
  await action(ctx, id, 'round', 4);
  await setSwitch(ctx, true);
  await flush(ctx, owner, item, id, 'Merged');
  const entry = await owner.store.get(item.key);
  assert.equal(entry.updates.runs[id][1].issue_id, 'first');
  assert.deepEqual(ctx.fake.data.comments.map(row => moment(row.body)).filter(Boolean), ['merged1']);
  assert.equal(ctx.fake.data.comments.find(row => moment(row.body) === 'merged1').issueId, 'first');
});

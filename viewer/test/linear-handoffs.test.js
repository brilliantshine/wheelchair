'use strict';

process.env.WHEELCHAIR_LINEAR_TEST_URL = 'http://127.0.0.1:9';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const { makeTemp } = require('../../test-support/run-dir');
const { State, appError } = require('../app/state');
const { LinearHandoffs } = require('../app/linear-handoffs');
const board = require('./helpers/linear-board');

const threadId = 'abcdef123456';
const issueId = 'first';
const assetUrl = 'https://uploads.linear.app/synthetic.json';
const binding = { workspace_id: 'workspace', issue_id: issueId, assignee_id: 'other' };
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function nativeDouble(hub) {
  let preview = null;
  return {
    ready: { ready: true },
    previews: 0,
    publications: [],
    discards: [],
    async linearReadiness() { return this.ready; },
    async previewLinearExport(_, id, linear) {
      this.previews++;
      const export_id = randomUUID();
      const history = [{ text: 'Synthetic history' }];
      const bytes = Buffer.from(JSON.stringify({
        format: 'wheelchair-handoff', version: 7, thread: { id }, linear: { ...linear, export_id },
        history, repository: 'test/synthetic', branch: 'synthetic', head: 'a'.repeat(40)
      }));
      preview = { export_id, sha256: sha(bytes), bytes, history, filename: 'synthetic.json' };
      return preview;
    },
    async readLinearPreview(_, id, binding, identity) {
      if (preview?.export_id !== identity.export_id || preview.sha256 !== identity.sha256) throw appError(409, 'Review a new preview');
      return preview;
    },
    async discardLinearPreview(_, id, exportId) {
      this.discards.push(exportId);
      if (preview?.export_id === exportId) preview = null;
    },
    async publishLinearExport(_, id, binding, identity, { recheck }) {
      const result = await this.readLinearPreview(hub, id, binding, identity);
      const thread = await hub.thread(id);
      if (!thread._handoff_exports?.[identity.export_id]?.pushed) {
        if (await recheck() === false) throw appError(409, 'Stale assignment');
        this.publications.push(identity.export_id);
        if (this.stale) throw appError(409, 'The approved content changed');
        if (this.interruptPush) {
          thread._handoff_exports = { [identity.export_id]: { sha256: identity.sha256 } };
          throw appError(503, 'Uncertain push');
        }
      }
      delete thread._handoff_exports;
      thread.handed_off = { head: 'a'.repeat(40) };
      thread._handed_off_export = { id: identity.export_id, sha256: identity.sha256 };
      return result;
    }
  };
}

async function isolated() {
  const stateDir = await makeTemp('linear-handoff-');
  const thread = { id: threadId, ...board.project };
  const issue = { id: issueId, assignee_id: 'other', state_id: 'open', label_ids: [], identifier: 'TEST-1', title: 'Synthetic', url: 'https://example.invalid/TEST-1' };
  const observation = { thread_id: threadId, workspace_id: 'workspace', sender_id: 'me', assignee_id: 'other', observed_at: 'first-transition' };
  const entry = { read_workspace: 'workspace', read_person: 'me', links: { [threadId]: { issue_id: issueId } },
    issues: { [issueId]: { record: { ...issue } } }, handoff_assignments: { [issueId]: observation },
    people: [{ id: 'other', name: 'Other' }], states: [{ id: 'open', type: 'started' }] };
  const identity = { workspace: { id: 'workspace', name: 'Workspace' }, person: { id: 'me', name: 'Me' } };
  const trace = { upload: [], publish: [], remove: [], assign: [], receipts: new Map() };
  const files = {
    async upload(input) {
      trace.upload.push(input);
      if (!input.assetUrl) await input.onAsset(assetUrl);
      if (files.interruptedUpload) throw appError(503, 'Uncertain upload');
      files.bytes = input.bytes;
      return { assetUrl };
    },
    async download() { return files.bytes; },
    async publish(input) {
      trace.publish.push(input);
      const record = { id: 'real-attachment', issue_id: issueId, asset_url: input.assetUrl, metadata: input.metadata };
      const receipt = files.pendingPublish ? { status: 'uncertain' } : { status: 'settled', ok: true, record };
      trace.receipts.set(input.key, receipt);
      files.landed = record;
      return { key: input.key, id: 'provisional' };
    },
    async find() { return files.landed || null; },
    async remove(input) {
      trace.remove.push(input);
      assert.equal(input.assigneeId, issue.assignee_id);
      trace.receipts.set(input.key, { status: 'settled', ok: true, record: { id: input.attachmentId, removed: true } });
      return { key: input.key, id: input.attachmentId };
    },
    receipt(key) { return trace.receipts.get(key); }
  };
  const hub = {
    stateDir, now: () => Date.parse('2027-01-01'), thread: async () => thread,
    linearBoard: {
      project: async () => ({ key: 'test' }), store: { get: async () => entry }, sync: { fresh: new Set() },
      async assign(input) { trace.assign.push(input); return { ok: true }; }
    },
    linear: { forProject: async () => ({ identity: () => identity, status: () => ({ state: 'connected' }), issue: async () => ({ ...issue }), files }) },
    async undoHandoff(id) {
      await hub.linearHandoffs.nativeUndone(id, thread._handed_off_export.id);
      delete thread.handed_off;
      delete thread._handed_off_export;
      return { outcome: 'undone' };
    }
  };
  const native = nativeDouble(hub);
  function restart() {
    hub.state = new State(stateDir, hub.now);
    hub.linearHandoffs = new LinearHandoffs(hub, native);
  }
  restart();
  function assign(assignee_id, observed_at = 'another-transition') {
    issue.assignee_id = assignee_id;
    entry.issues[issueId].record.assignee_id = assignee_id;
    entry.handoff_assignments[issueId] = { ...observation, assignee_id, observed_at };
  }
  return { hub, native, trace, thread, issue, entry, files, identity, restart, assign };
}

function read(ctx) { return board.appRoute(ctx, 'GET', `linear-board/handoff?thread=${threadId}`); }
function post(ctx, action, extra) { return board.appRoute(ctx, 'POST', 'linear-board/handoff', { thread: threadId, action, ...extra }); }
async function action(ctx, name, extra) {
  const response = await post(ctx, name, extra);
  assert.equal(response.status, 200, JSON.stringify(response.body));
  return response.body;
}
async function approve(ctx) {
  const { preview_id } = await action(ctx, 'preview');
  return action(ctx, 'approve', { preview_id });
}
async function readState(ctx) {
  const response = await read(ctx);
  assert.equal(response.status, 200, JSON.stringify(response.body));
  return response.body.state;
}

test('baseline is silent, busy or closed comes from native gates, and replay keeps dismissal', async () => {
  const ctx = await isolated();
  const { entry, native } = ctx;
  entry.handoff_assignments.first.observed_at = null;
  assert.equal(await readState(ctx), 'none');
  ctx.assign('other');
  native.ready = { ready: false, reason: 'A lead turn is still running.' };
  assert.equal((await read(ctx)).body.reason, 'A lead turn is still running.');
  assert.equal(await readState(ctx), 'busy');
  assert.equal((await action(ctx, 'dismiss')).state, 'dismissed');
  ctx.restart();
  ctx.assign('other');
  assert.equal(await readState(ctx), 'dismissed');
  assert.equal((await action(ctx, 'reopen')).state, 'busy');
  native.ready = { ready: false, closed: true };
  assert.equal(await readState(ctx), 'none');
  native.ready = { ready: true };
  ctx.assign(null, null);
  assert.equal(await readState(ctx), 'none');
});

test('the exact preview survives observation replay and stale approval sends nothing', async () => {
  const ctx = await isolated();
  const previous = await action(ctx, 'preview');
  assert.equal(previous.export.linear.assignee_id, binding.assignee_id);
  assert.deepEqual(previous.history, [{ text: 'Synthetic history' }]);
  assert.equal(previous.bytes, Buffer.byteLength(JSON.stringify(previous.export)));
  assert.deepEqual(previous.assignee, { name: 'Other' });
  ctx.entry.issues[issueId].record.assignee_id = 'display-only';
  assert.equal(await readState(ctx), 'ready');
  assert.deepEqual(await action(ctx, 'preview'), previous);
  ctx.assign('third');
  await assert.rejects(post(ctx, 'approve', { preview_id: previous.preview_id }), { status: 409 });
  assert.deepEqual(ctx.trace.upload, []);
  assert.deepEqual(ctx.native.publications, []);
  assert.equal(ctx.native.discards.length, 1);
  const current = await action(ctx, 'preview');
  ctx.native.stale = true;
  await assert.rejects(post(ctx, 'approve', { preview_id: current.preview_id }), { status: 409 });
  assert.deepEqual(ctx.trace.publish, []);
  assert.notEqual((await action(ctx, 'preview')).preview_id, current.preview_id);
  await assert.rejects(post(ctx, 'approve', { preview_id: 'fake', assetUrl }), { status: 400 });
});

test('take back sends the existing board assignment with a live fence', async () => {
  const ctx = await isolated();
  await action(ctx, 'take_back');
  assert.deepEqual(ctx.trace.assign, [{ ...board.project, issue: issueId, assignee_id: 'me',
    seen: { assignee_id: 'other', state_id: 'open', label_ids: [] } }]);
  ctx.issue.assignee_id = 'third';
  await assert.rejects(post(ctx, 'take_back'), { status: 409 });
  assert.equal(ctx.trace.assign.length, 1);
});

test('restart retries uncertain push and upload with one export and one asset, then uses only settled attachment identity', async () => {
  const ctx = await isolated();
  ctx.native.interruptPush = true;
  assert.equal((await approve(ctx)).state, 'publishing');
  ctx.restart();
  ctx.native.interruptPush = false;
  ctx.files.interruptedUpload = true;
  assert.equal((await action(ctx, 'retry')).can_undo, true);
  ctx.restart();
  ctx.files.interruptedUpload = false;
  ctx.files.pendingPublish = true;
  assert.equal((await action(ctx, 'retry')).state, 'publishing');
  assert.equal(new Set(ctx.native.publications).size, 1);
  assert.equal(ctx.trace.upload.length, 2);
  assert.equal(ctx.trace.upload[1].assetUrl, assetUrl);
  assert.deepEqual(ctx.trace.upload[0].bytes, ctx.trace.upload[1].bytes);
  assert.equal(ctx.trace.publish[0].metadata.sha256, sha(ctx.trace.upload[0].bytes));
  const key = ctx.trace.publish[0].key;
  ctx.trace.receipts.set(key, { status: 'settled', ok: true, record: ctx.files.landed });
  await ctx.hub.linearHandoffs.tick();
  const response = (await read(ctx)).body;
  assert.equal(response.state, 'shared');
  assert.equal(ctx.trace.publish.length, 1);
  assert.equal(JSON.stringify(response).includes('real-attachment'), false);
  assert.equal(JSON.stringify(response).includes(assetUrl), false);
});

test('stale assignment holds an uncertain push and only settles a proven native freeze', async () => {
  const ctx = await isolated();
  ctx.native.interruptPush = true;
  assert.equal((await approve(ctx)).state, 'publishing');
  const [marker] = Object.values(ctx.thread._handoff_exports);
  ctx.assign('third');
  await ctx.hub.linearHandoffs.tick();
  assert.equal((await ctx.hub.linearHandoffs.view(threadId)).can_undo, false);
  assert.equal(ctx.native.publications.length, 1);
  assert.equal(ctx.trace.upload.length, 0);
  marker.pushed = { drained: true };
  ctx.restart();
  await ctx.hub.linearHandoffs.tick();
  assert.equal((await ctx.hub.linearHandoffs.view(threadId)).can_undo, true);
  assert.equal(ctx.native.publications.length, 1);
  assert.equal(ctx.trace.publish.length, 0);
});

test('cancellation waits for an uncertain publish and removes by actual ID under a fresh unassigned fence', async () => {
  const ctx = await isolated();
  ctx.files.pendingPublish = true;
  assert.equal((await approve(ctx)).state, 'publishing');
  ctx.assign(null, null);
  assert.equal(await readState(ctx), 'cancelled');
  await ctx.hub.linearHandoffs.tick();
  assert.equal(ctx.trace.remove.length, 0);
  ctx.restart();
  const key = ctx.trace.publish[0].key;
  ctx.trace.receipts.set(key, { status: 'settled', ok: true, record: ctx.files.landed });
  await ctx.hub.linearHandoffs.tick();
  assert.equal(ctx.trace.remove[0].assigneeId, null);
  assert.equal(ctx.trace.remove[0].attachmentId, 'real-attachment');
  assert.equal(ctx.trace.remove[0].metadata.assignee_id, 'other');
  assert.equal((await read(ctx)).body.can_undo, true);
});

test('an assignment change after saving a removal guard prevents the stale send', async () => {
  const ctx = await isolated();
  assert.equal((await approve(ctx)).state, 'shared');
  ctx.assign('third');
  const owner = ctx.hub.linearHandoffs;
  const patch = owner.patch.bind(owner);
  owner.patch = async (attempt, fields) => {
    const result = await patch(attempt, fields);
    if (fields.removal?.assignee_id === 'third') ctx.assign(null, null);
    return result;
  };
  await owner.tick();
  assert.equal(ctx.trace.remove.length, 0);
  await owner.tick();
  assert.equal(ctx.trace.remove[0].assigneeId, null);
  assert.equal(ctx.trace.remove[0].attachmentId, 'real-attachment');
});

test('native Undo invalidates a same-assignee export and lets a new review be opened after restart', async () => {
  const ctx = await isolated();
  assert.equal((await approve(ctx)).state, 'shared');
  const exportId = ctx.thread._handed_off_export.id;
  await ctx.hub.undoHandoff(threadId);
  ctx.restart();
  assert.equal(await readState(ctx), 'ready');
  const newReview = await action(ctx, 'preview');
  assert.notEqual(newReview.export.linear.export_id, exportId);
  await ctx.hub.linearHandoffs.tick();
  assert.equal(ctx.trace.remove[0].attachmentId, 'real-attachment');
  assert.equal(ctx.trace.remove[0].assigneeId, 'other');
});

test('another signed-in account cannot see the previous offer or publish its review', async () => {
  const ctx = await isolated();
  const { preview_id } = await action(ctx, 'preview');
  ctx.identity.person.id = 'different';
  assert.equal(await readState(ctx), 'none');
  await assert.rejects(post(ctx, 'approve', { preview_id }), { status: 409 });
  assert.equal(ctx.trace.publish.length, 0);
});

test('real board assign and feed deliver a single stable review before acknowledgement', {
  skip: typeof require('../app/handoff').previewLinearExport !== 'function' && 'Requires the T1, T2 and T9 integration'
}, async t => {
  const ctx = await board.linkedSetup(t, { outageWorkspace: true });
  const head = 'a'.repeat(40);
  const repository = 'github.com/synthetic/repository';
  const ownerWork = [];
  const branch = `wc/${threadId}`;
  ctx.hub.client.handoff = async (_machine, input) => {
    assert.equal(input.action, 'status');
    return { head, branch, repository, plan_status: 'approved', idea_status: 'confirmed', map_committed: true, remote_tip: head, pr_state: 'OPEN' };
  };
  ctx.hub.client.prepareHandoff = async (_machine, input) => async () => {
    ownerWork.push(input);
    return { export_id: input.export_id, result: 'pushed', drained: true, head, repository };
  };
  const owner = ctx.hub.linearBoard;
  const { key } = await owner.project(board.project);
  const workspace = ctx.hub.linear.items.get('workspace-outage');
  await board.thread(ctx, threadId, { slug: 'synthetic', title: 'Synthetic handoff', branch, worktree: '/synthetic',
    sent: [{ at: new Date(ctx.hub.now()).toISOString(), source: 'user', text: 'Visible history' },
      { at: new Date(ctx.hub.now()).toISOString(), source: 'user', text: 'Private receipt', private_secret_notice: true }] });
  assert.deepEqual(await board.boardRoute(ctx, 'POST', 'link', { ...board.project, thread: threadId, issue: issueId }), { ok: true });
  await board.until(() => workspace.changes.data.positions !== null && !owner.sync.running.size);
  assert.equal(await readState(ctx), 'none');
  const saved = () => owner.store.get(key);
  const held = ctx.fake.holdAfterApplying('UpdateIssue');
  let beforeAck;
  try {
    assert.deepEqual(await board.boardRoute(ctx, 'POST', 'assign', { ...board.project, issue: issueId, assignee_id: 'other' }), { ok: true });
    await board.deadline(held.waitUntilHeld);
    assert.equal(await readState(ctx), 'none');
    const checks = ctx.fake.requests('ChangedIssues').length;
    ctx.advance(60000);
    await board.until(async () => ctx.fake.requests('ChangedIssues').length > checks && (await saved()).issues.first.record.assignee_id === 'other');
    assert.ok((await saved()).changes.first.sending);
    assert.equal(await readState(ctx), 'ready');
    beforeAck = await action(ctx, 'preview');
  } finally {
    held.release();
  }
  await board.until(async () => !(await saved()).changes.first.sending);
  assert.deepEqual(await action(ctx, 'preview'), beforeAck);
  const checks = ctx.fake.requests('ChangedIssues').length;
  ctx.advance(60000);
  await board.until(() => ctx.fake.requests('ChangedIssues').length > checks);
  assert.deepEqual(await action(ctx, 'preview'), beforeAck);
  const prepared = await action(ctx, 'approve', { preview_id: beforeAck.preview_id });
  assert.ok(['publishing', 'shared'].includes(prepared.state));
  await board.until(async () => {
    await ctx.hub.linearHandoffs.tick();
    return await readState(ctx) === 'shared';
  });
  const linear = await ctx.hub.linear.forProject(board.project);
  const { attachments } = await linear.files.list({ issueId });
  assert.equal(attachments.length, 1);
  const bytes = await linear.files.download({ assetUrl: attachments[0].asset_url });
  assert.deepEqual(JSON.parse(bytes), beforeAck.export);
  assert.equal(sha(bytes), attachments[0].metadata.sha256);
  assert.equal(attachments[0].metadata.repository, repository);
  assert.deepEqual(beforeAck.history.map(entry => entry.text), ['Visible history']);
  assert.equal(ownerWork[0].export_id, beforeAck.export.linear.export_id);
  assert.equal(ownerWork.length, 1);
  assert.equal(ctx.fake.requests('UpdateIssue').length, 1);
});

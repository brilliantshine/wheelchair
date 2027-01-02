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
        history, repository: 'github.com/synthetic/repository', branch: `wc/${id}`, head: 'a'.repeat(40)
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
    async settleLinearExport(_, id, binding, identity) {
      const thread = await hub.thread(id);
      if (!thread._handoff_exports?.[identity.export_id]?.pushed) return { state: 'pending' };
      await this.publishLinearExport(hub, id, binding, identity, { recheck: () => false });
      return { state: 'frozen' };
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
      const record = { id: 'real-attachment', issue_id: issueId, asset_url: input.assetUrl, metadata: input.metadata, updated_at: '2027-01-01T00:00:00Z' };
      const receipt = files.pendingPublish ? { status: 'uncertain' } : { status: 'settled', ok: true, record };
      trace.receipts.set(input.key, receipt);
      files.landed = record;
      return { key: input.key, id: 'provisional' };
    },
    async find() { return files.landed || null; },
    async remove(input) {
      trace.remove.push(input);
      files.landed = null;
      assert.equal(input.assigneeId, issue.assignee_id);
      trace.receipts.set(input.key, { status: 'settled', ok: true, record: { id: input.attachmentId, removed: true } });
      return { key: input.key, id: input.attachmentId };
    },
    receipt(key) { return trace.receipts.get(key); }
  };
  const hub = {
    stateDir, now: () => Date.parse('2027-01-01'), thread: async () => thread,
    client: { handoff: async (_machine, input) => {
      assert.equal(input.action, 'export-state');
      return { ...input, result: 'head-available', remote_tip: input.head, drained: true };
    } },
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
  assert.equal(previous.filename, 'synthetic.json');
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
  assert.equal(response.filename, 'synthetic.json');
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
  assert.equal(ctx.trace.publish[0].metadata.assignee_id, 'other');
  assert.equal(ctx.trace.remove[0].expectedUpdatedAt, '2027-01-01T00:00:00Z');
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

test('workspace reset and temporary issue read loss preserve a still-current attachment', async () => {
  const ctx = await isolated();
  assert.equal((await approve(ctx)).state, 'shared');
  const owner = ctx.hub.linearHandoffs;
  await owner.workspaceLost(['test']);
  delete ctx.entry.handoff_assignments[issueId];
  const connected = ctx.hub.linear.forProject;
  ctx.hub.linear.forProject = async () => ({
    ...await connected(), issue: async () => { throw Object.assign(new Error('Temporary issue read failure'), { kind: 'offline' }); }
  });
  await owner.tick();
  assert.equal(ctx.trace.remove.length, 0);
  ctx.hub.linear.forProject = connected;
  ctx.restart();
  await ctx.hub.linearHandoffs.tick();
  assert.equal((await ctx.hub.linearHandoffs.view(threadId)).state, 'shared');
  assert.equal(ctx.trace.remove.length, 0);
  ctx.assign(null, null);
  await ctx.hub.linearHandoffs.tick();
  assert.equal(ctx.trace.remove.length, 1);
  assert.equal(ctx.trace.remove[0].assigneeId, null);
});

test('cancellation settles when the published attachment has already been removed', async () => {
  const ctx = await isolated();
  assert.equal((await approve(ctx)).state, 'shared');
  ctx.files.landed = null;
  ctx.assign('third');
  await ctx.hub.linearHandoffs.tick();
  const record = await ctx.hub.linearHandoffs.record(threadId);
  assert.equal(Object.values(record.attempts)[0].removed, true);
  assert.equal(ctx.trace.remove.length, 0);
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

async function localExport(ctx, issue = issueId, overrides = {}, attachmentId = `actual-${issue}`) {
  const linear = await ctx.hub.linear.forProject(board.project);
  const binding = { workspace_id: linear.identity().workspace.id, issue_id: issue, assignee_id: 'person', export_id: randomUUID() };
  const file = {
    format: 'wheelchair-handoff', version: 7, exported_at: '2027-01-01T00:00:00Z', stage: 'package',
    thread: { id: threadId, title: 'Synthetic handoff', slug: null }, linear: binding,
    repository: 'github.com/synthetic/repository', branch: `wc/${threadId}`, head: 'a'.repeat(40), history: [],
    ...overrides
  };
  const bytes = Buffer.from(JSON.stringify(file));
  const context = { ...board.project, thread_id: threadId, repository: file.repository, branch: file.branch, head: file.head,
    linear: binding, digest: sha(bytes) };
  const { files } = linear;
  const { assetUrl } = await files.upload({ issueId: issue, assigneeId: binding.assignee_id, bytes, filename: 'synthetic-handoff.wheelchair.json' });
  ctx.fake.data.nextAttachmentId = attachmentId;
  const key = `fixture-publish:${binding.export_id}`;
  await files.publish({ key, issueId: issue, assigneeId: binding.assignee_id, assetUrl, title: 'Wheelchair handoff', metadata: {
    wheelchair_handoff: 1, ...binding, sha256: context.digest, head: file.head, branch: file.branch,
    repository: file.repository, thread_id: threadId, sender_id: 'other'
  } });
  await board.until(async () => (await files.receipt(key))?.ok === true);
  return { context, bytes, assetUrl };
}

function machineProof(hub) {
  const git = { repository: 'github.com/synthetic/repository', head: 'a'.repeat(40), claim: 'b'.repeat(40), calls: [] };
  hub.client.handoff = async (_machine, input) => {
    git.calls.push(input);
    if (input.action === 'inspect') {
      if (git.error) return { result: 'failed', error: git.error };
      return { repository: git.repository, remote_tip: git.head, remote_has_branch: true, remote_contains_head: true, relation: git.relation };
    }
    if (input.action === 'export-state') {
      if (git.legacy || input.repository !== git.repository) return { result: 'unknown' };
      return { ...input, result: git.head === input.head ? 'head-available' : 'unknown', remote_tip: git.head, drained: true };
    }
    assert.equal(input.action, 'claim-state');
    return { result: git.head === input.sha ? 'landed' : 'moved', remote_tip: git.head, drained: true,
      ...(git.marker === input.pickup_digest && git.claim === input.sha && git.parent === input.parent && { pickup_matches: true }) };
  };
  return git;
}

const readBoard = ctx => board.appRoute(ctx, 'GET', 'boards?' + new URLSearchParams(board.project));
const pickup = (ctx, pickup_id, extra = {}) => board.appRoute(ctx, 'POST', 'linear-board/handoff-pickup', {
  ...board.project, issue: issueId, pickup_id, ...extra
});

test('board discovery refreshes independently, checks access without a claim, and rejects stale Git or account state', async t => {
  const ctx = await board.linkedSetup(t);
  const git = machineProof(ctx.hub);
  await ctx.hub.linearHandoffs.tick();
  const firstRead = await readBoard(ctx);
  assert.equal(firstRead.body.items[0].issue.handoff, undefined);
  const checks = ctx.fake.requests('FileAttachments').length;
  const exported = await localExport(ctx);
  assert.equal((await readBoard(ctx)).body.items[0].issue.handoff, undefined);
  ctx.advance(31_000);
  let view;
  await board.until(async () => Boolean(view = (await readBoard(ctx)).body.items[0]?.issue.handoff));
  assert.equal(view.state, 'ready');
  assert.equal(view.filename, 'synthetic-handoff.wheelchair.json');
  assert.equal(view.from, 'Other');
  assert.equal(view.size_bytes, exported.bytes.length);
  assert.equal(view.shared_at, JSON.parse(exported.bytes).exported_at);
  assert.ok(ctx.fake.requests('FileAttachments').length > checks);
  assert.doesNotMatch(JSON.stringify(view), /uploads\.linear|actual-first|pickup_sha256|workspace_id/);

  git.repository = 'github.com/synthetic/wrong';
  const denied = await pickup(ctx, view.pickup_id, { check_only: true });
  assert.equal(denied.body.handoff.state, 'blocked');
  assert.equal(denied.body.handoff.reason_kind, 'repository-mismatch');
  assert.equal(denied.body.handoff.repository, exported.context.repository);
  assert.equal(denied.body.handoff.branch, exported.context.branch);
  assert.equal(denied.body.handoff.head, exported.context.head.slice(0, 7));
  assert.match(denied.body.handoff.reason, /does not match/);
  await assert.rejects(pickup(ctx, view.pickup_id), { kind: 'linear-access' });
  git.repository = exported.context.repository;
  git.error = 'repository not found';
  const access = (await pickup(ctx, view.pickup_id, { check_only: true })).body.handoff;
  assert.equal(access.reason_kind, 'repository-access');
  assert.match(access.reason, /cannot access/);
  git.error = 'network timeout';
  const unavailable = (await pickup(ctx, view.pickup_id, { check_only: true })).body.handoff;
  assert.equal(unavailable.reason_kind, 'repository-unavailable');
  assert.match(unavailable.reason, /could not be checked/);
  git.error = null;
  git.legacy = true;
  assert.equal((await pickup(ctx, view.pickup_id, { check_only: true })).body.handoff.state, 'blocked');
  git.legacy = false;
  const writes = ctx.fake.requests('UpdateAttachmentReceipt').length;
  assert.deepEqual((await pickup(ctx, view.pickup_id, { check_only: true })).body, { handoff: view });
  assert.equal(ctx.fake.requests('UpdateAttachmentReceipt').length, writes);
  assert.deepEqual(await ctx.hub.linearHandoffs.receipts.records(), {});

  // Like native Undo, the branch moved while the assignment stayed the same.
  git.head = git.claim;
  await assert.rejects(pickup(ctx, view.pickup_id), { kind: 'linear-mismatch' });
  git.head = exported.context.head;
  const signIn = ctx.hub.linear.items.get('workspace').signin;
  signIn.record.person = { id: 'other', name: 'Other' };
  assert.equal((await readBoard(ctx)).body.items.some(row => row.issue?.handoff), false);
  await assert.rejects(pickup(ctx, view.pickup_id), error => [404, 409].includes(error.status));
  assert.ok(git.calls.every(call => ['inspect', 'export-state', 'claim-state'].includes(call.action)));
});

test('a confirmed pickup stays visible on the offline board and still requires fresh proof', async t => {
  const ctx = await board.linkedSetup(t, { outageWorkspace: true });
  const git = machineProof(ctx.hub);
  await localExport(ctx);
  const readIssue = async () => {
    const { body } = await readBoard(ctx);
    return { handoff: body.items.find(row => row.issue?.id === issueId)?.issue.handoff, status: body.linear.state };
  };
  await ctx.hub.linearHandoffs.recipients.running;
  ctx.advance(31_000);
  let verified;
  await board.until(async () => Boolean(verified = (await readIssue()).handoff));
  assert.equal(verified.state, 'ready');
  ctx.fake.outage(true);
  try {
    ctx.advance(31_000);
    await readIssue();
    await board.until(async () => (await readIssue()).status === 'offline');
    assert.deepEqual((await readIssue()).handoff, verified);
    const refused = await pickup(ctx, verified.pickup_id);
    assert.equal(refused.status, 503);
    assert.equal(refused.body.error, 'linear-offline');
    assert.ok(git.calls.every(call => ['inspect', 'export-state'].includes(call.action)));
  } finally {
    ctx.fake.outage(false);
  }
});

test('settled attachment history leaves room for a new handoff and exact pending recovery', async t => {
  const ctx = await board.linkedSetup(t);
  const git = machineProof(ctx.hub);
  const handoffs = ctx.hub.linearHandoffs;
  const { files } = await ctx.hub.linear.forProject(board.project);
  const item = await ctx.hub.linearBoard.project(board.project);
  const { receipts, recipients } = handoffs;
  async function settle(exported, id, claim) {
    const { context, assetUrl } = exported;
    const row = await files.find({ issueId, assetUrl, attachmentId: id });
    await receipts.pin(item, context, row);
    Object.assign(git, { head: claim, claim, parent: context.head, marker: context.digest });
    await handoffs.queuePickupReceipt({ ...context, claim_sha: claim });
    await board.until(async () => {
      await receipts.tick();
      return Object.values(await receipts.records()).find(record => record.attachment.id === id)?.settled;
    });
  }

  for (let i = 1; i <= 5; i++) {
    const id = `history-${i}`;
    const old = await localExport(ctx, issueId, { head: String(i).repeat(40) }, id);
    await settle(old, id, (i + 10).toString(16).repeat(40));
  }
  const current = await localExport(ctx, issueId);
  git.head = current.context.head;
  assert.equal(ctx.fake.data.attachments.length, 6);

  async function refreshView() {
    ctx.advance(31_000);
    await readBoard(ctx);
    await recipients.kick();
    return (await readBoard(ctx)).body.items.find(row => row.issue?.id === issueId).issue.handoff;
  }

  const finds = ctx.fake.requests('FileAttachment').length;
  const view = await refreshView();
  assert.equal(view?.state, 'ready');
  assert.deepEqual(ctx.fake.requests('FileAttachment').slice(finds).map(request => request.body.variables.id), ['actual-first']);
  assert.equal((await pickup(ctx, view.pickup_id, { check_only: true })).body.handoff.state, 'ready');
  assert.equal(await handoffs.verifyPickup(current.context), true);

  await board.thread(ctx, threadId, { title: 'Applied pickup', branch: current.context.branch });
  assert.deepEqual(await board.boardRoute(ctx, 'POST', 'link', { ...board.project, thread: threadId, issue: issueId }), { ok: true });
  const claim = 'ab'.repeat(20);
  const thread = await ctx.hub.thread(threadId);
  thread._linear_handoff_pickup = { ...current.context.linear, head: current.context.head,
    digest: current.context.digest, claim_sha: claim, resumed: false };
  await ctx.hub.save(thread);
  await settle(current, 'actual-first', claim);
  assert.equal((await pickup(ctx, view.pickup_id, { check_only: true })).body.handoff.state, 'recover');
  const recovered = await refreshView();
  assert.equal(recovered?.state, 'recover');
  assert.equal(recovered.pickup_id, view.pickup_id);

  // Receipt metadata copied to different attachments does not settle them.
  const history = ctx.fake.data.attachments.filter(row => row.id.startsWith('history-'));
  for (const row of history) {
    const id = `copied-${row.id}`;
    ctx.fake.data.attachments.push({ ...row, id, metadata: { ...row.metadata, attachment_id: id, pickup_attachment_id: id } });
  }
  const beforeRefusal = ctx.fake.requests('FileAttachment').length;
  await assert.rejects(pickup(ctx, view.pickup_id, { check_only: true }), { kind: 'linear-mismatch' });
  assert.equal(ctx.fake.requests('FileAttachment').length, beforeRefusal);
});

test('manual verification needs no follow scope and receipt intent survives restart and unassignment', async t => {
  const ctx = await board.linkedSetup(t);
  const git = machineProof(ctx.hub);
  const issue = 'unfollowed';
  const raw = board.issue(issue, 'team-b', 'open-b', 'person', 'other');
  ctx.fake.data.issues.push(raw);
  const { context, assetUrl } = await localExport(ctx, issue);
  const originalRevision = ctx.fake.data.attachments.find(row => row.id === `actual-${issue}`).updatedAt;
  assert.equal((await readBoard(ctx)).body.items.some(row => row.issue?.id === issue), false);
  await assert.rejects(ctx.hub.linearHandoffs.verifyPickup({ ...context, digest: '0'.repeat(64) }), { kind: 'linear-mismatch' });
  assert.equal(await ctx.hub.linearHandoffs.verifyPickup(context), true);

  const receipt = { ...context, claim_sha: git.claim };
  await ctx.hub.linearHandoffs.queuePickupReceipt(receipt);
  ctx.hub.linearHandoffs = new LinearHandoffs(ctx.hub);
  await ctx.hub.linearHandoffs.queuePickupReceipt(receipt);
  assert.equal(Object.keys(await ctx.hub.linearHandoffs.receipts.records()).length, 1);
  raw.assignee = null;
  git.head = git.claim;
  git.parent = context.head;
  await ctx.hub.linearHandoffs.receipts.tick();
  assert.equal(ctx.fake.requests('UpdateAttachmentReceipt').length, 0);
  git.marker = context.digest;
  ctx.fake.dropReplyAfterApplying('UpdateAttachmentReceipt');
  await board.until(async () => {
    await ctx.hub.linearHandoffs.receipts.tick();
    const workspace = ctx.hub.linear.items.get('workspace');
    return workspace.writes.entries.some(entry => entry.op === 'updateAttachmentReceipt' && entry.status === 'uncertain');
  });
  const oldHub = ctx.hub;
  await oldHub.close();
  ctx.advance(60_000);
  const { Hub } = require('../app/hub');
  const restarted = new Hub({
    stateDir: oldHub.stateDir, origins: { loopback: board.ORIGIN }, codeVersion: 'test',
    now: oldHub.now, linearTickInterval: 10
  });
  restarted.linear.baseUrl = ctx.fake.url;
  restarted.linear.attempts.client.baseUrl = ctx.fake.url;
  restarted.client.handoff = oldHub.client.handoff;
  t.after(() => restarted.close());
  await restarted.init();
  await board.until(async () => {
    await restarted.linearHandoffs.receipts.tick();
    return Object.values(await restarted.linearHandoffs.receipts.records())[0]?.settled;
  });
  const receiver = ctx.fake.data.attachments.find(row => row.id === `actual-${issue}`);
  assert.equal(receiver.metadata.pickup_attachment_id, receiver.id);
  assert.equal(receiver.metadata.pickup_assignee_id, 'person');
  assert.equal(receiver.metadata.pickup_claim_sha, git.claim);
  assert.equal(receiver.metadata.pickup_head, context.head);
  assert.equal(receiver.metadata.pickup_sha256, context.digest);
  assert.equal(ctx.fake.requests('UpdateAttachmentReceipt').length, 1);
  const { files } = await restarted.linear.forProject(board.project);
  const key = 'earlier-unclaimed-removal';
  await files.remove({ key, issueId: issue, attachmentId: receiver.id, assigneeId: null, assetUrl,
    expectedUpdatedAt: originalRevision, unlessPickedUp: true });
  await board.until(async () => (await files.receipt(key))?.kind === 'conflict');
  assert.equal(ctx.fake.requests('RemoveAttachment').length, 0);
  assert.equal(ctx.fake.data.attachments.find(row => row.id === receiver.id).metadata.pickup_claim_sha, git.claim);
});

test('a newer return appears on the original linked thread row', async t => {
  const ctx = await board.linkedSetup(t);
  const git = machineProof(ctx.hub);
  await board.thread(ctx, threadId, { title: 'Original', branch: `wc/${threadId}` });
  assert.deepEqual(await board.boardRoute(ctx, 'POST', 'link', { ...board.project, thread: threadId, issue: issueId }), { ok: true });
  const thread = await ctx.hub.thread(threadId);
  thread.handed_off = { kind: 'linear', head: 'c'.repeat(40), at: '2026-01-01T00:00:00Z', stage: 'package' };
  thread._handed_off_export = { id: randomUUID(), sha256: 'd'.repeat(64) };
  await ctx.hub.save(thread);
  git.relation = 'ahead';
  await localExport(ctx);
  ctx.advance(31_000);
  let target;
  await board.until(async () => {
    target = (await readBoard(ctx)).body.items.filter(row => row.issue?.id === issueId);
    return target.some(row => row.issue.handoff?.state === 'return');
  });
  assert.equal(target.length, 1);
  assert.equal(target[0].id, threadId);
  git.relation = 'same';
  await assert.rejects(pickup(ctx, target[0].issue.handoff.pickup_id), { kind: 'linear-mismatch' });
});

test('cancellation keeps a moved export with no verified receipt pending, including on an older machine', async () => {
  const ctx = await isolated();
  assert.equal((await approve(ctx)).state, 'shared');
  const git = machineProof(ctx.hub);
  ctx.assign('third');
  git.head = git.claim;
  await ctx.hub.linearHandoffs.tick();
  assert.equal(ctx.trace.remove.length, 0);
  assert.equal(await readState(ctx), 'cancelled');
  git.head = 'a'.repeat(40);
  git.legacy = true;
  await ctx.hub.linearHandoffs.tick();
  assert.equal(ctx.trace.remove.length, 0);
  git.legacy = false;
  await ctx.hub.linearHandoffs.tick();
  assert.equal(ctx.trace.remove.length, 1);
});

test('sender accepts an exact scalar receipt only with independent non-Undo claim proof', async () => {
  const ctx = await isolated();
  ctx.native.previewLinearExport = async (_, id, linear) => {
    const export_id = randomUUID();
    const file = { format: 'wheelchair-handoff', version: 7, exported_at: '2027-01-01T00:00:00Z',
      thread: { id, title: 'Synthetic', slug: 'synthetic' }, linear: { ...linear, export_id },
      stage: 'approved', history: [], repository: 'github.com/synthetic/repository', branch: `wc/${id}`, head: 'a'.repeat(40) };
    const bytes = Buffer.from(JSON.stringify(file));
    const result = { export_id, sha256: sha(bytes), bytes, history: file.history, filename: 'synthetic.wheelchair.json' };
    ctx.native.readLinearPreview = async () => result;
    return result;
  };
  const review = await action(ctx, 'preview');
  await action(ctx, 'approve', { preview_id: review.preview_id });
  const { metadata } = ctx.files.landed;
  const git = machineProof(ctx.hub);
  git.parent = metadata.head;
  git.head = git.claim;
  git.marker = metadata.sha256;
  const receipt = { attachment_id: 'real-attachment', pickup_attachment_id: 'forged-id', pickup_workspace_id: metadata.workspace_id,
    pickup_issue_id: metadata.issue_id, pickup_export_id: metadata.export_id, pickup_assignee_id: metadata.assignee_id,
    pickup_sha256: metadata.sha256, pickup_head: metadata.head, pickup_claim_sha: git.claim };
  Object.assign(metadata, receipt);
  await ctx.hub.linearHandoffs.tick();
  assert.equal(await readState(ctx), 'shared');
  assert.equal(git.calls.length, 0);
  metadata.pickup_attachment_id = 'real-attachment';
  const marker = git.marker;
  git.marker = '0'.repeat(64);
  ctx.assign('third');
  await ctx.hub.linearHandoffs.tick();
  assert.equal(await readState(ctx), 'cancelled');
  assert.equal(ctx.trace.remove.length, 0);
  git.marker = marker;
  await ctx.hub.linearHandoffs.tick();
  const status = (await read(ctx)).body;
  assert.equal(status.state, 'picked_up');
  assert.equal(status.filename, review.filename);
  assert.equal(ctx.trace.remove.length, 0);
  assert.doesNotMatch(JSON.stringify(status), /real-attachment|uploads\.linear/);
});

for (const scenario of ['board create and reopen', 'board return', 'board return after file export', 'manual return on the board', 'manual unfollowed issue']) {
  test(`native pickup binds one issue through ${scenario}`, {
    skip: typeof require('../app/handoff-import').prepareLinearPickup !== 'function' && 'Requires native Linear import'
  }, async t => {
    const ctx = await board.linkedSetup(t);
    const { hub } = ctx;
    const git = machineProof(hub);
    const returning = scenario.includes('return');
    const manual = scenario.startsWith('manual');
    const outside = scenario === 'manual unfollowed issue';
    const issue = outside ? 'outside' : issueId;
    if (outside) ctx.fake.data.issues.push(board.issue(issue, 'team-b', 'open-b', 'person', 'other'));
    if (returning) {
      const original = await board.thread(ctx, threadId, { title: 'Original', branch: `wc/${threadId}` });
      await hub.linearBoard.link({ ...board.project, thread: original.id, issue });
      original.handed_off = { ...(scenario === 'board return' ? { kind: 'linear' } : {}), head: 'c'.repeat(40), at: '2026-01-01T00:00:00Z', stage: 'package' };
      original._handed_off_export = { id: 'original-export', sha256: 'd'.repeat(64) };
      await hub.save(original);
      git.relation = 'ahead';
    }
    const { context, bytes } = await localExport(ctx, issue);
    hub.call = async () => ({ checked: { ok: true, path: board.project.project } });
    hub.client.call = require('./helpers/handoff-plan').call();
    const read = hub.client.handoff;
    const nativeCalls = [];
    let interruptApply = scenario === 'board create and reopen';
    hub.client.handoff = async (machine, input) => {
      switch (input.action) {
        case 'known': return { known: false, checked_out: [] };
        case 'running': return { names: [] };
        case 'claim-commit':
          nativeCalls.push(input);
          assert.equal(input.parent, context.head);
          const marker = input.message.split('\n').find(line => line.startsWith('Wheelchair-Linear-Pickup: '));
          assert.equal(marker, `Wheelchair-Linear-Pickup: ${sha(bytes)}`);
          git.marker = marker.split(' ')[1];
          return { sha: git.claim };
        case 'claim-push':
          nativeCalls.push(input);
          assert.equal(input.parent, git.head);
          git.parent = input.parent;
          git.head = input.sha;
          return { result: 'landed' };
        case 'set-branch':
          if (interruptApply) throw new Error('Synthetic interruption before apply');
          // falls through
        case 'reopen':
          nativeCalls.push(input);
          return { result: 'ok' };
        default: return read(machine, input);
      }
    };
    const { key } = await hub.linearBoard.project(board.project);
    let started = 0;
    let interruptResume = scenario === 'board return';
    const interruptAfterLaunch = scenario === 'board return after file export';
    hub.restartLead = async () => {
      if (interruptResume) throw new Error('Synthetic interruption before lead resume');
      assert.deepEqual((await hub.linearBoard.store.get(key)).links[threadId], { issue_id: issue, round: 1 });
      const [receipt] = Object.values(await hub.linearHandoffs.receipts.records());
      assert.equal(receipt.claim_sha, git.claim);
      assert.equal(receipt.attachment.id, `actual-${issue}`);
      started++;
      if (interruptAfterLaunch) {
        const thread = await hub.thread(threadId);
        thread.sessions.push({ name: `wc-${threadId}-lead`, role: 'lead', local_run_id: thread.local_run_id,
          status: 'ready', live: true, launch_confirmed: true });
        await hub.save(thread);
        throw new Error('Synthetic interruption after lead launch');
      }
    };
    const boardRow = async () => (await readBoard(ctx)).body.items.find(row => row.issue?.id === issue);
    const seeRecovery = async () => {
      ctx.advance(31_000);
      await board.until(async () => (await boardRow())?.issue.handoff?.state === 'recover');
    };
    let view;
    if (outside) assert.equal(await boardRow(), undefined);
    else {
      ctx.advance(31_000);
      await board.until(async () => {
        view = (await boardRow())?.issue.handoff;
        return view?.state === (returning ? 'return' : 'ready');
      });
    }
    const doPickup = manual
      ? () => board.appRoute(ctx, 'POST', 'threads/import?' + new URLSearchParams(board.project), JSON.parse(bytes))
      : () => pickup(ctx, view.pickup_id);
    if (interruptApply) {
      await assert.rejects(doPickup(), /Synthetic interruption before apply/);
      assert.equal((await hub.thread(threadId)).handoff_op.claim_landed, true);
      await seeRecovery();
      interruptApply = false;
      const enqueue = hub.linearHandoffs.queuePickupReceipt;
      hub.linearHandoffs.queuePickupReceipt = async () => { throw new Error('Synthetic receipt enqueue interruption'); };
      try {
        await assert.rejects(doPickup(), /Synthetic receipt enqueue interruption/);
        const pending = await hub.thread(threadId);
        assert.equal(pending.handoff_op.applied, true);
        assert.equal(pending._linear_handoff_pickup.resumed, false);
        await seeRecovery();
      } finally {
        hub.linearHandoffs.queuePickupReceipt = enqueue;
      }
    }
    const applied = await doPickup();
    assert.deepEqual(applied, { status: 200, body: { id: threadId, outcome: returning ? 'advanced' : 'created' } });
    if (interruptResume) {
      const pending = await hub.thread(threadId);
      assert.equal(pending.handoff_op, undefined);
      assert.equal(pending._linear_handoff_pickup.resumed, false);
      pending.sessions.push({ name: `wc-${threadId}-lead`, role: 'lead', local_run_id: 'earlier-run',
        status: 'ended', live: false, launch_confirmed: true });
      await hub.save(pending);
      await seeRecovery();
      interruptResume = false;
      assert.deepEqual(await doPickup(), { status: 200, body: { id: threadId, outcome: 'opened' } });
    }
    assert.equal(started, 1);
    assert.equal((await hub.thread(threadId)).handed_off, null);
    assert.equal((await hub.thread(threadId))._linear_handoff_pickup.resumed, !interruptAfterLaunch);
    if (!outside) {
      const active = await boardRow();
      assert.equal(active.id, threadId);
      assert.equal(active.issue.handoff, undefined);
      // Finish the first detached discovery, then force another attachment read.
      await hub.linearHandoffs.recipients.running;
      const reads = ctx.fake.requests('FileAttachments').length;
      ctx.advance(31_000);
      await boardRow();
      await hub.linearHandoffs.recipients.running;
      assert.ok(ctx.fake.requests('FileAttachments').length > reads);
      assert.equal((await boardRow()).issue.handoff, undefined);
    }
    assert.deepEqual(await doPickup(), { status: 200, body: { id: threadId, outcome: 'opened' } });
    assert.equal(started, 1);
    const entry = await hub.linearBoard.store.get(key);
    assert.deepEqual(entry.links, { [threadId]: { issue_id: issue, round: 1 } });
    assert.deepEqual(entry.handoff_reservations, {});
    await board.until(async () => {
      await hub.linearHandoffs.receipts.tick();
      return Object.values(await hub.linearHandoffs.receipts.records())[0]?.settled;
    });
    const attachment = ctx.fake.data.attachments.find(row => row.id === `actual-${issue}`);
    assert.equal(attachment.metadata.pickup_claim_sha, git.claim);
    assert.equal(ctx.fake.requests('UpdateAttachmentReceipt').length, 1);
    if (!manual) {
      assert.deepEqual(await doPickup(), { status: 200, body: { id: threadId, outcome: 'opened' } });
      assert.equal(started, 1);
      const archived = await hub.thread(threadId);
      archived.archived = true;
      await hub.save(archived);
      await assert.rejects(doPickup(), error => [404, 409].includes(error.status));
      assert.equal(started, 1);
    }
    assert.deepEqual(nativeCalls.map(call => call.action), ['claim-commit', 'claim-push', 'set-branch', 'reopen']);
  });
}

test('a newly visible assignment kicks discovery before refresh is due and a deleted attachment refuses pickup', async t => {
  const ctx = await board.linkedSetup(t);
  const git = machineProof(ctx.hub);
  await ctx.hub.linearHandoffs.tick();
  const issue = 'newly-assigned';
  const raw = board.issue(issue, 'team-a', 'open-a', 'person', 'other');
  raw.createdAt = raw.updatedAt = new Date(ctx.hub.now()).toISOString();
  ctx.fake.data.issues.push(raw);
  const { assetUrl } = await localExport(ctx, issue);
  const owner = ctx.hub.linearBoard;
  await owner.sync.request(await owner.project(board.project));
  let view;
  await board.until(async () => Boolean(view = (await readBoard(ctx)).body.items.find(row => row.issue?.id === issue)?.issue.handoff));
  assert.equal(view.state, 'ready');
  const { files } = await ctx.hub.linear.forProject(board.project);
  const key = 'fixture-remove';
  await files.remove({ key, issueId: issue, assetUrl, attachmentId: `actual-${issue}`, assigneeId: 'person' });
  await board.until(async () => (await files.receipt(key))?.ok === true);
  await assert.rejects(pickup(ctx, view.pickup_id, { issue }), { kind: 'linear-mismatch' });
  assert.ok(git.calls.every(call => ['inspect', 'export-state'].includes(call.action)));
});

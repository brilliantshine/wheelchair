'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { makeTemp } = require('../../test-support/run-dir.js');
const { Hub } = require('../app/hub.js');
const handoff = require('../app/handoff.js');
const ops = require('../app/handoff-ops.js');

const id = 'abcdef123456';
const head = 'a'.repeat(40);
const at = '2026-11-17T12:00:00.000Z';
const repository = 'github.com/owner/repo';
const binding = { workspace_id: 'workspace-1', issue_id: 'issue-1', assignee_id: 'assignee-1' };
const branch = `wc/${id}`;
const ref = preview => ({ export_id: preview.export_id, sha256: preview.sha256 });

async function fixture(stateDir = null) {
  const hub = new Hub({ stateDir: stateDir || await makeTemp('linear-handoff-'), codeVersion: '' });
  await hub.state.init();
  const status = { branch, head, repository, plan_status: 'approved', idea_status: 'confirmed', map_committed: true, remote_tip: head, pr_state: 'OPEN' };
  const pushes = [], reads = [];
  const control = {
    push: input => ({ export_id: input.export_id, result: 'pushed', drained: true, head, repository }),
    prepare: () => {},
    status: () => {},
    evidence: () => ({ result: 'unknown' }),
  };
  hub.client.handoff = async (_machine, input) => {
    if (input.action === 'export-state') { reads.push(input); return control.evidence(input); }
    assert.equal(input.action, 'status');
    control.status();
    return { ...status };
  };
  hub.client.prepareHandoff = async (_machine, input) => {
    assert.equal(input.action, 'push');
    await control.prepare();
    return async () => { pushes.push(input); return control.push(input); };
  };
  if (!stateDir) await hub.save({ id, title: 'Synthetic thread', slug: 'plan', machine: 'hub', project: '/repo', worktree: '/work', sessions: [], asides: [], cards: [],
    sent: [{ at, source: 'user', text: 'A synthetic decision' }, { at, source: 'user', text: 'Hidden receipt', private_secret_notice: true }] });
  const edit = async fn => { const thread = await hub.thread(id); fn(thread); await hub.save(thread); };
  return { hub, status, control, pushes, reads, edit };
}

test('v7 requires exact Linear fields and keeps the digest external; v1–6 stay readable', () => {
  const thread = { id, title: 'Synthetic thread', slug: 'plan' };
  const input = { head, stage: 'approved', repository, exported_at: at };
  const manual = handoff.buildHandoffFile(thread, input);
  assert.equal(manual.version, 4);
  assert.equal(manual.linear, undefined);
  const legacyHistory = [{ at, who: 'collin', kind: 'message', text: 'Prior history' }];
  for (const version of [1, 2, 3, 4, 5, 6]) {
    const file = { ...manual, version, thread: { ...manual.thread }, history: version === 1 ? legacyHistory : [] };
    if (version < 3) delete file.lessons;
    if (version === 5) file.gallery = { members: [], versions: [], current: null, groups: { replies: [], agreements: [], approvals: [] } };
    if (version === 6) file.thread.base_branch = 'main';
    const checked = handoff.validateHandoffFile(JSON.stringify(file));
    assert.equal(checked.ok, true, `v${version}: ${checked.what}`);
    if (version === 1) assert.equal(checked.file.history[0].who, 'user');
    assert.equal(handoff.validateHandoffFile(JSON.stringify({ ...file, linear: { ...binding, export_id: 'export-1' } })).ok, false);
  }
  const file = handoff.buildHandoffFile(thread, { ...input, linear: { ...binding, export_id: 'export-1' } });
  assert.equal(file.version, 7);
  assert.equal(handoff.validateHandoffFile(JSON.stringify(file)).ok, true);
  const withBase = handoff.buildHandoffFile({ ...thread, base_branch: 'release' }, { ...input, linear: file.linear });
  assert.equal(handoff.validateHandoffFile(JSON.stringify(withBase)).file.thread.base_branch, 'release');
  for (const invalid of [undefined, null, [], { ...file.linear, sha256: head }, { ...file.linear, assignee_id: '' },
    { ...file.linear, export_id: '../export' }, { ...file.linear, workspace_id: 12 }, { ...file.linear, issue_id: 'x'.repeat(129) }]) {
    assert.equal(handoff.validateHandoffFile(JSON.stringify({ ...file, linear: invalid })).ok, false);
  }
});

test('preview stays outside Archive ownership and local publication; cleanup invalidates the approval', async () => {
  const { hub, pushes } = await fixture();
  const first = await handoff.previewLinearExport(hub, id, binding);
  assert.deepEqual(first.history.map(row => row.text), ['A synthetic decision']);
  assert.ok(Buffer.isBuffer(first.bytes));
  const inspected = await handoff.readLinearPreview(hub, id, binding, ref(first));
  assert.ok(Buffer.isBuffer(inspected.bytes));
  assert.deepEqual(inspected.bytes, first.bytes);
  assert.equal(first.sha256, crypto.createHash('sha256').update(first.bytes).digest('hex'));
  const thread = await hub.thread(id);
  assert.equal(handoff.frozen(hub, thread), false);
  assert.deepEqual(await ops.archiveOwnership(hub, thread), { resolved: true, local: true, reasons: [] });
  assert.equal(hub.runningExports?.has(id) ?? false, false);
  await assert.rejects(fs.stat(path.join(hub.stateDir, 'handoffs', 'staging')), { code: 'ENOENT' });
  await assert.rejects(handoff.savedFile(hub, thread), { status: 404 });

  const second = await handoff.previewLinearExport(hub, id, binding);
  await handoff.discardLinearPreview(hub, id, first.export_id);
  assert.deepEqual((await handoff.readLinearPreview(hub, id, binding, ref(second))).bytes, second.bytes);
  await assert.rejects(handoff.readLinearPreview(hub, id, binding, ref(first)), { code: 'HANDOFF_REVIEW_REQUIRED' });
  await handoff.discardLinearPreview(hub, id, second.export_id);
  await assert.rejects(handoff.readLinearPreview(hub, id, binding, ref(second)), { code: 'HANDOFF_REVIEW_REQUIRED' });
  const third = await handoff.previewLinearExport(hub, id, binding);
  await handoff.sweepFiles(hub);
  await assert.rejects(handoff.publishLinearExport(hub, id, binding, ref(third)), { code: 'HANDOFF_REVIEW_REQUIRED' });
  assert.deepEqual(pushes, []);
});

test('Archive can settle ownership during a preview status call', async () => {
  const { hub, status, edit } = await fixture();
  let statusStarted, finishStatus;
  const started = new Promise(resolve => { statusStarted = resolve; });
  const waiting = new Promise(resolve => { finishStatus = resolve; });
  hub.client.handoff = async () => { statusStarted(); await waiting; return status; };
  const preview = handoff.previewLinearExport(hub, id, binding);
  await started;
  try {
    assert.equal(hub.isThreadLocked(id), false);
    const thread = await hub.thread(id);
    assert.equal((await ops.archiveOwnership(hub, thread)).resolved, true);
    await edit(current => { current.archived = true; });
  } finally {
    finishStatus();
    await assert.rejects(preview, /Archived threads can't be exported/);
  }
  await assert.rejects(fs.stat(path.join(hub.stateDir, 'handoff-previews')), { code: 'ENOENT' });
});

test('approval follows exact source content and rejects changed binding, scope, stage and head', async () => {
  for (const change of ['workspace', 'issue', 'assignee', 'digest', 'branch', 'stage', 'unsupported stage', 'head', 'history', 'during setup', 'during assignment recheck']) {
    const { hub, status, pushes, control, edit } = await fixture();
    const preview = await handoff.previewLinearExport(hub, id, binding);
    const target = { ...binding }, approval = ref(preview);
    let recheck;
    if (change === 'workspace') target.workspace_id = 'workspace-2';
    if (change === 'issue') target.issue_id = 'issue-2';
    if (change === 'assignee') target.assignee_id = 'assignee-2';
    if (change === 'digest') approval.sha256 = '0'.repeat(64);
    if (change === 'branch') await edit(thread => { thread.branch = `wc/renamed-${id}`; });
    if (change === 'stage') status.plan_status = null;
    if (change === 'unsupported stage') status.plan_status = 'implementing';
    if (change === 'head') status.head = 'b'.repeat(40);
    if (change === 'history') await edit(thread => { thread.sent[0].text = 'Different exportable history'; });
    if (change === 'during setup') control.prepare = () => { status.head = 'b'.repeat(40); };
    if (change === 'during assignment recheck') recheck = async () => false;
    await assert.rejects(handoff.publishLinearExport(hub, id, target, approval, { recheck }), { code: 'HANDOFF_REVIEW_REQUIRED' }, change);
    assert.equal(handoff.hasUnresolvedExport(await hub.thread(id)), false, change);
    assert.deepEqual(pushes, [], change);
  }
});

test('the initial assignment guard runs after final export preflight', async () => {
  const { hub, control, pushes } = await fixture();
  const preview = await handoff.previewLinearExport(hub, id, binding);
  let currentAssignee = binding.assignee_id;
  control.prepare = () => {
    control.status = () => { currentAssignee = 'new-assignee'; };
  };
  await assert.rejects(handoff.publishLinearExport(hub, id, binding, ref(preview), {
    recheck: () => currentAssignee === binding.assignee_id,
  }), { code: 'HANDOFF_REVIEW_REQUIRED' });
  assert.deepEqual(pushes, []);
  assert.equal(handoff.hasUnresolvedExport(await hub.thread(id)), false);
});

test('approved bytes survive push uncertainty and restart under the same identity', async () => {
  const { hub, control, pushes, edit } = await fixture();
  const preview = await handoff.previewLinearExport(hub, id, binding);
  // An excluded receipt may change without changing the exact export.
  await edit(thread => { thread.sent[1].text = 'Changed hidden receipt'; });
  control.push = () => { throw new Error('lost push reply'); };
  await assert.rejects(handoff.publishLinearExport(hub, id, binding, ref(preview)), { code: 'HANDOFF_EXPORT_PENDING', message: /saved export is kept/ });
  const pending = await hub.thread(id);
  assert.equal(pending.handed_off, undefined);
  assert.equal(handoff.frozen(hub, pending), true);
  const [marker] = handoff.exportMarkers(pending);
  assert.equal(marker.id, preview.export_id);
  assert.equal(marker.sha256, preview.sha256);
  assert.deepEqual(await fs.readFile(path.join(hub.stateDir, 'handoffs', 'staging', id, marker.file)), preview.bytes);
  await assert.rejects(handoff.exportThread(hub, id), /approved Linear handoff/);

  const restarted = await fixture(hub.stateDir);
  await handoff.sweepFiles(restarted.hub);
  await assert.rejects(handoff.readLinearPreview(restarted.hub, id, binding, ref(preview)), { code: 'HANDOFF_REVIEW_REQUIRED' });
  await assert.rejects(handoff.publishLinearExport(restarted.hub, id, binding, ref(preview), { recheck: () => false }), { code: 'HANDOFF_EXPORT_PENDING', message: /assignment changed/ });
  assert.deepEqual(restarted.pushes, []);
  assert.equal(handoff.hasUnresolvedExport(await restarted.hub.thread(id)), true);
  restarted.control.push = () => { throw Object.assign(new Error('retry refused before dispatch'), { status: 403 }); };
  await assert.rejects(handoff.publishLinearExport(restarted.hub, id, binding, ref(preview)), { code: 'HANDOFF_EXPORT_PENDING', message: /saved export is kept/ });
  assert.equal(handoff.hasUnresolvedExport(await restarted.hub.thread(id)), true);
  restarted.control.push = input => ({ export_id: input.export_id, result: 'pushed', drained: true, head, repository });
  const success = await handoff.publishLinearExport(restarted.hub, id, binding, ref(preview));
  assert.equal(restarted.pushes.length, 2);
  for (const { dispatch_before, ...identity } of restarted.pushes) {
    const { dispatch_before: original, ...expected } = pushes[0];
    assert.deepEqual(identity, expected);
    assert.ok(dispatch_before >= original);
  }
  assert.ok(Buffer.isBuffer(success.bytes));
  assert.deepEqual(success.bytes, preview.bytes);
  assert.deepEqual(ref(success), ref(preview));
  const frozen = await restarted.hub.thread(id);
  assert.equal(frozen.handed_off.head, head);
  assert.equal(frozen.handed_off.kind, 'linear');
  assert.equal(handoff.hasUnresolvedExport(frozen), false);
  assert.deepEqual(await handoff.savedFile(restarted.hub, frozen), preview.bytes);
  assert.deepEqual(await handoff.publishLinearExport(restarted.hub, id, binding, ref(preview)), success);
  assert.equal(restarted.pushes.length, 2);
});

test('an interrupted freeze save reuses the proven push without dispatching Git twice', async () => {
  const { hub, pushes } = await fixture();
  const preview = await handoff.previewLinearExport(hub, id, binding);
  const save = hub.save.bind(hub);
  hub.save = async thread => {
    if (thread.handed_off) throw new Error('freeze write interrupted');
    return save(thread);
  };
  await assert.rejects(handoff.publishLinearExport(hub, id, binding, ref(preview)), { code: 'HANDOFF_EXPORT_PENDING', message: /export didn't finish/ });
  const [marker] = handoff.exportMarkers(await hub.thread(id));
  assert.deepEqual(marker.pushed, { drained: true });
  const restarted = await fixture(hub.stateDir);
  await handoff.sweepFiles(restarted.hub);
  const result = await handoff.publishLinearExport(restarted.hub, id, binding, ref(preview));
  assert.deepEqual(result.bytes, preview.bytes);
  assert.equal(pushes.length, 1);
  assert.deepEqual(restarted.pushes, []);
});


const evidence = (input, result, remote_tip) => {
  const { action, thread_id, project, ...identity } = input;
  assert.deepEqual({ action, thread_id, project }, { action: 'export-state', thread_id: id, project: '/repo' });
  return { ...identity, result, remote_tip, drained: true };
};

test('stale assignment recovery waits behind a lost push, requires exact evidence, and freezes the approved bytes', async () => {
  const { hub, control, reads, pushes } = await fixture();
  const preview = await handoff.previewLinearExport(hub, id, binding);
  let currentAssignee = binding.assignee_id;
  let started, finish;
  const pushing = new Promise(resolve => { started = resolve; });
  const hold = new Promise((resolve, reject) => { finish = reject; });
  control.push = () => { started(); return hold; };
  const publication = handoff.publishLinearExport(hub, id, binding, ref(preview), { recheck: () => currentAssignee === binding.assignee_id });
  // Fail rather than wait indefinitely if initial publication never reaches the machine.
  await Promise.race([pushing, publication]);
  currentAssignee = 'replacement-assignee';
  control.evidence = () => ({ result: 'unknown', drained: false });
  const recovery = handoff.settleLinearExport(hub, id, binding, ref(preview));
  try { assert.deepEqual(reads, []); }
  finally { finish(new Error('lost reply')); }
  await assert.rejects(publication, { code: 'HANDOFF_EXPORT_PENDING' });
  assert.deepEqual(await recovery, { state: 'pending' });
  assert.equal(handoff.frozen(hub, await hub.thread(id)), true);

  const restarted = await fixture(hub.stateDir);
  const settle = (target = binding, approval = ref(preview)) => handoff.settleLinearExport(restarted.hub, id, target, approval);
  assert.deepEqual(await settle({ ...binding, assignee_id: currentAssignee }), { state: 'pending' });
  assert.deepEqual(await settle(binding, { ...ref(preview), sha256: 'f'.repeat(64) }), { state: 'pending' });
  assert.deepEqual(restarted.reads, []);
  restarted.control.evidence = input => ({ ...evidence(input, 'head-available', head), repository: 'github.com/wrong/repo' });
  assert.deepEqual(await settle(), { state: 'pending' });
  restarted.control.evidence = input => evidence(input, 'head-available', head);
  const save = restarted.hub.save.bind(restarted.hub);
  restarted.hub.save = async thread => {
    if (thread.handed_off) throw new Error('freeze save interrupted');
    return save(thread);
  };
  assert.deepEqual(await settle(), { state: 'pending' });
  const [available] = handoff.exportMarkers(await restarted.hub.thread(id));
  assert.equal(available.head_available, true);
  assert.equal(available.pushed, undefined);
  restarted.hub.save = save;
  restarted.control.evidence = () => { throw new Error('machine offline'); };
  assert.deepEqual(await settle(), { state: 'frozen' });
  assert.equal(restarted.reads.length, 2, 'a proven branch head can finish without another remote read');
  const [request] = restarted.reads;
  assert.deepEqual(request, { action: 'export-state', thread_id: id, project: '/repo', branch, head, repository,
    export_id: preview.export_id, pre_push_remote_tip: head, dispatch_before: pushes[0].dispatch_before });
  const stored = await restarted.hub.thread(id);
  assert.deepEqual(require('../app/chat-comparisons.js').publicSnapshot(stored).handed_off,
    { at: JSON.parse(preview.bytes).exported_at, head, stage: 'approved', kind: 'linear' });
  assert.deepEqual(await handoff.savedFile(restarted.hub, stored), preview.bytes);
  assert.equal(handoff.hasUnresolvedExport(stored), false);
  assert.deepEqual(await settle(), { state: 'frozen' });
  assert.equal(pushes.length, 1);
  assert.deepEqual(restarted.pushes, []);
});

test('stale assignment releases only the exact unlanded export and keeps older machines fenced', async () => {
  const { hub, status, control, edit, pushes } = await fixture();
  status.remote_has_branch = false;
  status.remote_tip = null;
  const preview = await handoff.previewLinearExport(hub, id, binding);
  control.push = () => { throw new Error('lost reply'); };
  await assert.rejects(handoff.publishLinearExport(hub, id, binding, ref(preview)), { code: 'HANDOFF_EXPORT_PENDING' });
  const settle = () => handoff.settleLinearExport(hub, id, binding, ref(preview));
  control.evidence = () => { throw Object.assign(new Error('invalid action'), { status: 422 }); };
  assert.deepEqual(await settle(), { state: 'pending' });
  control.evidence = () => ({ result: 'unlanded', remote_tip: null });
  assert.deepEqual(await settle(), { state: 'pending' });
  await handoff.admit(hub, id, () => edit(thread => {
    handoff.putMarker(thread, { id: 'another', sha256: 'b'.repeat(64), head });
    thread.archived = true;
  }));
  control.evidence = input => evidence(input, 'unlanded', null);
  assert.deepEqual(await settle(), { state: 'released' });
  const stored = await hub.thread(id);
  assert.equal(stored.handed_off, undefined);
  assert.equal(stored.archived, true);
  assert.deepEqual(handoff.exportMarkers(stored).map(marker => marker.id), ['another']);
  await assert.rejects(fs.stat(path.join(hub.stateDir, 'handoffs', 'staging', id, preview.export_id + '.json')), { code: 'ENOENT' });
  assert.equal(pushes.length, 1);
});

test('readiness uses confirmed mapped ideas, approved plans, open completed PRs and quiet packages', async () => {
  const { hub, status, edit } = await fixture();
  const readiness = () => handoff.linearReadiness(hub, id);
  const ready = { ready: true, reason: null, closed: false };
  assert.deepEqual(await readiness(), ready);
  await edit(thread => { thread.sessions = [{ role: 'worker', name: 'worker', live: true }]; });
  assert.deepEqual(await readiness(), { ready: false, reason: 'Agents are still working', closed: false });
  await edit(thread => { thread.sessions = [{ role: 'lead', name: 'lead', live: true, turn_ended: false }]; });
  assert.match((await readiness()).reason, /lead is busy/);
  await edit(thread => { thread.sessions = []; });
  status.plan_status = 'implementing';
  assert.match((await readiness()).reason, /Not at a stopping point/);
  status.plan_status = null;
  status.map_committed = false;
  assert.match((await readiness()).reason, /Not at a stopping point/);
  status.map_committed = true;
  assert.deepEqual(await readiness(), ready);
  status.dirty = true;
  assert.match((await readiness()).reason, /aren't committed/);
  status.dirty = false;

  status.plan_status = 'done';
  await edit(thread => { thread.cards = [{ kind: 'done', at, pr_url: 'https://github.com/owner/repo/pull/1' }]; });
  status.remote_tip = 'b'.repeat(40);
  assert.match((await readiness()).reason, /fix is still being checked/);
  status.remote_tip = head;
  assert.deepEqual(await readiness(), ready);
  status.pr_state = 'MERGED';
  assert.deepEqual(await readiness(), { ready: false, reason: 'The pull request is merged or closed; nothing left to hand off', closed: true });
  await edit(thread => { thread.cards = []; thread.package = { created_at: at, rev: 1, confirmed_rev: 1, items: [], finished_at: null }; });
  status.plan_status = null;
  status.map_committed = false;
  assert.deepEqual(await readiness(), ready);
});

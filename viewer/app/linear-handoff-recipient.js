'use strict';

const { AsyncLocalStorage } = require('node:async_hooks');
const { createHash } = require('node:crypto');
const { appError } = require('./state');
const { matches: matchesBranch } = require('../../machine/lib/thread-branch');
const { handoffFileName, validateHandoffFile } = require('./handoff');
const { isInScope, issueStatus } = require('./linear-board/match');
const { linkConflict } = require('./linear-board/actions');
const { linearPickupResumed } = require('./handoff-ops');

const PAGE_LIMIT = 4;
const BATCH = 4;
const MAX_BOARDS = 32;
const MAX_ISSUES = 256;
const INTERVAL = 30_000;
const OPEN_FOR = 60_000;

const digestOf = bytes => createHash('sha256').update(bytes).digest('hex');
const sha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const digestValue = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const id = value => typeof value === 'string' && /^[\w-]{1,128}$/.test(value);
const binding = ['workspace_id', 'issue_id', 'assignee_id', 'export_id'];
const refuse = (kind, status, message) => Object.assign(appError(status, message), { kind, code: kind });
const stale = () => refuse('linear-mismatch', 409, 'This Linear handoff is no longer available. Open the issue in Linear to check the current attachment.');
const unavailable = () => refuse('repository-unavailable', 503, 'The GitHub repository could not be checked. Try again when access is available.');
const projectInput = ({ machine, project }) => ({ machine, project });
const boardInput = ({ machine, path }) => ({ machine, project: path });
const same = (a, b, fields) => fields.every(key => a[key] === b[key]);
const transfer = (row, workspace, issue, assignee) => {
  const m = row.metadata;
  return row.issue_id === issue && id(row.id) && m?.wheelchair_handoff === 1 &&
    m.workspace_id === workspace && m.issue_id === issue && m.assignee_id === assignee &&
    binding.every(key => id(m[key])) && id(m.sender_id) && m.sender_id !== assignee &&
    (m.attachment_id === undefined || m.attachment_id === row.id) &&
    typeof m.thread_id === 'string' && /^[a-f0-9]{12}$/.test(m.thread_id) &&
    typeof m.repository === 'string' && /^github\.com\/[a-z0-9_.-]+\/[a-z0-9_.-]+$/.test(m.repository) &&
    matchesBranch(m.branch, m.thread_id) && sha(m.head) && digestValue(m.sha256);
};

function scopeOf(input, row) {
  const m = row.metadata;
  return { ...projectInput(input), thread_id: m.thread_id, repository: m.repository, branch: m.branch, head: m.head,
    linear: Object.fromEntries(binding.map(key => [key, m[key]])), digest: m.sha256 };
}

function matchesScope(context, metadata) {
  return metadata.sha256 === context.digest && same(context, metadata, ['thread_id', 'repository', 'branch', 'head']) &&
    same(context.linear, metadata, binding);
}

const verificationKey = (key, context) => digestOf(JSON.stringify([
  key, ...binding.map(field => context.linear[field]), context.thread_id, context.repository, context.branch, context.head, context.digest
]));
const pickupId = (key, row) => digestOf(JSON.stringify([verificationKey(key, scopeOf({}, row)), row.id]));

async function selected(hub, item, workspace, person) {
  if (item.path.startsWith('multi:')) throw refuse('repository-mismatch', 422, 'Select the project with the handoff repository.');
  await require('./settings').projectAdmission(hub, item.machine, item.path);
  const chosen = hub.linear.projects.current(item.key);
  if (!chosen) throw refuse('linear-workspace-required', 409, 'Connect the matching Linear workspace in this project’s Linear settings.');
  if (chosen !== workspace) throw stale();
  let linear;
  try { linear = await hub.linear.forProject(boardInput(item)); }
  catch (error) {
    if (error.kind === 'not-connected') throw refuse('linear-workspace-required', 409, 'Connect the matching Linear workspace in this project’s Linear settings.');
    throw error;
  }
  const identity = linear.identity();
  if (identity?.workspace.id !== workspace || identity.person.id !== person) throw stale();
  if (linear.status().state !== 'connected') throw refuse('offline', 503, 'The Linear connection could not be verified.');
  return linear;
}

async function liveIssue(hub, item, scope, { board, afterClaim = false } = {}) {
  const { workspace_id, issue_id, assignee_id } = scope;
  let linear = await selected(hub, item, workspace_id, assignee_id);
  const issue = await linear.issue(issue_id);
  linear = await selected(hub, item, workspace_id, assignee_id);
  if (issue.id !== issue_id || !afterClaim && (issue.assignee_id !== assignee_id || issue.trashed || issue.archived_at)) throw stale();
  if (board) {
    const entry = await hub.linearBoard.store.get(item.key);
    if (!await hub.linearBoard.on(item, entry) || hub.linearBoard.sync.fresh.has(item.key) ||
        entry.read_workspace !== workspace_id || entry.read_person !== assignee_id ||
        !isInScope(issue, entry.follow) || issueStatus(issue, entry.states.find(state => state.id === issue.state_id)) !== 'open') throw stale();
    return { linear, issue, entry };
  }
  return { linear, issue };
}

async function attachments(linear, scope) {
  const rows = [];
  let after = null;
  for (let page = 0; page < PAGE_LIMIT; page++) {
    const result = await linear.files.list({ issueId: scope.issue_id, after });
    rows.push(...result.attachments.filter(row => transfer(row, scope.workspace_id, scope.issue_id, scope.assignee_id)));
    after = result.next;
    if (!after) return rows;
  }
  throw refuse('linear-access', 409, 'There are too many attachments to verify this handoff from Wheelchair.');
}

async function exactBytes(linear, row, pinned) {
  const m = row.metadata;
  const checked = await linear.files.find({ issueId: row.issue_id, assetUrl: row.asset_url, attachmentId: row.id });
  if (!checked || !transfer(checked, m.workspace_id, m.issue_id, m.assignee_id) ||
      !matchesScope(scopeOf({}, row), checked.metadata) || checked.metadata.sender_id !== m.sender_id ||
      pinned && (pinned.id !== checked.id || pinned.asset_url !== checked.asset_url || pinned.sender_id !== m.sender_id)) throw stale();
  const bytes = await linear.files.download({ assetUrl: checked.asset_url });
  const result = validateHandoffFile(bytes);
  const file = result.file;
  if (!result.ok || file.version !== 7 || digestOf(bytes) !== m.sha256 || file.thread.id !== m.thread_id ||
      !same(file, m, ['repository', 'branch', 'head']) || !same(file.linear, m, binding)) throw stale();
  return { row: checked, bytes, file };
}

async function threadOf(hub, id) {
  try { return await hub.thread(id); }
  catch (error) { if (error.status !== 404) throw error; return null; }
}

const samePickup = (saved, row) => saved?.digest === row.metadata.sha256 &&
  saved.head === row.metadata.head && same(saved, row.metadata, binding);

function keepLocalPickup(thread, row) {
  if (!thread || thread.archived || thread._archive_operation) return false;
  const op = thread.handoff_op;
  if (op) return ['create', 'advance'].includes(op.kind) && samePickup({ ...op.linear_pickup, head: op.parent }, row);
  const saved = thread._linear_handoff_pickup;
  return !thread.handed_off && samePickup(saved, row) && !linearPickupResumed(thread);
}

async function target(hub, item, entry, row, visibleThread) {
  const m = row.metadata;
  const thread = await threadOf(hub, m.thread_id);
  if (thread && (thread.archived || thread._archive_operation || (await hub.linearBoard.project(thread)).key !== item.key)) throw stale();
  const linked = entry.links[m.thread_id]?.issue_id === row.issue_id;
  const held = entry.handoff_reservations?.[m.thread_id];
  const reservation = held?.digest === m.sha256 ? held : null;
  if (await linkConflict(hub.linearBoard, entry, m.thread_id, row.issue_id, { reservation, returning: linked && Boolean(thread) })) throw stale();
  if (thread?.handoff_op) {
    if (!['create', 'advance'].includes(thread.handoff_op.kind) ||
        !samePickup({ ...thread.handoff_op.linear_pickup, head: thread.handoff_op.parent }, row)) throw stale();
    return { thread, state: 'recover' };
  }
  if (thread && !thread.handed_off && samePickup(thread._linear_handoff_pickup, row) && linked) {
    return { thread, state: linearPickupResumed(thread) ? 'completed' : 'recover' };
  }
  if (!thread && !linked) return { thread, state: 'ready' };
  if (!thread?.handed_off || thread.handed_off.head === m.head || !linked ||
      thread.id !== visibleThread || thread._handed_off_export?.id === m.export_id) throw stale();
  return { thread, state: 'return' };
}

async function inspect(hub, item, context, thread, file) {
  const { branch, head, thread_id } = context;
  let result;
  try {
    result = await hub.client.handoff(item.machine, { action: 'inspect', project: item.path, thread_id, branch, head,
      ...(file.thread.slug ? { slug: file.thread.slug } : {}), ...(thread?.worktree ? { worktree: thread.worktree } : {}),
      ...(thread?.handed_off?.head ? { fallback_head: thread.handed_off.head } : {}) });
  } catch (error) { result = { result: 'failed', error: error.message, status: error.status }; }
  if (result.result === 'failed') {
    if ([401, 403, 404].includes(result.status) || /authentication failed|permission denied|repository not found|could not read username|access denied/i.test(result.error)) {
      throw refuse('repository-access', 403, 'This machine cannot access the GitHub repository for the handoff.');
    }
    throw unavailable();
  }
  if (result.repository !== context.repository) throw refuse('repository-mismatch', 422, 'This project does not match the handoff’s GitHub repository.');
  if (!result.remote_has_branch || !result.remote_contains_head || !sha(result.remote_tip)) throw stale();
  return result;
}

async function checkLocal(owner, context) {
  const attempt = (await owner.record(context.thread_id)).attempts[context.linear.export_id];
  if (attempt && (attempt.invalidated || attempt.undone || attempt.removed || attempt.picked_up_at)) throw stale();
}

class Recipients {
  constructor(owner) {
    this.owner = owner;
    this.hub = owner.hub;
    this.boards = new Map();
    this.admission = new AsyncLocalStorage();
  }

  forget(key) { this.boards.delete(key); }

  // Board polling renews open-board interest. Only bounded detached work reads
  // attachments. The last verified result can display while its next check waits.
  project(item, entry, identity, items) {
    const now = this.hub.now();
    const workspace = identity.workspace.id, person = identity.person.id;
    const scope = JSON.stringify([workspace, person, entry.follow, entry.rev]);
    let watch = this.boards.get(item.key);
    if (watch?.scope !== scope || watch.until <= now) {
      watch = { item, scope, workspace, person, issues: new Map() };
      this.forget(item.key);
      this.boards.set(item.key, watch);
    }
    watch.until = now + OPEN_FOR;
    if (this.boards.size > MAX_BOARDS) this.forget(this.boards.keys().next().value);
    const eligible = new Map();
    const rows = items.filter(({ issue }) => issue?.seen.assignee_id === person && issue.status === 'open' &&
      !issue.waiting && isInScope(entry.issues[issue.id]?.record || {}, entry.follow));
    if (watch.rotateAt <= now && rows.length > MAX_ISSUES) {
      watch.offset = ((watch.offset || 0) + MAX_ISSUES) % rows.length;
      watch.rotateAt = now + INTERVAL;
    }
    watch.rotateAt ??= now + INTERVAL;
    const offset = rows.length > MAX_ISSUES ? (watch.offset || 0) % rows.length : 0;
    for (const row of rows.slice(offset).concat(rows.slice(0, offset)).slice(0, MAX_ISSUES)) {
      const { issue } = row;
      const record = entry.issues[issue.id].record;
      const previous = watch.issues.get(issue.id);
      const visibleThread = row.is_issue ? null : row.id;
      const rowVersion = row.is_issue ? null : row.updated_at;
      const sameRow = previous?.visibleThread === visibleThread && previous.rowVersion === rowVersion &&
        previous.issueVersion === record.updated_at;
      const candidate = sameRow ? previous : { id: issue.id, visibleThread, rowVersion, issueVersion: record.updated_at, next: 0 };
      eligible.set(issue.id, candidate);
      if (candidate.view) issue.handoff = candidate.view;
    }
    watch.issues = eligible;
    this.kick();
  }

  kick() {
    if (this.running || this.hub.closed) return this.running;
    const now = this.hub.now();
    const due = [];
    for (const [key, watch] of this.boards) {
      if (watch.until <= now) { this.forget(key); continue; }
      for (const candidate of watch.issues.values()) if (candidate.next <= now) due.push({ watch, candidate });
    }
    const batch = due.sort((a, b) => a.candidate.next - b.candidate.next).slice(0, BATCH);
    if (!batch.length) return;
    this.running = Promise.all(batch.map(({ watch, candidate }) => this.refresh(watch, candidate)))
      .finally(() => { this.running = null; });
    return this.running;
  }

  async refresh(watch, candidate) {
    const { item, workspace, person } = watch;
    const scope = { issue_id: candidate.id, workspace_id: workspace, assignee_id: person };
    const scheduled = candidate.next;
    let view;
    try {
      const linear = await selected(this.hub, item, scope.workspace_id, scope.assignee_id);
      const choices = await attachments(linear, scope);
      if (choices.length) {
        const live = await liveIssue(this.hub, item, scope, { board: true });
        const verified = await this.latest(item, live.linear, choices);
        if (verified) view = await this.check(item, live.entry, verified, candidate.visibleThread);
      }
    } catch (error) {
      if (!error.status && !error.kind) console.error('Linear handoff discovery failed');
      if (error.kind === 'busy' || error.kind === 'offline') view = candidate.view;
    }
    const now = this.hub.now();
    if (this.boards.get(item.key) !== watch || watch.until <= now ||
        watch.issues.get(candidate.id) !== candidate || candidate.next !== scheduled) return;
    candidate.view = view;
    candidate.next = now + INTERVAL;
  }

  async latest(item, linear, choices) {
    if (!choices.length) return;
    const receipts = await this.owner.receipts.records();
    const threads = new Map();
    const active = [];
    for (const row of choices) {
      const { thread_id, sender_id } = row.metadata;
      const saved = receipts[verificationKey(item.key, scopeOf({}, row))];
      // Only the local, settled pin excludes history. Linear metadata can be
      // edited and cannot establish that a pickup has landed.
      if (saved?.settled === true && saved.attachment.id === row.id &&
          saved.attachment.asset_url === row.asset_url && saved.attachment.sender_id === sender_id) {
        if (!threads.has(thread_id)) threads.set(thread_id, await threadOf(this.hub, thread_id));
        if (!keepLocalPickup(threads.get(thread_id), row)) continue;
      }
      active.push(row);
      if (active.length > BATCH) throw stale();
    }
    // Prefer the newest signed-off file by its export time.
    let newest, newestAt, tied = false;
    for (const row of active) {
      try {
        const exact = await exactBytes(linear, row);
        const exported = Date.parse(exact.file.exported_at);
        if (!newest || exported > newestAt) {
          newest = exact;
          newestAt = exported;
          tied = false;
        } else if (exported === newestAt) tied = true;
      } catch (error) { if (error.kind !== 'linear-mismatch') throw error; }
    }
    if (tied) throw stale();
    return newest;
  }

  async check(item, entry, exact, visibleThread) {
    const { row, bytes, file } = exact;
    const context = scopeOf(boardInput(item), row);
    const view = { pickup_id: pickupId(item.key, row), repository: file.repository, filename: handoffFileName(file.thread.title),
      from: entry.people.find(person => person.id === row.metadata.sender_id)?.name,
      size_bytes: bytes.length, shared_at: file.exported_at };
    try {
      await checkLocal(this.owner, context);
      const { thread, state } = await target(this.hub, item, entry, row, visibleThread);
      if (state === 'completed') {
        await liveIssue(this.hub, item, context.linear, { board: true });
        return;
      }
      const proof = await inspect(this.hub, item, context, thread, file);
      if (state === 'recover' && (!thread.handoff_op || proof.remote_tip !== file.head)) {
        const claim = thread.handoff_op?.claim_sha || thread._linear_handoff_pickup?.claim_sha;
        if (!await this.owner.receipts.claimProven(context, claim)) throw stale();
      } else {
        if (proof.remote_tip !== file.head || state === 'return' && proof.relation !== 'ahead' || row.metadata.pickup_claim_sha) throw stale();
        await this.unclaimed(context);
      }
      await liveIssue(this.hub, item, context.linear, { board: true });
      return { ...view, state };
    } catch (error) {
      if (!['repository-access', 'repository-mismatch', 'repository-unavailable'].includes(error.kind)) throw error;
      return { ...view, state: 'blocked', reason: error.message, reason_kind: error.kind,
        branch: file.branch, head: file.head.slice(0, 7) };
    }
  }

  async pickup(input) {
    const { item, linear } = await this.hub.linearBoard.scoped(input);
    const identity = linear?.identity();
    if (!identity) throw stale();
    const scope = { issue_id: input.issue, workspace_id: identity.workspace.id, assignee_id: identity.person.id };
    const visible = await this.hub.linearBoard.boardIssue(input, input.issue);
    const live = await liveIssue(this.hub, item, scope, { board: true });
    const candidate = this.boards.get(item.key)?.issues.get(input.issue);
    if (candidate) { candidate.view = undefined; candidate.next = 0; }
    const choices = await attachments(live.linear, scope);
    const requested = choices.find(row => pickupId(item.key, row) === input.pickup_id);
    if (!requested) throw stale();
    const visibleThread = visible.is_issue ? null : visible.id;
    // A completed replay addresses this export even when a newer attachment exists.
    const replaying = requested.metadata.thread_id === visibleThread &&
      (await target(this.hub, item, live.entry, requested, visibleThread)).state === 'completed';
    const exact = replaying ? await exactBytes(live.linear, requested) : await this.latest(item, live.linear, choices);
    if (!exact || pickupId(item.key, exact.row) !== input.pickup_id) throw stale();
    const view = await this.check(item, live.entry, exact, visibleThread);
    if (!view) return input.check_only ? { handoff: null } : { id: exact.file.thread.id, outcome: 'opened' };
    if (replaying) throw stale();
    if (candidate && this.boards.get(item.key)?.issues.get(input.issue) === candidate) {
      candidate.view = view;
      candidate.next = this.hub.now() + INTERVAL;
    }
    if (input.check_only) return { handoff: view };
    if (view.state === 'blocked') throw refuse('linear-access', 409, view.reason);
    if (typeof require('./handoff-import').prepareLinearPickup !== 'function') throw refuse('linear-access', 503, 'Native Linear pickup is unavailable.');
    const pin = { key: item.key, id: exact.row.id, digest: exact.row.metadata.sha256 };
    try {
      const result = await this.admission.run(pin, () => this.hub.importHandoff(exact.bytes, input.machine, input.project));
      if (result.id !== exact.file.thread.id) throw stale();
      return { id: result.id, outcome: result.outcome };
    } finally {
      // Import can change a return or recovery row without changing its board ID.
      this.boards.get(item.key)?.issues.delete(input.issue);
    }
  }

  async unclaimed(context) {
    const evidence = await this.owner.receipts.exportState(context);
    if (!evidence) throw unavailable();
    if (evidence.result !== 'head-available' || evidence.remote_tip !== context.head) throw stale();
  }

  async verify(context) {
    const item = await this.hub.linearBoard.project(context);
    const { linear } = await liveIssue(this.hub, item, context.linear);
    const related = (await attachments(linear, context.linear)).filter(row => row.metadata.thread_id === context.thread_id);
    const exact = await this.latest(item, linear, related);
    if (!exact || !matchesScope(context, exact.row.metadata) || exact.row.metadata.pickup_claim_sha) throw stale();
    const pin = this.admission.getStore();
    if (pin && (pin.key !== item.key || pin.digest !== context.digest || pin.id !== exact.row.id)) throw stale();
    const thread = await threadOf(this.hub, context.thread_id);
    if (thread && (await this.hub.linearBoard.project(thread)).key !== item.key) throw stale();
    const proof = await inspect(this.hub, item, context, thread, exact.file);
    if (proof.remote_tip !== context.head) throw stale();
    await this.unclaimed(context);
    await checkLocal(this.owner, context);
    const fresh = await liveIssue(this.hub, item, context.linear);
    const row = await fresh.linear.files.find({ issueId: exact.row.issue_id, assetUrl: exact.row.asset_url, attachmentId: exact.row.id });
    if (!row || row.updated_at !== exact.row.updated_at || !matchesScope(context, row.metadata)) throw stale();
    await this.owner.receipts.pin(item, context, exact.row);
    return true;
  }
}

module.exports = { Recipients, binding, boardInput, digestValue, exactBytes, liveIssue, matchesScope, same, sha, stale, transfer, verificationKey };

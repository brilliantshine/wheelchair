'use strict';

const { isDeepStrictEqual } = require('node:util');
const path = require('node:path');
const { appError, atomicWrite, readJson } = require('./state');
const { boardInput, exactBytes, liveIssue, matchesScope, sha, stale, transfer, verificationKey } = require('./linear-handoff-recipient');

const baseFields = ['wheelchair_handoff', 'workspace_id', 'issue_id', 'assignee_id', 'export_id', 'sender_id',
  'thread_id', 'sha256', 'head', 'branch', 'repository'];
const fields = (context, attachmentId, claim) => ({
  attachment_id: attachmentId,
  pickup_attachment_id: attachmentId,
  pickup_workspace_id: context.linear.workspace_id,
  pickup_issue_id: context.linear.issue_id,
  pickup_export_id: context.linear.export_id,
  pickup_assignee_id: context.linear.assignee_id,
  pickup_sha256: context.digest,
  pickup_head: context.head,
  pickup_claim_sha: claim
});

function receiptMatches(context, row, claim) {
  return sha(claim) && claim !== context.head &&
    Object.entries(fields(context, row.id, claim)).every(([key, value]) => row.metadata[key] === value);
}

function senderContext(attempt) {
  const { thread_id, workspace_id, issue_id, assignee_id, export_id, sha256: digest, metadata } = attempt;
  return { ...attempt.input, thread_id, head: metadata.head, branch: metadata.branch, repository: metadata.repository,
    linear: { workspace_id, issue_id, assignee_id, export_id }, digest };
}

class PickupReceipts {
  constructor(owner) {
    this.hub = owner.hub;
    this.file = path.join(this.hub.stateDir, 'linear', 'pickup-receipts.json');
    this.cursor = 0;
  }

  records() { return readJson(this.file, {}); }

  edit(key, update) {
    return this.hub.state.queued(this.file, async () => {
      const rows = await this.records();
      const changed = update(rows[key]);
      if (changed) await atomicWrite(this.file, JSON.stringify({ ...rows, [key]: changed }));
    });
  }

  async pin(item, context, row) {
    const key = verificationKey(item.key, context);
    const identity = { id: row.id, asset_url: row.asset_url, sender_id: row.metadata.sender_id };
    await this.edit(key, saved => {
      if (saved && !isDeepStrictEqual(saved.attachment, identity)) throw stale();
      if (!saved) return { context: { ...context, ...boardInput(item) }, attachment: identity };
    });
  }

  async queue(context) {
    if (!sha(context.claim_sha) || context.claim_sha === context.head) throw stale();
    const item = await this.hub.linearBoard.project(context);
    const key = verificationKey(item.key, context);
    await this.edit(key, saved => {
      if (!saved) throw appError(503, 'The verified Linear attachment identity is unavailable. Retry to finish the pickup.');
      if (saved.claim_sha && saved.claim_sha !== context.claim_sha) throw stale();
      if (!saved.claim_sha) return { ...saved, claim_sha: context.claim_sha };
    });
  }

  async evidence(context, request) {
    try {
      return await this.hub.client.handoff(context.machine, {
        project: context.project, thread_id: context.thread_id, branch: context.branch, ...request
      });
    } catch (error) {
      if (!error.status && !error.code) console.error('Linear handoff Git proof unavailable');
      return null;
    }
  }

  async exportState(context) {
    const { head, repository, branch, linear: { export_id } } = context;
    const state = await this.evidence(context, { action: 'export-state', head, repository, export_id, pre_push_remote_tip: null });
    return state?.export_id === export_id && state.branch === branch && state.head === head &&
      state.repository === repository && state.drained === true && sha(state.remote_tip) ? state : null;
  }

  async claimProven(context, claim) {
    if (!sha(claim) || claim === context.head) return false;
    const origin = await this.exportState(context);
    if (!origin || origin.remote_tip === context.head) return false;
    const evidence = await this.evidence(context, {
      action: 'claim-state', parent: context.head, sha: claim, pickup_digest: context.digest
    });
    return evidence?.result === 'landed' && evidence.drained === true && evidence.pickup_matches === true &&
      evidence.remote_tip === origin.remote_tip;
  }

  async canRemove(attempt) {
    if (attempt.undone) return true;
    const context = senderContext(attempt);
    const evidence = await this.exportState(context);
    return evidence?.result === 'head-available' && evidence.remote_tip === context.head;
  }

  async reconcile(owner, attempt, row, linear) {
    const claim = row.metadata.pickup_claim_sha;
    const context = senderContext(attempt);
    if (!receiptMatches(context, row, claim)) return;
    await exactBytes(linear, row);
    if (!await this.claimProven(context, claim)) return;
    await owner.recordPickup(attempt, owner.now());
  }

  async publish(key, saved) {
    const { context, attachment, claim_sha: claim } = saved;
    const item = await this.hub.linearBoard.project(context);
    let { linear } = await liveIssue(this.hub, item, context.linear, { afterClaim: true });
    const raw = await linear.files.find({ issueId: context.linear.issue_id, assetUrl: attachment.asset_url, attachmentId: attachment.id });
    if (!raw || !transfer(raw, context.linear.workspace_id, context.linear.issue_id, context.linear.assignee_id) ||
        !matchesScope(context, raw.metadata)) throw stale();
    const { row } = await exactBytes(linear, raw, attachment);
    if (!await this.claimProven(context, claim)) return;
    if (receiptMatches(context, row, claim)) {
      await this.edit(key, current => ({ ...current, settled: true }));
      return;
    }
    if (Object.keys(row.metadata).some(key => key.startsWith('pickup_'))) throw stale();
    let issue;
    ({ linear, issue } = await liveIssue(this.hub, item, context.linear, { afterClaim: true }));
    const assignee = issue.assignee_id ?? null;
    const prior = saved.guard;
    const nextGuard = async () => {
      const guard = { assignee, revision: (prior?.revision || 0) + 1, updatedAt: row.updated_at };
      await this.edit(key, current => ({ ...current, guard }));
      return guard;
    };
    const guard = prior || await nextGuard();
    const durableKey = `linear-handoff:pickup:${key}:${claim}:${guard.revision}`;
    const receipt = await linear.files.receipt(durableKey);
    if (receipt && receipt.status !== 'settled') return;
    if (receipt?.ok) {
      if (receipt.record?.id === row.id && receiptMatches(context, receipt.record, claim)) {
        await this.edit(key, current => ({ ...current, settled: true }));
      }
      return;
    }
    if (receipt || guard.assignee !== assignee || guard.updatedAt !== row.updated_at) {
      await nextGuard();
      return;
    }
    await linear.files.updateReceipt({
      key: durableKey, issueId: row.issue_id, assigneeId: assignee, assetUrl: row.asset_url, attachmentId: row.id,
      expectedUpdatedAt: row.updated_at, title: row.title, subtitle: row.subtitle ?? undefined,
      metadata: { ...Object.fromEntries(baseFields.map(field => [field, row.metadata[field]])), ...fields(context, row.id, claim) }
    });
  }

  async tick() {
    if (this.running) return this.running;
    this.running = this.work().finally(() => { this.running = null; });
    return this.running;
  }

  async work() {
    const pending = Object.entries(await this.records()).filter(([, entry]) => entry.claim_sha && !entry.settled);
    if (!pending.length) return;
    const offset = this.cursor % pending.length;
    const batch = pending.slice(offset).concat(pending.slice(0, offset)).slice(0, 4);
    this.cursor = (offset + batch.length) % pending.length;
    await Promise.all(batch.map(async ([key, entry]) => {
      try { await this.publish(key, entry); }
      catch (error) { if (!error.status && !error.kind) console.error('Linear pickup receipt upkeep failed'); }
    }));
  }
}

module.exports = { PickupReceipts };

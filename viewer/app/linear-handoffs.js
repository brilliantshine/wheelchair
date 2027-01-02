'use strict';

const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { appError, atomicWrite, readJson } = require('./state');
const handoff = require('./handoff');
const { bindingOf, contextUnavailable, exactSource, liveContext, obsolete, offerContext, sameOffer, stale, temporary } = require('./linear-handoff-context');
const { Recipients } = require('./linear-handoff-recipient');
const { PickupReceipts } = require('./linear-handoff-receipts');
const { matchesAttachment, publish, remove } = require('./linear-handoff-publication');

const since = attempt => ({ shared_at: attempt.shared_at, picked_up_at: attempt.picked_up_at });
const none = () => ({ state: 'none' });
const expectedFailure = error => contextUnavailable(error) || temporary(error) || ['conflict', 'not-found', 'not-allowed', 'upload-pending'].includes(error.kind) ||
  [400, 403, 404, 409, 413, 429, 500, 502, 503, 504].includes(error.status);
const reconnect = 'Reconnect the original Linear account and workspace to finish this handoff.';
const cancelled = 'This handoff is unavailable. Anyone who already has the file link may still have access.';
const absent = () => ({ attempts: {} });

class LinearHandoffs {
  constructor(hub, native = handoff) {
    this.hub = hub;
    this.native = native;
    this.file = path.join(hub.stateDir, 'linear', 'handoffs.json');
    this.running = new Map();
    this.cursor = 0;
    this.opens = new Map();
    this.recipients = new Recipients(this);
    this.receipts = new PickupReceipts(this);
    hub.linear.onWorkspaceLost?.(keys => this.workspaceLost(keys));
  }

  now() { return new Date(this.hub.now()).toISOString(); }

  records() { return readJson(this.file, {}); }

  async record(id) {
    const rows = await this.records();
    return Object.hasOwn(rows, id) ? rows[id] : absent();
  }

  // The journal lock never spans network I/O or takes a native thread lock.
  // Native Undo can invalidate publication even while a sender operation is waiting.
  edit(id, update) {
    return this.hub.state.queued(this.file, async () => {
      const records = { __proto__: null, ...await this.records() };
      const record = records[id] || absent();
      const result = update(record);
      if (result === false) return;
      records[id] = record;
      await atomicWrite(this.file, JSON.stringify(records));
      return result;
    });
  }

  async find(attempt) { return (await this.record(attempt.thread_id)).attempts[attempt.export_id]; }

  patch(attempt, fields) {
    return this.edit(attempt.thread_id, record => Object.assign(record.attempts[attempt.export_id], fields));
  }

  serial(id, work) {
    return this.hub.state.queued(JSON.stringify([this.file, id]), work);
  }

  async nativeUndone(id, exportId) {
    if (!exportId || !Object.hasOwn((await this.record(id)).attempts, exportId)) return;
    return this.edit(id, record => {
      const attempt = record.attempts[exportId];
      if (!attempt || attempt.undone) return false;
      Object.assign(attempt, { undone: true, invalidated: true, reason: null });
    });
  }

  async workspaceLost(keys) {
    const lost = new Set([].concat(keys));
    for (const key of lost) this.recipients.forget(key);
    const records = await this.records();
    for (const [id, record] of Object.entries(records)) {
      const affected = item => lost.has(item?.projectKey);
      if (!affected(record.preview) && !Object.values(record.attempts).some(affected)) continue;
      await this.edit(id, draft => {
        if (affected(draft.preview)) delete draft.preview;
        for (const attempt of Object.values(draft.attempts)) {
          if (affected(attempt) && needsUpkeep(attempt)) Object.assign(attempt, { invalidated: true, reason: reconnect });
        }
      });
    }
  }

  recordPickup(attempt, pickedUpAt) {
    return this.edit(attempt.thread_id, record => {
      const current = record.attempts[attempt.export_id];
      if (!current?.attachment_id || current.undone || current.removed || current.picked_up_at) return false;
      current.picked_up_at = pickedUpAt;
      current.reason = null;
      return true;
    });
  }

  verifyPickup(context) { return this.recipients.verify(context); }
  queuePickupReceipt(context) { return this.receipts.queue(context); }
  pickup(input) { return this.recipients.pickup(input); }

  async verifyReceipt(attempt, { linear }) {
    if (!attempt.attachment_id || attempt.undone || attempt.removed) return attempt;
    const row = await linear.files.find({ issueId: attempt.issue_id, assetUrl: attempt.assetUrl, attachmentId: attempt.attachment_id });
    if (matchesAttachment(attempt, row)) await this.receipts.reconcile(this, attempt, row, linear);
    return this.find(attempt);
  }

  async check(attempt) {
    const current = await this.find(attempt);
    const thread = await this.hub.thread(attempt.thread_id);
    if (!current || current.invalidated || thread.archived || thread.handoff_op) throw stale();
    const context = await liveContext(this.hub, attempt);
    if (context.assigneeId !== attempt.assignee_id || context.issue.trashed || context.issue.archived_at) throw stale();
    const observed = await offerContext(this.hub, thread);
    if (!exactSource(thread, attempt) && !sameOffer(observed?.offer, attempt)) throw stale();
    if (observed && !sameOffer(observed.offer, attempt)) throw stale();
    if (await obsolete(this.hub, attempt) || (await this.find(attempt)).invalidated) throw stale();
    return context;
  }

  async clearPreview(id, preview) {
    if (!preview) return;
    await this.edit(id, record => { delete record.preview; });
    await this.native.discardLinearPreview(this.hub, id, preview.export_id);
  }

  async preview(id, record, context) {
    let previous = record.preview;
    let value;
    if (previous) {
      try {
        const { export_id, sha256 } = previous;
        value = await this.native.readLinearPreview(this.hub, id, bindingOf(context.offer), { export_id, sha256 });
      }
      catch (error) {
        if (![404, 409, 410].includes(error.status)) throw error;
        await this.clearPreview(id, previous);
        previous = null;
      }
    }
    if (!value) value = await this.native.previewLinearExport(this.hub, id, bindingOf(context.offer));
    const live = await liveContext(this.hub, { ...context.offer, input: context.input });
    const observed = await offerContext(this.hub, await this.hub.thread(id));
    if (live.assigneeId !== context.offer.assignee_id || !sameOffer(observed?.offer, context.offer)) {
      await this.native.discardLinearPreview(this.hub, id, value.export_id);
      throw stale();
    }
    const preview_id = previous?.preview_id || randomUUID();
    await this.edit(id, draft => {
      draft.preview = { ...context.offer, projectKey: context.projectKey, preview_id, export_id: value.export_id, sha256: value.sha256 };
    });
    return { ...observed.display, filename: value.filename, preview_id, history: value.history, bytes: value.bytes.length, export: JSON.parse(value.bytes.toString('utf8')) };
  }

  async approve(id, record, context, previewId) {
    const preview = record.preview;
    if (preview?.preview_id !== previewId || !sameOffer(preview, context.offer)) throw stale();
    const { export_id, sha256 } = preview;
    const attempt = { ...context.offer, input: context.input, projectKey: context.projectKey, display: context.display, export_id, sha256 };
    const live = await liveContext(this.hub, attempt);
    if (live.assigneeId !== attempt.assignee_id) {
      await this.clearPreview(id, preview);
      throw stale();
    }
    try {
      const approved = await this.native.readLinearPreview(this.hub, id, bindingOf(attempt), { export_id, sha256 });
      attempt.display = { ...attempt.display, filename: approved.filename };
      if ((await liveContext(this.hub, attempt)).assigneeId !== attempt.assignee_id) throw stale();
    }
    catch (error) {
      if ([404, 409, 410].includes(error.status)) await this.clearPreview(id, preview);
      throw error;
    }
    await this.edit(id, draft => {
      if (draft.preview?.preview_id !== previewId) throw stale();
      delete draft.preview;
      draft.attempts[export_id] = attempt;
    });
    await this.advance(attempt, true);
  }

  activeAttempt(thread, record) {
    return Object.values(record.attempts).reverse().find(item => !item.undone && !item.abandoned &&
      thread.machine === item.input.machine && thread.project === item.input.project &&
      (exactSource(thread, item) || !item.removed && !item.picked_up_at));
  }

  // The native source can still be retrieved after a workspace disconnect. The
  // saved display text stays bound to its original signed-in project.
  async signedFor(attempt) {
    try {
      const linear = await this.hub.linear.forProject(attempt.input);
      const identity = linear.identity();
      return ['connected', 'trouble'].includes(linear.status().state) &&
        identity?.workspace.id === attempt.workspace_id && identity.person.id === attempt.sender_id;
    } catch (error) {
      if (!contextUnavailable(error)) throw error;
      return false;
    }
  }

  async view(id) {
    const thread = await this.hub.thread(id);
    const record = await this.record(id);
    const active = this.activeAttempt(thread, record);
    if (active) {
      const frozen = exactSource(thread, active);
      const can_undo = frozen && !active.picked_up_at && !active.ownership_pending;
      if (!await this.signedFor(active)) {
        if (!frozen) return none();
        return { state: active.picked_up_at ? 'picked_up' : 'cancelled', reason: reconnect, can_undo };
      }
      const { display, reason } = active;
      const unavailable = active.invalidated || thread.handoff_op?.kind === 'undo' ||
        Boolean(active.shared_at && !frozen) || await obsolete(this.hub, active);
      if (active.picked_up_at) return { ...display, state: 'picked_up', ...since(active) };
      if (unavailable) {
        const settlingPush = !frozen && Boolean(thread._handoff_exports?.[active.export_id]);
        return { ...display, state: 'cancelled', can_undo, retry: !active.removed && Boolean(reason),
          reason: settlingPush ? 'The assignment changed while GitHub was confirming the push. The saved export is kept for recovery.' : reason || cancelled };
      }
      if (active.shared_at) return { ...display, state: 'shared', ...since(active), can_undo, ...(reason ? { reason, retry: true } : {}) };
      return { ...display, state: 'publishing', reason: reason || 'Preparing the approved handoff for Linear.', can_undo, retry: Boolean(reason && !active.publish_refused) };
    }
    if (thread.handed_off || thread.handoff_op) return none();
    const context = await offerContext(this.hub, thread);
    if (!context) return none();
    const readiness = await this.native.linearReadiness(this.hub, id);
    if (readiness.closed) return none();
    if (sameOffer(record.dismissed, context.offer)) return { ...context.display, state: 'dismissed' };
    if (!readiness.ready) return { ...context.display, state: 'busy', reason: readiness.reason };
    return { ...context.display, state: 'ready' };
  }

  async get(id) {
    const result = await this.view(id);
    const record = await this.record(id);
    if (this.hub.now() >= (this.opens.get(id) || 0) &&
        (record.preview || Object.values(record.attempts).some(needsUpkeep))) {
      this.opens.set(id, this.hub.now() + 5000);
      this.schedule(id);
    }
    return result;
  }

  act(id, action, previewId) {
    return this.serial(id, async () => {
      const thread = await this.hub.thread(id);
      const record = await this.record(id);
      const active = this.activeAttempt(thread, record);
      if (action === 'retry' && active?.reason && !active.picked_up_at &&
          (!active.publish_refused || active.invalidated)) {
        await this.advance(active, true);
      }
      else if (action === 'undo' && active && !active.picked_up_at && exactSource(thread, active)) {
        const result = await this.hub.undoHandoff(id);
        if (result.outcome === 'undone') await this.nativeUndone(id, active.export_id);
      } else return this.offerAction(thread, record, action, previewId);
      return this.view(id);
    });
  }

  async offerAction(thread, record, action, previewId) {
    const { id } = thread;
    const context = await offerContext(this.hub, thread);
    if (record.preview && !sameOffer(record.preview, context?.offer)) {
      await this.clearPreview(id, record.preview);
      delete record.preview;
    }
    if (!context || thread.handed_off || thread.handoff_op || this.activeAttempt(thread, record)) throw stale();
    const readiness = await this.native.linearReadiness(this.hub, id);
    if (readiness.closed) throw stale();
    if (action === 'dismiss') {
      await this.clearPreview(id, record.preview);
      await this.edit(id, draft => { draft.dismissed = context.offer; });
    } else if (action === 'reopen') {
      await this.edit(id, draft => { delete draft.dismissed; });
    } else if (action === 'take_back') {
      const live = await liveContext(this.hub, { ...context.offer, input: context.input });
      if (live.assigneeId !== context.offer.assignee_id) throw stale();
      await this.hub.linearBoard.assign({ ...context.input, issue: context.offer.issue_id, assignee_id: context.offer.sender_id,
        seen: { assignee_id: live.assigneeId, state_id: live.issue.state_id, label_ids: live.issue.label_ids } });
    } else {
      if (!['preview', 'approve'].includes(action) || sameOffer(record.dismissed, context.offer)) throw stale();
      if (!readiness.ready) throw appError(409, readiness.reason);
      if (action === 'preview') return this.preview(id, record, context);
      await this.approve(id, record, context, previewId);
    }
    return this.view(id);
  }

  async advance(attempt, explicit = false) {
    try {
      const thread = await this.hub.thread(attempt.thread_id);
      const superseded = await obsolete(this.hub, attempt);
      if (superseded && !attempt.invalidated) attempt = await this.patch(attempt, { invalidated: true });
      const live = await liveContext(this.hub, attempt);
      attempt = await this.verifyReceipt(attempt, live);
      if (attempt.picked_up_at) return;
      const frozen = exactSource(thread, attempt);
      const pendingPush = thread._handoff_exports?.[attempt.export_id];
      if (live.assigneeId !== attempt.assignee_id || live.issue.trashed || live.issue.archived_at ||
          (attempt.shared_at && !frozen) || thread.archived) {
        attempt = await this.patch(attempt, { invalidated: true });
      }
      if (attempt.invalidated) {
        if (attempt.removed) return;
        if (pendingPush && !frozen) {
          const { export_id, sha256 } = attempt;
          const settled = await this.native.settleLinearExport?.(this.hub, thread.id, bindingOf(attempt), { export_id, sha256 });
          if (!['frozen', 'released'].includes(settled?.state)) throw appError(409, 'The earlier GitHub push is still unresolved.');
        }
        await remove(this, attempt);
      } else if (!attempt.shared_at && !thread.handoff_op) await publish(this, attempt);
      const current = await this.find(attempt);
      if (current.reason && !current.publish_refused) await this.patch(current, { reason: null });
    } catch (error) {
      if (!expectedFailure(error)) throw error;
      const thread = await this.hub.thread(attempt.thread_id);
      const current = await this.find(attempt);
      if (!current.invalidated && [404, 409, 410].includes(error.status) && !current.assetUrl &&
          !exactSource(thread, current) && !thread._handoff_exports?.[attempt.export_id]) {
        await this.patch(current, { abandoned: true });
        await this.native.discardLinearPreview(this.hub, thread.id, attempt.export_id);
        if (explicit) throw error;
        return;
      }
      const reason = contextUnavailable(error) ? reconnect : current.invalidated ? 'Waiting for the earlier handoff to settle. ' + cancelled :
        current.publishing_attachment ? 'Waiting for Linear to confirm the attachment. You can retry or undo the handoff.' :
          exactSource(thread, current) ? 'Linear has not confirmed the uploaded file. You can retry or undo the handoff.' :
            'The approved export is saved while GitHub confirms the push. You can retry the same export.';
      await this.patch(current, { reason });
    }
  }

  schedule(id) {
    if (this.hub.closed) return;
    if (this.running.has(id)) return this.running.get(id);
    const work = this.serial(id, async () => {
      const record = await this.record(id);
      if (record.preview) {
        const context = await offerContext(this.hub, await this.hub.thread(id));
        if (!sameOffer(context?.offer, record.preview)) await this.clearPreview(id, record.preview);
      }
      const pending = Object.values(record.attempts).filter(needsUpkeep);
      // Settle old attachments before any work on the latest attempt.
      for (const attempt of pending.slice(0, 4)) await this.advance(attempt);
    }).catch(() => console.error('Linear handoff upkeep failed')).finally(() => this.running.delete(id));
    this.running.set(id, work);
    return work;
  }

  async tick() {
    await Promise.all([this.tickSenders(), this.receipts.tick(), this.recipients.kick()]);
  }

  async tickSenders() {
    const records = await this.records();
    const ids = Object.keys(records).filter(id => records[id].preview || Object.values(records[id].attempts).some(needsUpkeep));
    for (const [id, after] of this.opens) if (after <= this.hub.now()) this.opens.delete(id);
    if (!ids.length) return;
    const offset = this.cursor % ids.length;
    const batch = ids.slice(offset).concat(ids.slice(0, offset)).slice(0, 4);
    this.cursor = (offset + batch.length) % ids.length;
    await Promise.all(batch.map(id => this.schedule(id)));
  }
}

function needsUpkeep(attempt) {
  return !attempt.abandoned && !attempt.removed && !attempt.picked_up_at;
}

module.exports = { LinearHandoffs };

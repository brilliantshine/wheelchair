'use strict';

const { createHash, randomBytes } = require('node:crypto');
const { collectNeeds, doneBoundary, resolveThreadStatus } = require('./status.js');
const completion = require('./completion-merges.js');
const { RETIRED_CARD_REASONS } = require('./stall-reasons.js');

const reasons = { permission_prompt: 'Permission needed', lead_restart: 'Restart lead' };
function waitCategory(reason) {
  if (/left out in Settings/i.test(reason || '')) return 'provider';
  if (/Settings → Models/i.test(reason || '')) return 'models';
  return 'other';
}
function waitText(category) {
  return category === 'provider' ? 'Provider is left out in Settings' : category === 'models' ? 'Check provider settings in Models' : 'Lead is waiting to start';
}

function mergeText(snapshot, earlier, stage) {
  const base = snapshot.prs.length > 1 ? 'Pull requests merged' : 'Pull request merged';
  if (!earlier) return base;
  const refs = snapshot.prs.map(({ pr_url }) => /^https:\/\/github\.com\/([^/\s]+\/[^/\s]+)\/pull\/(\d+)$/.exec(pr_url))
    .filter(Boolean).map(([, repo, number]) => `${repo}#${number}`).join(', ');
  return `${base} for earlier work${refs ? ` (${refs})` : ''}${stage ? ` · ${stage} now` : ''}`;
}

function deriveCompletionNotices(before, after, add) {
  if (after.package) return;
  const current = completion.canonical(after);
  const done = doneBoundary(after)?.card;
  const accepted = done?.id && !(before.cards || []).some(c => c.id === done.id);
  const previous = completion.canonical(before);
  for (const [identity, evidence] of Object.entries(after._completion_evidence || {})) {
    if (!evidence.merged || before._completion_evidence?.[identity]?.merged || evidence.historical) continue;
    if (current?.identity === identity && accepted) continue;
    if (completion.sameSnapshot(previous, evidence.snapshot) && completion.isMerged(before, previous)) continue;
    const status = resolveThreadStatus(after);
    const earlier = current?.identity !== identity || status.key !== 'merged';
    add(`merge:${identity}`, mergeText(evidence.snapshot, earlier, status.label));
  }
  if (accepted) {
    if (current && completion.isMerged(after, current)) add(`merge:${current.identity}`, mergeText(current, false));
    else add(`done:${done.id}`, 'Lead posted Done');
  }
}

const LIVE_FINISH = Symbol.for('wheelchair.packageLiveFinish');

function derivePackageNotices(before, after, add) {
  if (!after.package) return;
  const finishedAt = after.package.finished_at;
  if (!finishedAt) return;
  if (after[LIVE_FINISH] !== finishedAt) return;
  if (before?.package?.finished_at === finishedAt) return;
  if (after._package_reconcile?.restored_finish_at === finishedAt) return;
  add(`package-finish:${finishedAt}`, after.package.stopped_at ? 'Package stopped' : 'Package finished');
}

// Creation starts the first lead before it enqueues the first user message.
function firstStart(thread, session) {
  const leads = (thread.sessions || []).filter(s => s.role === 'lead');
  const userQueued = Object.values(thread.queues || {}).some(queue => Array.isArray(queue) && queue.some(m => m.source === 'user'))
    || (thread.sessions || []).some(s => (s.queue || []).some(m => m.source === 'user'))
    || (thread.sent || []).some(m => m.source === 'user');
  return leads[0] === session && leads.length === 1 && !userQueued && !thread.stub && !thread.imported;
}

function derive(before, after, enabled, now) {
  const old = before || {};
  const saved = Array.isArray(old._assistant_notices) ? old._assistant_notices : [];
  const entries = saved.slice();
  const ids = new Set(entries.map(n => n.id));
  const episode = { ...(old._assistant_notice_episodes || {}) };
  const add = (key, text) => {
    const id = createHash('sha256').update(JSON.stringify([after.id, key])).digest('hex');
    if (!enabled || ids.has(id)) return;
    ids.add(id); entries.push({ type: 'notice', id, at: new Date(now).toISOString(), text, thread: after.id, title: after.title || 'Untitled thread', project: after.project || null });
  };
  if (before && !after.assistant && !after.project_lead && !after.archived && !after.handed_off && !old.handed_off && !old.handoff_op && !after.handoff_op && !(after.stub && !(after.sessions || []).length)) {
    deriveCompletionNotices(old, after, add);
    derivePackageNotices(old, after, add);
    const previousNeeds = new Set(collectNeeds(old).map(n => n.card_id));
    const newNeeds = collectNeeds(after).filter(n => n.card_id && !previousNeeds.has(n.card_id));
    const signInWaitSessions = new Set();
    const otherNeeds = [];
    for (const need of newNeeds) {
      if (episode[`need:${need.card_id}`]) continue;
      const card = (after.cards || []).find(c => c.id === need.card_id);
      if (RETIRED_CARD_REASONS.has(card?.reason)) continue;
      if (card?.blocker_type === 'sign_in') {
        if (enabled) episode[`need:${need.card_id}`] = true;
        if (card.waiting_session) signInWaitSessions.add(card.waiting_session);
        add(`need:${need.card_id}`, card.body || need.title);
        continue;
      }
      if (card?.waiting_session && card?.blocker_type) {
        const key = `blocker:${card.waiting_session}:${card.blocker_type}`;
        if (episode[key]) continue;
        if (enabled) episode[key] = true;
      }
      otherNeeds.push(need);
    }
    if (otherNeeds.length) {
      if (enabled) for (const need of otherNeeds) episode[`need:${need.card_id}`] = true;
      const first = otherNeeds[0], card = (after.cards || []).find(c => c.id === first.card_id);
      add(`needs:${otherNeeds.map(n => n.card_id).sort().join(':')}`, `${reasons[card?.reason] || first.title}${otherNeeds.length > 1 ? ` and ${otherNeeds.length - 1} more` : ''}`);
    }
    const previous = new Map((old.sessions || []).map(s => [s.name, s]));
    for (const session of after.sessions || []) {
      if (session.role !== 'lead' || !session.name) continue;
      const prior = previous.get(session.name);
      if (session.status === 'waiting') {
        const category = waitCategory(session.waiting_reason);
        if (prior?.status !== 'waiting') {
          if (!(category === 'other' && signInWaitSessions.has(session.name))) add(`wait:${session.name}:${category}`, waitText(category));
        } else if (category !== 'other' && category !== waitCategory(prior.waiting_reason)) add(`wait:${session.name}:${category}`, waitText(category));
      }
      if (firstStart(after, session) && session.status === 'failed' && !session.live && (prior?.status !== 'failed' || prior?.live)) add(`failed:${session.name}`, session.unanswered_start ? "Couldn't confirm the lead started" : "Lead couldn't start");
    }
  }
  after._assistant_notices = entries;
  after._assistant_notice_episodes = episode;
}

const VALID_THREAD_ID = /^[a-z0-9][a-z0-9-]*$/;

function normalizeNoticeEntries(threadId, raw) {
  if (!Array.isArray(raw) || !raw.length) return [];
  return raw.map((entry) => Object.freeze({ ...entry, thread: threadId }));
}

function noticeEntriesEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) return false;
  }
  return true;
}

function compareNotices(a, b) {
  return String(a.at || '').localeCompare(String(b.at || ''))
    || String(a.id || '').localeCompare(String(b.id || ''))
    || String(a.thread || '').localeCompare(String(b.thread || ''));
}

/** Write-driven index of persisted assistant notices across source threads. */
class NoticeIndex {
  constructor() {
    this.seeded = false;
    this.version = 0;
    this.byThread = new Map();
    this._sorted = null;
    this._activeSeed = null;
    this.epoch = randomBytes(16).toString('hex');
    this.journal = [];
    this.journalLimit = 256;
  }

  revision() { return this.seeded ? `${this.epoch}:${this.version}` : null; }

  record(before, after) {
    const old = new Map(before.map(n => [n.id, n]));
    const current = new Map(after.map(n => [n.id, n]));
    const changed = after.filter(n => JSON.stringify(old.get(n.id)) !== JSON.stringify(n));
    const removed = before.filter(n => !current.has(n.id)).map(n => n.id);
    this.version += 1;
    this.journal.push({ version: this.version, changed, removed });
    if (this.journal.length > this.journalLimit) this.journal.shift();
    this._sorted = null;
  }

  isReady() {
    return this.seeded;
  }

  beginSeed() {
    const token = { touched: new Set(), seen: new Set() };
    this._activeSeed = token;
    this.seeded = false;
    this._sorted = null;
    return token;
  }

  seedThread(token, thread) {
    if (!token || this._activeSeed !== token) return false;
    if (!thread || !VALID_THREAD_ID.test(thread.id)) return false;
    token.seen.add(thread.id);
    if (token.touched.has(thread.id)) return false;
    const entries = normalizeNoticeEntries(thread.id, thread._assistant_notices);
    if (entries.length) this.byThread.set(thread.id, Object.freeze(entries));
    else this.byThread.delete(thread.id);
    return true;
  }

  finishSeed(token) {
    if (!token || this._activeSeed !== token) return false;
    for (const id of [...this.byThread.keys()]) {
      if (!token.seen.has(id) && !token.touched.has(id)) {
        this.byThread.delete(id);
      }
    }
    this._activeSeed = null;
    this.seeded = true;
    this.epoch = randomBytes(16).toString('hex');
    this.journal = [];
    this.version += 1;
    this._sorted = null;
    return true;
  }

  abortSeed(token) {
    if (token && this._activeSeed === token) {
      this._activeSeed = null;
    }
  }

  async seedFrom(threadsIterable) {
    const token = this.beginSeed();
    try {
      for await (const thread of threadsIterable || []) {
        this.seedThread(token, thread);
      }
      return this.finishSeed(token);
    } catch (error) {
      this.abortSeed(token);
      throw error;
    }
  }

  seed(threads) {
    const token = this.beginSeed();
    for (const thread of threads || []) {
      this.seedThread(token, thread);
    }
    this.finishSeed(token);
  }

  onThreadWrite(thread) {
    if (!thread || !VALID_THREAD_ID.test(thread.id)) return false;
    if (this._activeSeed) this._activeSeed.touched.add(thread.id);
    const next = normalizeNoticeEntries(thread.id, thread._assistant_notices);
    const prev = this.byThread.get(thread.id) || [];
    if (noticeEntriesEqual(prev, next)) return false;
    if (next.length) this.byThread.set(thread.id, Object.freeze(next));
    else this.byThread.delete(thread.id);
    this.record(prev, next);
    return true;
  }

  onThreadDelete(id) {
    if (this._activeSeed && VALID_THREAD_ID.test(id)) this._activeSeed.touched.add(id);
    const previous = this.byThread.get(id);
    if (!this.byThread.delete(id)) return false;
    this.record(previous, []);
    return true;
  }

  invalidate() {
    this._activeSeed = null;
    this.seeded = false;
    this.byThread.clear();
    this.epoch = randomBytes(16).toString('hex');
    this.journal = [];
    this._sorted = null;
    this.version += 1;
  }

  list() {
    if (this._sorted) return this._sorted;
    const all = [];
    for (const entries of this.byThread.values()) all.push(...entries);
    all.sort(compareNotices);
    this._sorted = Object.freeze(all);
    return this._sorted;
  }
}

function createNoticeIndex() {
  return new NoticeIndex();
}

module.exports = { NoticeIndex, createNoticeIndex, derive, firstStart };

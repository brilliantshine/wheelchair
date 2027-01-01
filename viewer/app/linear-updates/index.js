'use strict';

const { Store, runOf } = require('../linear-board/store');
const rounds = require('../rounds');
const { special } = require('../assistant');
const { scope, ensureRun, entryKey } = require('./runs');

function needs(entry, thread, run) {
  if (scope(entry, thread) !== 'saved' || run?.unlinked || rounds.imported(thread)) return [];
  const result = [];
  const linked = entry.links[thread.id];
  if (!run?.issue_id && !(linked && (linked.round || 1) === rounds.number(thread))) {
    for (const field of ['title', 'description']) if (!Object.hasOwn(run?.text || {}, field)) result.push(field);
  }
  if (!run?.summary) result.push('summary');
  return result;
}

function runStep(thread, round, planStatus, run, members = new Map()) {
  const steps = require('./steps');
  if (round < rounds.number(thread)) {
    const saved = (thread.rounds || []).find(value => value.n === round);
    return saved ? { step: 'Merged', prs: (saved.prs || []).map(pr => pr.pr_url).filter(Boolean) } : null;
  }
  const packages = require('../packages');
  if (thread.package) {
    const pkg = thread.package, closing = packages.closingCard(thread);
    const states = packages.itemStates(thread, members);
    return { step: steps.packageStep({ finished: Boolean(closing), abandoned: closing?.abandoned, stopped: pkg.stopped_at,
      archived: thread.archived, blocked: run?.blocked, confirmed: Boolean(pkg.confirmed_rev) }),
    prs: [], parts: states.length ? { merged: states.filter(item => item.state === 'merged').length, total: states.length } : undefined };
  }
  const status = require('../status');
  const stage = thread.package_of ? packages.memberStage(thread, planStatus).key : status.resolveThreadStatus(thread, planStatus).key;
  const boundary = status.doneBoundary(thread);
  const prs = boundary?.prs?.map(pr => pr.pr_url).filter(Boolean) || (boundary?.pr_url ? [boundary.pr_url] : []);
  return { step: steps.stepOf({ stage, archived: thread.archived, blocked: run?.blocked }), prs };
}

function earlierPending(entry, thread) {
  return Object.entries(entry.updates.runs[thread.id] || {}).some(([n, run]) =>
    Number(n) < rounds.number(thread) && run.issue_id && !run.unlinked &&
    (!run.finished || !run.told.merged || !run.status.body?.startsWith('**Merged**') ||
      entry.updates.outbox.some(row => row.owner?.thread === thread.id && row.owner.round === Number(n) && row.handed === false)));
}

class LinearUpdates {
  constructor(hub) {
    this.hub = hub;
    this.pending = new Set();
    this.visited = new Set();
    this.running = null;
    this.closed = false;
    hub.linear.onSettled('updates:', result => require('./outbox').settle(this, result));
  }

  async sessionField(thread) {
    if (special(thread) || !thread.project) return undefined;
    const owner = this.hub.linearBoard;
    const key = await entryKey(this.hub, thread);
    if (!key) return undefined;
    const entry = await owner.store.get(key);
    if (!entry?.on || !entry.updates?.since) return undefined;
    const run = runOf(entry, thread.id, rounds.number(thread));
    const link = entry.links[thread.id];
    const id = run?.unlinked && !link ? null : ((link?.round || 1) === rounds.number(thread) && link?.issue_id) || run?.issue_id;
    const saved = id && require('../linear-board/changes').savedIssue(entry, id)?.record;
    return { issue: id ? { identifier: saved?.identifier || null, url: saved?.url || null, made_here: Boolean(run?.issue_id === id && run?.made_here) } : null,
      needs: needs(entry, thread, run), parts_missing: this.partsMissing(entry, thread, run), blocked: run?.blocked || null };
  }

  threadChanged(thread, previous) {
    const fields = ['cards', 'archived', 'round', 'package', 'handed_off'];
    const firstLead = value => value.sessions?.find(session => session.role === 'lead')?.created_at;
    if (!previous || firstLead(thread) !== firstLead(previous) || fields.some(field => !require('node:util').isDeepStrictEqual(thread[field], previous[field]))) this.soon(thread.id);
  }

  soon(id) {
    if (this.closed) return;
    this.visited.delete(id);
    this.pending.add(id);
    if (!this.scheduled) this.scheduled = setImmediate(() => {
      this.scheduled = null;
      this.start(false);
    });
  }

  tick() { return this.start(true); }

  start(full) {
    if (this.closed) return Promise.resolve();
    if (full) this.fullPending = true;
    if (this.running) return this.running;
    this.running = (async () => {
      while (!this.closed && (this.fullPending || this.pending.size)) {
        const all = this.fullPending;
        this.fullPending = false;
        const ids = [...this.pending];
        this.pending.clear();
        await this.pass(all ? null : ids, new Set(ids));
      }
    })().catch(() => console.error('Linear updates pass failed')).finally(() => {
      this.running = null;
      if (!this.closed && (this.fullPending || this.pending.size)) this.start(false);
    });
    return this.running;
  }

  async pass(ids, requested = new Set()) {
    const owner = this.hub.linearBoard;
    const data = await owner.store.load();
    const enabled = new Set(Object.entries(data.projects).filter(([, entry]) => entry.on && entry.updates?.since).map(([key]) => key));
    if (!enabled.size) return;
    const threads = ids ? await Promise.all(ids.map(id => this.hub.threadSnapshot(id).catch(() => { this.visited.delete(id); return null; }))) : await this.hub.allThreads();
    for (const [key, entry] of Object.entries(data.projects)) {
      if (!enabled.has(key)) continue;
      const item = { key, machine: entry.machine, path: entry.path };
      for (const row of entry.updates.outbox) {
        try {
          if (row.handed !== false || !['status', 'moment'].includes(row.slot)) {
            await this.handOver(item, row);
            continue;
          }
          const thread = await this.hub.threadSnapshot(row.owner.thread || row.owner.coordinator)
            .catch(error => { if (error.status === 404) return null; throw error; });
          if (!thread || thread.handed_off) await this.handOver(item, row);
          else if (special(thread) || (scope(entry, thread) !== 'saved' && (row.owner.round || 1) >= rounds.number(thread))) {
            await owner.store.change(key, draft => {
              const index = draft.updates.outbox.findIndex(value => value.key === row.key && value.handed === false);
              if (index < 0) return Store.NO_CHANGE;
              draft.updates.outbox.splice(index, 1);
            });
          }
        } catch { console.error('Linear updates: outbox sweep failed'); }
      }
    }
    const boards = new Map();
    for (const thread of threads.filter(Boolean)) {
      try {
        const key = await entryKey(this.hub, thread);
        if (!enabled.has(key)) continue;
        const item = await owner.project({ machine: thread.machine, project: thread.project });
        const initial = data.projects[key];
        if (!ids && !requested.has(thread.id) && this.visited.has(thread.id) && this.settled(initial, thread)) continue;
        await this.visit(thread, item, boards);
        this.visited.add(thread.id);
      } catch { this.visited.delete(thread.id); console.error('Linear updates: thread pass failed'); }
    }
  }

  settled(entry, thread) {
    const round = rounds.number(thread), runs = entry.updates.runs[thread.id] || {};
    const run = runs[round], link = entry.links[thread.id];
    if (!run?.issue_id || run.unlinked || link?.issue_id !== run.issue_id || (link.round || 1) !== round) return false;
    if (entry.updates.outbox.some(row => row.owner?.thread === thread.id || row.owner?.coordinator === thread.id)) return false;
    if (earlierPending(entry, thread)) return false;
    const step = runStep(thread, round, null, run)?.step;
    if (step === 'Stopped' && run.status.body?.startsWith('**Stopped**')) return true;
    if (step === 'Finished') return Boolean(run.finished && run.status.body?.startsWith('**Finished**'));
    return Boolean(step === 'Merged' && run.finished && run.told.merged && run.status.body?.startsWith('**Merged**'));
  }

  async handOver(item, row) {
    try { await require('./outbox').handOver(this, item, row); }
    catch { console.error('Linear updates: outbox handover failed'); }
  }

  waitForEarlierLink(thread, entry) {
    const link = entry.links[thread.id];
    return Boolean(link && (link.round || 1) < rounds.number(thread));
  }

  due(thread, entry, run, coordinator = null) {
    return !run?.issue_id && !entry.links[thread.id] && !run?.unlinked && !run?.create_refused &&
      !rounds.imported(thread) && !thread.archived && run?.text.title && run?.summary &&
      !this.packageParent(thread, entry, coordinator).waiting && !this.waitForEarlierLink(thread, entry);
  }

  async visit(snapshot, item, boards) {
    const hub = this.hub, owner = hub.linearBoard;
    const initial = await owner.store.get(item.key);
    if (scope(initial, snapshot) !== 'saved') {
      if (!special(snapshot) && !snapshot.handed_off && initial?.on && initial.updates?.since) await this.visitEarlier(snapshot, item);
      return;
    }
    const coordinator = snapshot.package_of && snapshot.package_item ? await hub.threadSnapshot(snapshot.package_of).catch(error => { if (error.status === 404) return null; throw error; }) : null;
    if (coordinator) await this.partStarted(snapshot.package_of, snapshot.package_item, snapshot.id);
    const archivedRun = runOf(initial, snapshot.id, rounds.number(snapshot));
    const priorPending = earlierPending(initial, snapshot);
    if (snapshot.archived && !priorPending && !archivedRun?.issue_id && !initial.links[snapshot.id]) return;
    const views = require('../views');
    snapshot = await views.noticePlan(hub, snapshot);
    const planStatus = await views.currentStatus(hub, snapshot, { list: true });
    const existing = runOf(initial, snapshot.id, rounds.number(snapshot));
    const link = initial.links[snapshot.id];
    const matching = (link?.round || 1) === rounds.number(snapshot) ? link?.issue_id : null;
    const reminderDue = this.reminderDue(snapshot, initial, existing, planStatus);
    const earlier = Object.entries(initial.updates.runs[snapshot.id] || {}).some(([n, run]) => Number(n) < rounds.number(snapshot) && run.issue_id && !run.unlinked);
    if (existing && (existing.issue_id || null) === (matching || null) && !existing.issue_id && !earlier && !this.due(snapshot, initial, existing, coordinator) && !reminderDue) return;
    let local = null;
    if (this.due(snapshot, initial, existing, coordinator) && owner.newIssueTeam(initial)) {
      if (!boards.has(item.key)) boards.set(item.key, require('../boards').getLocalBoard(hub, { machine: item.machine, project: item.path }));
      local = await boards.get(item.key);
    }
    const members = new Map(await Promise.all((snapshot.package?.items || []).filter(part => part.thread).map(async part =>
      [part.thread, await hub.threadSnapshot(part.thread).catch(error => { if (error.status === 404) return null; throw error; })])));
    let created;
    const finishes = new Set();
    await hub.withThread(snapshot.id, async () => {
      const thread = await hub.thread(snapshot.id);
      await owner.store.change(item.key, draft => {
        if (scope(draft, thread) !== 'saved') return Store.NO_CHANGE;
        const before = JSON.stringify(draft.updates);
        const run = ensureRun(draft, thread);
        for (const part of thread.package?.items || []) {
          const member = part.thread && members.get(part.thread);
          if (member?.package_of === thread.id && member.package_item === part.id) require('./parts').moveStarted(draft, thread.id, part.id, member);
        }
        if (local && this.due(thread, draft, run, coordinator)) {
          const team = owner.newIssueTeam(draft);
          if (team && local.items.some(row => row.id === thread.id)) {
            created = require('../linear-board/actions').reserveCreate(owner, draft, local, {
              target: { thread: thread.id, round: rounds.number(thread) }, team_id: team,
              parent_id: this.packageParent(thread, draft, coordinator).id,
              title: run.text.title, description: require('./steps').describe({ description: run.text.description, summary: run.summary, suffix: run.suffix })
            });
            run.issue_id = created;
            run.made_here = true;
          }
        }
        for (const id of require('./parts').cancelRemoved(draft, thread)) finishes.add(id);
        for (const id of require('./parts').reserveParts(owner, draft, thread, run)) finishes.add(id);
        this.reword(draft, thread, run);
        for (const [part, record] of Object.entries(draft.updates.parts[thread.id] || {})) {
          if (!record.cancelled) this.rewordRecord(draft, { coordinator: thread.id, item: part }, record);
        }
        this.updateRun(draft, thread, run, rounds.number(thread), planStatus, finishes, members);
        for (const [n, prior] of Object.entries(draft.updates.runs[thread.id] || {})) {
          if (Number(n) >= rounds.number(thread)) continue;
          this.updateRun(draft, thread, prior, Number(n), planStatus, finishes);
        }
        if (!created && !finishes.size && JSON.stringify(draft.updates) === before) return Store.NO_CHANGE;
      });
      await this.remind(thread, item, planStatus);
    });
    const current = await owner.store.get(item.key);
    for (const row of current.updates.outbox.filter(row => (row.owner.thread === snapshot.id || row.owner.coordinator === snapshot.id))) await this.handOver(item, row);
    if (created) finishes.add(created);
    for (const id of finishes) await require('../linear-board/changes').handOver(owner, item, id);
  }

  async visitEarlier(snapshot, item) {
    const hub = this.hub, owner = hub.linearBoard, finishes = new Set();
    const entry = await owner.store.get(item.key);
    if (!earlierPending(entry, snapshot)) return;
    await hub.withThread(snapshot.id, async () => {
      const thread = await hub.thread(snapshot.id);
      if (special(thread) || thread.handed_off) return;
      await owner.store.change(item.key, draft => {
        if (!draft.on || !draft.updates?.since) return Store.NO_CHANGE;
        const before = JSON.stringify(draft.updates);
        for (const [n, prior] of Object.entries(draft.updates.runs[thread.id] || {})) {
          if (Number(n) < rounds.number(thread)) this.updateRun(draft, thread, prior, Number(n), null, finishes);
        }
        if (!finishes.size && JSON.stringify(draft.updates) === before) return Store.NO_CHANGE;
      });
    });
    const current = await owner.store.get(item.key);
    for (const row of current.updates.outbox.filter(row => row.owner.thread === snapshot.id)) await this.handOver(item, row);
    for (const id of finishes) await require('../linear-board/changes').handOver(owner, item, id);
  }

  updateRun(draft, thread, run, round, planStatus, finishes, members) {
    if (!run.issue_id || run.unlinked) return;
    const state = runStep(thread, round, planStatus, run, members);
    if (!state?.step) {
      for (const slot of ['status', 'moment']) require('./outbox').discardUnsent(draft, { thread: thread.id, round }, run.issue_id, slot);
      return;
    }
    const body = require('./steps').statusBody({ ...state, summary: run.summary, blocked: run.blocked });
    this.keyMoments(draft, thread, run, state, round);
    if (this.finishRun(draft, run, state.step, { thread: thread.id, round })) finishes.add(run.issue_id);
    if (body !== run.status.body) require('./outbox').reserve(draft, { thread: thread.id, round }, 'status', run.issue_id,
      { op: run.status.comment_id ? 'updateComment' : 'createComment', input: { ...(run.status.comment_id ? { comment_id: run.status.comment_id } : {}), body } });
    else require('./outbox').discardUnsent(draft, { thread: thread.id, round }, run.issue_id, 'status');
  }

  partsMissing(entry, thread, run) {
    const stopped = thread.package && runStep(thread, rounds.number(thread), null, run).step === 'Stopped';
    return require('./parts').missing(entry, thread, run, stopped);
  }

  reminderDue(thread, entry, run, planStatus) {
    const lead = require('../lead-recipient').currentLiveLead(thread);
    const { step } = runStep(thread, rounds.number(thread), planStatus, run);
    if (!lead || !step) return false;
    const issue = !run?.reminded.issue && needs(entry, thread, run).length;
    const pkg = thread.package;
    const parts = pkg?.rev && pkg.rev === pkg.confirmed_rev && run?.reminded.parts_rev !== pkg.rev && this.partsMissing(entry, thread, run).length;
    return Boolean(issue || parts);
  }

  async remind(thread, item, planStatus) {
    const hub = this.hub, store = hub.linearBoard.store;
    const entry = await store.get(item.key), round = rounds.number(thread);
    const run = runOf(entry, thread.id, round);
    if (!run || !this.reminderDue(thread, entry, run, planStatus)) return;
    const lead = require('../lead-recipient').currentLiveLead(thread);
    if (!lead) return;
    const fields = needs(entry, thread, run);
    if (!run.reminded.issue && fields.length) {
      await hub.enqueue(thread, lead.name, `[wc:from app] Please send an issue card with: ${fields.join(', ')}.`, 'app', false, { deliver: false });
      await store.change(item.key, draft => {
        const current = runOf(draft, thread.id, round);
        if (!current || current.reminded.issue) return Store.NO_CHANGE;
        current.reminded.issue = true;
      });
    }
    const pkg = thread.package, missing = this.partsMissing(entry, thread, run);
    if (pkg?.rev && pkg.rev === pkg.confirmed_rev && run.reminded.parts_rev !== pkg.rev && missing.length) {
      await hub.enqueue(thread, lead.name, `[wc:from app] Please send an issue card with titles and descriptions for parts: ${missing.join(', ')}.`, 'app', false, { deliver: false });
      await store.change(item.key, draft => {
        const current = runOf(draft, thread.id, round);
        if (!current || current.reminded.parts_rev === pkg.rev) return Store.NO_CHANGE;
        current.reminded.parts_rev = pkg.rev;
      });
    }
    await hub.deliver(thread, lead.name);
  }

  async clearBlocked(thread) {
    if (!thread.project || special(thread)) return;
    const owner = this.hub.linearBoard;
    const key = await entryKey(this.hub, thread);
    if (!key) return;
    await owner.store.change(key, draft => {
      const run = runOf(draft, thread.id, rounds.number(thread));
      if (!run?.blocked) return require('../linear-board/store').Store.NO_CHANGE;
      run.blocked = null;
    });
  }

  finishRun(draft, run, step, owner) {
    const issue = draft.issues[run.issue_id]?.record;
    if (!issue) return false;
    const changes = require('../linear-board/changes');
    const state = draft.states.find(value => value.id === issue.state_id);
    const status = require('../linear-board/match').issueStatus(issue, state);
    if (status === 'deleted') return false;
    const finished = status === 'done' || status === 'cancelled';
    if (step === 'Merged' || step === 'Finished') {
      if (run.finished) return false;
      if (finished) { run.finished = { state_id: issue.state_id }; return false; }
      if (run.finish_refused || draft.problems[run.issue_id]?.some(problem => problem.field === 'finish')) return false;
      const target = draft.states.some(value => value.team_id === issue.team_id && value.type === 'completed');
      if (!target) { run.finished = { state_id: null }; return false; }
      const pending = draft.changes[run.issue_id];
      if (pending?.sending?.wishes.finish || pending?.waiting?.wishes.finish) return false;
      changes.finish(draft, run.issue_id, 'completed', { run: owner });
      return true;
    }
    delete run.finish_refused;
    changes.cancelWaitingFinish(draft, run.issue_id, owner);
    if (run.finished) {
      const expected = run.finished.state_id;
      run.finished = null;
      if (expected && issue.state_id === expected) {
        changes.finish(draft, run.issue_id, 'started', { state_id: expected });
        return true;
      }
    }
    return false;
  }

  reword(draft, thread, run) {
    if (!run.made_here || !run.issue_id || run.unlinked) return;
    this.rewordRecord(draft, { thread: thread.id, round: rounds.number(thread) }, run);
  }

  rewordRecord(draft, owner, run) {
    if (!run.issue_id) return;
    for (const field of ['title', 'description']) {
      const value = field === 'title' ? run.text.title : require('./steps').describe({ description: run.text.description, summary: run.summary, suffix: run.suffix });
      if (!value || run.hands_off.includes(field) || value === run.tried[field] || !Object.hasOwn(run.linear, field)) continue;
      require('./outbox').reserve(draft, owner, field, run.issue_id,
        { op: 'updateIssue', input: { [field]: value }, expect: { [field]: run.linear[field] } });
    }
  }

  keyMoments(draft, thread, run, state, round = rounds.number(thread)) {
    const { step, prs } = state, told = run.told;
    if (step !== 'Blocked') told.blocked = false;
    const ready = step === 'Pull request ready' ? prs.filter(url => !told.ready.includes(url)) : [];
    const moment = step === 'Merged' && !told.merged ? 'merged'
      : step === 'Blocked' && !told.blocked ? 'blocked'
        : ready.length ? 'ready' : null;
    const owner = { thread: thread.id, round }, outbox = require('./outbox');
    if (!moment) {
      outbox.discardUnsent(draft, owner, run.issue_id, 'moment');
      return;
    }
    const words = require('./steps');
    const body = moment === 'merged' ? words.mergedBody({ prs }) : moment === 'blocked'
      ? words.blockedBody({ reason: run.blocked }) : words.readyBody({ prs: ready, summary: run.summary });
    outbox.reserve(draft, owner, 'moment', run.issue_id,
      { op: 'createComment', input: { body } }, moment, ready);

  }

  recordResult(record, row, result) {
    if (result.kind === 'workspace-changed') return;
    if (['title', 'description'].includes(row.slot)) {
      record.tried[row.slot] = row.request.input[row.slot];
      if (result.ok) record.linear[row.slot] = result.record[row.slot];
      else if (result.kind === 'conflict' && !record.hands_off.includes(row.slot)) record.hands_off.push(row.slot);
      return;
    }
    if (row.slot !== 'status') return;
    record.status.body = row.request.input.body;
    if (result.ok) record.status.comment_id = result.id;
    else if (row.request.op === 'updateComment' && ['not-found', 'not-allowed'].includes(result.kind)) record.status.comment_id = null;
  }

  async partStarted(coordinatorId, itemId, threadId) {
    const coordinator = await this.hub.threadSnapshot(coordinatorId);
    if (!coordinator.package?.items.some(item => item.id === itemId && item.thread === threadId)) return;
    const member = await this.hub.threadSnapshot(threadId);
    if (member.package_of !== coordinatorId || member.package_item !== itemId) return;
    const key = await entryKey(this.hub, coordinator);
    if (!key) return;
    let moved = false;
    await this.hub.linearBoard.store.change(key, draft => {
      moved = require('./parts').moveStarted(draft, coordinatorId, itemId, member);
      if (!moved) return Store.NO_CHANGE;
    });
    if (moved) this.soon(threadId);
  }

  packageParent(thread, entry, coordinator) {
    if (!coordinator?.package?.items.some(part => part.id === thread.package_item && part.thread === thread.id)) return { id: null, waiting: false };
    const round = rounds.number(coordinator);
    const run = runOf(entry, coordinator.id, round);
    const link = entry.links[coordinator.id];
    if (run?.unlinked && !link) return { id: null, waiting: false };
    const id = (link?.round || 1) === round && link?.issue_id || run?.issue_id;
    if (id && entry.changes[id]?.sending?.request.op === 'createIssue') return { id: null, waiting: true };
    if (id && entry.issues[id]) return { id, waiting: false };
    const eligible = scope(entry, coordinator) === 'saved' && this.due(coordinator, entry, run);
    return { id: null, waiting: Boolean(eligible) };
  }

  async close() {
    this.closed = true;
    if (this.scheduled) clearImmediate(this.scheduled);
    if (this.running) await this.running;
  }
}

module.exports = { LinearUpdates, needs, runStep };

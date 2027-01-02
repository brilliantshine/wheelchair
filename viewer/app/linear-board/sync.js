'use strict';

const match = require('./match');
const { allPages } = require('./index');
const boards = require('../boards');
const { Store, trackedIssues, updatesOf } = require('./store');

function unsettled(entry, id, field) {
  const change = entry.changes[id];
  const taking = [change?.sending?.wishes.take_on, change?.waiting?.wishes.take_on].filter(Boolean);
  return Boolean(change?.sending?.wishes.create || change?.sending?.wishes[field] || change?.waiting?.wishes[field] ||
    (field === 'lane' && (change?.sending?.wishes.finish || change?.waiting?.wishes.finish)) ||
    (['lane', 'owner'].includes(field) && taking.length) ||
    (field === 'category' && taking.some(value => value.category)));
}
function stateOf(entry, record) { return entry.states.find(state => state.id === record.state_id); }
function laneMap(entry, team) { return entry.lanes[team] || match.defaultLanes(entry.states.filter(state => state.team_id === team)); }
function linkedThread(entry, issue) { return Object.keys(entry.links).find(id => entry.links[id].issue_id === issue); }

// `observed_at` identifies the confirmed transition to a teammate. A null timestamp
// records the current assignment as a baseline or as an offer invalidation.
function observeAssignment(entry, record, thread, status, baseline, confirmed) {
  const { read_workspace: workspace, read_person: sender } = entry;
  const assignments = entry.handoff_assignments;
  if (!thread || !sender || !workspace || workspace !== entry.workspace_id || confirmed && status !== 'open') {
    if (assignments) delete assignments[record.id];
    return;
  }
  const previous = assignments?.[record.id];
  const sameLink = previous?.thread_id === thread && previous.workspace_id === workspace && previous.sender_id === sender;
  const saved = entry.issues[record.id];
  // A pre-upgrade linked issue may have a confirmed record but no observation yet.
  const legacy = !previous && !baseline && !saved?.assignment_tracked && saved?.record &&
    match.issueStatus(saved.record, stateOf(entry, saved.record)) === 'open' ? saved.record : null;
  // Declined writes can refresh the board, while the observation keeps its confirmed predecessor.
  if (!confirmed && !legacy) return;
  const assignee = (confirmed ? record : legacy).assignee_id ?? null;
  if (sameLink && previous.assignee_id === assignee) return;
  const predecessor = sameLink ? previous.assignee_id : legacy?.assignee_id ?? null;
  const observedAt = confirmed && !baseline && (sameLink || legacy) && predecessor !== assignee && assignee && assignee !== sender
    ? record.updated_at ?? null : null;
  (entry.handoff_assignments ||= {})[record.id] = {
    thread_id: thread, workspace_id: workspace, sender_id: sender, assignee_id: assignee, observed_at: observedAt
  };
}

// `own`: fields this board just set itself, so the card stays where the user put it.
// `force`: fields whose change was refused, so the card shows Linear's value again.
async function applyIssue(hub, entry, record, board, { baseline = false, assignmentBaseline = false, assignmentConfirmed = true, force = [], own = [] } = {}) {
  const old = entry.issues[record.id];
  if (old?.record && Date.parse(old.record.updated_at) > Date.parse(record.updated_at)) return;
  const thread = linkedThread(entry, record.id);
  const item = board.items.find(row => row.id === thread);
  const current = item || entry.placements[record.id];
  const state = stateOf(entry, record);
  const status = match.issueStatus(record, state);
  observeAssignment(entry, record, thread, status, !old || baseline || entry.baseline || assignmentBaseline, assignmentConfirmed);
  const tracked = trackedIssues(entry).has(record.id);
  const followed = !tracked && match.isFollowed(record, state, { me: entry.read_person, follow: entry.follow });
  const pending = entry.changes[record.id];
  if (!baseline && !own.includes('owner') && old && item && !item.is_stub && old.record.assignee_id === entry.read_person &&
      record.assignee_id && record.assignee_id !== entry.read_person && !unsettled(entry, record.id, 'owner')) {
    const problems = entry.problems[record.id] ||= [];
    const name = entry.people.find(person => person.id === record.assignee_id)?.name || null;
    if (!problems.some(problem => problem.field === 'owner')) problems.push({ field: 'owner', kind: 'taken', name, wish: null });
  }
  // The note names who has the issue now, so it follows later owners and goes once nobody else has it.
  const taken = entry.problems[record.id]?.find(problem => problem.kind === 'taken');
  if (taken) {
    if (record.assignee_id && record.assignee_id !== entry.read_person) {
      taken.name = entry.people.find(person => person.id === record.assignee_id)?.name || null;
    } else {
      entry.problems[record.id] = entry.problems[record.id].filter(problem => problem !== taken);
      if (!entry.problems[record.id].length) delete entry.problems[record.id];
    }
  }
  if (status === 'deleted') {
    delete entry.changes[record.id];
    delete entry.problems[record.id];
  }
  const keep = status !== 'deleted' && Boolean(pending?.sending || pending?.waiting || entry.problems[record.id]?.length);
  if (!thread && !followed && !keep && !tracked) { delete entry.issues[record.id]; delete entry.placements[record.id]; return; }
  const matching = match.matchingLabels(board.groups, entry.labels, record.team_id);
  const seen = match.seenLabelIds(record, matching);
  const placement = current ? { lane: current.lane, group: current.group } : {
    lane: match.laneForState(state, laneMap(entry, record.team_id)),
    group: match.groupForNewCard({ now: seen, matching })
  };
  if (!baseline && old && current && status === 'open') {
    if ((force.includes('lane') || old.applied_state !== record.state_id) && !own.includes('lane') && !unsettled(entry, record.id, 'lane')) placement.lane = match.laneForState(state, laneMap(entry, record.team_id));
    const before = JSON.stringify(old.matching) === JSON.stringify(matching) ? old.applied_labels : match.seenLabelIds(old.record, matching);
    if (!own.includes('category') && !unsettled(entry, record.id, 'category')) placement.group = force.includes('category')
      ? match.groupForNewCard({ now: seen, matching })
      : match.groupFromLabels({ current: current.group, before, now: seen, matching });
  }
  // Once tracked, the display record cannot stand in for a missing assignment observation.
  entry.issues[record.id] = { record, applied_state: record.state_id, applied_labels: seen, matching, assignment_tracked: true };
  if (thread && item && (placement.lane !== item.lane || placement.group !== item.group)) {
    const move = { thread };
    if (placement.lane !== item.lane) move.lane = placement.lane;
    if (placement.group !== item.group) move.group = placement.group;
    await boards.moveItems(hub, { machine: entry.machine, project: entry.path, moves: [move] });
  }
  if (!item && !tracked && (followed || keep && status !== 'deleted')) entry.placements[record.id] = placement;
  else delete entry.placements[record.id];
}

class Sync {
  constructor(owner) {
    this.owner = owner;
    this.hub = owner.hub;
    this.running = new Map();
    this.touched = new Map();
    this.last = new Map();
    this.watched = new Set();
    this.inactive = new Set();
    this.fresh = new Set();
  }
  touch(key, id) { this.touched.get(key)?.add(id); }
  schedule(item) { this.request(item).catch(() => console.error('linear board refresh: internal')); }
  request(item) {
    const running = this.running.get(item.key);
    if (running) { running.again = true; return running.promise; }
    const work = { again: false };
    work.promise = this.read(item).catch(error => {
      this.last.delete(item.key);
      if (!error.kind && !Number.isInteger(error.status)) throw error;
    }).finally(() => {
      this.running.delete(item.key);
      if (work.again && !this.hub.closed) this.schedule(item);
    });
    this.running.set(item.key, work);
    return work.promise;
  }
  async tick() {
    const data = await this.owner.store.load();
    for (const [key, entry] of Object.entries(data.projects)) {
      try {
        const item = { key, machine: entry.machine, path: entry.path };
        if (!await this.owner.on(item, entry)) {
          this.inactive.add(key); this.last.delete(key);
          if (this.watched.delete(key)) await this.hub.linear.unwatch({ machine: item.machine, project: item.path, name: 'board' });
          continue;
        }
        if (this.inactive.delete(key)) this.fresh.add(key);
        const linear = await this.owner.handle(item);
        const identity = linear?.identity();
        if (!identity) continue;
        if (entry.read_person !== identity.person.id || entry.read_workspace !== identity.workspace.id) {
          await this.owner.store.change(key, (draft, exists) => {
            if (!exists) return Store.NO_CHANGE;
            draft.issues = {}; draft.placements = {}; draft.changes = {}; draft.problems = {}; draft.people = [];
            delete draft.handoff_assignments;
            updatesOf(draft).outbox = [];
            draft.read_person = identity.person.id; draft.read_workspace = identity.workspace.id;
          });
          this.last.delete(key);
        }
        await require('./changes').resume(this.owner, item);
        if (!this.watched.has(key)) {
          await this.hub.linear.watch({ machine: item.machine, project: item.path, name: 'board' }, event => this.event(item, event));
          this.watched.add(key);
        }
        if (!this.running.has(key) && (!this.last.has(key) || this.hub.now() - this.last.get(key) >= this.owner.interval)) this.schedule(item);
      } catch (error) {
        this.last.delete(key);
        if (!error.kind && !Number.isInteger(error.status)) console.error('linear board tick: internal');
      }
    }
  }
  async event(item, event) {
    if (!event.current()) return;
    if (event.type === 'reset') { this.schedule(item); return; }
    if (event.kind !== 'issue') return;
    const entry = await this.owner.store.get(item.key);
    if (!await this.owner.on(item, entry) || entry.workspace_id !== event.workspace_id) return;
    const record = event.record;
    if (!entry.issues[record.id] && !linkedThread(entry, record.id) && !match.isInScope(record, entry.follow)) return;
    const linear = await this.owner.handle(item);
    if (linear?.identity()?.person.id !== entry.read_person) return;
    const states = entry.states.some(state => state.id === record.state_id && state.team_id === record.team_id) ? [] : await allPages(after => linear.workflowStates({ teamId: record.team_id, after }));
    const board = await boards.getLocalBoard(this.hub, { machine: item.machine, project: item.path });
    this.touch(item.key, record.id);
    await this.owner.store.change(item.key, async (draft, exists) => {
      if (!exists) return Store.NO_CHANGE;
      if (!event.current() || draft.rev !== entry.rev || draft.read_person !== entry.read_person || linear.identity()?.person.id !== draft.read_person) return;
      if (states.length) draft.states = [...draft.states.filter(state => state.team_id !== record.team_id), ...states];
      await applyIssue(this.hub, draft, record, board, { baseline: draft.baseline, assignmentBaseline: this.fresh.has(item.key) });
    });
  }
  async read(item) {
    const entry = await this.owner.store.get(item.key);
    if (!await this.owner.on(item, entry)) return;
    const linear = await this.owner.handle(item), identity = linear?.identity();
    if (!identity || identity.person.id !== entry.read_person || identity.workspace.id !== entry.read_workspace) return;
    const touched = new Set();
    this.touched.set(item.key, touched);
    try {
      const filter = { [entry.follow.kind === 'team' ? 'team_id' : 'project_id']: entry.follow.id, mine: identity.person.id, open: true };
      const outstanding = Object.entries(entry.changes)
        .filter(([, change]) => change.sending || change.waiting).map(([id]) => id);
      const linked = [...new Set([...Object.values(entry.links).map(link => link.issue_id),
        ...outstanding, ...Object.keys(entry.problems), ...trackedIssues(entry)])];
      const teams = entry.follow.kind === 'team'
        ? await allPages(after => linear.teams({ teamId: entry.follow.id, after }))
        : await allPages(after => linear.projectTeams(entry.follow.id, { after }));
      const issues = await allPages(after => linear.issues({ filter, after }));
      for (let i = 0; i < linked.length; i += 50) issues.push(...await allPages(after => linear.issues({ filter: { ids: linked.slice(i, i + 50) }, archived: true, after })));
      const teamIds = [...new Set([...teams.map(team => team.id), ...issues.map(issue => issue.team_id).filter(Boolean)])];
      const states = (await Promise.all(teamIds.map(teamId => allPages(after => linear.workflowStates({ teamId, after }))))).flat();
      const labels = await allPages(after => linear.labels({ after }));
      const people = await allPages(after => linear.people({ after }));
      const board = await boards.getLocalBoard(this.hub, { machine: item.machine, project: item.path });
      await this.owner.store.change(item.key, async (draft, exists) => {
        if (!exists) return Store.NO_CHANGE;
        if (draft.rev !== entry.rev || draft.read_person !== identity.person.id || draft.read_workspace !== identity.workspace.id || linear.identity()?.person.id !== identity.person.id || !await this.owner.on(item, draft)) return;
        draft.teams = teams; draft.states = states; draft.labels = labels; draft.people = people;
        for (const team of teams) {
          const teamStates = states.filter(state => state.team_id === team.id);
          if (!draft.lanes[team.id]) draft.lanes[team.id] = match.defaultLanes(teamStates);
          else for (const [lane, id] of Object.entries(draft.lanes[team.id])) {
            if (id && !teamStates.some(state => state.id === id)) draft.lanes[team.id][lane] = null;
          }
        }
        const found = new Set(issues.map(issue => issue.id));
        for (const [id, saved] of Object.entries(draft.issues)) {
          if (found.has(id) || touched.has(id)) continue;
          if (draft.handoff_assignments) delete draft.handoff_assignments[id];
          if (linkedThread(draft, id)) { saved.record.trashed = true; delete draft.changes[id]; delete draft.problems[id]; }
          else {
            delete draft.issues[id]; delete draft.placements[id]; delete draft.changes[id]; delete draft.problems[id];
          }
        }
        const options = { baseline: draft.baseline, assignmentBaseline: this.fresh.has(item.key) };
        for (const issue of issues) if (!touched.has(issue.id)) await applyIssue(this.hub, draft, issue, board, options);
        draft.baseline = false;
        this.fresh.delete(item.key);
        this.last.set(item.key, this.hub.now());
      });
    } finally { this.touched.delete(item.key); }
  }
}
module.exports = { Sync, applyIssue, stateOf, laneMap, linkedThread };

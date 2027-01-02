'use strict';

const { Store, emptyEntry, updatesOf } = require('./store');
const match = require('./match');
const { defaultLanes } = match;
const { appError } = require('../state');
const settings = require('../settings');

async function allPages(read) {
  const items = [];
  let after = null;
  do {
    const page = await read(after);
    items.push(...page.items);
    after = page.next;
  } while (after);
  return items;
}

class LinearBoard {
  constructor(hub) {
    this.hub = hub;
    this.turnedOnHandlers = []; this.turnedOffHandlers = [];
    this.store = new Store(hub);
    this.interval = hub.linearBoardInterval ?? 3600000;
    this.sync = new (require('./sync').Sync)(this);
    hub.linear.onSettled('board:', result => require('./changes').settle(this, result));
  }

  async project(input) {
    return this.hub.linear.projects.key({ machine: input.machine, path: input.project });
  }

  async on(item, entry) {
    return Boolean(entry?.on && entry.workspace_id &&
      this.hub.linear.projects.current(item.key) === entry.workspace_id &&
      !settings.isDisconnected(await settings.load(this.hub), item.machine, item.path));
  }

  async handle(item) {
    try {
      return await this.hub.linear.forProject({ machine: item.machine, project: item.path });
    } catch (error) {
      if (error.kind === 'not-connected') return null;
      throw error;
    }
  }

  issueView(entry, saved, groups) {
    const record = saved.record;
    const state = entry.states.find(row => row.id === record.state_id);
    const change = entry.changes[record.id];
    const pending = change?.waiting?.wishes.owner || (change?.waiting?.wishes.take_on && { value: entry.read_person }) ||
      change?.sending?.wishes.owner || (change?.sending?.wishes.take_on && { value: entry.read_person });
    const assignee = pending ? pending.value : record.assignee_id;
    const person = entry.people.find(row => row.id === assignee);
    const matching = match.matchingLabels(groups, entry.labels, record.team_id);
    return {
      id: record.id, identifier: change?.sending?.wishes.create ? null : record.identifier,
      url: change?.sending?.wishes.create ? null : record.url, title: record.title,
      assignee: assignee ? { id: assignee, name: person?.name || '', me: assignee === entry.read_person } : null,
      status: change?.sending?.wishes.create ? 'creating' : match.issueStatus(record, state), waiting: Boolean(change?.sending || change?.waiting),
      problem: entry.problems[record.id]?.length ? (({ field, kind, name, about }) => ({ field, kind, name, ...(about ? { about } : {}) }))(entry.problems[record.id][0]) : null,
      seen: { assignee_id: record.assignee_id, state_id: record.state_id, label_ids: match.seenLabelIds(record, matching) }
    };
  }

  async join(input, board) {
    let item;
    try { item = await this.project(input); }
    catch (error) { if (error.status === 400) return { ...board, linear: { on: false } }; throw error; }
    const entry = await this.store.get(item.key);
    if (!await this.on(item, entry)) {
      this.sync.inactive.add(item.key);
      this.sync.last.delete(item.key);
      this.hub.linearHandoffs?.recipients?.forget(item.key);
      return { ...board, linear: { on: false } };
    }
    if (this.sync.inactive.has(item.key)) this.sync.fresh.add(item.key);
    const linear = await this.handle(item);
    const identity = linear?.identity();
    const state = linear?.status().state;
    const current = identity && identity.person.id === entry.read_person && identity.workspace.id === entry.read_workspace && !this.sync.fresh.has(item.key);
    const groups = board.groups.map(group => {
      const missing = match.missingLabels([group], entry.labels, entry.teams)[0];
      return { ...group, missing_label_in: missing.missing_label_in, missing_everywhere: missing.missing_everywhere };
    });
    const items = board.items.map(row => {
      const id = entry.links[row.id]?.issue_id;
      const saved = id && require('./changes').savedIssue(entry, id);
      const failed = Object.values(entry.problems).flat().find(problem => problem.field === 'create' && problem.thread === row.id);
      if (current && saved) return { ...row, issue: this.issueView(entry, saved, groups) };
      if (current && failed) return { ...row, create_failed: (({ id, title, description, team_id }) => ({ id, title, description, team_id }))(failed) };
      return row;
    });
    if (current) for (const [id, placement] of Object.entries(entry.placements)) {
      const saved = entry.issues[id];
      if (saved && !items.some(row => entry.links[row.id]?.issue_id === id)) items.push({ id: `linear:${id}`, is_issue: true, title: saved.record.title, lane: placement.lane, group: placement.group, stage: 'Linear issue', issue: this.issueView(entry, saved, groups) });
    }
    if (current) for (const link of Object.values(entry.links)) {
      const saved = entry.issues[link.issue_id];
      if (!saved || items.some(row => row.issue?.id === link.issue_id)) continue;
      const record = saved.record, state = entry.states.find(row => row.id === record.state_id);
      if (!match.isFollowed(record, state, { me: entry.read_person, follow: entry.follow })) continue;
      const lanes = entry.lanes[record.team_id] || defaultLanes(entry.states.filter(row => row.team_id === record.team_id));
      const matching = match.matchingLabels(groups, entry.labels, record.team_id);
      items.push({ id: `linear:${record.id}`, is_issue: true, title: record.title, lane: match.laneForState(state, lanes), group: match.groupForNewCard({ now: record.label_ids, matching }), stage: 'Linear issue', issue: this.issueView(entry, saved, groups) });
    }
    const recipients = this.hub.linearHandoffs?.recipients;
    if (current && ['connected', 'trouble'].includes(state)) recipients?.project(item, entry, identity, items);
    else recipients?.forget(item.key);
    const waiting = Object.values(entry.changes).reduce((count, change) => count + Number(Boolean(change?.sending)) + Number(Boolean(change?.waiting)), 0);
    return { ...board, groups, items, linear: { on: true, state: state === 'ended' || state === 'signing-out' ? 'ended' : state === 'trouble' ? 'offline' : 'ok', waiting, followed_name: entry.follow?.name, me: identity?.person } };
  }

  async scoped(input) {
    const item = await this.project(input);
    const entry = await this.store.get(item.key);
    if (!await this.on(item, entry)) throw appError(409, 'Linear board is off');
    const linear = await this.handle(item);
    return { item, entry, linear };
  }

  async search(input) {
    const { entry, linear } = await this.scoped(input);
    const filter = { [entry.follow.kind === 'team' ? 'team_id' : 'project_id']: entry.follow.id, text: input.text || '' };
    const records = [];
    const openIds = new Set();
    let more = false;
    for (const open of [true, false]) {
      let after = null;
      do {
        const page = await linear.issues({ filter: open ? { ...filter, open: true } : filter, after });
        for (const record of page.items) {
          if (open) openIds.add(record.id);
          else if (openIds.has(record.id)) continue;
          if (records.length === 100) { more = true; break; }
          records.push(record);
        }
        after = page.next;
        if (more || records.length === 100 && open && after) { more = true; break; }
      } while (after);
      if (more) break;
    }
    const board = await require('../boards').getLocalBoard(this.hub, input);
    const items = records.map(record => {
      const threadId = Object.keys(entry.links).find(id => entry.links[id].issue_id === record.id && board.items.some(row => row.id === id));
      const linked = board.items.find(row => row.id === threadId);
      const issue = this.issueView(entry, { record }, board.groups);
      return { id: issue.id, identifier: issue.identifier, title: issue.title, url: issue.url, assignee: issue.assignee, status: issue.status, linked_to: linked ? { thread_id: linked.id, title: linked.title } : null };
    });
    return { items, more };
  }

  async boardIssue(input, id) {
    const board = await require('../boards').getBoard(this.hub, input);
    const item = board.items.find(row => row.issue?.id === id);
    if (!item) throw appError(404, 'Issue not found on this board');
    return item;
  }

  async oneIssue(input) {
    let boardItem = await this.boardIssue(input, input.issue);
    const { item, entry, linear } = await this.scoped(input);
    let record = entry.issues[input.issue]?.record;
    try {
      record = await linear.issue(input.issue);
      await this.sync.event(item, { type: 'change', kind: 'issue', record, workspace_id: entry.workspace_id, current: () => true });
      boardItem = await this.boardIssue(input, input.issue);
    } catch (error) { if (!['offline', 'ended', 'signed-out', 'busy'].includes(error.kind)) throw error; }
    return { item: boardItem, description: record?.description || '' };
  }

  async people(input) {
    await this.boardIssue(input, input.issue);
    const { entry, linear } = await this.scoped(input);
    const teamId = require('./changes').savedIssue(entry, input.issue).record.team_id;
    const people = await allPages(after => linear.people({ teamId, after }));
    const me = entry.people.find(person => person.id === entry.read_person);
    if (me && !people.some(person => person.id === me.id)) people.unshift(me);
    return { items: people.map(person => ({ id: person.id, name: person.name, me: person.id === entry.read_person })) };
  }

  async forget(project) {
    const key = settings.projectKey(project.machine, project.path);
    await this.store.change(key, () => Store.DELETE);
    this.sync.last.delete(key);
    this.sync.watched.delete(key);
    this.hub.linearHandoffs?.recipients?.forget(key);
  }

  async issueOf(threadId) {
    const data = await this.store.load();
    const entry = Object.values(data.projects).find(row => row.links[threadId]);
    if (!entry) return null;
    try {
      const item = await this.project({ machine: entry.machine, project: entry.path });
      if (!await this.on(item, entry) || this.sync.fresh.has(item.key)) return null;
      const linear = await this.handle(item);
      const identity = linear?.identity();
      if (!identity || identity.workspace.id !== entry.read_workspace || identity.person.id !== entry.read_person) return null;
      const saved = require('./changes').savedIssue(entry, entry.links[threadId].issue_id);
      if (!saved) return null;
      const boards = require('../boards');
      const resolved = await boards.resolveProject(this.hub, item.machine, item.path);
      const groups = boards.boardOf(await boards.load(this.hub), resolved.identityKey).groups;
      return this.issueView(entry, saved, groups);
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }
  }

  async linkedItems(input) {
    const board = await require('../boards').getBoard(this.hub, input);
    return new Set(board.items.filter(row => !row.is_issue && row.issue).map(row => row.id));
  }

  move(input, options) { return require('./actions').move(this, input, options); }
  checkOpen(id, linear) { return require('./actions').checkOpen(this, id, linear); }
  async open(thread, checked, pickup) {
    try { return await require('./actions').open(this, thread, checked, pickup); }
    catch (error) {
      if (!thread.package_of || !(['offline', 'busy', 'signed-out', 'ended', 'linear-error', 'not-connected', 'workspace-changed'].includes(error.kind) ||
        ['EIO', 'ENOSPC', 'EACCES', 'EPERM', 'EROFS', 'EMFILE', 'ENFILE', 'ENOENT'].includes(error.code))) throw error;
      console.error('Linear board: package take-on unavailable');
    }
  }
  checkStart(input) { return require('./actions').checkStart(this, input); }
  start(thread, checked, category) { return require('./actions').start(this, thread, checked, category); }
  takeOn(input) { return require('./actions').takeOn(this, input); }
  assign(input) { return require('./actions').assign(this, input); }
  retry(input) { return require('./changes').retry(this, input); }
  dismiss(input) { return require('./changes').dismiss(this, input); }
  create(input, options) { return require('./actions').create(this, input, options); }
  sendingCreate(entry, thread) { return Boolean(entry?.changes[entry.links[thread]?.issue_id]?.sending?.wishes.create); }
  onTurnedOn(handler) { this.turnedOnHandlers.push(handler); }
  onTurnedOff(handler) { this.turnedOffHandlers.push(handler); }
  async notifyTurned(handlers, item, direction) {
    for (const handler of handlers) {
      try { await handler({ machine: item.machine, project: item.path }); }
      catch { console.error(`linear board turned ${direction}: internal`); }
    }
  }

  async addLabel(input, record) {
    const item = await this.project(input);
    await this.store.change(item.key, entry => {
      entry.labels = entry.labels.filter(label => label.id !== record.id);
      entry.labels.push(record);
    });
  }
  link(input, options) { return require('./actions').link(this, input, options); }
  unlink(input) { return require('./actions').unlink(this, input); }

  async choices(input) {
    const item = await this.project(input);
    const linear = await this.handle(item);
    if (!linear) throw appError(409, 'Linear is not connected');
    const [teams, projects] = await Promise.all([
      allPages(after => linear.teams({ after })),
      allPages(after => linear.projects({ after }))
    ]);
    return { teams, projects };
  }

  async selection(linear, follow) {
    if (!follow) return { follow: null, teams: [], states: [] };
    const choices = await allPages(after => follow.kind === 'team' ? linear.teams({ after }) : linear.projects({ after }));
    const choice = choices.find(row => row.id === follow.id);
    if (!choice) throw appError(400, 'Unknown Linear choice');
    const teams = follow.kind === 'team' ? [choice] : await allPages(after => linear.projectTeams(choice.id, { after }));
    const states = (await Promise.all(teams.map(team => allPages(after => linear.workflowStates({ teamId: team.id, after }))))).flat();
    return { follow: { kind: follow.kind, id: choice.id, name: choice.name }, teams, states };
  }

  newIssueTeam(entry) {
    const id = updatesOf(entry).team_id;
    return entry.teams.find(team => team.id === id)?.id || entry.teams[0]?.id || null;
  }

  async settings(input, schedule = false) {
    const item = await this.project(input);
    const entry = await this.store.get(item.key) || emptyEntry(item);
    const linear = await this.handle(item);
    const status = linear?.status().state;
    if (schedule && await this.on(item, entry)) this.sync.schedule(item);
    return {
      available: Boolean(linear), on: await this.on(item, entry), rev: entry.rev,
      state: status === 'ended' || status === 'signing-out' ? 'ended' : status === 'trouble' ? 'offline' : 'ok',
      followed: entry.follow, new_issues: Boolean(updatesOf(entry).since), new_issues_team: this.newIssueTeam(entry),
      teams: entry.teams.map(team => ({ ...team, states: entry.states.filter(state => state.team_id === team.id).map(({ team_id, ...state }) => state), lanes: entry.lanes[team.id] || defaultLanes(entry.states.filter(state => state.team_id === team.id)) }))
    };
  }

  async saveSettings(input) {
    const item = await this.project(input);
    const linear = await this.handle(item);
    if (!linear) throw appError(409, 'Linear is not connected');
    if (input.on && !input.follow) throw appError(400, 'Choose a team or project');
    const saved = await this.store.get(item.key);
    const sameChoice = saved && saved.follow?.kind === input.follow?.kind && saved.follow?.id === input.follow?.id;
    const selected = sameChoice && (!input.on || input.new_issues === false) ? { follow: saved.follow, teams: saved.teams, states: saved.states } : await this.selection(linear, input.follow);
    const lanes = {};
    for (const team of selected.teams) {
      const states = selected.states.filter(state => state.team_id === team.id);
      const previous = sameChoice && saved.lanes[team.id];
      const map = input.lanes?.[team.id] || (previous && Object.fromEntries(Object.entries(previous).map(([lane, id]) => [lane, states.some(state => state.id === id) ? id : null]))) || defaultLanes(states);
      const ids = Object.values(map).filter(Boolean);
      if (ids.length !== new Set(ids).size || ids.some(id => !states.some(state => state.id === id))) throw appError(400, 'Invalid lane matching');
      lanes[team.id] = map;
    }
    if (input.lanes && Object.keys(input.lanes).some(id => !selected.teams.some(team => team.id === id))) throw appError(400, 'Invalid team');
    if (input.new_issues_team !== undefined && !selected.teams.some(team => team.id === input.new_issues_team)) throw appError(400, 'Invalid team');
    const workspace = linear.identity()?.workspace.id;
    let wasOn = false;
    await this.store.change(item.key, async entry => {
      if (entry.rev !== input.rev) throw appError(409, 'Settings changed');
      if (this.hub.linear.projects.current(item.key) !== workspace) throw appError(409, 'Workspace changed');
      const updates = updatesOf(entry);
      if (input.new_issues === true && !updates.since) updates.since = new Date(this.hub.now()).toISOString();
      if (input.new_issues === false) updates.since = null;
      if (input.new_issues_team !== undefined) updates.team_id = input.new_issues_team;
      wasOn = await this.on(item, entry);
      Object.assign(entry, selected, { lanes, on: input.on, workspace_id: workspace, rev: entry.rev + 1, placements: {}, baseline: true });
    });
    const isOn = await this.on(item, await this.store.get(item.key));
    if (!wasOn && isOn) await this.notifyTurned(this.turnedOnHandlers, item, 'on');
    if (wasOn && !isOn) await this.notifyTurned(this.turnedOffHandlers, item, 'off');
    this.sync.last.delete(item.key);
    const running = this.sync.running.get(item.key);
    await this.sync.tick();
    if (input.on && running && (!this.sync.running.has(item.key) || this.sync.running.get(item.key) === running)) this.sync.schedule(item);
    return this.settings(input, false);
  }
}

module.exports = { LinearBoard, allPages };

'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { atomicWrite, readJson } = require('../state');

function emptyEntry({ machine, path: project }) {
  return {
    machine, path: project, rev: 0, on: false, workspace_id: null, follow: null,
    lanes: {}, links: {}, handoff_reservations: {}, read_workspace: null, read_person: null, issues: {},
    placements: {}, teams: [], states: [], labels: [], people: [], changes: {}, problems: {},
    updates: emptyUpdates()
  };
}

function emptyUpdates() {
  return { since: null, team_id: null, runs: {}, parts: {}, outbox: [] };
}

function updatesOf(entry) {
  return entry.updates || (entry.updates = emptyUpdates());
}

function emptyRun() {
  return {
    issue_id: null, made_here: false, text: {}, linear: {}, tried: {}, hands_off: [],
    suffix: null, summary: null, blocked: null, status: { comment_id: null, body: null },
    told: { ready: [], blocked: false, merged: false }, unlinked: false,
    create_refused: false, reminded: { issue: false, parts_rev: null }, finished: null
  };
}

function emptyPart() {
  return { issue_id: null, text: {}, linear: {}, tried: {}, hands_off: [],
    create_refused: false, cancelled: false, suffix: null };
}

function runOf(entry, thread, round) {
  return entry.updates?.runs?.[thread]?.[round] || null;
}

function partOf(entry, coordinator, item) {
  return entry.updates?.parts?.[coordinator]?.[item] || null;
}

function holdersOf(entry, issueId) {
  const holders = [];
  for (const [thread, link] of Object.entries(entry.links || {})) {
    if (link.issue_id === issueId) holders.push({ kind: 'link', thread });
  }
  for (const [thread, rounds] of Object.entries(entry.updates?.runs || {})) {
    for (const [round, record] of Object.entries(rounds)) {
      if (record.issue_id === issueId) holders.push({ kind: 'run', thread, round: Number(round), record });
    }
  }
  for (const [coordinator, items] of Object.entries(entry.updates?.parts || {})) {
    for (const [item, record] of Object.entries(items)) {
      if (record.issue_id === issueId) holders.push({ kind: 'part', coordinator, item, record });
    }
  }
  return holders;
}

function trackedIssues(entry) {
  const ids = new Set();
  for (const rounds of Object.values(entry.updates?.runs || {})) {
    const latest = Math.max(...Object.keys(rounds).map(Number));
    for (const [round, record] of Object.entries(rounds)) {
      if (Number(round) < latest && record.issue_id && !record.finished && !record.unlinked) ids.add(record.issue_id);
    }
  }
  for (const items of Object.values(entry.updates?.parts || {})) {
    for (const record of Object.values(items)) {
      if (record.issue_id && !record.cancelled) ids.add(record.issue_id);
    }
  }
  return ids;
}

function unstartedPart(entry, issueId) {
  for (const [coordinator, items] of Object.entries(entry.updates?.parts || {})) {
    for (const [item, record] of Object.entries(items)) {
      if (record.issue_id === issueId && !record.cancelled) return { coordinator, item };
    }
  }
  return null;
}

class Store {
  constructor(hub) {
    this.hub = hub;
    this.file = path.join(hub.stateDir, 'linear', 'boards.json');
    this.data = null;
  }

  async load() {
    if (!this.data) this.data = await readJson(this.file, { version: 1, projects: {} });
    return this.data;
  }

  async get(key) {
    return (await this.load()).projects[key] || null;
  }

  async change(key, fn) {
    return this.hub.state.queued(this.file, async () => {
      const data = await this.load();
      const [machine, project] = JSON.parse(key);
      const exists = Object.hasOwn(data.projects, key);
      const draft = structuredClone(data.projects[key] || emptyEntry({ machine, path: project }));
      const save = async () => {
        const projects = { ...this.data.projects, [key]: structuredClone(draft) };
        const next = { version: 1, projects };
        await fs.mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
        await atomicWrite(this.file, `${JSON.stringify(next, null, 2)}\n`, 0o600);
        this.data = next;
      };
      const result = await fn(draft, exists, save);
      if (result === Store.NO_CHANGE) return;
      const projects = { ...this.data.projects };
      if (result === Store.DELETE) delete projects[key];
      else projects[key] = draft;
      const next = { version: 1, projects };
      await fs.mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
      await atomicWrite(this.file, `${JSON.stringify(next, null, 2)}\n`, 0o600);
      this.data = next;
      return result;
    });
  }
}

Store.DELETE = Symbol('delete');
Store.NO_CHANGE = Symbol('no-change');

module.exports = { Store, emptyEntry, emptyUpdates, updatesOf, emptyRun, emptyPart,
  runOf, partOf, holdersOf, trackedIssues, unstartedPart };

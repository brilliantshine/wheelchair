'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { atomicWrite, readJson } = require('../state');

function emptyEntry({ machine, path: project }) {
  return {
    machine, path: project, rev: 0, on: false, workspace_id: null, follow: null,
    lanes: {}, links: {}, read_workspace: null, read_person: null, issues: {},
    placements: {}, teams: [], states: [], labels: [], people: [], changes: {}, problems: {}
  };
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

module.exports = { Store, emptyEntry };

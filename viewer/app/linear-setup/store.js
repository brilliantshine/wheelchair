'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { atomicWrite, readJson } = require('../state');

class Store {
  constructor(hub) {
    this.hub = hub;
    this.file = path.join(hub.stateDir, 'linear', 'setups.json');
    this.data = null;
  }

  async load() {
    if (!this.data) this.data = await readJson(this.file, { version: 1, projects: {} });
    return this.data;
  }

  async get(key) {
    return (await this.load()).projects[key]?.job || null;
  }

  async all() {
    return Object.entries((await this.load()).projects).map(([key, entry]) => [key, entry.job]);
  }

  async change(key, fn) {
    return this.hub.state.queued(this.file, async () => {
      const data = await this.load();
      const draft = structuredClone(data.projects[key]?.job || null);
      const result = await fn(draft);
      if (result === Store.NO_CHANGE) return;
      const job = result && Object.hasOwn(result, 'job') ? result.job : draft;
      const projects = { ...this.data.projects, [key]: { job: structuredClone(job) } };
      const next = { version: 1, projects };
      await fs.mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
      await atomicWrite(this.file, `${JSON.stringify(next, null, 2)}\n`, 0o600);
      this.data = next;
      return result;
    });
  }
}

Store.NO_CHANGE = Symbol('no-change');
module.exports = { Store };

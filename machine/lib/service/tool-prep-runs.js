'use strict';
const harnessInstall = require('../harness-install');
const { INSTALL_POLL_MS } = require('./constants');
const { commandAsync } = require('./run-command');
const crypto = require('node:crypto');
const { safeName, json } = require('./values');
const fs = require('node:fs');
const path = require('node:path');
const { adapters } = require('./adapters');
const toolPreparation = require('../tool-preparation');
const { mkdir } = require('./files');
const fsp = require('node:fs/promises');

class ToolPrepRunsMethods {
  async waitForHarnessInstall(provider) {
    const deadline = Date.now() + this.installWaitLimitMs;
    while (harnessInstall.state(provider).state === 'running' && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, Math.min(INSTALL_POLL_MS, deadline - Date.now())));
    }
  }

  getUnityPrep() {
    this.unityPrep ||= require('../uvx-prep').createUnityPrep({ detected: this.win.detected, winEnv: this.win.winEnv });
    return this.unityPrep;
  }

  getUvxPrep(id, fetchArgs, label) {
    this.uvxPreps ||= new Map();
    if (!this.uvxPreps.has(id)) this.uvxPreps.set(id, require('../uvx-prep').createUvxPrep({ detected: this.win.detected, winEnv: this.win.winEnv, fetchArgs, label }));
    return this.uvxPreps.get(id);
  }
  toolPreparationCommand(program, args) { return commandAsync(program, args); }
  validProjectToolsState(value) {
    const plain = v => v !== null && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;
    const lines = v => Array.isArray(v) && v.every(line => plain(line) && Array.isArray(line.names) && line.names.every(name => typeof name === 'string') && typeof line.text === 'string');
    return plain(value) && Number.isSafeInteger(value.seq) && value.seq >= 0 && lines(value.file) && (value.folder === undefined || lines(value.folder)) && lines(value.programs) && (value.keyed === undefined || (plain(value.keyed) && Object.values(value.keyed).every(lines))) && plain(value.clis) && Object.values(value.clis).every(cli => plain(cli) && lines(cli.lines) && typeof cli.thread === 'boolean' && (typeof cli.hash === 'string' || cli.hash === null) && (cli.native === undefined || (plain(cli.native) && Object.keys(cli.native).length === 1 && Object.hasOwn(cli.native, 'version') && (typeof cli.native.version === 'string' || cli.native.version === null))));
  }
  updateProjectTools(input, session, worktree, promptPath, rolePrompt, read, built, thread, programs, folder = [], extraServers = [], keyed = []) {
    // Machines built without the constructor (some tests) get the maps on first use.
    this.projectToolsBoot ||= crypto.randomUUID(); this.projectToolsState ||= new Map(); this.projectToolsWrites ||= new Map();
    const id = encodeURIComponent(safeName(input.thread_id, 'thread id'));
    let state = this.projectToolsState.get(id);
    if (!state) {
      try { state = JSON.parse(fs.readFileSync(path.join(this.stateDir, 'project-tools', `${id}.json`), 'utf8')); }
      catch { state = null; }
      if (!this.validProjectToolsState(state)) state = { seq: 0, file: [], programs: [], clis: {} };
      this.projectToolsState.set(id, state);
    }
    const { mcp, warnings, hash } = read;
    state.keyed ||= {};
    for (const name of Object.keys(state.keyed)) { const other = this.sessions?.[name]; if (name !== session.name && (!other || other.ended_at || ['ended', 'stopped', 'failed'].includes(other.status))) delete state.keyed[name]; }
    state.keyed[session.name] = keyed;
    if (thread) state.folder = folder;
    if (mcp === null && warnings.length && !extraServers.length) {
      if (thread) state.file = warnings;
    } else if ((mcp === null || mcp.names.length === 0) && !extraServers.length) {
      if (thread) { state.file = []; state.programs = []; state.clis = {}; }
    } else {
      state.clis[input.cli] = { hash, thread, lines: built.warnings || [], ...(built.native ? { native: built.native } : {}) };
      if (thread) { state.file = warnings; state.programs = programs; }
      for (const [cli, prior] of Object.entries(state.clis)) {
        if (cli === input.cli || !prior.lines.length || !(prior.hash === hash || (thread && prior.thread))) continue;
        const other = adapters[cli];
        if (!other) continue;
        const rebuildInput = { ...input, cli, role: 'worker' }, rebuildSession = { ...session };
        const context = { stateDir: this.stateDir, promptPath, rolePrompt, mcp, tools: true, extraServers };
        const result = prior.native
          ? other.nativeServers(rebuildSession, context, { version: prior.native.version, removed: toolPreparation.removedNames(other) })
          : other.command(rebuildInput, rebuildSession, worktree, context);
        state.clis[cli] = { hash, thread, lines: result.warnings || [], ...(prior.native ? { native: prior.native } : {}) };
      }
    }
    state.seq += 1;
    const previous = this.projectToolsWrites.get(id) || Promise.resolve();
    const write = previous.then(async () => {
      const file = path.join(this.stateDir, 'project-tools', `${id}.json`), temp = `${file}.tmp`;
      try { await mkdir(path.dirname(file)); await fsp.writeFile(temp, `${json(this.projectToolsState.get(id))}\n`, { mode: 0o600 }); await fsp.rename(temp, file); }
      catch (error) { await fsp.unlink(temp).catch(() => {}); this.log(error); }
    });
    this.projectToolsWrites.set(id, write);
    session.project_tools = JSON.parse(json({ boot: this.projectToolsBoot, ...state, ...(session.repos ? { folder } : {}) }));
  }
  abortToolRuns(name) { for (const controller of this.toolRuns?.get(name) || []) controller.abort(); }
}
module.exports = { ToolPrepRunsMethods };

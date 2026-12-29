'use strict';
const { publicSession } = require('./session-view');
const { adapters, defaultAccount } = require('./adapters');
const { asyncStatus } = require('../../../connectors/common');
const connectors = require('../../../connectors');
const { commandAsync, command } = require('./run-command');
const { isDeepStrictEqual } = require('node:util');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { providers, loadRecipes, homePath, installSource } = require('../harness-recipes');
const { die } = require('./values');
const { spawn } = require('node:child_process');
const fsp = require('node:fs/promises');
const projectSetup = require('../projects');

class StatusMethods {
  // The session list alone: tmux only, no CLI checks. /v1/sessions is polled every few
  // seconds, and the login checks status() runs are synchronous and take over a second.
  sessionList() {
    const live = this.liveTmux();
    const others = [...(live || [])].filter(name => !name.startsWith('wc-login-') && !this.sessions[name]).map(name => ({ name, managed: false, running: true }));
    return [...Object.values(this.sessions).filter(s => !s.name.startsWith('wc-login-')
      && (!s.comparison_launch || s.comparison_launch === 'started')).map(s => {
        const { project_tools, ...visible } = s;
        const nativeEnd = s.transport === 'native' ? this.nativeOwners.end(s) : null;
        return { ...publicSession(visible), codex_thread_id: s.codex_thread_id || null, managed: true,
          ...(nativeEnd ? { native_end: nativeEnd } : {}),
          ...(s.transport === 'native' ? this.nativeOwners.running(s) : { ...(this.activity?.evidence(s) || {}), ...(live ? { running: live.has(s.name) } : {}) }) };
      }), ...others];
  }
  async pollStatus() {
    // Coalesce overlapping polls only. Never reuse a completed observation
    // or apply one across a change in the sign-in generation or challenge.
    const key = JSON.stringify(this.signInGeneration.data);
    if (this.statusPoll?.key === key) return this.statusPoll.result;
    const result = this.readStatus(key);
    this.statusPoll = { key, result };
    try { return await result; }
    finally { if (this.statusPoll?.result === result) delete this.statusPoll; }
  }
  async readStatus(key) {
    const inventory = this.statusInventory();
    const defaults = {};
    const named = [];
    const probes = inventory.entries.slice();
    const readNamed = async () => {
      while (probes.length) {
        const { id, cli, dir } = probes.shift();
        try { named.push({ id, cli, ...await adapters[cli].loginStatus(dir, asyncStatus) }); }
        catch { /* skip unreadable accounts as in status() */ }
      }
    };
    await Promise.all([
      ...Object.entries(adapters).map(async ([cli, adapter]) => { defaults[cli] = await adapter.loginStatus(null, asyncStatus); }),
      readNamed(), readNamed(),
    ]);
    const statuses = Object.fromEntries(await Promise.all(connectors.list().map(async ({ cli, capabilities }) => {
      if (capabilities.versionCheck) return [cli, this.cliStatus(cli, defaults[cli])];
      const version = await commandAsync('sh', ['-c', `command -v ${cli}`], { timeout: 3000 });
      const check = version.ok && await commandAsync(cli, ['--version'], { timeout: 5000 });
      return [cli, this.cliStatus(cli, defaults[cli], version, check)];
    })));
    if (JSON.stringify(this.signInGeneration.data) !== key || !isDeepStrictEqual(inventory, this.statusInventory())) {
      throw Object.assign(new Error('status changed during probe'), { status: 503 });
    }
    const order = new Map(inventory.entries.map(({ id }, index) => [id, index]));
    named.sort((a, b) => order.get(a.id) - order.get(b.id));
    return this.status(defaults, inventory, named, statuses);
  }
  statusInventory() {
    const root = path.join(os.homedir(), '.wheelchair', 'accounts');
    let folders = [];
    let inventoryComplete = false;
    const slots = [];
    try {
      folders = fs.readdirSync(root, { withFileTypes: true });
      inventoryComplete = true;
      for (const entry of folders) {
        if (/^[a-z0-9][a-z0-9-]{0,39}$/.test(entry.name)) slots.push(entry.name);
      }
      slots.sort();
    } catch (error) {
      if (error?.code === 'ENOENT') inventoryComplete = true;
    }
    const entries = [];
    for (const folder of folders.filter(e => e.isDirectory())) {
      try {
        const dir = path.join(root, folder.name);
        const { id, cli } = JSON.parse(fs.readFileSync(path.join(dir, 'wheelchair-account.json'), 'utf8'));
        if (id === folder.name && adapters[cli] && /^[a-z0-9][a-z0-9-]{0,39}$/.test(id)) entries.push({ id, cli, dir });
      } catch { /* not a configured account */ }
    }
    return { entries, inventoryComplete, slots };
  }
  status(defaults, inventory = this.statusInventory(), named, statuses) {
    defaults ||= Object.fromEntries(Object.entries(adapters).map(([cli, adapter]) => [cli, adapter.loginStatus(null)]));
    const splitProvider = connectors.list().find(manifest => adapters[manifest.cli]?.splitQuotas);
    if (splitProvider) this.signInGeneration.observe(defaults[splitProvider.cli]?.login_observation);
    statuses ||= Object.fromEntries(connectors.list().map(m => [m.cli, this.cliStatus(m.cli, defaults[m.cli])]));
    statuses = Object.fromEntries(Object.entries(statuses).map(([cli, status]) => [cli, this.managedStatus(cli, status)]));
    const accounts = Object.keys(adapters).map(cli => ({ id: defaultAccount(cli), cli, ...defaults[cli] }));
    const { entries, inventoryComplete, slots } = inventory;
    if (named) accounts.push(...named);
    else for (const { id, cli, dir } of entries) {
      try { accounts.push({ id, cli, ...adapters[cli].loginStatus(dir) }); } catch { /* unreadable account */ }
    }
    for (const entry of accounts) delete entry.authenticated;
    for (const entry of accounts) if (statuses[entry.cli].problem && connectors.manifest(entry.cli)?.capabilities.versionCheck) { entry.logged_in = false; delete entry.problem; }
    return { version: this.version, agent_transport: this.config.agent_transport === 'terminal' ? 'terminal' : 'native', ...require('../native/selection').discovery(this), comparison_launch: 1, thread_rounds: 1, split_quotas: 1, sign_in_generation: this.signInGeneration.generation, live_restart: 1, archive_confirmed_protocol: 1, lead_input_protocol: 1, lead_succession: 1, follow_update_protocol: 2, ...statuses, recipes: Object.fromEntries(providers.map(p => [p, !!loadRecipes()[p]])), accounts, account_inventory: { complete: inventoryComplete, slots }, sessions: this.sessionList() };
  }
  launchPath(cli) { return adapters[cli].launchPath(this); }
  checkVersion(cli, executable) { return adapters[cli].checkVersion(this, executable); }
  async versionGate(cli) {
    if (!connectors.manifest(cli).capabilities.versionCheck) return;
    await this.checkVersion(cli);
    const status = this.cliStatus(cli), manifest = connectors.manifest(cli);
    if (!status.installed) die(`${manifest.shortName || manifest.displayName} is not installed`);
    if (status.problem) die(status.problem);
    return status;
  }
  managedStatus(cli, status) {
    const manifest = connectors.manifest(cli);
    let managed = false;
    if (status.installed && (manifest.install.managedPrefix || manifest.install.selfUpdate)) {
      const found = command('sh', ['-c', `command -v ${manifest.install.binary}`], {}, true);
      const candidate = found.ok ? found.stdout.trim() : manifest.install.lookup === 'fallback' ? homePath(manifest.install.fallbackPath) : null;
      managed = installSource(manifest.install, candidate) !== null;
    }
    return { ...status, managed };
  }
  cliStatus(cli, login = adapters[cli].loginStatus(null), version, check) {
    if (connectors.manifest(cli).capabilities.versionCheck) return adapters[cli].versionStatus(this, login);
    version ||= command('sh', ['-c', `command -v ${cli}`], {}, true);
    if (!version.ok) {
      const missing = (version.status === 1 || version.status === 127) && !version.error && !version.signal;
      return { installed: false, logged_in: false, ...(missing ? { tool_observation: 'missing' } : {}) };
    }
    check ||= command(cli, ['--version'], {}, true);
    const out = check.stdout.trim() || check.stderr.trim();
    const tool_observation = check.ok && !check.error && !check.signal ? adapters[cli].versionObservation?.(check) : undefined;
    return { installed: true, logged_in: login.logged_in, version: out, ...(tool_observation ? { tool_observation } : {}) };
  }
  // Runs claude -p for the hub's style preview. Asynchronous on purpose: up to a minute of
  // waiting must not block the service's event loop. Never answers with a throw: the
  // status and body come back together.
  preview(input) {
    const model = input.model; const prompt = input.prompt;
    if (typeof model !== 'string' || !/^[A-Za-z0-9._:\[\]-]+$/.test(model)) die('model is required');
    if (typeof prompt !== 'string' || !prompt.trim()) die('prompt is required');
    const previewTool = connectors.list().find(m => m.stylePreview);
    const previewCli = previewTool.cli;
    return new Promise(resolve => {
      let child; let out = ''; let err = ''; let done = false;
      const finish = (status, body) => { if (done) return; done = true; clearTimeout(timer); resolve({ status, body }); };
      const timer = setTimeout(() => { finish(504, { error: 'preview timed out after 60 s' }); if (child) child.kill('SIGKILL'); }, this.previewTimeoutMs);
      try { child = spawn(previewCli, adapters[previewCli].stylePreviewArgv(model), { env: { ...process.env, WHEELCHAIR_LANE: '1' }, stdio: ['pipe', 'pipe', 'pipe'] }); }
      catch (error) { return finish(503, { error: `${previewCli} is not installed` }); }
      child.on('error', error => finish(error.code === 'ENOENT' ? 503 : 502, { error: error.code === 'ENOENT' ? `${previewCli} is not installed` : error.message }));
      child.stdout.on('data', chunk => { out += chunk; });
      child.stderr.on('data', chunk => { err += chunk; });
      child.stdin.on('error', () => {});
      child.on('close', code => {
        if (code === 0) return finish(200, { text: out.trim() });
        const last = err.split('\n').map(l => l.trim()).filter(Boolean).pop();
        finish(502, { error: last || `${previewCli} exited ${code}` });
      });
      child.stdin.end(prompt);
    });
  }
  // GET /v1/projects: reads only. `folder` scans three levels; `check` vets one path.
  async projects(params) {
    const folder = params.get('folder'); const check = params.get('check');
    if (folder === null && check === null) die('folder or check is required');
    const expand = value => {
      const raw = value === '~' ? os.homedir() : value.startsWith('~/') ? path.join(os.homedir(), value.slice(2)) : value;
      return raw.length > 1 ? raw.replace(/\/+$/, '') || '/' : raw;
    };
    const nameOk = name => /^[A-Za-z0-9._-]+$/.test(name) && !name.includes('..');
    const kind = async target => { try { return (await fsp.stat(target)).isDirectory() ? 'dir' : 'file'; } catch { return null; } };
    const hasGit = target => fsp.lstat(path.join(target, '.git')).then(() => true, () => false);
    const out = {};
    if (folder !== null) {
      const dir = expand(folder);
      if (!path.isAbsolute(dir)) die('folder must be an absolute path');
      const found = []; let error;
      const type = await kind(dir);
      if (!type) error = 'does not exist'; else if (type !== 'dir') error = 'is not a directory';
      else {
        try { found.push(...await projectSetup.scanProjects(dir, 3)); }
        catch (e) { error = e.code === 'EACCES' ? 'cannot be read' : 'does not exist'; }
      }
      out.found = found; if (error) out.folder_error = error;
    }
    if (check !== null) {
      const target = expand(check);
      if (!path.isAbsolute(target)) out.checked = { path: target, ok: false, reason: 'must be an absolute path' };
      else {
        const type = await kind(target); let reason;
        if (!type) reason = 'does not exist'; else if (type !== 'dir') reason = 'is not a directory';
        else if (!nameOk(path.basename(target))) reason = "has characters a thread can't use in its name";
        else if (!await hasGit(target)) reason = 'is not a git repository';
        out.checked = reason ? { path: target, ok: false, reason } : { path: target, ok: true };
      }
    }
    return out;
  }
}
module.exports = { StatusMethods };

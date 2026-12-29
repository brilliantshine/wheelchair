'use strict';
const { NOT_HANDLED } = require('./http');
const { bodyOf, send } = require('./http');
const { ROOT } = require('./constants');
const { atomicWrite } = require('./files');
const { json, die, accountDir } = require('./values');
const path = require('node:path');
const { commandAsync, command } = require('./run-command');
const { providers, loadRecipes } = require('../harness-recipes');
const harnessInstall = require('../harness-install');
const { windowsTarget } = require('../win-mark');
const multiRepo = require('../multi-repo');
const projectSetup = require('../projects');
const os = require('node:os');
const fsp = require('node:fs/promises');
const connectors = require('../../../connectors');
const { adapters, defaultAccount } = require('./adapters');
const { limitedUntil } = require('../limits');
const crypto = require('node:crypto');
const privateSecret = require('../private-secret');

class RoutesMachineMethods {
  async routeMachine(context) {
    const { request, response, url, pathBits } = context;
      if (request.method === 'POST' && url.pathname === '/v1/report-logs') {
        await this.authorize(request, 'hub');
        const input = await bodyOf(request, 16 * 1024 * 1024);
        return send(response, 200, await require('../report-logs').reportLogs(input, { ...this.options.reportLogs, stateDir: this.stateDir, root: ROOT }));
      }
      if (url.pathname.startsWith('/v1/update/')) {
        await this.authorize(request, 'hub');
        if (request.method === 'GET' && url.pathname === '/v1/update/status') return send(response, 200, { ...await this.updateState(), boot_sha: this.version, serving: this.updateServing() });
        if (request.method === 'POST' && ['/v1/update/check', '/v1/update/apply'].includes(url.pathname)) {
          const busy = { error: 'update_in_progress', message: 'An update check or install is already in progress.' };
          if (this.updateOpInFlight) return send(response, 409, busy);
          this.updateOpInFlight = true;
          try {
            if (!this.updateCanonical()) return send(response, 409, { error: 'worktree_checkout', message: 'Auto-update only runs from the canonical wheelchair checkout, not a worktree.' });
            const state = await this.updateState();
            if (state.state === 'updating' && state.pid) return send(response, 409, busy);
            const input = await bodyOf(request);
            if (url.pathname.endsWith('/check')) return send(response, 200, await this.updateCheck(input, state));
            const [status, result] = await this.updateApply(input, state); return send(response, status, result);
          } finally { this.updateOpInFlight = false; }
        }
      }
      if (request.method === 'GET' && url.pathname === '/health') return send(response, 200, { ok: true, comparison_launch: 1 });
      if (url.pathname === '/v1/agent-transport' && ['GET', 'POST'].includes(request.method)) {
        await this.authorize(request, 'hub');
        if (request.method === 'GET') return send(response, 200, { transport: this.config.agent_transport === 'terminal' ? 'terminal' : 'native' });
        const input = await bodyOf(request);
        if (!['native', 'terminal'].includes(input?.transport)) return send(response, 400, { error: 'transport must be native or terminal' });
        const save = this.agentTransportLock.then(async () => {
          const config = { ...this.config };
          if (input.transport === 'terminal') config.agent_transport = 'terminal';
          else delete config.agent_transport;
          await atomicWrite(this.configPath, `${json(config)}\n`);
          this.config = config;
        });
        this.agentTransportLock = save.catch(() => {});
        await save;
        return send(response, 200, { transport: input.transport });
      }
      if (url.pathname === '/v1/diagram-sensitivity' && ['GET', 'POST'].includes(request.method)) {
        await this.authorize(request, 'hub');
        const script = this.options.sensitivityScript || path.join(ROOT, 'machine', 'sensitivity', 'set.sh');
        const failure = result => ({ error: result.stderr.trim().split(/\r?\n/).filter(Boolean).pop() || `writer exited ${result.status}` });
        if (request.method === 'GET') {
          const data = await commandAsync(script, ['--json'], { timeout: 30000 });
          if (!data.ok) return send(response, 422, failure(data));
          let report;
          try { report = JSON.parse(data.stdout); } catch { return send(response, 422, { error: 'invalid sensitivity report' }); }
          const plain = await commandAsync(script, ['--report'], { timeout: 30000 });
          // A disagreement is a successful structured report, but the plain report exits 1.
          if (!plain.ok && !(report.level === null && new Set(report.files.map(f => f.level).filter(Boolean)).size > 1)) return send(response, 422, failure(plain));
          return send(response, 200, { ...report, text: plain.stdout + plain.stderr });
        }
        const input = await bodyOf(request);
        if (!['ask', 'default', 'high'].includes(input.level)) return send(response, 400, { error: 'level must be ask, default, or high' });
        if (this.sensitivityWriting) return send(response, 409, { error: 'diagram sensitivity update already running' });
        this.sensitivityWriting = true;
        try {
          const result = await commandAsync(script, [input.level], { timeout: 30000 });
          return result.ok ? send(response, 200, { level: input.level, text: result.stdout }) : send(response, 422, failure(result));
        } finally { this.sensitivityWriting = false; }
      }
      if (pathBits[0] === 'v1' && pathBits[1] === 'harnesses' && pathBits[3] === 'install' && pathBits.length === 4 && ['GET', 'POST', 'DELETE'].includes(request.method)) {
        await this.authorize(request, 'hub');
        const provider = pathBits[2];
        if (!providers.includes(provider)) return send(response, 404, { error: 'unknown provider' });
        if (request.method === 'GET') return send(response, 200, harnessInstall.state(provider));
        if (request.method === 'DELETE') return harnessInstall.stopJob(provider) ? send(response, 202, { state: 'cancelling' }) : send(response, 409, { error: 'not installing' });
        if (!loadRecipes()[provider]) return send(response, 404, { error: 'no recipe' });
        const started_at = harnessInstall.start(provider);
        if (!started_at) return send(response, 409, { error: 'already installing' });
        return send(response, 202, { state: 'running', started_at });
      }
      if (request.method === 'GET' && url.pathname === '/v1/status') { await this.authorize(request, 'hub'); await this.reconcilePiExits(); return send(response, 200, await this.pollStatus()); }
    return NOT_HANDLED;
  }
  async routeProjectTools(context) {
    const { request, response, url } = context;
      if (request.method === 'POST' && url.pathname === '/v1/project-tools/unity-prep') {
        await this.authorize(request, 'hub');
        const input = await bodyOf(request);
        return send(response, 200, await this.getUnityPrep()(input));
      }
      if (request.method === 'POST' && url.pathname === '/v1/project-tools/godot-location') {
        await this.authorize(request, 'hub');
        const input = await bodyOf(request);
        if (!input || typeof input !== 'object' || Array.isArray(input) || typeof input.path !== 'string' || !input.path || !['read', 'save', 'clear'].includes(input.action) || (input.location !== undefined && typeof input.location !== 'string')) throw Object.assign(new Error('Invalid Godot location request.'), { status: 400 });
        return send(response, 200, await require('../win-godot').location({ winEnv: this.win?.winEnv, stateDir: this.stateDir, project: input.path, action: input.action, location: input.location, supported: !!this.win?.detected?.wsl }));
      }
      if (request.method === 'POST' && url.pathname === '/v1/project-tools/builtin-prep') {
        await this.authorize(request, 'hub');
        const input = await bodyOf(request);
        const result = await require('../builtin-tools').prepareBuiltinTool(input?.id, { getUnityPrep: () => this.getUnityPrep(), getUvxPrep: (id, args, label) => this.getUvxPrep(id, args, label) }, { path: input?.path, poll: !!input?.poll });
        return send(response, result.status, result.body);
      }
      if (request.method === 'POST' && url.pathname === '/v1/project-tools/windows-status') {
        await this.authorize(request, 'hub');
        const input = await bodyOf(request);
        if (!input || typeof input !== 'object' || !Array.isArray(input.tools) || input.tools.length > 100) throw Object.assign(new Error('tools must be an array of at most 100 items'), { status: 400 });
        const status = Object.create(null);
        if (!this.win?.detected?.kernel) return send(response, 200, { wsl: false, status });
        await Promise.all(input.tools.map(async tool => {
          if (!tool || typeof tool !== 'object' || typeof tool.id !== 'string') return;
          const target = windowsTarget(tool);
          if (!target) return;
          let result;
          if (!this.win.forwardReady()) result = { state: 'unavailable', reason: 'Windows bridge not available' };
          else {
            let timer;
            try {
              const checked = await Promise.race([this.win.forwards.check(target.port), new Promise(resolve => { timer = setTimeout(() => resolve({ ok: false, reason: `couldn't check Windows for port ${target.port}` }), this.windowsStatusTimeoutMs ?? 10000); })]);
              result = checked.ok ? { state: 'reachable' } : { state: 'unreachable', reason: checked.reason };
            } catch { result = { state: 'unreachable', reason: `couldn't check Windows for port ${target.port}` }; }
            finally { clearTimeout(timer); }
          }
          status[tool.id] = { ...result, ...this.win.forwards.status(target.port) };
        }));
        return send(response, 200, { wsl: true, status });
      }
      if (request.method === 'POST' && ['/v1/project-tools/read', '/v1/project-tools/save', '/v1/project-tools/remove-key', '/v1/project-tools/key-status'].includes(url.pathname)) {
        await this.authorize(request, 'hub');
        const input = await bodyOf(request);
        const action = url.pathname.endsWith('/read') ? 'read' : url.pathname.endsWith('/save') ? 'save' : url.pathname.endsWith('/key-status') ? 'keyStatus' : 'removeKey';
        if (action === 'read' || action === 'keyStatus') { const result = await this.projectTools[action](input); return send(response, result.status, result.body); }
        let identity;
        try { identity = await this.projectTools.identity(input.path); } catch { const result = await this.projectTools[action](input); return send(response, result.status, result.body); }
        const previous = this.projectToolsLocks.get(identity) || Promise.resolve();
        let release; const current = new Promise(resolve => { release = resolve; });
        this.projectToolsLocks.set(identity, current);
        await previous;
        try { const result = await this.projectTools[action](input); return send(response, result.status, result.body); }
        finally { if (this.projectToolsLocks.get(identity) === current) this.projectToolsLocks.delete(identity); release(); }
      }
      if (request.method === 'POST' && ['/v1/shared-keys/read', '/v1/shared-keys/save', '/v1/shared-keys/remove'].includes(url.pathname)) {
        await this.authorize(request, 'hub');
        const input = await bodyOf(request), action = url.pathname.split('/').pop();
        if (action === 'read') { const result = await this.sharedKeysPage.read(input); return send(response, result.status, result.body); }
        const previous = this.sharedKeysLock;
        let release; this.sharedKeysLock = new Promise(resolve => { release = resolve; });
        await previous;
        let written;
        try { written = await this.sharedKeysPage.write(input, action === 'remove'); }
        finally { release(); }
        const result = await this.sharedKeysPage.listing(written, input);
        return send(response, result.status, result.body);
      }
    return NOT_HANDLED;
  }
  async routeAccounts(context) {
    const { request, response, url, pathBits } = context;
      if (request.method === 'POST' && ['/v1/projects/validate-multi', '/v1/projects/scan-folder', '/v1/threads/changed-repos'].includes(url.pathname)) {
        await this.authorize(request, 'hub'); const input = await bodyOf(request);
        return send(response, 200, url.pathname.endsWith('validate-multi') ? await multiRepo.validate(input, commandAsync) : url.pathname.endsWith('scan-folder') ? await multiRepo.scan(input) : await multiRepo.changed(input, commandAsync));
      }
      if (request.method === 'GET' && url.pathname === '/v1/projects/browse') { await this.authorize(request, 'hub'); return send(response, 200, await projectSetup.browse(url.searchParams)); }
      if (request.method === 'POST' && ['/v1/projects/check-duplicate', '/v1/projects/clone', '/v1/projects/init'].includes(url.pathname)) {
        await this.authorize(request, 'hub'); const input = await bodyOf(request);
        if (!input || typeof input !== 'object' || Array.isArray(input)) die('body must be a JSON object');
        if (url.pathname.endsWith('/check-duplicate')) return send(response, 200, await projectSetup.checkDuplicate(input));
        const result = await projectSetup.setup(input, url.pathname.endsWith('/clone') ? 'clone' : 'init'); return send(response, result.status, result.body);
      }
      if (request.method === 'GET' && url.pathname === '/v1/projects') { await this.authorize(request, 'hub'); return send(response, 200, await this.projects(url.searchParams)); }
      if (request.method === 'GET' && url.pathname === '/v1/spend') {
        await this.authorize(request, 'hub');
        const root = path.join(os.homedir(), '.wheelchair', 'accounts');
        const folders = await fsp.readdir(root, { withFileTypes: true }).catch(() => []);
        const spend = connectors.list().find(m => m.capabilities.spend);
        const entries = [{ account: `default-${spend.provider}`, dir: null }];
        for (const folder of folders) {
          if (!folder.isDirectory() || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(folder.name)) continue;
          const dir = path.join(root, folder.name);
          try { const meta = JSON.parse(await fsp.readFile(path.join(dir, 'wheelchair-account.json'), 'utf8')); if (meta.id === folder.name && meta.cli === spend.cli) entries.push({ account: meta.id, dir }); } catch {}
        }
        const accounts = await Promise.all(entries.map(async ({ account, dir }) => ({ account, ...await adapters[spend.cli].spend(dir) })));
        return send(response, 200, { accounts });
      }
      if (request.method === 'POST' && url.pathname === '/v1/model-catalog') {
        await this.authorize(request, 'hub');
        const input = await bodyOf(request), { account, cli } = input || {};
        if (typeof account !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(account) || !adapters[cli] || !Object.hasOwn(input, 'dir')) die('invalid account or cli');
        const dir = accountDir(input.dir, account);
        if ((!dir && account !== defaultAccount(cli)) || (dir && Object.keys(adapters).some(key => account === defaultAccount(key)))) die('invalid default account');
        return send(response, 200, await this.modelCatalog(cli, dir));
      }
      if (request.method === 'POST' && url.pathname === '/v1/usage') {
        await this.authorize(request, 'hub');
        const input = await bodyOf(request);
        if (!input || typeof input !== 'object' || Array.isArray(input)) die('invalid usage request');
        const { account, cli } = input;
        if (typeof account !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(account) || !connectors.manifest(cli)?.capabilities.usageProbe || !Object.hasOwn(input, 'dir')) die('invalid account or cli');
        const adapter = adapters[cli], dir = accountDir(input.dir, account);
        if ((!dir && account !== defaultAccount(cli)) || (dir && Object.keys(adapters).some(cli => account === defaultAccount(cli)))) die('invalid default account');
        if (input.split_quotas !== undefined && (input.split_quotas !== 1 || !adapters[cli]?.splitQuotas)) die('invalid split quotas request');
        if (input.split_quotas === 1) await this.observeSplitStatus(adapter, dir);
        const generation = this.signInGeneration.generation;
        try {
          const parsed = await adapter.usageProbe(dir, { ...(input.split_quotas === 1 ? { split_quotas: 1 } : {}), cwd: this.stateDir, timeout: this.options.usageProbeTimeout ?? 30000, ...(this.options[`${cli}UsageUrl`] ? { url: this.options[`${cli}UsageUrl`] } : {}) });
          if (input.split_quotas === 1) return send(response, 200, { split_quotas: 1, sign_in_generation: generation, pools: parsed.pools });
          const { reached, ...windows } = parsed;
          const reading = { account, at: new Date().toISOString(), ...windows };
          if (reached) reading.limited_until = limitedUntil(reading);
          return send(response, 200, { reading });
        } catch (error) { return send(response, 502, { error: error.message || 'usage probe failed' }); }
      }
      if (request.method === 'POST' && url.pathname === '/v1/preflight') { await this.authorize(request, 'hub'); const input = await bodyOf(request); const dir = accountDir(input.dir); const preflight = connectors.list().find(m => m.capabilities.preflight); const spec = connectors.machine(preflight.cli).preflightCommand(dir); const result = command(spec.file, spec.args, spec.env ? { env: spec.env } : {}); return send(response, result.ok ? 200 : 409, result.ok ? result : { ...result, error: result.status === 2 ? 'Codex is signed out. Sign in under Settings → AI providers → Accounts.' : 'Codex could not renew its sign-in. Try again in a minute.' }); }
      if (request.method === 'POST' && url.pathname === '/v1/preview') { await this.authorize(request, 'hub'); const result = await this.preview(await bodyOf(request)); return send(response, result.status, result.body); }
      if (pathBits[0] === 'v1' && pathBits[1] === 'aside-turns') {
        await this.authorize(request, 'hub');
        const id = pathBits[2];
        const owner = Object.hasOwn(this.asideTurns.turns, id) ? this.asideTurns.turns[id].thread_id : null;
        if (request.method === 'POST' && pathBits.length === 2) { const input = await bodyOf(request); await this.waitForHarnessInstall(input.provider); const result = await this.asideTurns.start(input); return send(response, result.status, result.body); }
        if (pathBits.length === 3 && request.method === 'GET') return send(response, 200, this.asideTurns.result(this.asideTurns.get(pathBits[2])));
        if (pathBits.length === 3 && request.method === 'DELETE') {
          await this.withCleanupAdmission(url, owner, () => this.asideTurns.stop(id));
          return send(response, 200, { ok: true });
        }
        if (pathBits.length === 4 && pathBits[3] === 'retire-if-unadmitted' && request.method === 'POST') {
          return send(response, 200, await this.withCleanupAdmission(url, owner, () => this.asideTurns.retireIfUnadmitted(id)));
        }
        if (pathBits.length === 4 && pathBits[3] === 'ack' && request.method === 'POST') {
          await this.withCleanupAdmission(url, owner, () => this.asideTurns.ack(id));
          return send(response, 200, { ok: true });
        }
      }
      if (request.method === 'POST' && url.pathname === '/v1/logins') { await this.authorize(request, 'hub'); return send(response, 201, await this.startLogin(await bodyOf(request))); }
      if (pathBits[0] === 'v1' && pathBits[1] === 'logins' && pathBits[2]) {
        await this.authorize(request, 'hub'); const account = decodeURIComponent(pathBits[2]); const loginRecord = this.loginRecord(account); const loginTarget = `=wc-login-${account}:`;
        if (request.method === 'GET' && pathBits.length === 3) return send(response, 200, this.loginState(account));
        if (request.method === 'GET' && pathBits[3] === 'pane') return send(response, 200, { text: this.loginPane(account) });
        if (request.method === 'POST' && pathBits[3] === 'keys') { const input = await bodyOf(request); const r = this.tmux(['send-keys', '-t', loginTarget, String(input.keys || '')]); if (!r.ok) throw Object.assign(new Error('tmux keys failed'), { status: 409 }); return send(response, 200, { ok: true }); }
        if (request.method === 'POST' && pathBits[3] === 'code') {
          const input = await bodyOf(request); if (typeof input.code !== 'string' || !input.code) die('code required');
          const adapter = adapters[loginRecord.cli];
          if (adapters[loginRecord.cli]?.splitQuotas) { const pane = this.tmux(['capture-pane', '-p', '-J', '-t', loginTarget]); if (pane.ok && adapter.parseLogin(pane.stdout)) this.signInGeneration.challenge(); }
          if (adapter.codeNeedsPrompt) { const pane = this.tmux(['capture-pane', '-p', '-J', '-t', loginTarget]); if (!pane.ok || pane.stdout.includes('__wc_login_exit') || !adapter.parseLogin(pane.stdout)?.wantsCode) throw Object.assign(new Error('the sign-in screen has moved on; start again'), { status: 409 }); }
          const buffer = `wc-${crypto.randomUUID()}`;
          try {
            if (!this.tmux(['load-buffer', '-b', buffer, '-'], { input: input.code }).ok || !this.tmux(['paste-buffer', '-p', '-d', '-b', buffer, '-t', loginTarget]).ok || !this.tmux(['send-keys', '-t', loginTarget, 'Enter']).ok) throw Object.assign(new Error('tmux submit failed'), { status: 409 });
          } catch (error) { this.tmux(['delete-buffer', '-b', buffer]); throw error; }
          return send(response, 200, { ok: true });
        }
      }
    return NOT_HANDLED;
  }
  async routeHubServices(context) {
    const { request, response, url, pathBits } = context;
      if (request.method === 'POST' && url.pathname === '/v1/commands/start') {
        await this.authorize(request, 'hub');
        return send(response, 200, await this.commands.start(await bodyOf(request)));
      }
      if (request.method === 'POST' && url.pathname === '/v1/commands/cancel') {
        await this.authorize(request, 'hub');
        return send(response, 200, await this.commands.cancel(await bodyOf(request)));
      }
      if (request.method === 'POST' && url.pathname === '/v1/commands/decline') {
        await this.authorize(request, 'hub');
        return send(response, 200, await this.commands.decline(await bodyOf(request)));
      }
      if (request.method === 'POST' && pathBits[0] === 'v1' && pathBits[1] === 'sudo' && pathBits.length === 4 && pathBits[3] === 'cancel' && /^[0-9a-f]{32}$/.test(pathBits[2])) {
        await this.authorize(request, 'hub');
        const scope = await bodyOf(request);
        try { return send(response, 200, await this.sudo.cancel(pathBits[2], typeof scope?.thread_id === 'string' ? scope.thread_id : undefined)); }
        catch (error) { if (!error.status) throw Object.assign(new Error('sudo helper unavailable'), { status: 503 }); throw error; }
      }
      if (request.method === 'POST' && url.pathname === '/v1/private-secret') {
        await this.authorize(request, 'hub');
        const result = await privateSecret.handleHubAction(privateSecret.defaultSocketPath(this.privateSecretSocket), await bodyOf(request));
        return send(response, result.status, result.body);
      }
      if (request.method === 'POST' && url.pathname === '/v1/comparison/repair-task') {
        await this.authorize(request, 'hub');
        return send(response, 200, await this.comparison.repairTask(await bodyOf(request)));
      }
      if (request.method === 'POST' && url.pathname === '/v1/report-lookup') {
        await this.authorize(request, 'hub');
        return send(response, 200, await this.verifierReports.lookup(await bodyOf(request)));
      }
      if (request.method === 'POST' && url.pathname === '/v1/comparisons/recovery') {
        await this.authorize(request, 'hub');
        const input = await bodyOf(request);
        if (input?.action === 'preserve') return send(response, 200, await this.comparison.recovery(input));
        const { thread_id: owner, binding } = input || {};
        const session = this.comparison.recoverySession(owner, binding);
        if (input.action === 'stop-status') {
          return send(response, 200, { state: this.recoveryStopConfirmed(session, binding) ? 'stopped' : 'pending' });
        }
        if (input.action !== 'reconcile') die('invalid comparison recovery action');
        if (session.transport === 'native') {
          if (this.archiveInputClosed(owner)) return send(response, 200, { state: 'unresolved', reason: 'Original source is in Archive custody.' });
          return send(response, 200, require('../native/build').verifierReport(this, session));
        }
        return send(response, 200, await this.verifierReports.reconcile(owner, binding));
      }
      if (request.method === 'POST' && ['/v1/comparisons/checkpoint', '/v1/comparisons/verifier-report', '/v1/comparisons/heads', '/v1/comparisons/abandon', '/v1/comparisons/omit'].includes(url.pathname)) {
        await this.authorize(request, 'hub');
        const op = { checkpoint: 'checkpoint', 'verifier-report': 'verifierReport', heads: 'heads', abandon: 'abandon', omit: 'omit' }[url.pathname.split('/').pop()];
        return send(response, 200, await this.comparison[op](await bodyOf(request)));
      }
    return NOT_HANDLED;
  }
}
module.exports = { RoutesMachineMethods };

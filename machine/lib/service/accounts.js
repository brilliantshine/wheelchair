'use strict';
const { adapters, defaultAccount } = require('./adapters');
const { die, accountDir, shellQuote } = require('./values');
const connectors = require('../../../connectors');
const fs = require('node:fs');
const path = require('node:path');
const { scrubOutput, asyncStatus } = require('../../../connectors/common');

class AccountsMethods {

  async checkFreshProviderRunForTerminal(session, _intent) {
    if (!session) return null;
    const adapter = adapters[session.cli];
    const li = session.lead_input;
    let pane = null;
    try { pane = this.pane(session.name); } catch {}
    let pendingInputId = null;
    if (li?.receipts) {
      for (const rec of Object.values(li.receipts)) {
        if (!rec) continue;
        if (rec.disposition === 'pending' || rec.disposition === 'buffered' || rec.disposition === 'queued') {
          if (typeof adapter?.leadInputEvidence === 'function') {
            try {
              const ev = await adapter.leadInputEvidence(session, rec, pane);
              if (ev?.disposition === 'accepted' && ev.turn_state !== 'ended') {
                return {
                  status: 'active',
                  turn_id: ev.turn_id ?? rec.turn_id ?? `turn:${rec.id}`,
                  pending_input_id: null,
                };
              }
            } catch {}
          }
          pendingInputId ||= rec.id;
        }
      }
    }
    if (typeof adapter?.leadInputTurn === 'function' && pane !== null) {
      try {
        const turn = await adapter.leadInputTurn(session, pane, li || {});
        if (turn) {
          return {
            status: turn.turn_state === 'active' ? 'active' : (turn.turn_state === 'ended' ? 'ended' : 'unknown'),
            turn_id: turn.turn_id ?? null,
            pending_input_id: pendingInputId,
          };
        }
      } catch {}
    }
    return pendingInputId ? { pending_input_id: pendingInputId } : null;
  }

  async modelCatalog(cli, dir) {
    const adapter = adapters[cli];
    if (!adapter?.modelCatalog) return { state: 'unknown', models: [] };
    try {
      const result = await adapter.modelCatalog(dir);
      if (Array.isArray(result)) return { state: 'known', models: result };
      return result?.state === 'known' && Array.isArray(result.models) ? { state: 'known', models: result.models } : { state: 'unknown', models: [] };
    } catch { return { state: 'unknown', models: [] }; }
  }
  async admitSplit(input, dir, cli) {
    const spec = adapters[cli]?.splitQuotas;
    if (!spec) {
      if (input.quota_pool != null) die('quota pool is not supported for this provider');
      return;
    }
    const pool = input.quota_pool;
    if (dir || (input.account?.id && input.account.id !== defaultAccount(cli))) die('Antigravity uses the default account');
    if (pool != null && !spec.pools.includes(pool)) die('invalid quota pool');
    const catalog = await this.modelCatalog(cli, dir);
    const row = catalog.models.find(item => item?.value === input.model || item?.id === input.model);
    const signInRefusal = async () => {
      const login = await this.observeSplitStatus(adapters[cli], dir);
      if (login.login_observation !== 'signed_in' || typeof input.sign_in_generation !== 'string' || input.sign_in_generation !== this.signInGeneration.generation) throw Object.assign(new Error('sign-in generation changed or is unknown'), { status: 409 });
    };
    // A confirmed omission from a fresh catalog is reported as such before family classification can hide it.
    if (pool && input.restart_attempt && catalog.state === 'known' && !row) {
      if (pool !== spec.defaultPool) await signInRefusal();
      throw Object.assign(new Error('model is unavailable on this machine'), { status: 409 });
    }
    const family = adapters[cli].poolForModel(input.model, row);
    if (!family || (pool && family !== pool) || (!pool && family !== spec.defaultPool)) throw Object.assign(new Error('model pool unavailable; upgrade or choose a supported model'), { status: 409 });
    if (pool && pool !== spec.defaultPool) {
      await signInRefusal();
      if (catalog.state !== 'known' || !row || (input.effort && Array.isArray(row.efforts) && row.efforts.length && !row.efforts.includes(input.effort))) throw Object.assign(new Error('model availability is unknown or unavailable'), { status: 409 });
    }
  }
  loginRecord(account) {
    if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(account)) die('invalid account');
    let record = this.logins[account];
    const splitLogin = connectors.list().find(manifest => adapters[manifest.cli]?.splitQuotas && account === defaultAccount(manifest.cli));
    if (!record && (this.liveTmux()?.has(`wc-login-${account}`) || (splitLogin && this.signInGeneration.data.attempt))) {
      const defaultEntry = Object.entries(adapters).find(([cli]) => account === defaultAccount(cli));
      if (defaultEntry) record = { cli: defaultEntry[0], dir: null };
      else {
        const dir = accountDir(`~/.wheelchair/accounts/${account}`, account);
        try { const meta = JSON.parse(fs.readFileSync(path.join(dir, 'wheelchair-account.json'), 'utf8')); if (meta.id === account && adapters[meta.cli]) record = { cli: meta.cli, dir }; } catch {}
      }
      if (record) this.logins[account] = record;
    }
    if (!record) throw Object.assign(new Error('login not found'), { status: 404 });
    return record;
  }
  async startLogin(input) {
    const { account, cli } = input, adapter = adapters[cli];
    if (typeof account !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(account) || !adapter) die('invalid account or cli');
    const dir = accountDir(input.dir, account);
    if ((!dir && account !== defaultAccount(cli)) || (dir && Object.keys(adapters).some(cli => account === defaultAccount(cli)))) die('invalid default account');
    if (adapter.resolveCli && !adapter.resolveCli()) { const manifest = connectors.manifest(cli); throw Object.assign(new Error(`${manifest.shortName || manifest.displayName} is not installed`), { status: 409 }); }
    if (dir) adapter.seed(dir, account);
    await adapter.prepare?.(dir);
    const name = `wc-login-${account}`;
    const killTarget = connectors.manifest(cli).login?.killTarget;
    this.tmux(['kill-session', '-t', killTarget === 'pane' ? `=${name}:` : killTarget === 'session' ? `=${name}` : name]);
    const cmd = ['env', `PATH=${process.env.PATH || ''}`, ...Object.entries(adapter.loginEnv(dir)).map(([k, v]) => `${k}=${v}`), ...adapter.loginCommand(dir)].map(shellQuote).join(' ');
    const script = `${cmd}; printf '\n__wc_login_exit %s\n' "$?"; sleep 600`;
    const cwd = adapter.loginCwd?.(this.stateDir);
    const result = this.tmux(['new-session', '-d', '-s', name, '-x', '200', '-y', '50', ...(cwd ? ['-c', cwd] : []), ['sh', '-c', script].map(shellQuote).join(' ')]);
    if (!result.ok) die(result.stderr.trim() || 'login session failed to start');
    this.logins[account] = { cli, dir };
    if (adapters[cli]?.splitQuotas) this.signInGeneration.start();
    return { state: 'starting' };
  }
  loginPane(account) {
    const record = this.loginRecord(account);
    const result = this.tmux(['capture-pane', '-p', '-e', ...(connectors.manifest(record.cli)?.joinPaneLines ? ['-J'] : []), '-t', `=wc-login-${account}:`]);
    if (!result.ok) throw Object.assign(new Error('login pane unavailable'), { status: 409 });
    const pane = scrubOutput(result.stdout);
    if (adapters[record.cli]?.splitQuotas && adapters[record.cli].parseLogin(pane)) this.signInGeneration.challenge();
    return pane;
  }
  loginState(account) {
    const record = this.loginRecord(account), adapter = adapters[record.cli];
    if (adapter.loginResult?.(record)) return adapter.loginResult(record);
    const captured = this.tmux(['capture-pane', '-p', ...(connectors.manifest(record.cli)?.joinPaneLines ? ['-J'] : []), '-t', `=wc-login-${account}:`]);
    const pane = captured.ok ? scrubOutput(captured.stdout) : '';
    const specialized = adapter.loginState?.(record, pane, captured.ok, { liveTmux: () => this.liveTmux(), kill: () => this.tmux(['kill-session', '-t', `=wc-login-${account}:`]), account });
    if (specialized) return specialized;
    if (!captured.ok || /__wc_login_exit \d+/.test(pane)) {
      const observation = adapter.loginStatus(record.dir);
      const logged_in = observation.logged_in;
      if (adapters[record.cli]?.splitQuotas) this.signInGeneration.observe(observation.login_observation, true);
      return { state: logged_in ? 'done' : 'failed', url: null, code: null, wantsCode: false, logged_in };
    }
    if (adapter.loginDone?.(pane)) {
      this.tmux(['kill-session', '-t', `wc-login-${account}`]);
      const observation = adapter.loginStatus(record.dir);
      const logged_in = observation.logged_in;
      if (adapters[record.cli]?.splitQuotas) this.signInGeneration.observe(observation.login_observation, true);
      return { state: logged_in ? 'done' : 'failed', url: null, code: null, wantsCode: false, logged_in };
    }
    const prompt = adapter.loginPrompt?.(pane);
    if (prompt) {
      const { step, keys } = Array.isArray(prompt) ? { step: 'default', keys: prompt } : prompt;
      record.answered_steps ||= new Set();
      if (!record.answered_steps.has(step)) { for (const key of keys) this.tmux(['send-keys', '-t', `wc-login-${account}`, key]); record.answered_steps.add(step); }
    }
    const parsed = adapter.parseLogin(pane);
    if (parsed && adapters[record.cli]?.splitQuotas) this.signInGeneration.challenge();
    return { state: parsed ? 'waiting' : 'starting', url: parsed?.url || null, code: parsed?.code || null, wantsCode: parsed?.wantsCode || false, logged_in: false };
  }
  async observeSplitStatus(adapter, dir) {
    const before = JSON.stringify(this.signInGeneration.data);
    const login = await adapter.loginStatus(dir, asyncStatus);
    if (before !== JSON.stringify(this.signInGeneration.data)) {
      throw Object.assign(new Error('sign-in changed during probe'), { status: 409 });
    }
    this.signInGeneration.observe(login.login_observation);
    return login;
  }
}
module.exports = { AccountsMethods };

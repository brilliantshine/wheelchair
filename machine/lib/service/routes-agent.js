'use strict';
const { NOT_HANDLED } = require('./http');
const { send, bodyOf, requestJson } = require('./http');
const { HUB_HEADER, ROOT } = require('./constants');
const crypto = require('node:crypto');
const { prepareWorkerResult } = require('../comparison-worker-results');
const planning = require('../planning');
const leadInput = require('../lead-input');
const { adapters, defaultAccount, machineKeyedTools } = require('./adapters');
const { screenTools } = require('../screen');
const os = require('node:os');
const { readProjectMcp, hasWindowsProgram } = require('../project-mcp');
const privateSecret = require('../private-secret');
const path = require('node:path');
const fsp = require('node:fs/promises');
const { readJson } = require('./files');
const { nowIso } = require('../hook-timing');
const folderTools = require('../folder-tools');
const { readSharedKeys } = require('../shared-keys');
const { readKeyStore, projectIdentity, usableReason } = require('../project-keys');
const { toolEnv, installExitHandlers, runScript } = require('../tool-run');
const { refusal } = require('../native/owners');
const { submitBinding } = require('./submissions');

class RoutesAgentMethods {
  async routeAgentFiles(context) {
    const { request, response, url } = context;
      if (request.method === 'POST' && url.pathname === '/v1/agent/attachment') {
        const agent = await this.authorize(request, 'agent');
        return send(response, 200, await this.readAttachment(agent, await bodyOf(request)));
      }
      if (request.method === 'POST' && ['/v1/agent/comparisons/intake', '/v1/agent/comparisons/status', '/v1/agent/comparisons/publish'].includes(url.pathname)) {
        const agent = await this.authorize(request, 'agent');
        const op = url.pathname.split('/').pop();
        return send(response, 200, await this.comparison[op](agent, await bodyOf(request)));
      }
      if (request.method === 'POST' && url.pathname === '/v1/agent/gallery') {
        const agent = await this.authorize(request, 'agent');
        if (agent.role !== 'lead') throw Object.assign(new Error('only a lead may publish mockups'), { status: 403 });
        const input = await bodyOf(request);
        const unavailable = { error: 'could not confirm acceptance; run the same command again' };
        if (!this.config.hub_url) return send(response, 503, unavailable);
        try {
          const payload = { session: agent.name, thread_id: agent.thread_id, op: input.op, ...Object.fromEntries(['result_id', 'set', 'caption', 'reply_to', 'notes', 'question_id', 'decision', 'message_id', 'version_id', 'group_id'].filter(key => input[key] !== undefined).map(key => [key, input[key]])) };
          const relay = await requestJson(`${this.config.hub_url.replace(/\/$/, '')}/api/machine/gallery`, 'POST', { [HUB_HEADER]: await this.secret() }, payload, 30000);
          if (relay.status >= 500) return send(response, 503, unavailable);
          let body; try { body = JSON.parse(relay.body || '{}'); } catch { body = { error: relay.body || 'hub returned invalid JSON' }; }
          return send(response, relay.status >= 200 && relay.status < 300 ? 200 : relay.status, body);
        } catch { return send(response, 503, unavailable); }
      }
    return NOT_HANDLED;
  }
  async routeAgentCards(context) {
    const { request, response, url } = context;
      if (request.method === 'POST' && url.pathname === '/v1/agent/cards') {
        const agent = await this.authorize(request, 'agent');
        const relayKey = Symbol('card relay');
        const relay = { session: agent.name, thread_id: agent.thread_id, delivery_id: crypto.randomUUID() };
        this.pendingCardRelays.set(relayKey, relay);
        try {
        let input = await bodyOf(request);
        delete input.follow_update_submit_id;
        if (Object.hasOwn(input, 'comparison_result')) throw Object.assign(new Error('comparison result identity is private'), { status: 422 });
        if (agent.role === 'worker' && agent.comparison_build?.mode === 'comparison' && input.kind === 'result' && input.outcome === 'done') {
          const prepared = await this.withSessionLock(agent.name, async () => {
            const current = this.sessions[agent.name];
            if (!this.comparison?.journal || !current || current.session_instance !== agent.session_instance) throw Object.assign(new Error('comparison result intake unavailable'), { status: 503 });
            return prepareWorkerResult(this.comparison.journal, current, input, {
              isLive: session => session.transport === 'native' ? require('../native/build').alive(this, session)
                : this.liveTmux()?.has(session.name) === true && this.comparisonPaneMatches(session),
            });
          });
          relay.delivery_id = prepared.receipt.delivery_id;
          const result = await this.relayComparisonWorkerResult(prepared.relay);
          return send(response, result.status, result.body);
        }
        if (input.delivery_id) relay.delivery_id = input.delivery_id;
        if (planning.isPlanning(agent) && !(input.kind === 'result' && input.task === 'planning' && input.commit === undefined && input.commits === undefined)) throw Object.assign(new Error('a planning drafter can only send its planning result'), { status: 403 });
        let cardFence = null;
        if (agent.project_lead) {
          if (!['question', 'needs', 'resolve', 'retract', 'file', 'image'].includes(input.kind)) throw Object.assign(new Error("a project lead can't do that"), { status: 403 });
          cardFence = await leadInput.followUpdateFenceMode(this.sessions[agent.name], { service: this, adapters, defaultAccount });
          if (cardFence.mode === 'read-only') {
            throw Object.assign(new Error('project lead cannot post cards during a follow-update turn'), { status: 403 });
          }
          if (cardFence.mode === 'delegated') {
            if (!['question', 'needs', 'resolve', 'retract'].includes(input.kind)) {
              throw Object.assign(new Error('project lead cannot post that card kind during a delegated follow-update turn'), { status: 403 });
            }
            input.follow_update_submit_id = cardFence.submit_id;
          }
        }
        if (input.kind !== 'file') delete input.warnings;
        if (input.kind === 'approval' && agent.role === 'lead') {
          const warnings = [];
          if (this.platform === 'linux') {
            const { missing, openboxInstalled } = screenTools();
            if (missing.length) warnings.push(`Screens won't work on ${os.hostname()}: missing ${missing.join(', ')}. Builds that don't use a screen are unaffected.`);
            else if (!openboxInstalled) warnings.push(`Screens on ${os.hostname()} have no window manager, so apps that need one may misbehave. Optional: sudo apt install openbox.`);
            if (this.win.detected.kernel && agent.worktree) {
              const { mount } = this.win.detected;
              const { mcp } = await readProjectMcp(agent.worktree, { wsl: true, mount, kernel: !!this.win?.detected?.kernel });
              if (hasWindowsProgram(mcp, { mount })) {
                let health = this.win.bridgeHealth();
                if (health.ok === null) health = await this.win.bridgeHealthWait(15000);
                if (health.ok === false) warnings.push(`The Windows bridge won't work on ${os.hostname()}: ${health.reason}. Builds that don't use Windows are unaffected.`);
              }
            }
          }
          if (warnings.length) input.warnings = warnings.slice(0, 10);
        }
        if (input.kind === 'image') input = await this.copyImage(agent, input);
        if (input.kind === 'file') {
          if (agent.role !== 'lead') throw Object.assign(new Error('only a lead may post a file card'), { status: 403 });
          const extra = Object.keys(input).find(key => !['kind', 'path', 'title'].includes(key));
          if (extra) throw Object.assign(new Error(`field ${extra} is not allowed`), { status: 422 });
          if (typeof input.title !== 'string' || !input.title.trim()) throw Object.assign(new Error('title is required'), { status: 422 });
          input = await this.copyFile(agent, input);
        }
        if (input.kind === 'sudo') {
          if (agent.role !== 'lead') throw Object.assign(new Error('only a lead may post a sudo card'), { status: 403 });
          if (this.archiveFenced(agent.thread_id)) throw Object.assign(new Error('thread is archiving'), { status: 409 });
          try { input = { ...input, ...await this.sudo.register(input, agent.thread_id) }; }
          catch (error) {
            if (error.status) throw error;
            throw Object.assign(new Error(`sudo helper not installed on ${os.hostname()}; the user installs it once with: sudo ${ROOT}/sudo-helper/install.sh`), { status: 503 });
          }
        }
        if (input.kind === 'private_secret') {
          if (this.archiveFenced(agent.thread_id)) throw Object.assign(new Error('thread is archiving'), { status: 409 });
          if (agent.role !== 'lead') throw Object.assign(new Error('only a lead may post a private_secret card'), { status: 403 });
          privateSecret.validateCardPayload(input);
        }
        input.delivery_id ||= relay.delivery_id;
        const synchronous = ['done', 'package_done', 'lesson', 'permit', 'post_verify', 'resolve', 'disposition', 'issue'].includes(input.kind) || cardFence?.mode === 'delegated';
        const activeCards = this.spoolActive('cards');
        const owner = agent.thread_id || null;
        if (activeCards.has(owner) && !synchronous) {
          const queued = await this.spool('cards', { ...input, session: agent.name, thread_id: agent.thread_id });
          this.drainSpool('cards').catch(error => this.log(error));
          return send(response, 202, { ok: true, spooled: true, id: queued.payload.delivery_id });
        }
        const busy = activeCards.has(owner);
        if (!busy) activeCards.add(owner);
        try {
        const cardDir = path.join(this.stateDir, 'spool', 'cards');
        const files = (await fsp.readdir(cardDir).catch(() => [])).filter(f => f.endsWith('.json'));
        const cards = await Promise.all(files.map(file => readJson(path.join(cardDir, file), null)));
        const behind = busy || cards.some(card => card && this.spoolOwner('cards', card) === owner)
          || (await this.pendingWorkerReports()).some(report => (report.scope?.thread_id || null) === owner);
        if (synchronous) {
          const unavailable = { error: ({
            done: 'the app is unreachable; the done card was not recorded; try again in a minute',
            package_done: 'the app is unreachable; the package_done card was not recorded; try again in a minute',
            lesson: 'the app did not confirm the lesson; run the same card again in a minute (repeating it is safe)',
            permit: 'the app is unreachable; the permit card was not recorded; try again in a minute',
            post_verify: 'the app is unreachable; the post_verify card was not recorded; try again in a minute',
            issue: 'the app is unreachable; the issue card was not recorded; try again in a minute',
            resolve: 'the app is unreachable; the resolve card was not recorded; try again in a minute',
            disposition: 'the app is unreachable; the disposition card was not recorded; try again in a minute',
          })[input.kind] || 'the app is unreachable; the card was not recorded; try again in a minute' };
          if (behind || !this.config.hub_url) return send(response, 503, unavailable);
          try {
            const payload = { ...input, session: agent.name, thread_id: agent.thread_id, delivery_id: input.delivery_id || crypto.randomUUID() };
            const relay = await requestJson(`${this.config.hub_url.replace(/\/$/, '')}/api/machine/cards`, 'POST', { [HUB_HEADER]: await this.secret() }, payload, this.syncCardTimeoutMs);
            if (relay.status >= 500) return send(response, 503, unavailable);
            let body; try { body = JSON.parse(relay.body || '{}'); } catch { body = { error: relay.body || 'hub returned invalid JSON' }; }
            return send(response, relay.status, body);
          } catch { return send(response, 503, unavailable); }
        }
        if (behind) { const queued = await this.spool('cards', { ...input, session: agent.name, thread_id: agent.thread_id }); return send(response, 202, { ok: true, spooled: true, id: queued.payload.delivery_id }); }
        const queued = await this.spool('cards', { ...input, session: agent.name, thread_id: agent.thread_id });
        if (!this.config.hub_url) return send(response, 202, { ok: true, spooled: true, id: queued.payload.delivery_id });
        try {
          const relay = await requestJson(`${this.config.hub_url.replace(/\/$/, '')}/api/machine/cards`, 'POST', { [HUB_HEADER]: await this.secret() }, queued.payload, this.cardTimeoutMs);
          let body; try { body = JSON.parse(relay.body || '{}'); } catch { body = { error: relay.body || 'hub returned invalid JSON' }; }
          if (relay.status >= 200 && relay.status < 300) { await this.sudo.accepted(queued.payload); await fsp.unlink(queued.file); return send(response, relay.status, body); }
          if ([500, 502, 503, 504].includes(relay.status)) return send(response, 202, { ok: true, spooled: true, id: queued.payload.delivery_id });
          if (relay.status >= 400 && relay.status < 500) { await this.sudo.dropped(queued.payload); await this.rejectSpool('cards', path.basename(queued.file), body.error || `hub refused (${relay.status})`); }
          return send(response, relay.status, body);
        } catch {
          return send(response, 202, { ok: true, spooled: true, id: queued.payload.delivery_id });
        }
        } finally {
          if (!busy) {
            activeCards.delete(owner);
            this.drainSpool('cards').catch(error => this.log(error));
          }
        }
        } finally { this.pendingCardRelays.delete(relayKey); }
      }
    return NOT_HANDLED;
  }
  async routeAgentTools(context) {
    const { request, response, url, planningGitInput } = context;
      if (request.method === 'POST' && url.pathname === '/v1/agent/hooks') {
        const agent = await this.authorize(request, 'agent');
        const receivedAt = nowIso();
        const input = await bodyOf(request);
        return send(response, 202, adapters[agent.cli]?.turnPoller ? { ignored: true } : await this.hook(agent.name, input, { receivedAt, receiptSource: 'direct' }));
      }
      if (request.method === 'POST' && url.pathname === '/v1/agent/win') { const agent = await this.authorize(request, 'agent'); if (agent.repos) return send(response, 422, { error: 'Windows bridge is not supported on multi-repo threads yet' }); return send(response, 200, await this.win.handle(agent, await bodyOf(request))); }
      if (request.method === 'POST' && url.pathname === '/v1/agent/screen') { const agent = await this.authorize(request, 'agent'); return send(response, 200, await this.screens.handle(agent, await bodyOf(request))); }
      if (request.method === 'POST' && url.pathname === '/v1/agent/tools') { const agent = await this.authorize(request, 'agent'); await bodyOf(request); return send(response, 200, { worktree: (agent.primary_worktree || agent.worktree), shared_copy: agent.shared_tools?.copy || null, keyed_unavailable: machineKeyedTools(agent) ? null : adapters[agent.cli].keyedToolsReason?.(agent) || null, keyed_run: machineKeyedTools(agent) ? 'machine' : 'local' }); }
      if (request.method === 'POST' && url.pathname === '/v1/agent/private-tool') {
        const agent = await this.authorize(request, 'agent');
        if (agent.role !== 'lead' || agent.project_lead || agent.assistant) throw Object.assign(new Error('only a thread lead may use private tools'), { status: 403 });
        const input = await bodyOf(request);
        const action = input?.action;
        if (!['list', 'propose', 'call'].includes(action)) throw Object.assign(new Error('invalid private tool action'), { status: 400 });
        const sock = privateSecret.defaultSocketPath();
        let res;
        if (action === 'list') {
          try { res = await privateSecret.callBroker(sock, 'list', {}); }
          catch (error) { return send(response, 503, { error: error.message || 'private secret service unavailable' }); }
          if (!res.body?.ok) return send(response, 422, { error: res.body?.error || 'private-list failed' });
          return send(response, 200, res.body);
        }
        if (action === 'propose') {
          if (!privateSecret.isPlainObject(input.proposal)) throw Object.assign(new Error('proposal must be a JSON object'), { status: 400 });
          if (Buffer.byteLength(JSON.stringify(input.proposal), 'utf8') > privateSecret.MAX_PROPOSAL_BYTES) throw Object.assign(new Error('proposal exceeds 64 KiB'), { status: 400 });
          try { privateSecret.validateProposal(input.proposal); }
          catch (error) { throw Object.assign(new Error(error.message || 'invalid proposal'), { status: 422 }); }
          try { res = await privateSecret.callBroker(sock, 'propose', input.proposal); }
          catch (error) { return send(response, 503, { error: error.message || 'private secret service unavailable' }); }
          if (!res.body?.ok) return send(response, 422, { error: res.body?.error || 'private-propose failed' });
          return send(response, 200, res.body);
        }
        const { tool_id: toolId, revision, operation_id: operationId } = input;
        if (![toolId, revision, operationId].every(v => typeof v === 'string' && v.trim())) {
          throw Object.assign(new Error('private-call requires tool_id, revision and operation_id'), { status: 400 });
        }
        let callArgs;
        try { callArgs = privateSecret.validateCallArgs(input.args === undefined ? {} : input.args); }
        catch (error) { throw Object.assign(new Error(error.message || 'invalid private-call args'), { status: 422 }); }
        try {
          res = await privateSecret.callBroker(sock, 'call', { tool_id: toolId, revision, operation_id: operationId, args: callArgs });
        } catch (error) {
          return send(response, 503, { ok: false, error: error.message || 'private-call failed', unknown_outcome: Boolean(error.unknown_outcome) });
        }
        const body = res.body || {};
        if (!body.ok) return send(response, 422, { ok: false, error: body.error || 'private-call failed', ...(body.unknown_outcome ? { unknown_outcome: true } : {}) });
        return send(response, 200, {
          ok: true,
          http_status: body.http_status,
          data_available: body.data_available,
          data: body.data_available ? (body.data ?? null) : null,
        });
      }
      if (request.method === 'POST' && url.pathname === '/v1/agent/tools/run') {
        const agent = await this.authorize(request, 'agent');
        const controller = new AbortController();
        let runs = this.toolRuns.get(agent.name);
        if (!runs) this.toolRuns.set(agent.name, runs = new Set());
        runs.add(controller);
        const closed = () => { if (!response.writableEnded) controller.abort(); };
        response.on('close', closed);
        try {
          const refuse = (status, error) => { if (!response.destroyed) send(response, status, { error }); };
          const alive = this.isAgentLive(agent);
          if (alive !== true) return refuse(403, 'this session has ended');
          if (!machineKeyedTools(agent)) return refuse(403, "this session can't run keyed tools through the machine");
          const input = await bodyOf(request);
          const object = value => value !== null && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
          if (typeof input?.name !== 'string') return refuse(400, 'invalid name');
          if (!object(input.input)) return refuse(400, 'invalid input');
          if (!object(input.env) || !Object.values(input.env).every(value => typeof value === 'string') || !Object.hasOwn(input.env, 'PATH')) return refuse(400, 'invalid env');
          const found = await folderTools.discover({ worktree: (agent.primary_worktree || agent.worktree), shared: agent.shared_tools?.copy, path: input.env.PATH });
          const row = found.rows.find(row => row.name === input.name && row.status !== 'hidden');
          if (!row) return refuse(404, `unknown tool: ${input.name}`);
          if (row.status !== 'ok') return refuse(422, `${row.name}: ${row.reason}`);
          if (row.kind !== 'script') return refuse(422, 'server tools must be used through MCP or check');
          if (!row.tool.keys.length) return refuse(422, `${row.name} has no keys; run it with wc.js tool run in your own shell`);
          const storeName = folderTools.toolKeyStore(row, !!agent.shared_tools?.own);
          const store = storeName === 'shared' ? await readSharedKeys(this.stateDir) : await readKeyStore(this.stateDir, await projectIdentity((agent.primary_worktree || agent.worktree)));
          const missing = row.tool.keys.filter(key => !Object.hasOwn(store.keys, key) || usableReason(store.keys[key]));
          if (missing.length) return refuse(422, `tool ${row.name} needs ${missing.length === 1 ? 'key' : 'keys'} ${missing.join(', ')}, not set on this machine`);
          const env = toolEnv(input.env, (agent.primary_worktree || agent.worktree)), keys = [];
          for (const key of row.tool.keys) { env[key] = store.keys[key]; keys.push(store.keys[key]); }
          if (controller.signal.aborted) return refuse(403, 'this session has ended');
          installExitHandlers();
          const result = await runScript({ dir: row.dir, tool: row.tool, input: input.input, env, keys, signal: controller.signal });
          if (response.destroyed) return;
          if (result.refused) return refuse(422, result.refused);
          return send(response, 200, { ok: result.ok, text: result.text, stderr: result.stderr, code: result.code, signal: result.signal, timed_out: result.timedOut, truncated: result.truncated });
        } finally { response.off('close', closed); runs.delete(controller); if (!runs.size) this.toolRuns.delete(agent.name); }
      }
      if (request.method === 'POST' && url.pathname === '/v1/agent/tool-keys') { const agent = await this.authorize(request, 'agent'); await bodyOf(request); const found = await folderTools.discover({ worktree: (agent.primary_worktree || agent.worktree), shared: agent.shared_tools?.copy, path: await this.tmuxPath() }); const rows = found.rows.filter(row => row.tool?.keys.length); const result = []; for (const row of rows) { const storeName = folderTools.toolKeyStore(row, !!agent.shared_tools?.own); const store = storeName === 'shared' ? await readSharedKeys(this.stateDir) : await readKeyStore(this.stateDir, await projectIdentity((agent.primary_worktree || agent.worktree))); result.push({ name: row.name, source: row.source, store: storeName, keys: row.tool.keys.map(name => { const reason = Object.hasOwn(store.keys, name) ? usableReason(store.keys[name]) : 'not set on this machine'; return { name, set: reason === null, reason }; }) }); } return send(response, 200, { tools: result }); }
      if (request.method === 'POST' && url.pathname === '/v1/agent/git') { const agent = await this.authorize(request, 'agent'); return send(response, 200, await this.git(agent, planningGitInput || await bodyOf(request))); }
    return NOT_HANDLED;
  }
  async routeAgentRelays(context) {
    const { request, response, url } = context;
      if (request.method === 'POST' && ['/v1/agent/assistant', '/v1/agent/project-lead', '/v1/agent/package', '/v1/agent/board', '/v1/agent/linear-comment'].includes(url.pathname)) {
        const agent = await this.authorize(request, 'agent');
        const input = await bodyOf(request);
        if (url.pathname === '/v1/agent/project-lead') delete input.follow_update_submit_id;
        if (url.pathname === '/v1/agent/board' && (agent.project_lead || agent.assistant)) throw Object.assign(new Error('only a thread lead may do that'), { status: 403 });
        if (url.pathname === '/v1/agent/linear-comment') {
          if (agent.role !== 'lead' || agent.assistant) throw Object.assign(new Error('only a live thread or project lead may do that'), { status: 403 });
          if (agent.project_lead && input?.action !== 'read') {
            const fence = await leadInput.followUpdateFenceMode(this.sessions[agent.name], { service: this, adapters, defaultAccount });
            if (fence.mode === 'read-only' || fence.mode === 'delegated') {
              throw refusal(403, 'project lead cannot perform Linear comment mutations during a follow-update turn');
            }
          }
          delete input.follow_update_submit_id;
        }
        if (url.pathname === '/v1/agent/project-lead') {
          const fence = await leadInput.followUpdateFenceMode(this.sessions[agent.name], { service: this, adapters, defaultAccount });
          if (fence.mode === 'read-only' && !['threads', 'thread', 'thread-overview', 'board', 'follows', 'follow-history', 'delegations', 'memory', 'schedules', 'linear-setup', 'linear-items', 'linear-issues', 'linear-lists'].includes(input?.action)) {
            throw refusal(403, 'project lead cannot perform state-changing actions during a follow-update turn');
          }
          if (fence.mode === 'delegated') {
            if (input?.action === 'consult-reply') {
              throw refusal(403, 'project lead cannot settle consultations during a follow-update turn');
            }
            input.follow_update_submit_id = fence.submit_id;
          }
        }
        if (!this.config.hub_url) return send(response, 503, { error: 'hub unavailable' });
        let relay;
        const relayPath = { '/v1/agent/assistant': 'assistant', '/v1/agent/project-lead': 'project-lead', '/v1/agent/package': 'package', '/v1/agent/board': 'board', '/v1/agent/linear-comment': 'linear-comment' }[url.pathname];
        if (url.pathname === '/v1/agent/project-lead' && input.action === 'memory-correct') {
          delete input._memory_turn;
          const current = this.sessions[agent.name];
          if (current === agent && agent.project_lead && agent.status === 'ready' && !agent.end_reason) {
            const binding = submitBinding(agent);
            let proof = null;
            if (agent.transport === 'native' && this.nativeOwners) {
              const owner = this.nativeOwners.owners.get(agent.name);
              if (this.nativeOwners.matches(owner, agent) && !owner.stopped) {
                try {
                  const state = await this.nativeOwners.inspect(owner.launch);
                  if (state.process === 'running' && state.work === 'active' && state.turn && !state.follow) {
                    const saved = this.nativeOwners.saved(owner);
                    const matches = [...saved.receipts.entries()]
                      .filter(([, r]) => r && r.outcome === 'accepted' && r.op === 'submit' && r.turn === state.turn && !r.follow);
                    if (matches.length === 1) proof = { submit_id: matches[0][0], turn_id: state.turn };
                  }
                } catch {}
              }
            } else if (agent.turn_active && !this.typing.isActive(agent)) {
              if (agent.lead_input?.enrolled) {
                let physical;
                try { physical = this.legacySubmitPane(agent); } catch {}
                const li = agent.lead_input;
                const matches = Object.values(li.receipts || {}).filter(r => r && r.disposition === 'accepted' && r.turn_state === 'active' && !r.terminal_transferred && r.turn_id && r.turn_id === li.active_turn_id && r.session_instance === binding.session_instance && r.pane_generation === binding.pane_generation);
                if (physical && matches.length === 1 && !agent.typing_takeover) proof = { submit_id: matches[0].id, turn_id: matches[0].turn_id };
              } else {
                const saved = agent.memory_active_submit;
                let physical;
                try { physical = this.legacySubmitPane(agent); } catch {}
                if (saved && saved.turn_end_seq === (agent.turn_end_seq || 0) && saved.session_instance === binding.session_instance && saved.pane_generation === binding.pane_generation && saved.takeover === JSON.stringify(agent.typing_takeover ?? null) && physical && physical.target === saved.physical.target && physical.server === saved.physical.server) proof = { submit_id: saved.submit_id, turn_end_seq: saved.turn_end_seq, forwarded_turn_end_seq: saved.forwarded_turn_end_seq };
              }
            }
            if (proof) input._memory_turn = { ...proof, ...binding, session: agent.name, active: true };
          }
        }
        let relayedInput = input;
        if (url.pathname === '/v1/agent/project-lead' && ['follow', 'unfollow'].includes(input?.action)) {
          const explicitOp = (typeof input?.operation_id === 'string' && input.operation_id.trim())
            ? input.operation_id.trim()
            : ((typeof input?.operation === 'string' && input.operation.trim()) ? input.operation.trim() : '');
          relayedInput = { ...input, operation_id: explicitOp || crypto.randomUUID() };
        }
        try { relay = await requestJson(`${this.config.hub_url.replace(/\/$/, '')}/api/machine/${relayPath}`, 'POST', { [HUB_HEADER]: await this.secret() }, { ...relayedInput, calling_session: agent.name }, 120000); }
        catch { return send(response, 503, { error: 'hub unavailable' }); }
        if (relay.status >= 502 && relay.status <= 504) return send(response, 503, { error: 'hub unavailable' });
        response.writeHead(['/v1/agent/board', '/v1/agent/linear-comment'].includes(url.pathname) ? relay.status : (relay.status >= 200 && relay.status < 300 ? 200 : relay.status), { 'content-type': 'application/json; charset=utf-8' });
        return response.end(relay.body);
      }
    return NOT_HANDLED;
  }
  async routeAgentSessions(context) {
    const { request, response, url } = context;
      if (request.method === 'POST' && ['/v1/agent/session', '/v1/agent/round'].includes(url.pathname)) {
        const ingressDeadline = Date.now() + this.retryWindow;
        const agent = await this.authorize(request, 'agent');
        if (url.pathname === '/v1/agent/round' && (agent.role !== 'lead' || agent.assistant || agent.project_lead)) throw Object.assign(new Error('only a thread lead may do that'), { status: 403 });
        const rawDeadline = request.headers['x-wheelchair-launch-deadline'];
        const deadline = Math.min(ingressDeadline, typeof rawDeadline === 'string' && /^\d{1,16}$/.test(rawDeadline) ? Number(rawDeadline) : Infinity);
        const bodyTimer = rawDeadline === undefined ? null : setTimeout(() => request.destroy(), Math.max(0, deadline - Date.now()));
        let input;
        try { input = await bodyOf(request); } finally { if (bodyTimer) clearTimeout(bodyTimer); }
        if (planning.isPlanning(agent) && input?.action !== 'list') throw refusal(403, "a planning drafter can't start or stop sessions");
        if (agent.project_lead) {
          const fence = await leadInput.followUpdateFenceMode(this.sessions[agent.name], { service: this, adapters, defaultAccount });
          if (fence.mode !== 'none' && input?.action !== 'list') {
            throw refusal(403, 'cannot start or stop helpers during a follow-update turn');
          }
        }
        const controller = new AbortController();
        const closed = () => { if (!response.writableEnded) controller.abort(); };
        response.on('close', closed);
        try {
          const result = await this.forwardSession(agent, input, { deadline, signal: controller.signal, route: url.pathname.endsWith('/round') ? 'round' : 'session' });
          if (response.destroyed) return;
          return send(response, 200, result);
        } finally { response.off('close', closed); }
      }
    return NOT_HANDLED;
  }
}
module.exports = { RoutesAgentMethods };

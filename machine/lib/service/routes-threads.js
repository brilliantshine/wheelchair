'use strict';
const { NOT_HANDLED } = require('./http');
const { bodyOf, send } = require('./http');
const path = require('node:path');
const { die, threadName, stripAnsi } = require('./values');
const planning = require('../planning');
const { commandAsync, command, gitIdentityArgs } = require('./run-command');
const connectors = require('../../../connectors');
const fsp = require('node:fs/promises');
const fs = require('node:fs');
const { IMAGE_TYPES } = require('./constants');
const branches = require('../branches');
const { planFiles } = require('./plan-files');
const { isSessionEnrolled, getPublicMetadata: getTerminalPublicMetadata } = require('../lead-terminal');
const { adapters, defaultAccount } = require('./adapters');
const leadInput = require('../lead-input');

class RoutesThreadsMethods {
  async routeThreads(context) {
    const { request, response, url, pathBits } = context;
      if (request.method === 'POST' && url.pathname === '/v1/project-lead/refresh') {
        await this.authorize(request, 'hub'); const input = await bodyOf(request);
        if (typeof input.project_dir !== 'string' || !path.isAbsolute(input.project_dir)) die('invalid project');
        input.multi_repo ? this.projectLead().multiFolder(input.multi_repo, threadName(input.thread_id)) : this.projectLead().folder(path.resolve(input.project_dir), input.thread_id);
        const result = input.multi_repo ? await this.projectLead().runMulti(input.multi_repo, threadName(input.thread_id), false) : await this.projectLead().run(input.project_dir, threadName(input.thread_id), false);
        return send(response, 200, input.multi_repo ? { ok: true, commits: result.commits } : { ok: true, commit: result.commit });
      }
      if (request.method === 'POST' && url.pathname === '/v1/planning-input') { await this.authorize(request, 'hub'); return send(response, 200, await planning.admit(await bodyOf(request), this.sessions, commandAsync)); }
      if (request.method === 'POST' && url.pathname === '/v1/sessions/retire-if-unadmitted') { await this.authorize(request, 'hub'); return send(response, 200, await this.retireIfUnadmitted(await bodyOf(request), { requestUrl: url })); }
      if (request.method === 'GET' && url.pathname === '/v1/native/inventory') {
        await this.authorize(request, 'hub');
        const report = await require('../../native-inventory').machineReport(this).catch(() => null);
        return report ? send(response, 200, report) : send(response, 503, { error: 'inventory unavailable' });
      }
      if (request.method === 'POST' && ['/v1/sessions', '/v1/native/sessions'].includes(url.pathname)) {
        await this.authorize(request, 'hub');
        const started = Date.now();
        let input;
        try {
          input = await bodyOf(request);
          if (url.pathname === '/v1/native/sessions' && input?.required_native_protocol !== 1)
            throw Object.assign(Error('required native protocol missing or unsupported'), { status: 409 });
          this.launchDiagnostic('machine-start-entry', 'start', input.attempt_id, started, 'received');
          await this.waitForHarnessInstall(connectors.manifest(input.cli)?.provider);
          const result = await this.start(input);
          this.launchDiagnostic('machine-start', 'start', input.attempt_id, started, 'success');
          if (response.destroyed) return;
          return send(response, 201, result);
        } catch (error) {
          await this.recordRecoveryRefusal(input, error);
          this.launchDiagnostic('machine-start', 'start', input?.attempt_id, started, error.status && error.status < 500 ? 'terminal-refusal' : 'failure', true);
          throw error;
        }
      }
      if (request.method === 'POST' && pathBits[0] === 'v1' && pathBits[1] === 'sessions' && pathBits.length === 4 && pathBits[3] === 'settle-start') {
        await this.authorize(request, 'hub');
        const input = await bodyOf(request);
        return send(response, 200, await this.settleStart(decodeURIComponent(pathBits[2]), input.thread_id));
      }
      if (request.method === 'GET' && pathBits[0] === 'v1' && pathBits[1] === 'sessions' && pathBits.length === 4 && pathBits[3] === 'start-receipt') {
        await this.authorize(request, 'hub');
        return send(response, 200, this.comparisonReceipt(decodeURIComponent(pathBits[2]), url.searchParams.get('thread_id'), url.searchParams.get('role'), url.searchParams.get('attempt_id'), request.headers['x-wheelchair-start-token'], url.searchParams.get('started_by'), url.searchParams.get('started_by_instance')));
      }
      if (request.method === 'GET' && url.pathname === '/v1/sessions') { await this.authorize(request, 'hub'); await this.reconcilePiExits(); return send(response, 200, this.sessionList()); }
      if (request.method === 'POST' && url.pathname === '/v1/uploads/resolve') { await this.authorize(request, 'hub'); return send(response, 200, await this.resolveUploads(await bodyOf(request))); }
      if (request.method === 'POST' && url.pathname === '/v1/uploads/handoff') { await this.authorize(request, 'hub'); return send(response, 200, await this.handoffUploads(await bodyOf(request))); }
      if (request.method === 'POST' && url.pathname === '/v1/uploads') {
        await this.authorize(request, 'hub');
        const stored = await this.upload(url.searchParams.get('thread_id'), url.searchParams.get('name'), request, url.searchParams.get('vouched') === '1');
        return send(response, 201, { path: stored });
      }
      if (request.method === 'GET' && pathBits[0] === 'v1' && pathBits[1] === 'uploads' && pathBits.length === 4) {
        await this.authorize(request, 'hub');
        const id = threadName(decodeURIComponent(pathBits[2])); const name = decodeURIComponent(pathBits[3]);
        if (!/^[0-9]+-[A-Za-z0-9._-]+$/.test(name)) die('invalid file name');
        await this.requireCompletedHandoff(id, name);
        let file;
        for (const dir of ['uploads', 'kept']) {
          try { file = await fsp.open(path.join(this.stateDir, dir, id, name), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW); break; }
          catch (error) { if (error.code === 'ENOENT') continue; if (error.code === 'ELOOP') throw Object.assign(new Error('not found'), { status: 404 }); throw error; }
        }
        if (!file) throw Object.assign(new Error('not found'), { status: 404 });
        const type = IMAGE_TYPES[path.extname(name).toLowerCase()];
        response.writeHead(200, { 'content-type': type || 'application/octet-stream', 'x-content-type-options': 'nosniff', ...(!type ? { 'content-disposition': `attachment; filename="${name.replace(/^\d+-/, '')}"` } : {}) });
        file.createReadStream().on('error', () => response.destroy()).pipe(response); return;
      }
      if (request.method === 'POST' && url.pathname === '/v1/try') {
        await this.authorize(request, 'hub');
        let input;
        try { input = await bodyOf(request); } catch (error) { if (error.status === 400) error.status = 422; throw error; }
        if (input?.multi_repo || String(input?.project || '').startsWith('multi:') || Object.values(this.sessions).some(s => s.thread_id === input?.thread_id && s.repos)) throw Object.assign(new Error('Try is not supported for multi-repo threads yet'), { status: 422 });
        return send(response, 200, await this.tryService.handle(input));
      }
      if (request.method === 'POST' && ['/v1/branches', '/v1/branches/create'].includes(url.pathname)) {
        await this.authorize(request, 'hub');
        const input = await bodyOf(request);
        if (typeof input.project !== 'string' || !path.isAbsolute(input.project)) die('invalid project');
        return send(response, 200, url.pathname === '/v1/branches' ? await branches.list(input.project) : await this.inRepoQueue(path.resolve(input.project), () => branches.create(input.project, input)));
      }
      if (request.method === 'POST' && url.pathname === '/v1/thread-round') { await this.authorize(request, 'hub'); const input = await bodyOf(request); return send(response, 200, await require('../base-switch').guardRound(this, input, () => require('../thread-round').startRound(this, input, { command, commandAsync }))); }
      if (request.method === 'POST' && url.pathname === '/v1/base-switch') { await this.authorize(request, 'hub'); return send(response, 200, await require('../base-switch').run(this, await bodyOf(request), { commandAsync, gitIdentityArgs })); }
      if (request.method === 'POST' && url.pathname === '/v1/thread-branch') { const arrived = Date.now(); await this.authorize(request, 'hub'); const input = await bodyOf(request); return send(response, 200, await require('../branch-rename').renameThreadBranch(this, input, { command, commandAsync, limitMs: this.branchRenameLimitMs - (Date.now() - arrived) })); }
      if (request.method === 'POST' && url.pathname === '/v1/handoff') {
        await this.authorize(request, 'hub');
        let input;
        try { input = await bodyOf(request); } catch (error) { if (error.status === 400) throw Object.assign(error, { status: 422, handoff: true }); throw error; }
        return send(response, 200, await this.handoff(input));
      }
      if (request.method === 'POST' && url.pathname === '/v1/plan-files') { await this.authorize(request, 'hub'); return send(response, 200, await planFiles(await bodyOf(request), this.sessions)); }
      if (request.method === 'POST' && url.pathname === '/v1/archive-confirmed') {
        await this.authorize(request, 'hub');
        const receipt = await this.archiveConfirmed.request(await bodyOf(request));
        return send(response, receipt.complete ? 200 : 202, receipt);
      }
      if (request.method === 'POST' && url.pathname === '/v1/archive') { await this.authorize(request, 'hub'); const input = await bodyOf(request); return send(response, 200, await this.archive(input.thread_id, input.keep, input.aside_turn_ids, input.cancel_attempts)); }
    return NOT_HANDLED;
  }
  async routeSession(context) {
    const { request, response, url, pathBits } = context;
      if (pathBits[0] === 'v1' && pathBits[1] === 'sessions' && pathBits[2]) {
        const name = decodeURIComponent(pathBits[2]); await this.authorize(request, 'hub');
        if (pathBits[3] === 'message-start' && pathBits[4] === 'v1' && pathBits.length === 6) {
          const action = pathBits[5];
          if (request.method === 'GET' && action === 'capability') return send(response, 200, await this.messageStartRoute(name, action));
          if (request.method === 'GET' && action === 'status') return send(response, 200, await this.messageStartRoute(name, action, { version: Number(url.searchParams.get('version')), session_instance: url.searchParams.get('session_instance'), chain_id: url.searchParams.get('chain_id'), attempt_id: url.searchParams.get('attempt_id'), scan: url.searchParams.get('scan') === '1' }));
          if (request.method === 'POST' && ['submit', 'ack'].includes(action)) return send(response, 200, await this.messageStartRoute(name, action, await bodyOf(request)));
        }
        if (request.method === 'DELETE' && pathBits.length === 3 && url.searchParams.get('recovery_stop') === '1') {
          const result = await this.stopForVerifierRecovery(name, await bodyOf(request));
          return send(response, result.pending ? 202 : 200, result);
        }
        if (request.method === 'DELETE' && pathBits.length === 4 && pathBits[3] === 'follow-update-recovery') {
          const result = await this.stopFollowUpdate(name, await bodyOf(request), url);
          return send(response, result.pending ? 202 : 200, result);
        }
        if (request.method === 'DELETE' && pathBits.length === 3) {
          const draft = [this.sessions[name], this.startingMeta.get(name)].find(planning.isPlanning);
          const attempt = url.searchParams.get('attempt_id') ?? draft?.attempt_id;
          if (draft || url.searchParams.has('attempt_id')) {
            const threadId = url.searchParams.get('thread_id') ?? draft?.thread_id;
            const result = await this.withCleanupAdmission(url, draft?.thread_id || threadId, () => this.cancelPlanning(name, threadId, attempt));
            return send(response, result.pending ? 202 : 200, result);
          }
        }
        if (request.method === 'DELETE' && pathBits.length === 3) {
          const target = this.sessions[name] || this.startingMeta.get(name);
          const result = await this.withCleanupAdmission(url, target?.thread_id, () => this.stop(name), { required: target?.role === 'lead' });
          return send(response, result?.pending ? 202 : 200, result || { ok: true });
        }
        if (request.method === 'GET' && pathBits[3] === 'pane') {
          const value = url.searchParams.get('history');
          let history = 0;
          if (value !== null) {
            if (!/^\d+$/.test(value) || Number(value) > 2000) throw Object.assign(new Error('history must be 0-2000'), { status: 400 });
            history = Number(value);
          }
          const session = this.managed(name);
          if (!isSessionEnrolled(session)) {
            return send(response, 200, { pane: this.pane(name, true, history), typing: this.typing.paneMetadata(session, url.searchParams.get('typing_view'), url.searchParams.get('typing_generation')) });
          }
          let relayNeeded = false;
          const payload = await this.withSessionLock(name, () => this.withHookLock(name, async () => {
            const current = this.managed(name);
            const pane = this.pane(name, true, history);
            const plainPane = stripAnsi(pane);
            const adapter = adapters[current.cli];
            let screen = plainPane;
            let scrollback = 0;
            // Picker authorization uses the live screen coordinates. A history
            // frame can display Back only when that screen is its exact suffix.
            if (history && (current.lead_terminal?.active_prompt?.scope === 'model_picker'
              || adapter?.observeTerminalState?.(current, plainPane)?.overlay === 'model_picker')) {
              try { screen = stripAnsi(this.pane(name, true)); } catch { screen = ''; }
              const prefix = screen && plainPane.endsWith(screen) ? plainPane.slice(0, -screen.length) : null;
              scrollback = prefix === null || (prefix && !prefix.endsWith('\n'))
                ? null
                : prefix.split('\n').length - 1;
            }
            const obs = await this.leadTerminal.observePaneLocked(current, screen, adapter);
            relayNeeded = Boolean(obs?.relayNeeded);
            const meta = getTerminalPublicMetadata(current);
            if (scrollback === null) meta.permission_prompt = null;
            else if (scrollback && meta.permission_prompt?.scope === 'model_picker') {
              meta.permission_prompt.action_line = meta.permission_prompt.action_row + scrollback;
            }
            return { pane, ...meta, typing: this.typing.paneMetadata(current, url.searchParams.get('typing_view'), url.searchParams.get('typing_generation')) };
          }));
          if (relayNeeded) this.leadTerminal.scheduleRelay(name);
          return send(response, 200, payload);
        }
        if (request.method === 'GET' && pathBits[3] === 'transcript') return send(response, 200, await this.transcript(name, url.searchParams.get('offset') || 0, url.searchParams.get('known'), url.searchParams.get('tail') === '1'));
        if (request.method === 'POST' && pathBits[3] === 'switch' && pathBits.length === 4) return send(response, 202, await this.switchSession(name, await bodyOf(request)));
        if (request.method === 'GET' && pathBits[3] === 'switch' && pathBits.length === 5) return send(response, 200, this.getSwitchStatus(name, decodeURIComponent(pathBits[4])));
        if (request.method === 'POST' && pathBits[3] === 'compact' && pathBits.length === 4) return send(response, 200, await this.compact(name));
        if (request.method === 'POST' && pathBits[3] === 'succession' && pathBits.length === 4) {
          const input = await bodyOf(request);
          const result = await this.succession(name, input, { requestUrl: url });
          return send(response, result.state === 'busy' ? 409 : 200, result);
        }
        if (request.method === 'POST' && pathBits[3] === 'restart' && pathBits.length === 4) {
          const input = await bodyOf(request);
          return send(response, 200, await this.restartSession(name, input, { requestUrl: url }));
        }
        if (request.method === 'POST' && pathBits[3] === 'submit' && pathBits.length === 4) {
          const input = await bodyOf(request);
          if (input.follow_update === true) return send(response, 200, await this.submitFollowUpdate(name, input));
          const result = await this.submit(name, String(input.text || ''), { submitId: input.submit_id, midTurn: input.mid_turn === true, restartContext: input.restart_context === true });
          return send(response, 200, result);
        }
        if (request.method === 'GET' && pathBits[3] === 'submit' && pathBits.length === 5) {
          return send(response, 200, await this.getSubmissionStatus(name, decodeURIComponent(pathBits[4]), { followUpdate: url.searchParams.get('follow_update') === '1' }));
        }
        if (request.method === 'POST' && pathBits[3] === 'typing' && pathBits.length === 4) {
          try { return send(response, 200, await this.typing.execute(name, await bodyOf(request))); }
          catch (error) { return send(response, error.status || 500, { error: error.message || String(error), ...(error.code ? { code: error.code } : {}), ...(error.typing ? { typing: error.typing } : {}), ...(error.refused ? { refused: true } : {}), ...(error.no_effect ? { no_effect: true } : {}), ...(error.reason ? { reason: error.reason } : {}), ...(error.guidance ? { guidance: error.guidance } : {}) }); }
        }
        if (request.method === 'POST' && pathBits[3] === 'keys') {
          const input = await bodyOf(request);
          const payload = typeof input === 'string'
            ? { keys: input }
            : {
                keys: String(input?.keys || ''),
                ...(input?.permission_prompt !== undefined ? { permission_prompt: input.permission_prompt } : {}),
                ...(input?.interrupt !== undefined ? { interrupt: input.interrupt } : {}),
              };
          return send(response, 200, await this.rawKeys(name, payload));
        }
      }
    return NOT_HANDLED;
  }
  async routeLeadInput(context) {
    const { request, response, pathBits } = context;
      if (pathBits[0] === 'v1' && pathBits[1] === 'managed-turns' && pathBits[2] && pathBits.length === 4 && request.method === 'POST') {
        await this.authorize(request, 'hub');
        const name = decodeURIComponent(pathBits[2]);
        const input = await bodyOf(request);
        if (pathBits[3] === 'submit') return send(response, 200, await this.managedSubmit(name, input));
        if (pathBits[3] === 'recover') return send(response, 200, await this.managedRecover(name, input));
      }
      if (pathBits[0] === 'v1' && pathBits[1] === 'native-helper-reviews' && pathBits.length === 3 && request.method === 'GET') {
        await this.authorize(request, 'hub');
        const thread = threadName(decodeURIComponent(pathBits[2]));
        return send(response, 200, { pending: await this.nativeOwners.helperReviews(thread) });
      }
      if (pathBits[0] === 'v1' && pathBits[1] === 'lead-input' && pathBits[2]) {
        await this.authorize(request, 'hub');
        const name = decodeURIComponent(pathBits[2]);
        const owner = this.nativeOwners.owners.get(name);
        if (this.nativeOwners.reserved(name) || this.sessions[name]?.transport === 'native') {
          if (!owner?.account || !this.nativeOwners.matches(owner, this.sessions[name])) {
            return send(response, 409, { error: 'unverified native session' });
          }
          const native = require('../native/lead');
          if (request.method === 'GET' && pathBits.length === 3) return send(response, 200, await native.status(this.nativeOwners, owner));
          if (request.method === 'GET' && pathBits[3] === 'review' && pathBits.length === 4) {
            const state = await this.nativeOwners.command(owner.launch, { op: 'review' });
            return send(response, 200, { ...state, session_instance: owner.launch.instance, pane_generation: owner.launch.generation, account: owner.account });
          }
          if (request.method === 'POST' && pathBits[3] === 'consultation' && pathBits.length === 4) {
            return send(response, 200, await native.consultation(this.nativeOwners, owner, await bodyOf(request)));
          }
          if (request.method === 'POST' && pathBits[3] === 'answer' && pathBits.length === 4) return send(response, 202, await native.answer(this.nativeOwners, owner, await bodyOf(request)));
          if (request.method === 'POST' && pathBits[3] === 'interrupt' && pathBits.length === 4) return send(response, 200, await native.interrupt(this.nativeOwners, owner, await bodyOf(request)));
          if (request.method === 'POST' && pathBits[3] === 'submit' && pathBits.length === 4) return send(response, 200, await native.submit(this.nativeOwners, owner, await bodyOf(request)));
          if (request.method === 'POST' && pathBits[3] === 'report-notice' && pathBits.length === 4) return send(response, 200, await native.reportNotice(this.nativeOwners, owner, await bodyOf(request)));
          if (request.method === 'GET' && pathBits[3] === 'receipts' && pathBits.length === 5) return send(response, 200, await native.receipt(this.nativeOwners, owner, decodeURIComponent(pathBits[4])));
          if (request.method === 'POST' && pathBits[3] === 'receipts' && pathBits[5] === 'finalize' && pathBits.length === 6) {
            return send(response, 200, await native.finalizeReceipt(this.nativeOwners, owner, decodeURIComponent(pathBits[4]), await bodyOf(request)));
          }
          return send(response, 409, { error: 'unsupported native operation' });
        }
        if (request.method === 'GET' && pathBits.length === 3) return send(response, 200, await leadInput.getLeadInputStatus(this, name, { adapters, defaultAccount }));
        if (request.method === 'POST' && pathBits[3] === 'enroll' && pathBits.length === 4) return send(response, 200, await leadInput.enrollLeadInput(this, name, await bodyOf(request), { adapters, defaultAccount }));
        if (request.method === 'POST' && pathBits[3] === 'submit' && pathBits.length === 4) return send(response, 200, await leadInput.submitLeadInput(this, name, await bodyOf(request), { adapters, defaultAccount }));
        if (request.method === 'GET' && pathBits[3] === 'receipts' && pathBits.length === 5) return send(response, 200, await leadInput.getLeadInputReceipt(this, name, decodeURIComponent(pathBits[4]), { adapters, defaultAccount }));
        if (request.method === 'POST' && pathBits[3] === 'receipts' && pathBits[5] === 'finalize' && pathBits.length === 6) return send(response, 200, await leadInput.finalizeLeadInputReceipt(this, name, decodeURIComponent(pathBits[4]), await bodyOf(request), { adapters, defaultAccount }));
        if (request.method === 'POST' && pathBits[3] === 'consultation' && pathBits.length === 4) return send(response, 200, await leadInput.submitConsultation(this, name, await bodyOf(request), { adapters, defaultAccount }));
      }
    return NOT_HANDLED;
  }
}
module.exports = { RoutesThreadsMethods };

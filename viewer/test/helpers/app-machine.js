'use strict';

// Small machine-service double; archive response matches the T2b service contract.
const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const comparisonRoles = new Set(['sub-lead', 'worker', 'verifier']);
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { freePort } = require('./server.js');
const { closeHttpServer, trackHttpConnections } = require('../../../test-support/http-teardown.js');

const REPO_HEAD = execFileSync('git', ['-C', __dirname, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}

function send(response, status, value) {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(value));
}

function waitDelay(ms, response) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => { cleanup(); resolve(); }, ms);
    if (typeof timer.unref === 'function') timer.unref();
    const cleanup = () => { clearTimeout(timer); response.removeListener('close', onClose); };
    const onClose = () => { cleanup(); resolve(); };
    response.once('close', onClose);
  });
}

// Another tmux session on the machine, which the real service lists as unmanaged.
const UNMANAGED = { name: 'other-shell', managed: false };

async function startMachine(secret = 'machine-test-secret', options = {}) {
  const port = await freePort();
  const sessions = new Map();
  // Fixtures that seed their own launch or ready events keep the default projection.
  const identityRoles = new Set(options.identityRoles);
  const retiredRestarts = new Set();
  const leadInputs = new Map();
  const installJobs = new Map();
  let lastInstallStart = 0;
  const calls = [];
  const status = {
    // The hub's own commit: this repo, the same checkout the test server runs from.
    version: REPO_HEAD,
    comparison_launch: 1,
    claude: { installed: true, logged_in: true },
    codex: { installed: true, logged_in: true },
    accounts: [{ id: 'default-claude', cli: 'claude', logged_in: true }, { id: 'default-gpt', cli: 'codex', logged_in: true }],
  };
  const initialStatus = structuredClone(status);
  const rosterProjection = session => ({
    ...startProjection(session),
    ...((status.live_restart === 1 || (identityRoles.has(session.role) && session.session_instance)) && { managed: true }),
  });
  const projectSetupReplies = {};
  const handoffReplies = {};
  const planReplies = {};
  let keptUploads;
  const projectToolsReplies = {};
  const sharedKeysReplies = {};
  let usageReply = { status: 200, delay: 0, reading: null };
  let refreshDelay = 0;
  const initialUploadsDir = options.uploadsDir ?? null;
  let uploadsDir = initialUploadsDir;
  let preflightOk = true;
  let statusOverride = null;
  let transportReply = null;
  let startOk = true;
  let stopOk = true;
  // Start the next sessions but hang up before answering, as a start slower than the hub waits.
  // A number drops that many starts in a row; true drops one.
  let dropNextStart = 0, pendingRole = false;
  let submitOk = true;
  let archiveKept = [];
  let uploadsRemoved = true;
  let resetUpload = false;
  const uploads = new Map();
  let sessionsAvailable = true;
  let projects = { found: [], folder_error: undefined, bad: {} };
  let projectsAvailable = true;
  let branchAnswer = null;
  let repositoryDefault = null;
  let startFailure = null;
  let preview = { ok: true, text: 'Previewed message.' };
  // Opt-in double of the confirmed Archive entry point (`startMachine(secret, { archiveConfirmed: true })`).
  // The receipt is the agreed one: {protocol:1, thread_id, operation_id, incarnation, revision, legacy_drained,
  // stopped, complete, pending, attention, stopped_sessions, kept_files, worktrees}. Default behaviour: `stop`
  // stops the thread's sessions and reports stopped/drained; `preserve` completes. `override` may return a
  // {status, body} (or 'drop' to hang up) to script offline, partial, foreign and regressed replies.
  const archiveConfirmed = {
    enabled: options.archiveConfirmed === true,
    calls: [],
    revisions: new Map(),
    override: null,
    ownershipPending: false,
  };
  function confirmedArchive(response, input) {
    archiveConfirmed.calls.push(structuredClone(input));
    const scripted = archiveConfirmed.override?.(input, archiveConfirmed);
    if (scripted === 'drop') return response.destroy();
    if (scripted) return send(response, scripted.status, scripted.body);
    const revision = (archiveConfirmed.revisions.get(input.operation_id) || 0) + 1;
    archiveConfirmed.revisions.set(input.operation_id, revision);
    const stoppedSessions = [...sessions.values()].filter((item) => item.thread_id === input.thread_id).map((item) => { item.running = false; item.status = 'stopped'; return item.name; });
    const complete = input.step === 'preserve';
    return send(response, complete ? 200 : 202, {
      protocol: 1, thread_id: input.thread_id, operation_id: input.operation_id, incarnation: input.incarnation, revision,
      legacy_drained: true, stopped: true, complete, pending: complete ? [] : [{ code: 'preserve', message: 'Waiting for the hub to release custody.' }], attention: [],
      stopped_sessions: stoppedSessions, kept_files: input.keep || [], worktrees: [],
    });
  }
  const server = http.createServer(async (request, response) => {
    if (request.headers['x-wheelchair-machine-secret'] !== secret) {
      return send(response, 401, { error: 'machine secret required' });
    }
    const url = new URL(request.url, 'http://machine.test');
    if (request.method === 'POST' && url.pathname === '/v1/uploads') {
      if (resetUpload) {
        request.once('data', () => request.destroy());
        return;
      }
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const id = url.searchParams.get('thread_id');
      const n = uploadsDir ? [...uploads.keys()].filter((key) => key.startsWith(id + '/')).length + 1 : 1;
      const name = `${n}-${url.searchParams.get('name')}`;
      const bytes = Buffer.concat(chunks);
      uploads.set(`${id}/${name}`, bytes);
      if (uploadsDir) { fs.mkdirSync(path.join(uploadsDir, id), { recursive: true }); fs.writeFileSync(path.join(uploadsDir, id, name), bytes); }
      calls.push({ method: request.method, path: url.pathname, body: Buffer.concat(chunks) });
      return send(response, 201, { path: uploadsDir ? path.join(uploadsDir, id, name) : `/fake/uploads/${id}/${name}` });
    }
    if (request.method === 'GET' && url.pathname.startsWith('/v1/uploads/')) {
      const key = url.pathname.slice('/v1/uploads/'.length);
      const diskPath = uploadsDir && path.join(uploadsDir, key);
      const data = diskPath && fs.existsSync(diskPath) ? fs.readFileSync(diskPath) : uploads.get(key);
      if (!data) return send(response, 404, { error: 'not found' });
      response.writeHead(200, { 'content-type': 'image/png', 'x-content-type-options': 'nosniff' });
      return response.end(data);
    }
    const write = ['POST', 'PUT'].includes(request.method);
    const input = write ? await readBody(request) : {};
    calls.push({ method: request.method, path: url.pathname, body: input });
    if (url.pathname === '/v1/agent-transport' && ['GET', 'POST'].includes(request.method)) {
      if (transportReply === 'drop') return response.destroy();
      if (transportReply) return send(response, transportReply.status, transportReply.body);
      if (!['native', 'terminal'].includes(status.agent_transport)) return send(response, 404, { error: 'not found' });
      if (request.method === 'POST') {
        if (!['native', 'terminal'].includes(input.transport)) return send(response, 400, { error: 'invalid agent transport' });
        status.agent_transport = input.transport;
        for (const kind of ['lead', 'project-lead']) if (status.native_starts?.default?.[kind]) status.native_starts.default[kind].required = input.transport === 'native';
        if (status.native_starts?.assistant) status.native_starts.assistant.required = input.transport === 'native';
      }
      return send(response, 200, { transport: status.agent_transport });
    }
    const install = url.pathname.match(/^\/v1\/harnesses\/([^/]+)\/install$/);
    if (install && ['GET', 'POST'].includes(request.method)) {
      const provider = install[1];
      if (!require('../../../connectors').byProvider(provider)) return send(response, 404, { error: 'unknown provider' });
      const current = installJobs.get(provider);
      if (request.method === 'GET') return send(response, 200, current || { state: 'idle', exit_code: null, output_tail: '', started_at: null, finished_at: null, explanation: null });
      if (current?.state === 'running') return send(response, 409, { error: 'already installing' });
      lastInstallStart = Math.max(Date.now(), lastInstallStart + 1);
      const started_at = new Date(lastInstallStart).toISOString();
      installJobs.set(provider, { state: 'running', exit_code: null, output_tail: '', started_at, finished_at: null, explanation: null });
      return send(response, 202, { state: 'running', started_at });
    }
    const terminal = url.pathname.match(/^\/v1\/sessions\/([^/]+)\/(pane|keys|typing)$/);
    if (options.terminal && terminal) {
      const session = sessions.get(decodeURIComponent(terminal[1]));
      const reply = await options.terminal({ operation: terminal[2], session, input, query: url.searchParams });
      if (reply === 'drop') return response.destroy();
      if (reply) return send(response, reply.status || 200, reply.body);
    }
    if (/^\/v1\/projects\/(browse|check-duplicate|clone|init)$/.test(url.pathname)) {
      const key = url.pathname.split('/').pop();
      let reply = projectSetupReplies[key] ?? (key === 'check-duplicate' ? { duplicate: false } : { status: 404, body: { error: 'not found' } });
      if (Array.isArray(reply)) reply = reply.shift();
      if (typeof reply === 'function') reply = await reply(input, url);
      return send(response, reply.status || 200, reply.body === undefined ? reply : reply.body);
    }
    if (request.method === 'POST' && /^\/v1\/shared-keys\/(read|save|remove)$/.test(url.pathname)) {
      const reply = sharedKeysReplies[url.pathname.split('/').pop()] || { status: 200, body: {} };
      response.writeHead(reply.status, { 'content-type': 'application/json' });
      response.end(reply.raw || JSON.stringify(reply.body));
      return;
    }
    if (request.method === 'POST' && /^\/v1\/project-tools\/(read|save|remove-key|key-status)$/.test(url.pathname)) {
      const reply = projectToolsReplies[url.pathname.split('/').pop()] || { status: 200, body: {} };
      if (reply.delay) await waitDelay(reply.delay, response);
      if (response.destroyed || response.writableEnded) return;
      if (reply.raw !== undefined) { response.writeHead(reply.status || 200); return response.end(reply.raw); }
      return send(response, reply.status || 200, reply.body);
    }
    if (request.method === 'POST' && url.pathname === '/v1/plan-files') {
      let reply = planReplies[input.action] || { status: 404, body: { error: 'not found' } };
      if (typeof reply === 'function') reply = await reply(input);
      return send(response, typeof reply.status === 'number' ? reply.status : 200, reply.body === undefined ? reply : reply.body);
    }
    if (request.method === 'POST' && url.pathname === '/v1/handoff') {
      let reply = handoffReplies[input.action];
      if (Array.isArray(reply)) reply = reply.shift();
      if (typeof reply === 'function') reply = await reply(input);
      reply ||= { result: 'failed', error: 'handoff action not scripted' };
      return send(response, reply.status || 200, reply.body === undefined ? reply : reply.body);
    }
    if (request.method === 'POST' && url.pathname === '/v1/usage') {
      const reply = typeof usageReply === 'function' ? await usageReply(input) : usageReply;
      if (reply.delay) await waitDelay(reply.delay, response);
      if (response.destroyed || response.writableEnded) return;
      return send(response, reply.status || 200, reply.status && reply.status !== 200 ? { error: reply.error || 'usage failed' } : { reading: reply.reading || { account: input.account, five_hour: null, week: null } });
    }
    if (request.method === 'POST' && url.pathname === '/v1/project-lead/refresh') {
      if (refreshDelay) await waitDelay(refreshDelay, response);
      if (response.destroyed || response.writableEnded) return;
      return send(response, 200, { ok: true, commit: 'a'.repeat(40) });
    }
    const receiptName = url.pathname.match(/^\/v1\/sessions\/([^/]+)\/start-receipt$/)?.[1];
    if (request.method === 'GET' && receiptName) {
      if (status.comparison_launch !== 1) return send(response, 404, { error: 'not found' });
      const name = decodeURIComponent(receiptName);
      const { thread_id, role, attempt_id, started_by, started_by_instance } = Object.fromEntries(url.searchParams);
      const session = sessions.get(name);
      if (!session) return send(response, 404, { error: 'start receipt not found' });
      const exact = session.attempt_id ? session.attempt_id === attempt_id
        : session.token && session.token === request.headers['x-wheelchair-start-token'];
      const callerTokenMatches = Boolean(started_by && session.token && session.token === request.headers['x-wheelchair-start-token']);
      if ((!comparisonRoles.has(role) && !callerTokenMatches) || session.purpose === 'planning' || session.thread_id !== thread_id
        || session.role !== role || !exact || (started_by && session.started_by !== started_by)
        || (started_by_instance && session.started_by_instance !== started_by_instance)) {
        return send(response, 409, { error: 'start receipt identity mismatch or incompatible legacy receipt' });
      }
      if (pendingRole) return send(response, 200, { state: 'starting', name, thread_id, role, attempt_id,
        started_by: session.started_by, started_by_instance: session.started_by_instance });
      const publicSession = startProjection(session);
      delete publicSession.token;
      return send(response, 200, { state: 'started', name, thread_id, role, attempt_id,
        ...(started_by ? { started_by: session.started_by, started_by_instance: session.started_by_instance } : {}),
        comparison_build: session.comparison_build, session: publicSession });
    }
    if (request.method === 'POST' && ['/v1/sessions', '/v1/native/sessions'].includes(url.pathname)) {
      if (url.pathname === '/v1/native/sessions' && input.required_native_protocol !== 1)
        return send(response, 409, { error: 'required native protocol missing' });
      const guarded = ['expected_version', 'comparison_build', 'comparison_report'].some(key => Object.hasOwn(input, key));
      const prior = sessions.get(input.name);
      if (guarded && status.comparison_launch !== 1) return send(response, 422, { error: 'guarded launch unsupported' });
      if (guarded || prior?.comparison_build) {
        const build = input.comparison_build;
        if (!guarded || !comparisonRoles.has(input.role) || input.purpose !== undefined
          || !input.token || !input.attempt_id || !build || Object.keys(build).sort().join(',') !== 'approval_id,mode,run_id'
          || !build.run_id || !build.approval_id || !['comparison', 'standalone'].includes(build.mode)) {
          return send(response, 409, { error: 'invalid comparison launch' });
        }
        if (prior) {
          const identity = ['thread_id', 'role', 'attempt_id', 'token', 'comparison_build', 'comparison_report'];
          if (identity.some(key => !isDeepStrictEqual(prior[key], input[key]))) return send(response, 409, { error: 'comparison launch identity mismatch' });
          return send(response, 201, startProjection(prior));
        }
        if (input.expected_version !== status.version) return send(response, 409, { error: 'comparison launch version mismatch' });
      }

      const failure = startFailure?.(input);
      if (failure) return send(response, failure.status, failure.body);
      if (!startOk) return send(response, 503, { error: 'start refused' });
      if (pendingRole) {
        startSession(null, sessions, input, identityRoles, repositoryDefault);
        return send(response, 503, { code: 'native_role_pending', error: 'waiting for role' });
      }
      if (dropNextStart > 0) {
        dropNextStart -= 1;
        startSession(null, sessions, input, identityRoles, repositoryDefault);
        return response.socket.destroy();
      }
      return startSession(response, sessions, input, identityRoles, repositoryDefault);
    }
    if (request.method === 'POST' && url.pathname === '/v1/preview') {
      return send(response, preview.ok ? 200 : 503, preview.ok ? { text: preview.text } : { error: preview.error || 'preview unavailable' });
    }
    if (request.method === 'GET' && url.pathname === '/v1/sessions') {
      if (!sessionsAvailable) return send(response, 503, { error: 'machine unavailable' });
      return send(response, 200, [...Array.from(sessions.values(), rosterProjection), UNMANAGED]);
    }
    const settleName = url.pathname.match(/^\/v1\/sessions\/([^/]+)\/settle-start$/)?.[1];
    if (request.method === 'POST' && settleName) {
      const session = sessions.get(decodeURIComponent(settleName));
      if (!session) return send(response, 200, { state: 'absent' });
      if (!stopOk || session.thread_id !== input.thread_id || session.role !== 'lead') return send(response, 200, { state: 'unknown' });
      Object.assign(session, { running: false, status: 'stopped' });
      return send(response, 200, { state: 'stopped' });
    }
    const restartName = url.pathname.match(/^\/v1\/sessions\/([^/]+)\/restart$/)?.[1];
    if (request.method === 'POST' && restartName && status.live_restart === 1) {
      const name = decodeURIComponent(restartName);
      const { action, thread_id, restart_attempt } = input;
      if (!['stop', 'inspect', 'retire'].includes(action) || !thread_id
        || (action === 'stop' ? restart_attempt != null : !restart_attempt)) {
        return send(response, 400, { error: 'invalid restart request' });
      }
      const session = sessions.get(name);
      if (session && (session.thread_id !== thread_id || session.role !== 'lead'
        || (restart_attempt && session.restart_attempt !== restart_attempt))) {
        return send(response, 409, { error: 'session identity mismatch' });
      }
      const key = JSON.stringify([name, thread_id, restart_attempt]);
      if (action === 'inspect' && retiredRestarts.has(key)) return send(response, 200, { state: 'retired' });
      if (action === 'retire' || (action === 'stop' && session)) {
        if (!stopOk) return send(response, 503, { error: 'machine unavailable' });
        if (session) Object.assign(session, { running: false, status: 'stopped' });
        if (action === 'retire') {
          retiredRestarts.add(key);
          return send(response, 200, { state: 'retired' });
        }
      }
      if (!session) return send(response, 200, { state: 'absent' });
      const receipt = startProjection(session);
      delete receipt.token;
      if (receipt.account?.id) receipt.account = receipt.account.id;
      return send(response, 200, { state: session.running ? 'running' : 'stopped', session: receipt });
    }
    if (url.pathname.startsWith('/v1/lead-input/')) {
      const [, , , encodedName, action, inputId] = url.pathname.split('/');
      const name = decodeURIComponent(encodedName);
      const session = sessions.get(name);
      const leadInput = leadInputs.get(name);
      if (!session || !leadInput) return send(response, 404, { error: 'not found' });
      if (request.method === 'GET' && action === undefined) return send(response, 200, leadInput.status);
      if (request.method === 'GET' && action === 'receipts') {
        const receipt = leadInput.receipts.get(decodeURIComponent(inputId));
        return receipt ? send(response, 200, receipt) : send(response, 404, { error: 'receipt not found' });
      }
      if (request.method === 'POST' && action === 'submit') {
        const prior = leadInput.receipts.get(input.id);
        if (prior) return send(response, 200, prior);
        if (leadInput.refuseBeforeInput) return send(response, 200, { id: input.id, disposition: 'no_effect', reason: 'composer_unfocused' });
        if (!submitOk) return send(response, 503, { error: 'temporarily unavailable' });
        session.submits ||= [];
        (session.raw_submits ||= []).push(input.text);
        session.submits.push(withoutAppTrailer(input.text));
        const turnId = input.intent === 'send_now' && input.turn_id ? input.turn_id : `fixture-turn-${input.id}`;
        leadInput.status.turn_id = turnId;
        leadInput.status.idle_boundary = null;
        const receipt = {
          id: input.id,
          disposition: leadInput.pendingContinue && input.text.startsWith('Continue.') ? 'pending' : 'accepted',
          turn_id: turnId,
          turn_state: 'active',
          transcript_record: { uuid: `input-${session.submits.length}` },
        };
        leadInput.receipts.set(input.id, receipt);
        return send(response, 200, receipt);
      }
      return send(response, 404, { error: 'not found' });
    }
    if (request.method === 'POST' && /\/submit$/.test(url.pathname)) {
      return submit(response, sessions, url, input, submitOk);
    }
    if (request.method === 'POST' && /\/keys$/.test(url.pathname)) {
      return send(response, 200, { ok: true });
    }
    if (request.method === 'GET' && /\/transcript$/.test(url.pathname)) {
      const found = sessions.get(decodeURIComponent(url.pathname.split('/')[3]));
      if (!found) return send(response, 404, { error: 'unknown session' });
      const data = found.transcript || '';
      if (found.transcriptGeneration) {
        const gen = found.transcriptGeneration;
        const end = Buffer.byteLength(data);
        const known = url.searchParams.get('known');
        if (known === `${gen}:${end}`) return send(response, 200, { unchanged: true, gen, end });
        const offset = Number(url.searchParams.get('offset'));
        const start = url.searchParams.get('tail') === '1' && Number.isSafeInteger(offset)
          && offset >= 0 && offset <= end && known === `${gen}:${offset}` ? offset : 0;
        return send(response, 200, { offset: end, data: Buffer.from(data).subarray(start).toString(), gen, end, start });
      }
      return send(response, 200, { offset: Buffer.byteLength(data), data });
    }
    if (request.method === 'GET' && /\/pane$/.test(url.pathname)) {
      return send(response, 200, { pane: 'fake pane' });
    }
    if (request.method === 'DELETE' && url.pathname.startsWith('/v1/sessions/')) {
      if (!stopOk) return send(response, 503, { error: 'machine unavailable' });
      return stopSession(response, sessions, url);
    }
    if (request.method === 'POST' && url.pathname === '/v1/archive-confirmed') {
      if (!archiveConfirmed.enabled) return send(response, 404, { error: 'not found' });
      return confirmedArchive(response, input);
    }
    if (request.method === 'POST' && url.pathname === '/v1/archive') {
      return archive(response, sessions, input.thread_id, archiveKept, uploadsRemoved, keptUploads);
    }
    if (request.method === 'POST' && ['/v1/branches', '/v1/branches/create'].includes(url.pathname) && branchAnswer) {
      const reply = await branchAnswer(url.pathname, input);
      return send(response, reply.status, reply.body);
    }
    if (request.method === 'GET' && url.pathname === '/v1/projects') {
      if (!projectsAvailable) return send(response, 404, { error: 'not found' });
      return projectsReply(response, url, projects);
    }
    if (request.method === 'GET' && url.pathname === '/v1/status') {
      if (statusOverride) {
        const reply = typeof statusOverride === 'function' ? await statusOverride() : statusOverride;
        if (reply === 'drop') return response.destroy();
        if (reply) return send(response, reply.status || 200, reply.body ?? {});
      }
      const accounts = Array.isArray(status.accounts)
        ? status.accounts.map((a) => a.id.startsWith('default-') && status[a.cli] ? { ...a, logged_in: status[a.cli].logged_in } : a)
        : status.accounts;
      return send(response, 200, { ...status, ...(archiveConfirmed.enabled ? { archive_confirmed_protocol: 1 } : {}), ...(accounts !== undefined ? { accounts } : {}), sessions: [...Array.from(sessions.values(), rosterProjection), UNMANAGED] });
    }
    if (request.method === 'POST' && url.pathname === '/v1/preflight') {
      const ok = typeof preflightOk === 'function' ? preflightOk(input) : preflightOk;
      if (ok === 'drop') return response.destroy();
      return send(response, ok ? 200 : 409, ok ? { ok: true, status: 0, stdout: '', stderr: '' } : { ok: false, status: 2, stdout: '', stderr: '', error: 'Codex is signed out. Sign in under Settings → AI providers → Accounts.' });
    }
    return send(response, 404, { error: 'not found' });
  });
  trackHttpConnections(server);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return {
    port,
    secret,
    get refreshDelay() { return refreshDelay; },
    set refreshDelay(value) { refreshDelay = value; },
    get usageReply() { return usageReply; },
    set usageReply(value) { usageReply = value; },
    get uploadsDir() { return uploadsDir; },
    set uploadsDir(value) { uploadsDir = value; },
    sessions,
    calls,
    archiveConfirmed,
    handoffReplies,
    planReplies,
    get keptUploads() { return keptUploads; },
    set keptUploads(value) { keptUploads = value; },
    projectToolsReplies, sharedKeysReplies, projectSetupReplies, leadInputs,
    status,
    finishInstall(provider, state, explanation = null) {
      const job = installJobs.get(provider);
      if (!job || job.state !== 'running' || !['succeeded', 'failed'].includes(state)) throw new Error('no running install');
      Object.assign(job, { state, exit_code: state === 'succeeded' ? 0 : 1, finished_at: new Date().toISOString(), explanation });
    },
    set pendingRole(value) { pendingRole = value; },
    get dropNextStart() { return dropNextStart; },
    set dropNextStart(value) { dropNextStart = value === true ? 1 : Number(value) || 0; },
    get stopOk() { return stopOk; },
    set stopOk(value) { stopOk = Boolean(value); },
    get startOk() { return startOk; },
    set startOk(value) { startOk = Boolean(value); },
    get preflightOk() { return preflightOk; },
    set preflightOk(value) { preflightOk = typeof value === 'function' ? value : Boolean(value); },
    get transportReply() { return transportReply; },
    set transportReply(value) { transportReply = value; },
    get statusOverride() { return statusOverride; },
    set statusOverride(value) { statusOverride = value || null; },
    get submitOk() { return submitOk; },
    set submitOk(value) { submitOk = Boolean(value); },
    get uploadsRemoved() { return uploadsRemoved; },
    set uploadsRemoved(value) { uploadsRemoved = value; },
    get resetUpload() { return resetUpload; },
    set resetUpload(value) { resetUpload = Boolean(value); },
    get archiveKept() { return archiveKept; },
    set archiveKept(value) { archiveKept = Array.isArray(value) ? value : []; },
    get sessionsAvailable() { return sessionsAvailable; },
    set sessionsAvailable(value) { sessionsAvailable = Boolean(value); },
    get projects() { return projects; },
    set projects(value) { projects = { ...projects, ...value }; },
    set repositoryDefault(value) { repositoryDefault = value; },
    set startFailure(value) { startFailure = value; },
    get branchAnswer() { return branchAnswer; },
    set branchAnswer(value) { branchAnswer = value; },
    get projectsAvailable() { return projectsAvailable; },
    set projectsAvailable(value) { projectsAvailable = Boolean(value); },
    get preview() { return preview; },
    set preview(value) { preview = { ...preview, ...value }; },
    reset() {
      sessions.clear(); leadInputs.clear(); retiredRestarts.clear(); installJobs.clear(); lastInstallStart = 0; calls.length = 0; uploads.clear();
      for (const object of [status, handoffReplies, planReplies, projectToolsReplies, sharedKeysReplies, projectSetupReplies]) {
        for (const key of Object.keys(object)) delete object[key];
      }
      Object.assign(status, structuredClone(initialStatus));
      keptUploads = undefined; usageReply = { status: 200, delay: 0, reading: null };
      refreshDelay = 0; uploadsDir = initialUploadsDir; preflightOk = true; statusOverride = null; transportReply = null; startOk = true;
      stopOk = true; pendingRole = false; dropNextStart = 0; submitOk = true; archiveKept = [];
      uploadsRemoved = true; resetUpload = false; sessionsAvailable = true;
      projects = { found: [], folder_error: undefined, bad: {} }; projectsAvailable = true; branchAnswer = null; repositoryDefault = null; startFailure = null;
      preview = { ok: true, text: 'Previewed message.' };
      archiveConfirmed.calls.length = 0; archiveConfirmed.revisions.clear(); archiveConfirmed.override = null; archiveConfirmed.enabled = options.archiveConfirmed === true; archiveConfirmed.ownershipPending = false;
    },
    async stop() {
      await closeHttpServer(server);
    },
  };
}

// Stands in for GET /v1/projects: `found` and `folder_error` answer a folder; a path in `bad`
// fails a check with its reason; `~` and `~/x` expand to /home/fake.
function projectsReply(response, url, projects) {
  const reply = {};
  if (url.searchParams.has('folder')) {
    reply.found = projects.found;
    if (projects.folder_error) reply.folder_error = projects.folder_error;
  }
  if (url.searchParams.has('check')) {
    let target = url.searchParams.get('check');
    if (target === '~' || target.startsWith('~/')) target = `/home/fake${target.slice(1)}`;
    if (!target.startsWith('/')) reply.checked = { path: target, ok: false, reason: 'must be an absolute path' };
    else if (Object.hasOwn(projects.bad, target)) reply.checked = { path: target, ok: false, reason: projects.bad[target] };
    else reply.checked = { path: target, ok: true };
  }
  return send(response, 200, reply);
}

function startProjection(session) {
  const { comparison_build, comparison_report, expected_version, ...publicSession } = session;
  if (comparison_build) { delete publicSession.attempt_id; delete publicSession.token; }
  return publicSession;
}

// Like the real service, a start of a name it already runs answers with that session.
function startSession(response, sessions, input, identityRoles, repositoryDefault) {
  if (sessions.has(input.name)) return response && send(response, 201, startProjection(sessions.get(input.name)));
  const session = {
    ...input,
    ...(identityRoles.has(input.role) && { session_instance: randomUUID(), pane_generation: 1 }),
    started_by_instance: sessions.get(input.started_by)?.session_instance,
    status: 'ready',
    running: true,
    worktree: input.worktree || (input.project_lead ? `/tmp/project-lead-${input.thread_id}` : `/tmp/${input.name}`),
    default_branch: input.default_branch || 'main',
  };
  // Opt-in: answer bases as the real service does, for a repository default of this name.
  if (repositoryDefault) {
    session.default_branch = input.base_branch || repositoryDefault;
    session.repository_default = repositoryDefault;
  }
  sessions.set(input.name, session);
  // Succession fixtures supply the later ready event independently. A
  // valid launch receipt cannot substitute for that event's identity.
  if (response) send(response, 201, { ...startProjection(session),
    ...(input.required_native_protocol === 1 && { transport: 'native', native_runtime: { version: 1 } }) });
}

const APP_TRAILER = /\n\n\[wc:follow-through\]\nref: [\w-]+(?:\nid: wcft-[0-9a-f]{32}\nproof: wcft-[0-9a-f]{32}\n[\s\S]*)?$/;

const withoutAppTrailer = (text) => text.replace(APP_TRAILER, '');

function submit(response, sessions, url, input, submitOk) {
  const name = decodeURIComponent(url.pathname.split('/')[3]);
  const session = sessions.get(name);
  if (!submitOk || session.submitFail) return send(response, 503, { error: 'temporarily unavailable' });
  session.submits ||= [];
  // `raw_submits` is what was dispatched; `submits` leaves out the app's own terminal trailer.
  (session.raw_submits ||= []).push(input.text);
  session.submits.push(withoutAppTrailer(input.text));
  return send(response, 200, { ok: true });
}

function stopSession(response, sessions, url) {
  const name = decodeURIComponent(url.pathname.split('/')[3]);
  const session = sessions.get(name);
  if (session) {
    session.running = false;
    session.status = 'stopped';
  }
  return send(response, 200, { ok: true });
}

function archive(response, sessions, threadId, kept, uploadsRemoved, keptUploads) {
  const stopped = [...sessions.values()]
    .filter((session) => session.thread_id === threadId)
    .map((session) => {
      session.running = false;
      session.status = 'stopped';
      return session.name;
    });
  return send(response, 200, {
    stopped,
    committed: [],
    removed: stopped.map((name) => `/tmp/${name}`),
    kept,
    uploads_removed: uploadsRemoved,
    ...(keptUploads === undefined ? {} : { kept_uploads: keptUploads }),
    ...(uploadsRemoved === false ? { uploads_error: 'permission denied' } : {}),
  });
}

module.exports = { REPO_HEAD, startMachine, withoutAppTrailer };

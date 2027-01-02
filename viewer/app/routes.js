'use strict';
const { branchField } = require('./branch-name.js');

const crypto = require('node:crypto');
const connectors = require('../../connectors');
const listWords = items => items.slice(0, -1).join(', ') + ' or ' + items.at(-1);
const fs = require('node:fs/promises');
const path = require('node:path');
// Spec "Security" and "Views": browser and machine callback HTTP routes.
const { appError, isAgentRefusal, normalizeProjectPath } = require('./state.js');
const { publicQueues, publicSession, retryWaiting } = require('./sessions.js');
const { discoverSlug } = require('./views.js');
const settings = require('./settings.js');
const cards = require('./cards.js');
const diagramSensitivity = require('./diagram-sensitivity.js');
const usage = require('./usage.js');
const balancer = require('./balancer.js');
const harnesses = require('./harnesses.js');
const agyCatalog = require('./agy-catalog.js');
const { PROVIDERS, DISPLAY_NAMES, cliOf } = require('./providers.js');
const { PHYSICAL_PROVIDER, poolForModel, selectionKeyForPool } = connectors.antigravitySelection;
const THIRD_PARTY_KEY = selectionKeyForPool('third-party');
const isSelection = (provider) => Object.hasOwn(PROVIDERS, provider) || provider === THIRD_PARTY_KEY;
const SELECTION_LABELS = {
  [PHYSICAL_PROVIDER]: `${PROVIDERS[PHYSICAL_PROVIDER].label} (Gemini)`,
  [THIRD_PARTY_KEY]: `${PROVIDERS[PHYSICAL_PROVIDER].label} (third party)`,
};
const observedRemoteModels = new WeakMap();
const threadsModule = require('./threads.js');
const { guard, special, visible } = require('./assistant.js');
const projectLead = require('./project-lead.js');
const { withActionFence } = require('./project-lead-fence.js');
const multiRepo = require('./multi-repo.js');
const { privateFields: privateCompletionFields } = require('./completion-merges.js');
const { serializeChatJson, etagMatches } = require('./chat-cache.js');
const chatEncoding = require('./chat-encoding.js');
const UPLOAD_LIMIT = 25 * 1024 * 1024;
const HTML_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox";
const HTML_HEADERS = { 'content-type': 'text/html; charset=utf-8', 'x-content-type-options': 'nosniff', 'content-security-policy': HTML_CSP };


async function readBody(request, limit = Infinity) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw appError(413, 'request body too large');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw appError(400, 'body is not JSON');
  }
}

function send(response, status, body) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  response.end(serializeChatJson(body));
}

const gzipPoll = require('node:util').promisify(require('node:zlib').gzip);
async function sendPoll(request, response, body) {
  const json = serializeChatJson(body);
  const compress = json.length >= 4096 && chatEncoding.encoding(request.headers?.['accept-encoding']) === 'gzip';
  const bytes = compress ? await gzipPoll(json, { level: 1 }) : json;
  response.writeHead(200, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    vary: chatEncoding.vary(response.getHeader?.('Vary')),
    ...(compress ? { 'content-encoding': 'gzip' } : {}),
  });
  response.end(bytes);
}

function sendConditionalChat(response, chatResponse) {
  const headers = {
    etag: chatResponse.etag,
    'cache-control': 'no-store',
    vary: chatEncoding.vary(response.getHeader?.('Vary')),
    ...(chatResponse.encoding === 'gzip' ? { 'content-encoding': 'gzip' } : {}),
  };
  if (chatResponse.status === 304) {
    response.writeHead(304, headers);
    return response.end();
  }
  response.writeHead(200, {
    'content-type': 'application/json; charset=utf-8',
    ...headers,
  });
  return response.end(chatResponse.bodyBytes);
}

async function checkThread(hub, id, snapshot, { skipGuard = false } = {}) {
  if (!skipGuard) await guard(hub, id);
  await require('./follow-up-children.js').assertPublished(hub, snapshot);
}

async function reportBody(request) {
  const chunks = []; let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size <= 256 * 1024) chunks.push(chunk);
  }
  if (size > 256 * 1024) throw appError(400, 'request body too large');
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw appError(400, 'body is not JSON'); }
}

function reportShape(body) {
  const object = value => value && typeof value === 'object' && !Array.isArray(value);
  const keys = (value, allowed) => Object.keys(value).every(k => allowed.includes(k));
  if (!object(body) || !['base', 'note', 'chat'].includes(body.part)) return false;
  if (body.part === 'note') return keys(body, ['part', 'note', 'retry']) && typeof body.note === 'string' && body.note.length <= 4000 && (body.retry === undefined || body.retry === true);
  if (body.part === 'chat') return keys(body, ['part', 'thread']) && (body.thread === undefined || typeof body.thread === 'string');
  return keys(body, ['part', 'thread', 'browser_errors', 'browser_errors_dropped', 'client']) && (body.thread === undefined || typeof body.thread === 'string') && Array.isArray(body.browser_errors) && body.browser_errors.length <= 30 && body.browser_errors.every(e => object(e) && keys(e, ['at', 'page', 'message', 'stack']) && ['at', 'page', 'message', 'stack'].every(k => typeof e[k] === 'string')) && Number.isSafeInteger(body.browser_errors_dropped) && body.browser_errors_dropped >= 0 && object(body.client) && keys(body.client, ['user_agent', 'width', 'height']) && typeof body.client.user_agent === 'string' && Number.isFinite(body.client.width) && Number.isFinite(body.client.height);
}

async function reportRoute(hub, request, response) {
  let body;
  try { body = await reportBody(request); }
  catch { return send(response, 400, { error: 'invalid report request' }); }
  if (!reportShape(body)) return send(response, 400, { error: 'invalid report request' });
  if (body.part === 'chat' && !body.thread) return send(response, 422, { error: 'thread required' });
  const thread = body.thread ? await hub.threadSnapshot(body.thread) : null;
  if (thread) await checkThread(hub, body.thread, thread);
  if (thread && (thread.assistant || thread.project_lead)) return send(response, 422, { error: 'thread cannot be reported' });
  try {
    const options = { hubTokens: await hub.reportTokens() };
    const origin = request.headers.origin;
    const report = require('./problem-report.js');
    if (body.part === 'base') return send(response, 200, await report.baseReport(hub, { thread, browserErrors: body.browser_errors, browserErrorsDropped: body.browser_errors_dropped, client: body.client, origin }, options));
    if (body.part === 'note') return send(response, 200, await report.noteReport(hub, { note: body.note, retry: body.retry, origin }, options));
    return send(response, 200, await report.chatReport(hub, { thread, origin }, options));
  } catch (error) {
    return send(response, error.status === 502 ? 502 : 500, { error: error.status === 502 ? 'Could not read chat' : 'Could not prepare report' });
  }
}

function errorBody(error, body = { error: error.message }) {
  return { ...body, ...(isAgentRefusal(error) ? { agent_reason: true } : {}) };
}

async function handle(hub, request, response, url, machineAuthenticated) {
  const bits = url.pathname.slice('/wheelchair/api/'.length).split('/').filter(Boolean); let restartBody;
  const settingsRoutes = { theme: () => require('./theme.js'), background: () => require('./background.js'), linear: () => require('./linear/routes.js') };
  if (bits[0] === 'settings' && Object.hasOwn(settingsRoutes, bits[1])) return settingsRoutes[bits[1]]().handle(hub, request, response, url, bits, send);
  if (bits[0] === 'threads' && bits[1] && bits[1] !== 'import') {
    const snapshot = await hub.threadSnapshot(bits[1]);
    const specialRestart = request.method === 'POST' && bits.length === 3 && bits[2] === 'restart' && special(snapshot);
    if (specialRestart) restartBody = await readBody(request);
    const liveAttempt = specialRestart && restartBody && (Object.hasOwn(restartBody, 'expected_lead') || Object.hasOwn(restartBody, 'attempt_id'));
    const retiredRead = request.method === 'GET' && bits[2] !== 'memory' && snapshot.project_lead
      && ((snapshot.project_lead_generation || 0) !== (await projectLead.currentGeneration(hub, snapshot)).generation || await projectLead.deleted(hub, snapshot.project));
    await checkThread(hub, bits[1], snapshot, { skipGuard: retiredRead || liveAttempt });
  }
  if (request.method === 'POST' && bits.length === 1 && bits[0] === 'reports') return reportRoute(hub, request, response);
  if (request.method === 'POST' && bits[0] === 'threads' && bits[1] && bits[2] === 'uploads' && bits.length === 3) return upload(hub, request, response, url, bits[1]);
  if (request.method === 'POST' && bits.length === 2 && bits[0] === 'threads' && bits[1] === 'import') {
    const limit = 10 * 1024 * 1024;
    const oversized = () => {
      request.pause();
      response.setHeader('Connection', 'close');
      response.once('finish', () => request.destroy());
      return appError(413, 'file is over 10 MB');
    };
    if (Number(request.headers['content-length']) > limit) throw oversized();
    const bytes = await new Promise((resolve, reject) => {
      const chunks = []; let size = 0;
      request.on('data', (chunk) => {
        size += chunk.length;
        if (size > limit) { reject(oversized()); return; }
        chunks.push(chunk);
      });
      request.once('end', () => resolve(Buffer.concat(chunks)));
      request.once('error', reject);
    });
    return send(response, 200, await hub.importHandoff(bytes, url.searchParams.get('machine') || 'hub', url.searchParams.get('project')));
  }
  if (request.method === 'POST' && bits.join('/') === 'settings/lessons/import') {
    const limit = 1024 * 1024, chunks = []; let size = 0, tooBig = false;
    for await (const chunk of request) { size += chunk.length; if (size > limit) tooBig = true; else chunks.push(chunk); }
    if (tooBig) throw appError(413, 'This file is too big for a lessons file');
    let file; try { file = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw appError(400, "This isn't a wheelchair lessons file"); }
    if (!file || file.format !== 'wheelchair-lessons' || file.version !== 1 || !file.lessons || typeof file.lessons !== 'object' || Array.isArray(file.lessons) || Object.values(file.lessons).some((v) => !Array.isArray(v))) throw appError(400, "This isn't a wheelchair lessons file");
    const incoming = Object.entries(file.lessons).flatMap(([role, list]) => list.map((item) => item && typeof item === 'object' && !Array.isArray(item) ? { ...item, role } : null));
    return send(response, 200, await settings.mergeIncoming(hub, incoming, { source: 'file' }));
  }
  const write = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method);
  const typingWrite = request.method === 'POST' && bits.length === 3 && bits[0] === 'sessions' && bits[2] === 'typing';
  const body = restartBody !== undefined ? restartBody : write ? await readBody(request, typingWrite ? 32768 : Infinity) : {};
  if (bits[0] === 'linear-board') return require('./linear-board/routes.js').handle(hub, request, response, url, bits, body, send);
  if (bits[0] === 'linear-setup') return require('./linear-setup/routes.js').handle(hub, request, response, url, bits, body, send);
  if (bits[0] === 'boards') {
    const boards = require('./boards.js');
    if (bits.length === 1 && request.method === 'GET') return send(response, 200, await boards.getBoard(hub, { machine: url.searchParams.get('machine'), project: url.searchParams.get('project') }));
    if (bits[1] === 'lanes' && bits.length === 3 && request.method === 'PUT') return send(response, 200, await boards.setLaneVisibility(hub, { ...body, lane: decodeURIComponent(bits[2]) }));
    if (bits[1] === 'groups' && bits.length === 2 && request.method === 'POST') return send(response, 201, await boards.createGroup(hub, body));
    if (bits[1] === 'groups' && bits.length === 3 && request.method === 'PUT') return send(response, 200, await boards.renameGroup(hub, { ...body, groupRef: decodeURIComponent(bits[2]) }));
    if (bits[1] === 'groups' && bits.length === 3 && request.method === 'DELETE') return send(response, 200, await boards.deleteGroup(hub, { machine: url.searchParams.get('machine') || body?.machine, project: url.searchParams.get('project') || body?.project, groupRef: decodeURIComponent(bits[2]) }));
    if (bits[1] === 'items' && bits.length === 3 && request.method === 'PUT') {
      return send(response, 200, await hub.linearBoard.move({ ...body, thread: decodeURIComponent(bits[2]) }));
    }
  }
  if (request.method === 'POST' && bits.length === 2 && bits[0] === 'project-tools' &&
      ['read', 'save', 'remove-key', 'key-status', 'unity-prep', 'builtin-prep', 'godot-location', 'windows-status'].includes(bits[1])) {
    if (!body || typeof body.path !== 'string') return send(response, 400, { error: 'path is required' });
    const { machine, ...input } = body;
    const name = typeof machine === 'string' && machine ? machine : 'hub';
    if (bits[1] === 'read' || bits[1] === 'key-status') {
      const config = await settings.load(hub);
      delete input.shared_tools;
      if (config.shared_tools_repo) input.shared_tools = { repo: config.shared_tools_repo, candidates: config.saved_dirs.filter(entry => entry.machine === name).map(entry => entry.path) };
    }
    try {
      const result = await hub.client.passThrough(name, `/v1/project-tools/${bits[1]}`, 'POST', input, 120_000);
      return send(response, result.status, result.body);
    } catch (error) {
      if (error.status === 404 && error.message === `unknown machine: ${name}`) return send(response, 404, { error: error.message });
      return send(response, 504, { error: error.message === 'machine timeout' ? 'machine timeout' : error.message === 'machine returned invalid JSON' ? error.message : 'machine unavailable' });
    }
  }
  if (request.method === 'POST' && bits.length === 2 && bits[0] === 'shared-keys' && ['read', 'save', 'remove'].includes(bits[1])) {
    const { machine, ...input } = body || {};
    const name = typeof machine === 'string' && machine ? machine : 'hub';
    const config = await settings.load(hub);
    delete input.shared_tools;
    if (config.shared_tools_repo) input.shared_tools = { repo: config.shared_tools_repo, candidates: config.saved_dirs.filter(entry => entry.machine === name).map(entry => entry.path) };
    try {
      const result = await hub.client.passThrough(name, `/v1/shared-keys/${bits[1]}`, 'POST', input, 120_000);
      if (bits[1] !== 'read' && result.status >= 200 && result.status < 300) hub.bumpSettingsRevision?.('shared_keys');
      return send(response, result.status, result.body);
    } catch (error) {
      if (error.status === 404 && error.message === `unknown machine: ${name}`) return send(response, 404, { error: error.message });
      return send(response, 504, { error: error.message === 'machine timeout' ? 'machine timeout' : error.message === 'machine returned invalid JSON' ? error.message : 'machine unavailable' });
    }
  }
  if (bits.length === 1 && bits[0] === 'branches' && ['GET', 'POST'].includes(request.method)) {
    const machine = await pickerMachineName(hub, request.method === 'GET' ? url.searchParams.get('machine') || 'hub' : body.machine || 'hub');
    const raw = request.method === 'GET' ? url.searchParams.get('project') : body.project;
    if (typeof raw !== 'string' || !raw || !raw.startsWith('/')) throw appError(400, 'invalid project path');
    const project = normalizeProjectPath(raw), listed = await newThread(hub, machine), value = await settings.load(hub);
    const canonical = await settings.canonicalMachine(hub, machine);
    const groups = [];
    for (const group of value.multi_repo_projects) if (await settings.canonicalMachine(hub, group.machine) === canonical) groups.push(...group.repos.map(repo => repo.path));
    const paths = [...listed.found.map(item => item.path), ...listed.saved.map(item => item.path), ...listed.previous, ...groups];
    if (!paths.some(path => normalizeProjectPath(path) === project) || settings.isDisconnected(value, canonical, project)) throw appError(404, 'project not found');
    const input = request.method === 'GET' ? { project } : { project, name: body.name, from: body.from };
    if (request.method === 'POST') {
      const created = await hub.client.passThrough(machine, '/v1/branches/create', 'POST', input, 120000);
      return send(response, created.status, created.body);
    }
    // The picker names the setting even when the list fails, so every answer carries it.
    const setting = settings.projectBaseBranchFor(value, project);
    let result;
    try { result = await hub.client.passThrough(machine, '/v1/branches', 'POST', input, 120000); }
    catch (error) {
      // The body is the server's own for a thrown route error, plus the setting.
      return send(response, error.status || 500, errorBody(error, { error: error.status ? 'app-error' : 'internal', detail: error.message || 'App route failed.', setting }));
    }
    return send(response, result.status, { ...result.body, setting });
  }
  if (bits[0] === 'multi-repo-projects') {
    if (bits.length === 1 && request.method === 'GET') return send(response, 200, { multi_repo_projects: await settings.listMultiRepoProjects(hub) });
    if (bits[1] === 'scan' && bits.length === 2 && request.method === 'POST') {
      const machine = await pickerMachineName(hub, body.machine);
      const result = await hub.call(machine, '/v1/projects/scan-folder', 'POST', { folder: body.folder }, 15000);
      return send(response, 200, { repos: result.repos });
    }
    if (bits.length === 1 && request.method === 'POST') {
      const machine = await pickerMachineName(hub, body.machine);
      const input = multiRepo.normalizeMultiRepoInput(body);
      const checked = await hub.call(machine, '/v1/projects/validate-multi', 'POST', { repos: input.repos }, 15000);
      const project = { id: crypto.randomBytes(6).toString('hex'), machine, ...input, repos: checked.repos.map(({ alias, path }) => ({ alias, path })) };
      await settings.createMultiRepoProject(hub, project);
      return send(response, 201, { project });
    }
    if (bits.length === 2 && ['PUT', 'DELETE'].includes(request.method)) {
      const existing = await settings.getMultiRepoProject(hub, bits[1]);
      if (!existing) throw appError(404, 'project not found');
      if (request.method === 'DELETE') {
        const project = multiRepo.multiRepoKey(existing.id);
        const canonical = await settings.canonicalMachine(hub, existing.machine);
        const key = settings.projectKey(canonical, project);
        await withActionFence(hub, canonical, project, () => settings.withProject(hub, canonical, project, async () => {
          if (hub.removingProjects.has(key)) throw appError(409, 'This project is already being removed');
          await settings.withProjectDispatch(hub, canonical, project, () => { hub.removingProjects.add(key); });
          require('./consultation.js').projectRemoving(hub, key);
        }));
        try {
          await hub.linearBoard.forget({ machine: canonical, path: project }); await hub.linear.projects.forget({ machine: canonical, path: project }); await settings.deleteMultiRepoProject(hub, existing.id);
          const registry = await hub.machines();
          const machine = await projectLead.machineKey(hub, registry, existing.machine);
          for (const lead of (await hub.allThreads()).filter(t => t.project_lead && t.project === project)) {
            if (await projectLead.machineKey(hub, registry, lead.machine) !== machine) continue;
            await hub.withThread(lead.id, async () => {
              const current = await hub.thread(lead.id);
              if (current.sessions.some(s => s.live)) await projectLead.stop(hub, current);
              retireLeadQueue(current);
              require('./project-schedule.js').cancelAllInPlace(current, 'project_disconnected', new Date(hub.now()).toISOString());
              require('./project-follow.js').authorizeFollowWrite(current);
              await hub.save(current);
            });
          }
          return send(response, 200, { ok: true });
        } finally {
          await settings.withProjectDispatch(hub, canonical, project, () => { hub.removingProjects.delete(key); });
        }
      }
      if (body.machine !== undefined && body.machine !== existing.machine) throw appError(400, 'machine is immutable');
      const input = multiRepo.normalizeMultiRepoInput(body, existing);
      if (body.repos !== undefined && body.primary === undefined) { const primary = existing.repos.find(r => r.alias === existing.primary); if (!input.repos.some(r => r.alias === primary.alias && normalizeProjectPath(r.path) === normalizeProjectPath(primary.path))) throw appError(400, 'set a new primary when removing the current primary repo'); }
      const checked = await hub.call(existing.machine, '/v1/projects/validate-multi', 'POST', { repos: input.repos }, 15000);
      const project = { ...existing, ...input, repos: checked.repos.map(({ alias, path }) => ({ alias, path })) };
      await settings.updateMultiRepoProject(hub, existing.id, project);
      return send(response, 200, { project });
    }
    throw appError(404, 'route not found');
  }
  if (bits[0] === 'machine') {
    return handleMachine(hub, request, response, bits, body, machineAuthenticated);
  }
  if (bits[0] === 'handoff-revokes' && bits[1] === 'dismiss' && request.method === 'POST') return send(response, 200, await require('./handoff-ops.js').dismiss(hub, body));
  if (bits[0] === 'threads') return handleThreads(hub, request, response, url, bits, body);
  if (bits[0] === 'assistant' && bits.length === 1 && request.method === 'GET') return send(response, 200, await require('./assistant.js').status(hub));
  if (bits.length === 1 && bits[0] === 'project-lead' && request.method === 'GET') {
    return send(response, 200, await projectLead.status(hub, {
      thread: url.searchParams.get('thread'),
      machine: url.searchParams.get('machine'),
      project: url.searchParams.get('project'),
    }));
  }
  if (bits.length === 1 && bits[0] === 'project-leads' && request.method === 'POST') {
    const thread = await projectLead.ensure(hub, body || {});
    return send(response, 200, { thread: thread.id });
  }
  if (bits[0] === 'features' && request.method === 'GET') {
    return send(response, 200, await hub.features());
  }
  if (bits.join('/') === 'projects/remove' && request.method === 'POST') {
    const result = await removeProject(hub, body || {});
    return send(response, result.status, result.body);
  }
  if (bits.join('/') === 'projects/browse' && request.method === 'GET') {
    const machine = await pickerMachineName(hub, url.searchParams.get('machine') || 'hub');
    const value = await settings.load(hub);
    if (!value.default_project_folder) throw appError(400, 'Set a default project folder in Settings first.');
    const query = new URLSearchParams({ root: value.default_project_folder, path: url.searchParams.get('path') || '' });
    return send(response, 200, await hub.call(machine, `/v1/projects/browse?${query}`, 'GET', undefined, 15000));
  }
  if (bits[0] === 'projects' && bits.length === 2 && ['init', 'clone'].includes(bits[1]) && request.method === 'POST') {
    const machine = await pickerMachineName(hub, body.machine || 'hub');
    hub.projectSetupInFlight ||= new Set();
    if (hub.projectSetupInFlight.has(machine)) throw appError(409, 'Another project setup or clone is already in progress on this machine.');
    hub.projectSetupInFlight.add(machine);
    try {
      const value = await settings.load(hub);
      const input = { default_folder: value.default_project_folder, known_paths: await knownProjectPaths(hub, machine), disconnected_paths: await disconnectedProjectPaths(hub, machine) };
      for (const field of bits[1] === 'init' ? ['path', 'visibility'] : ['url', 'folder']) if (body[field] !== undefined) input[field] = body[field];
      const result = await hub.call(machine, `/v1/projects/${bits[1]}`, 'POST', input, 120000);
      if (!await ensureSelectable(hub, machine, result.project, { reconnect: !result.duplicate })) throw appError(409, `${result.project.path} was disconnected. Use Save existing folder to reconnect it.`);
      return send(response, result.duplicate ? 200 : 201, { duplicate: result.duplicate, ...(result.reason === undefined ? {} : { reason: result.reason }), project: result.project });
    } finally { hub.projectSetupInFlight.delete(machine); }
  }
  if (bits[0] === 'projects' && request.method === 'GET') {
    return send(response, 200, { projects: await hub.projects(), multi_repo_projects: await settings.listMultiRepoProjects(hub) });
  }
  if (bits[0] === 'new-thread' && bits.length === 1 && request.method === 'GET') {
    return send(response, 200, await newThread(hub, url.searchParams.get('machine') || 'hub'));
  }
  if (bits[0] === 'harnesses' && bits.length === 1 && request.method === 'GET') return send(response, 200, await harnesses.describe(hub, url.searchParams.get('fresh') === '1'));
  if (bits[0] === 'onboarding' && bits.length === 1 && request.method === 'GET') return send(response, 200, await harnesses.onboarding(hub));
  if (bits[0] === 'machines' && bits.length === 3 && bits[2] === 'agent-transport' && request.method === 'POST') {
    const name = bits[1];
    if (!(await hub.state.resolveMachine(await hub.machines(), name))) throw appError(404, 'machine not found');
    if (!['native', 'terminal'].includes(body?.transport)) throw appError(400, 'invalid agent transport');
    let result;
    try { result = await hub.client.passThrough(name, '/v1/agent-transport', 'POST', { transport: body.transport }); }
    catch { return send(response, 502, { error: `${name} isn't reachable.` }); }
    if (result.status >= 200 && result.status < 300) usage.clearCache(hub);
    return send(response, result.status, result.body);
  }
  if (bits[0] === 'machines' && bits.length === 5 && bits[2] === 'harnesses' && bits[4] === 'install' && ['GET', 'POST', 'DELETE'].includes(request.method)) {
    const name = bits[1], provider = bits[3];
    if (!Object.hasOwn(PROVIDERS, provider)) throw appError(404, 'provider not found');
    if (!(await hub.state.resolveMachine(await hub.machines(), name))) throw appError(404, 'machine not found');
    if (request.method === 'POST' && (await settings.load(hub)).harnesses[provider] === false) return send(response, 409, { error: `${DISPLAY_NAMES[provider]} is switched off` });
    try { const result = await hub.client.passThrough(name, `/v1/harnesses/${provider}/install`, request.method, body); return send(response, result.status, result.body); }
    catch { return send(response, 502, { error: `${name} isn't reachable.` }); }
  }
  if (bits[0] === 'settings') return handleSettings(hub, request, response, url, bits, body);
  if (bits[0] === 'usage') {
    if (bits.length === 1 && request.method === 'GET') { const { providers } = await usage.summary(hub); return send(response, 200, { providers }); }
    if (bits[1] === 'alert' && request.method === 'GET') return send(response, 200, await usage.alert(hub));
    if (bits[1] === 'seen' && request.method === 'POST') return send(response, 200, await usage.seen(hub));
  }
  if (bits[0] === 'accounts') return handleAccounts(hub, request, response, bits, body);
  if (bits[0] === 'agents' && bits.length === 1 && request.method === 'GET') return sendPoll(request, response, await require('./agents.js').agents(hub));
  if (bits[0] === 'sessions') return handleSessions(hub, request, response, bits, body);
  throw appError(404, 'route not found');
}

async function upload(hub, request, response, url, id) {
  const length = request.headers['content-length'];
  if (typeof length !== 'string' || !/^\d+$/.test(length) || Number(length) > UPLOAD_LIMIT) throw appError(413, 'missing or oversized content-length');
  const name = url.searchParams.get('name') || '';
  if (require('../pages/credential-guard.js').containsCredential(name)) throw appError(400, 'Remove the credential from the attachment name before uploading.');
  const thread = await hub.withThread(id, async () => {
    const current = await hub.thread(id);
    await require('./follow-up-children.js').assertPublished(hub, current);
    require('./handoff.js').refuseFrozen(hub, current);
    if (!current.assistant) await settings.projectAdmission(hub, current.machine, current.project);
    if (current.project_lead) await projectLead.guard(hub, current);
    const lead = require('./lead-recipient.js').currentLiveLead(current);
    if (current.archived || (!current.project_lead && !lead && !require('./threads.js').isUnopenedStub(hub, current) && !require('./threads.js').firstStartQueueTarget(current) && !(await require('./live-restart.js').canAcceptHeldInput(hub, current)))) throw appError(409, 'no live lead or thread is archived');
    hub.uploadsInFlight.set(id, (hub.uploadsInFlight.get(id) || 0) + 1);
    return current;
  });
  const query = new URLSearchParams({ thread_id: id, name, vouched: '1' });
  try {
    await require('./archive-confirmed.js').refuse(hub, id, 'the upload');
    const result = await hub.client.stream(thread.machine, `/v1/uploads?${query}`, 'POST', request);
    const chunks = [];
    for await (const chunk of result.body) chunks.push(Buffer.from(chunk));
    let bytes = Buffer.concat(chunks);
    if (result.status >= 200 && result.status < 300) {
      let parsed;
      try { parsed = JSON.parse(bytes.toString('utf8')); } catch {}
      if (thread.project_lead && !(typeof parsed?.path === 'string' && parsed.path.trim())) throw appError(502, 'invalid upload response');
      if (typeof parsed?.path === 'string' && parsed.path.trim()) await hub.withThread(id, async () => {
        const current = await hub.thread(id);
        if (current.project_lead) {
          await projectLead.guard(hub, current);
          if (current.archived) throw appError(409, 'thread is archived');
          const entry = await require('./project-lead-attachments.js').register(hub, current, parsed.path.trim(), name);
          bytes = Buffer.from(JSON.stringify(entry));
        } else if (require('./threads.js').isUnopenedStub(hub, current)) {
          current.uploaded_files = [...new Set([...(Array.isArray(current.uploaded_files) ? current.uploaded_files : []), parsed.path.trim()])];
          await hub.save(current);
        }
      });
    }
    response.writeHead(result.status, { 'content-type': result.headers['content-type'] || 'application/json' });
    response.end(bytes);
  } catch (error) {
    if (error.status || !error.machineConnection) throw error;
    if (response.headersSent) response.destroy();
    else if (response.writable && !response.destroyed) send(response, 409, { error: 'upload cancelled by the machine' });
  } finally {
    await hub.withThread(id, () => {
      const remaining = (hub.uploadsInFlight.get(id) || 1) - 1;
      if (remaining) hub.uploadsInFlight.set(id, remaining);
      else hub.uploadsInFlight.delete(id);
    });
  }
}

// Preserve uncertain reservations for receipt reconciliation and expose only proven cancellations.
function retireLeadQueue(thread) {
  for (const session of thread.sessions || []) {
    if (!Array.isArray(session.queue)) continue;
    const kept = [];
    for (const entry of session.queue) {
      const unsent = entry._lead_input ? ['unsent', 'no_effect'].includes(entry._lead_input.state) : !entry.submit_id;
      if (!unsent) kept.push(entry);
      else if (entry.source === 'user') {
        thread.retired_cancelled ||= [];
        thread.retired_cancelled.push({ id: entry.id || null, at: entry.at || null, text: entry.text, source: 'user' });
      }
    }
    session.queue = kept;
    if (thread.queues?.[session.name]) thread.queues[session.name] = kept;
  }
}

// Spec "Hub", Routes: everything the New thread screen needs for one machine in one answer.
async function removeProject(hub, body) {
  if (typeof body.path !== 'string' || !body.path.trim()) throw appError(400, 'path is required');
  if (body.machine !== undefined && typeof body.machine !== 'string') throw appError(400, 'machine must be a string');
  if (body.expected_active_thread_ids !== undefined && (!Array.isArray(body.expected_active_thread_ids) || body.expected_active_thread_ids.some((id) => typeof id !== 'string'))) throw appError(400, 'expected_active_thread_ids must be an array of thread ids');
  if (body.expected_live_sessions !== undefined && (!Number.isInteger(body.expected_live_sessions) || body.expected_live_sessions < 0)) throw appError(400, 'expected_live_sessions must be a non-negative integer');
  const machines = await hub.state.machines();
  const machine = await settings.canonicalMachine(hub, body.machine, machines);
  const path = normalizeProjectPath(body.path.trim());
  const key = settings.projectKey(machine, path);
  await withActionFence(hub, machine, path, () => hub.withProject(key, async () => {
    if (hub.removingProjects.has(key)) throw appError(409, 'This project is already being removed');
    await settings.withProjectDispatch(hub, machine, path, () => {
      hub.removingProjects.add(key);
    });
    require('./consultation.js').projectRemoving(hub, key);
  }));
  try {
    const matching = [];
    for (const thread of await hub.allThreads()) if (thread.project && settings.projectKey(await settings.canonicalMachine(hub, thread.machine, machines), thread.project) === key) matching.push(thread);
    const active = matching.filter((thread) => !special(thread) && !thread.archived);
    const leads = matching.filter((thread) => thread.project_lead);
    const live = [...active, ...(await projectLead.isOn(hub) ? leads : [])].reduce((n, thread) => n + (thread.sessions || []).filter((session) => session.live).length, 0);
    const ids = active.map((thread) => thread.id).sort();
    if ((body.expected_active_thread_ids !== undefined && JSON.stringify([...new Set(body.expected_active_thread_ids)].sort()) !== JSON.stringify([...new Set(ids)].sort())) || (body.expected_live_sessions !== undefined && body.expected_live_sessions !== live)) return { status: 409, body: { error: 'Active threads or running agents changed while you were confirming; review the updated count and try again.', active_threads: active.length, active_thread_ids: ids, live_sessions: live } };
    for (const lead of leads) await hub.withThread(lead.id, async () => { const current = await hub.thread(lead.id); if (current.sessions.some((session) => session.live)) await projectLead.stop(hub, current); });
    let archived = 0; const failed = [];
    // An already archived thread whose confirmed cleanup is unfinished would be stranded by removing its project.
    for (const thread of matching) {
      if (!special(thread) && thread.archived && require('./archive-confirmed.js').unfinished(thread)) failed.push({ id: thread.id, title: thread.title || thread.id, reason: 'archive cleanup is still pending', status: 409 });
    }
    for (const thread of active) {
      try {
        const result = await hub.archive(thread.id);
        const current = await hub.threadSnapshot(thread.id);
        if (!current.archived) failed.push({ id: thread.id, title: thread.title || thread.id, reason: result?.pending ? 'waiting for a session to stop' : result?.kept?.some((item) => item.reason === 'rebase in progress') ? 'rebase in progress' : 'could not remove uploads' });
        else archived++;
      } catch (error) { failed.push({ id: thread.id, title: thread.title || thread.id, reason: error.message, status: error.status || 502 }); }
    }
    if (failed.length) {
      const offline = failed.every((item) => item.status === 502 || item.status === 504 || (item.status === 404 && /^unknown machine:/i.test(item.reason || '')));
      return { status: offline ? 502 : 409, body: { error: offline ? 'The machine must be reachable to archive active threads before disconnecting.' : 'Some active threads could not be archived; resolve the problems and try again.', archived, failed } };
    }
    await settings.update(hub, async (value) => {
      const kept = [];
      for (const entry of value.saved_dirs) if (!entry || settings.projectKey(await settings.canonicalMachine(hub, entry.machine, machines), entry.path) !== key) kept.push(entry);
      value.saved_dirs = kept;
      if (!settings.isDisconnected(value, machine, path)) {
        value.disconnected_projects.push({ machine, path });
        const previous = projectLead.generationFor(value, machine, path);
        value.project_lead_generations = (value.project_lead_generations || []).filter(e => settings.projectKey(e.machine, e.path) !== key);
        value.project_lead_generations.push({ machine, path, generation: previous.generation + 1, started_at: new Date().toISOString() });
      }
    });
    for (const lead of leads) await hub.withThread(lead.id, async () => {
      const current = await hub.thread(lead.id);
      retireLeadQueue(current);
      require('./project-schedule.js').cancelAllInPlace(current, 'project_disconnected', new Date(hub.now()).toISOString());
      require('./project-follow.js').authorizeFollowWrite(current);
      await hub.save(current);
    });
    return { status: 200, body: { ok: true, machine, path, archived } };
  } finally {
    await settings.withProjectDispatch(hub, machine, path, () => {
      hub.removingProjects.delete(key);
    });
    setImmediate(() => require('./live-restart.js').reconcileProject(hub, key).catch(() => {}));
  }
}

async function pickerMachineName(hub, machine) {
  const machines = await hub.state.machines();
  const known = await hub.state.resolveMachine(machines, machine);
  if (!known) throw appError(404, `unknown machine: ${machine}`);
  return known === await hub.state.resolveMachine(machines, 'hub') ? 'hub' : machine;
}

async function savedProjectPaths(hub, machine) {
  const machines = await hub.state.machines(), known = await hub.state.resolveMachine(machines, machine);
  const value = await settings.load(hub), paths = [];
  for (const entry of value.saved_dirs) if (await hub.state.resolveMachine(machines, entry.machine) === known) paths.push(normalizeProjectPath(entry.path));
  return [...new Set(paths)];
}

async function disconnectedProjectPaths(hub, machine) {
  const canonical = await settings.canonicalMachine(hub, machine);
  return (await settings.load(hub)).disconnected_projects.filter(entry => entry.machine === canonical).map(entry => normalizeProjectPath(entry.path));
}

async function knownProjectPaths(hub, machine) {
  const machines = await hub.state.machines(), known = await hub.state.resolveMachine(machines, machine);
  const paths = await savedProjectPaths(hub, machine);
  for (const thread of await hub.allThreads()) if (!special(thread) && thread.project && !multiRepo.isMultiRepoKey(thread.project) && await hub.state.resolveMachine(machines, thread.machine) === known) paths.push(normalizeProjectPath(thread.project));
  const hidden = new Set(await disconnectedProjectPaths(hub, machine));
  return [...new Set(paths)].filter(path => !hidden.has(path));
}

async function ensureSelectable(hub, machine, project, { reconnect = false } = {}) {
  const canonical = await settings.canonicalMachine(hub, machine), target = normalizeProjectPath(project.path);
  let disconnected = false;
  await settings.update(hub, current => {
    if (settings.isDisconnected(current, canonical, target)) {
      if (!reconnect) disconnected = true;
      else current.disconnected_projects = current.disconnected_projects.filter(entry => !settings.isDisconnected({ disconnected_projects: [entry] }, canonical, target));
    }
  });
  if (disconnected) return false;
  const listed = await newThread(hub, machine);
  const present = [...listed.found.map(item => item.path), ...listed.saved.map(item => item.path), ...listed.previous].some(path => normalizeProjectPath(path) === target);
  // Check the disconnect marker again inside the settings transaction after the machine call.
  await settings.update(hub, current => {
    if (settings.isDisconnected(current, canonical, target)) { disconnected = true; return; }
    if (present || current.saved_dirs.some(entry => entry.machine === machine && normalizeProjectPath(entry.path) === target)) return;
    let name = project.name, n = 2;
    while (current.saved_dirs.some(entry => entry.machine === machine && entry.name === name)) name = `${project.name}-${n++}`;
    current.saved_dirs.push({ name, path: target, machine });
  });
  return !disconnected;
}

async function newThread(hub, machine) {
  const machines = await hub.state.machines();
  const resolved = await hub.state.resolveMachine(machines, 'hub');
  const known = await hub.state.resolveMachine(machines, machine);
  if (!known) throw appError(404, `unknown machine: ${machine}`);
  const names = ['hub', ...Object.keys(machines).filter((name) => !resolved || machines[name] !== resolved)];
  const value = await settings.load(hub);
  const result = { machines: [...new Set(names)], machine, default_folder: value.default_project_folder, project_verification: value.project_verification || {} };
  result.saved = value.saved_dirs.filter((entry) => entry.machine === machine);
  result.found = [];
  if (value.default_project_folder) {
    try {
      const listed = await hub.call(machine, `/v1/projects?folder=${encodeURIComponent(value.default_project_folder)}`, 'GET', undefined, 15000);
      result.found = Array.isArray(listed.found) ? listed.found : [];
      if (listed.folder_error) result.found_error = listed.folder_error;
    } catch (error) {
      result.found_error = error.status === 404 ? `${machine} needs updating` : `${machine} is not reachable`;
    }
  }
  const matching = [];
  for (const thread of await hub.pollingThreads()) {
    const entry = thread.machine === machine ? known : await hub.state.resolveMachine(machines, thread.machine);
    if (!special(thread) && entry === known) matching.push(thread);
  }
  matching.sort((left, right) => String(right.created_at).localeCompare(String(left.created_at)));
  result.previous = [...new Set(matching.map((thread) => thread.project).filter(project => !multiRepo.isMultiRepoKey(project)))];
  const canonical = await settings.canonicalMachine(hub, machine, machines);
  const hidden = new Set(value.disconnected_projects.filter((entry) => entry.machine === canonical).map((entry) => entry.path));
  result.found = result.found.filter((item) => !hidden.has(normalizeProjectPath(item.path)));
  result.previous = result.previous.filter((item) => !hidden.has(normalizeProjectPath(item)));
  return result;
}

function validFolder(value) {
  const folder = value.trim();
  if (folder && !folder.startsWith('/') && folder !== '~' && !folder.startsWith('~/')) {
    throw appError(400, 'default_project_folder must be an absolute path, ~, or start with ~/');
  }
  return folder;
}

async function addSavedDir(hub, body) {
  if (typeof body.name !== 'string' || !body.name.trim()) throw appError(400, 'name is required');
  const name = body.name.trim();
  if (name === '.' || name === '..') throw appError(400, "name can't be . or ..");
  if (name.length > 60) throw appError(400, 'name is too long (maximum 60 characters)');
  if (typeof body.path !== 'string' || !body.path.trim()) throw appError(400, 'path is required');
  const machine = await pickerMachineName(hub, typeof body.machine === 'string' && body.machine ? body.machine : 'hub');
  const duplicate = (value) => value.saved_dirs.some((entry) => entry.name === name && entry.machine === machine);
  const checked = await threadsModule.checkProject(hub, machine, body.path.trim());
  if (!checked.ok) throw appError(400, `${checked.path || body.path.trim()} ${checked.reason || 'is not usable'} on ${machine}`);
  const canonical = await settings.canonicalMachine(hub, machine);
  const initial = await settings.load(hub);
  if (!settings.isDisconnected(initial, canonical, checked.path)) {
    let match;
    try {
      match = await hub.call(machine, '/v1/projects/check-duplicate', 'POST', { path: checked.path, default_folder: initial.default_project_folder, known_paths: await knownProjectPaths(hub, machine), saved_paths: await savedProjectPaths(hub, machine), disconnected_paths: await disconnectedProjectPaths(hub, machine) }, 15000);
    } catch (error) { if (error.status !== 404) throw error; }
    if (match?.duplicate && await ensureSelectable(hub, machine, match.project, { reconnect: false })) {
      const current = await settings.load(hub);
      return { status: 200, body: { duplicate: true, reason: match.reason, project: match.project, saved: current.saved_dirs.filter(entry => entry.machine === machine) } };
    }
  }
  const value = await settings.update(hub, (current) => {
    current.disconnected_projects = current.disconnected_projects.filter((entry) => !settings.isDisconnected({ disconnected_projects: [entry] }, canonical, checked.path));
    if (duplicate(current)) throw appError(409, `${name} is already saved for ${machine}`);
    current.saved_dirs.push({ name, path: normalizeProjectPath(checked.path), machine });
  });
  return { status: 201, body: { duplicate: false, saved: value.saved_dirs.filter((entry) => entry.machine === machine) } };
}

async function reservedLabel(hub, value) {
  const provider = balancer.reservedProvider(value, await usage.machineAccounts(hub), null);
  return provider ? (SELECTION_LABELS[provider] || PROVIDERS[provider]?.label || null) : null;
}

const leadLadderError = "Leads would have no enabled provider left. Turn a provider on under Settings → AI providers or add another to Leads' provider ladder in Settings → Models first.";
function guardLeadLadder(value) {
  const enabled = [...new Set(balancer.expandOrder(value.provider_orders.lead, value))]
    .filter((p) => value.harnesses[p === THIRD_PARTY_KEY ? PHYSICAL_PROVIDER : p]);
  if (!enabled.length) throw appError(409, leadLadderError);
}
async function dismissEmptyLeadNotice(hub, value) {
  if (!value.lead_tier_notice_dismissed && !settings.legacyLeadDiffs(value, await settings.modelsCached(hub)).length) value.lead_tier_notice_dismissed = true;
}
async function handleSettings(hub, request, response, url, bits, body) {
  const retryPlacement = () => { if (typeof hub?.allThreads === 'function') setImmediate(() => retryWaiting(hub).catch(() => {})); };
  if (bits[1] === 'project-base-branch' && bits.length === 2 && request.method === 'PUT') {
    const project = normalizeProjectPath(body?.project), branch = body?.branch;
    if (typeof project !== 'string' || !project || project.startsWith('multi:')) throw appError(400, 'invalid project path');
    if (branch !== null) {
      const problem = require('../../machine/lib/branches.js').nameProblem(branch);
      if (problem) throw appError(400, problem.message);
    }
    const value = await settings.update(hub, current => {
      if (branch === null) delete current.project_base_branch[project];
      else Object.defineProperty(current.project_base_branch, project, { value: branch, writable: true, enumerable: true, configurable: true });
    });
    return send(response, 200, { project, branch, project_base_branch: value.project_base_branch });
  }
  if (bits[1] === 'project-repo-law' && bits.length === 2 && request.method === 'PUT') {
    const project = normalizeProjectPath(body?.project), parsed = settings.normalizeRepoLawPath(body?.path);
    if (typeof project !== 'string' || !project || project.startsWith('multi:')) throw appError(400, 'invalid project path');
    if (!parsed.ok) throw appError(400, parsed.error);
    let before;
    const value = await settings.update(hub, current => {
      before = settings.projectRepoLawFor(current, project);
      if (parsed.value === null) delete current.project_repo_law[project];
      else Object.defineProperty(current.project_repo_law, project, { value: parsed.value, writable: true, enumerable: true, configurable: true });
    });
    if (before !== parsed.value) {
      const sessionStore = require('./sessions.js');
      const matches = t => multiRepo.isMultiRepoThread(t) ? (t.multi_repo?.repos || []).filter(r => normalizeProjectPath(r.path) === project) : normalizeProjectPath(t.project) === project ? [null] : [];
      for (const t of await hub.allThreads()) {
        if (special(t) || t.archived || !matches(t).length || !(t.sessions || []).some(s => s.live && ['lead', 'sub-lead'].includes(s.role))) continue;
        await hub.withThread(t.id, async () => {
          const thread = await hub.thread(t.id);
          if (special(thread) || thread.archived) return;
          const members = matches(thread), live = (thread.sessions || []).filter(s => s.live && ['lead', 'sub-lead'].includes(s.role));
          if (!members.length || !live.length) return;
          const target = parsed.value ? `${parsed.value} (use only this file, no fallback to CONTRIBUTING.md)` : 'default (CONTRIBUTING.md lookup)';
          for (const member of members) {
            const notice = member ? `[wc:from app] Configured repo law file for ${member.alias} (${project}) changed to ${target}.` : `[wc:from app] Configured repo law file changed to ${target}.`;
            for (const session of live) await sessionStore.enqueue(hub, thread, session.name, notice, 'app', false, { save: false, deliver: false });
          }
          await hub.save(thread);
          for (const session of live) try { await sessionStore.deliver(hub, thread, session); } catch { /* A stopped or unreachable session must not fail the save. */ }
        });
      }
    }
    return send(response, 200, { project, path: parsed.value, project_repo_law: value.project_repo_law });
  }
  if (bits[1] === 'project-pr-ci-wait' && bits.length === 2 && request.method === 'PUT') {
    const project = normalizeProjectPath(body?.project), mode = body?.mode;
    if (typeof project !== 'string' || !project || !settings.PR_CI_WAIT_MODES.includes(mode)) throw appError(400, 'invalid project or PR wait mode');
    const value = await settings.update(hub, current => {
      if (mode === 'auto') delete current.project_pr_ci_wait[project];
      else Object.defineProperty(current.project_pr_ci_wait, project, { value: mode, writable: true, enumerable: true, configurable: true });
    });
    return send(response, 200, { project, mode, project_pr_ci_wait: value.project_pr_ci_wait });
  }
  if (bits[1] === 'project-verification' && bits.length === 2 && request.method === 'PUT') {
    const project = normalizeProjectPath(body?.project);
    const verification = body?.verification;
    if (typeof project !== 'string' || !project || !settings.VERIFICATION_LEVELS.includes(verification)) throw appError(400, 'invalid project or verification level');
    const value = await settings.update(hub, current => {
      if (verification === 'full') delete current.project_verification[project];
      else Object.defineProperty(current.project_verification, project, { value: verification, writable: true, enumerable: true, configurable: true });
    });
    return send(response, 200, { project, verification, project_verification: value.project_verification });
  }
  if (bits[1] === 'diagram-sensitivity' && bits.length === 2) {
    if (request.method === 'GET') return send(response, 200, await diagramSensitivity.read(hub));
    if (request.method === 'POST') { const result = await diagramSensitivity.write(hub, body); return send(response, result.status, result.body); }
  }
  if (bits[1] === 'revision' && bits.length === 2 && request.method === 'GET') return send(response, 200, hub.settingsRevisions());
  if (bits[1] === 'account-names' && bits.length === 2 && request.method === 'GET') {
    const { accounts } = settings.normalize(await hub.state.settings(null));
    return send(response, 200, { accounts: accounts.map(a => ({ id: a.id, display_name: settings.accountDisplayName(accounts, a) })) });
  }
  if (bits[1] === 'projects' && bits.length === 2 && request.method === 'GET') {
    const settings_revision = hub.settingsRevisions().settings;
    const value = settings.normalize(await hub.state.settings(null));
    const { multi_repo_projects, project_verification, project_repo_law, project_base_branch, project_pr_ci_wait,
      project_ci_seen, default_project_folder, saved_dirs, disconnected_projects } = value;
    return send(response, 200, { settings_revision, multi_repo_projects, project_verification,
      project_repo_law, project_base_branch, project_pr_ci_wait, project_ci_seen, default_project_folder, saved_dirs,
      disconnected_projects });
  }
  if (bits.length === 1 && request.method === 'GET') {
    const settings_revision = hub.settingsRevisions().settings;
    const described = await settings.describe(hub);
    const remoteModels = observedRemoteModels.get(hub);
    if (remoteModels?.length) described.model_options = settings.options(described.models, remoteModels);
    return send(response, 200, { ...described, reserved_provider: await reservedLabel(hub, await settings.load(hub)), settings_revision });
  }
  if (bits[1] === 'harnesses' && bits.length === 3 && request.method === 'PUT') {
    const provider = bits[2];
    if (!Object.hasOwn(PROVIDERS, provider)) throw appError(404, 'provider not found');
    if (typeof body.enabled !== 'boolean') throw appError(400, 'enabled must be a boolean');
    await settings.update(hub, (value) => { value.harnesses[provider] = body.enabled; guardLeadLadder(value); });
    if (!body.enabled) {
      // Stop any install of this harness on every known machine; the answers are ignored.
      hub.machines().then((all) => { for (const name of Object.keys(all || {})) Promise.resolve().then(() => hub.client.passThrough(name, `/v1/harnesses/${provider}/install`, 'DELETE', {})).catch(() => {}); }).catch(() => {});
    }
    retryPlacement();
    return send(response, 200, await settings.describe(hub));
  }
  if (bits[1] === 'lessons' && bits[2] === 'export' && bits.length === 3 && request.method === 'GET') {
    response.setHeader('Content-Disposition', 'attachment; filename="wheelchair-lessons.json"');
    return send(response, 200, settings.exportLessons(await settings.load(hub)));
  }
  const lessonResponse = (value, role, extra = {}) => ({ lessons: value.lessons[role], history: Object.fromEntries(Object.entries(value.lesson_history).filter(([, entry]) => entry.role === role)), waiting: value.lesson_waiting.filter((item) => item.role === role), ...extra });
  if (bits[1] === 'lessons' && bits.length === 4 && request.method === 'POST' && settings.ROLES.has(bits[2])) {
    const role = bits[2];
    if (bits[3] === 'restore') return send(response, 200, lessonResponse(await settings.restoreLesson(hub, role, body.id, body.vid), role));
    if (bits[3] === 'keep') return send(response, 200, lessonResponse(await settings.keepLesson(hub, role, body.id), role));
    if (bits[3] === 'waiting') { const { value, result } = await settings.waitingAction(hub, role, body.wid, body.action); return send(response, 200, lessonResponse(value, role, { result })); }
  }
  if (bits[1] === 'lessons' && bits.length === 3 && request.method === 'PUT') {
    const role = bits[2];
    if (!settings.ROLES.has(role) || !body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some((key) => !['edits', 'removals'].includes(key)) || !Array.isArray(body.edits) || !Array.isArray(body.removals) || body.edits.some((edit) => !edit || typeof edit !== 'object' || Array.isArray(edit) || Object.keys(edit).some((key) => !['id', 'text'].includes(key)) || typeof edit.id !== 'string' || !settings.validLessonText(edit.text)) || body.removals.some((id) => typeof id !== 'string')) throw appError(400, 'invalid lesson edits');
    const value = await settings.update(hub, (current) => {
      const list = current.lessons[role];
      if (body.edits.some((edit) => !list.some((item) => item.id === edit.id))) throw appError(409, 'an agent removed a lesson you edited; reload to see the current list');
      for (const edit of body.edits) { const item = list.find((entry) => entry.id === edit.id); if (item.text !== edit.text) { settings.recordHistory(current, role, item, 'user'); item.text = edit.text; item.saved_by = 'user'; item.saved_at = new Date().toISOString(); } }
      for (const item of list) if (body.removals.includes(item.id)) settings.recordHistory(current, role, item, 'user', true);
      current.lessons[role] = list.filter((item) => !body.removals.includes(item.id));
    });
    return send(response, 200, lessonResponse(value, role));
  }
  if (bits[1] === 'accounts') {
    if (bits.length === 2 && request.method === 'POST') {
      let account;
      await settings.update(hub, (value) => {
        if (!Object.hasOwn(PROVIDERS, body.provider) || typeof body.name !== 'string' || !body.name.trim() || !Object.hasOwn(settings.PLANS[body.provider], body.plan)) throw appError(400, 'invalid account');
        if (PROVIDERS[body.provider].singleAccount) throw appError(400, `${PROVIDERS[body.provider].label} supports one account per machine`);
        const base = body.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'account';
        let id = base, n = 2;
        while (id.startsWith('default-') || (value.accounts.some((a) => a.id === id) || value.retired_accounts.includes(id))) { const suffix = `-${n++}`; id = base.slice(0, 40 - suffix.length) + suffix; if (id.startsWith('default-')) id = `account${suffix}`; }
        account = { id, provider: body.provider, name: body.name.trim(), plan: body.plan, weight: settings.PLANS[body.provider][body.plan], paused: false };
        value.accounts.push(account);
      });
      retryPlacement();
      return send(response, 201, account);
    }
    if (bits.length === 4 && bits[3] === 'restore' && request.method === 'POST') {
      let account;
      await settings.update(hub, (value) => {
        const provider = Object.keys(PROVIDERS).find((p) => bits[2] === `default-${p}`);
        if (!provider) throw appError(404, 'account not found');
        if (value.accounts.some((a) => a.id === bits[2])) throw appError(400, 'default account is already there');
        if (PROVIDERS[provider].singleAccount && value.accounts.some((a) => a.provider === provider)) throw appError(400, `${PROVIDERS[provider].label} supports one account per machine`);
        account = { id: bits[2], provider, name: 'default', plan: 'unknown', weight: settings.PLANS[provider].unknown, paused: false };
        value.accounts.push(account);
        value.retired_accounts = value.retired_accounts.filter((id) => id !== bits[2]);
      });
      retryPlacement();
      return send(response, 201, account);
    }
    if (bits.length === 3 && ['PUT', 'DELETE'].includes(request.method)) {
      let account;
      await settings.update(hub, (value) => {
        const index = value.accounts.findIndex((a) => a.id === bits[2]);
        if (index < 0) throw appError(404, 'account not found');
        account = value.accounts[index];
        if (request.method === 'DELETE') { value.accounts.splice(index, 1); value.retired_accounts.push(account.id); return; }
        if (body.name !== undefined && (typeof body.name !== 'string' || !body.name.trim())) throw appError(400, 'invalid name');
        if (body.plan !== undefined && !Object.hasOwn(settings.PLANS[account.provider], body.plan)) throw appError(400, 'invalid plan');
        if (body.weight !== undefined && (typeof body.weight !== 'number' || !Number.isFinite(body.weight) || body.weight <= 0)) throw appError(400, 'invalid weight');
        if (body.paused !== undefined && typeof body.paused !== 'boolean') throw appError(400, 'invalid paused');
        if (body.name !== undefined) account.name = body.name.trim();
        if (body.plan !== undefined) { account.plan = body.plan; if (body.weight === undefined) account.weight = settings.PLANS[account.provider][body.plan]; }
        if (body.weight !== undefined) account.weight = body.weight;
        if (body.paused !== undefined) account.paused = body.paused;
      });
      retryPlacement();
      return send(response, 200, request.method === 'DELETE' ? { ok: true } : account);
    }
  }
  if (bits[1] === 'balancing' && bits.length === 2 && request.method === 'PUT') {
    const value = await settings.update(hub, (value) => { for (const [key, v] of Object.entries(body)) { if (!settings.BALANCING.includes(key) || !settings.validBalancing(key, v)) throw appError(400, `invalid ${key}`); value[key] = v; } guardLeadLadder(value); });
    retryPlacement();
    return send(response, 200, { ...Object.fromEntries(settings.BALANCING.map((key) => [key, value[key]])), reserved_provider: await reservedLabel(hub, value) });
  }
  if (bits[1] === 'model-options' && bits.length === 2 && request.method === 'GET') {
    const [modelValues, remote] = await Promise.all([
      settings.modelsCached(hub),
      agyCatalog.modelCatalogOptions(hub),
    ]);
    observedRemoteModels.set(hub, remote.models);
    return send(response, 200, {
      model_options: settings.options(modelValues, remote.models),
      loading: remote.loading,
    });
  }
  if (bits[1] === 'models' && request.method === 'PUT') {
    if (!isSelection(body.provider)) throw appError(400, `provider must be ${listWords([...connectors.list().map(m => m.provider), THIRD_PARTY_KEY])}`);
    const physical = body.provider === THIRD_PARTY_KEY ? PHYSICAL_PROVIDER : body.provider;
    let slot = settings.TIER_ALIASES[body.slot] || body.slot;
    const manifest = connectors.byProvider(physical);
    slot = (manifest.models.slotAliases || {})[slot] || slot;
    if (!['light', 'standard', 'heavy', 'critical', 'lead', 'sub-lead'].includes(slot)) throw appError(400, 'slot is invalid');
    if (body.model !== null && (typeof body.model !== 'string' || !new RegExp(manifest.models.hubPattern).test(body.model))) throw appError(400, 'model is invalid');
    if (!PROVIDERS[physical].effort && body.effort !== undefined) throw appError(400, `${PROVIDERS[physical].label} has no effort setting`);
    if (body.effort !== undefined && !manifest.models.efforts.includes(body.effort)) throw appError(400, manifest.models.effortError || 'effort is invalid');
    let { model, effort } = body;
    let catalogName = null;
    let cachedModels = null;
    if (model && physical === settings.levelTool()?.provider) {
      let remote = { models: [] };
      [cachedModels, remote] = await Promise.all([
        settings.modelsCached(hub),
        agyCatalog.modelCatalogOptions(hub).catch(() => ({ models: [], loading: false })),
      ]);
      observedRemoteModels.set(hub, remote.models);
      const catalog = settings.agyCatalogMap(cachedModels.agy_visible, remote.models);
      const suffixed = /^(.+)-(low|medium|high|xhigh|max)$/.exec(model);
      if (suffixed) {
        const baseEntry = catalog.get(suffixed[1]);
        if (baseEntry && !baseEntry.conflict && Array.isArray(baseEntry.efforts) && baseEntry.efforts.length >= 2) {
          model = suffixed[1];
          effort = effort || suffixed[2];
        }
      }
      const entry = catalog.get(model);
      const expectedPool = body.provider === THIRD_PARTY_KEY ? 'third-party' : PHYSICAL_PROVIDER;
      if (entry?.conflict || poolForModel(model, entry) !== expectedPool) {
        throw appError(400, 'model does not belong to this Antigravity entry');
      }
      if (effort && entry && Array.isArray(entry.efforts) && !entry.efforts.includes(effort)) {
        throw appError(400, entry.efforts.length ? `${model} has no ${effort} level; it has ${entry.efforts.join(', ')}` : `${model} takes no effort`);
      }
      if (!poolForModel(model) && entry?.label) catalogName = entry.label;
    }
    await settings.update(hub, async (value) => {
      const currentModels = cachedModels || await settings.modelsCached(hub);
      const dismiss = !value.lead_tier_notice_dismissed && !settings.legacyLeadDiffs(value, currentModels).length;
      const args = ['set', body.provider, slot, model || 'none', ...(effort ? [effort] : []), ...(catalogName ? ['--catalog-name', catalogName] : []), '--cached-agy'];
      try { await settings.modelCommand(hub, args); }
      catch (error) { throw appError(400, (error.stderr || error.message).trim()); }
      if (dismiss) value.lead_tier_notice_dismissed = true;
    });
    retryPlacement();
    return send(response, 200, { models: await settings.modelsCached(hub) });
  }
  if (bits[1] === 'models' && bits[2] === 'heads-up' && request.method === 'POST') {
    let args;
    if (body.action === 'switch') {
      const tier = settings.TIER_ALIASES[body.tier] || body.tier;
      if (!['light', 'standard', 'heavy', 'critical'].includes(tier) || typeof body.model !== 'string') throw appError(400, 'tier and model are required to switch');
      const provider = connectors.list().find(m => m.models.bareTierSet).provider;
      const effort = (await settings.modelCommand(hub, ['effort', provider, tier])).stdout.trim();
      args = ['set', provider, tier, body.model, ...(effort ? [effort] : [])];
    } else if (body.action === 'skip') {
      if (typeof body.model !== 'string') throw appError(400, 'model is required to skip');
      args = ['skip', body.model];
    } else if (body.action === 'reset') args = ['reset'];
    else throw appError(400, 'unknown heads-up action');
    if (body.action === 'switch') {
      await settings.update(hub, async (value) => {
        const dismiss = !value.lead_tier_notice_dismissed && !settings.legacyLeadDiffs(value, await settings.models(hub)).length;
        try { await settings.modelCommand(hub, args); }
        catch (error) { throw appError(400, (error.stderr || error.message).trim()); }
        if (dismiss) value.lead_tier_notice_dismissed = true;
      });
    } else {
      try { await settings.modelCommand(hub, args); }
      catch (error) { throw appError(400, (error.stderr || error.message).trim()); }
      hub.bumpSettingsRevision?.('settings');
    }
    return send(response, 200, { models: await settings.models(hub), heads_up: await settings.headsUp(hub) });
  }
  if (bits[1] === 'updates') {
    const updates = require('./auto-update.js');
    if (bits.length === 2 && request.method === 'GET') return send(response, 200, await updates.status(hub));
    if (bits.length === 3 && request.method === 'POST' && bits[2] === 'check') { const result = await updates.check(hub); return send(response, result.status, result.body); }
    if (bits.length === 3 && request.method === 'POST' && bits[2] === 'run') {
      if (body.force !== undefined && typeof body.force !== 'boolean') throw appError(400, 'force must be a boolean');
      const result = await updates.run(hub, body.force === true); return send(response, result.status, result.body);
    }
  }
  if (bits[1] === 'preferences' && request.method === 'PUT') {
    let beforeAssistant, beforeProjectLeads, beforeAutoUpdate;
    const value = await settings.update(hub, async (value) => {
      if (Object.hasOwn(body, 'command_expiry_minutes')) {
        if (!settings.COMMAND_EXPIRY_OPTIONS.includes(body.command_expiry_minutes)) throw appError(400, 'command_expiry_minutes must be 0, 15, 30, 60, 240, or 1440');
        value.command_expiry_minutes = body.command_expiry_minutes;
      }
      beforeAutoUpdate = { ...value.auto_update };
      if (body.auto_update !== undefined) {
        const update = body.auto_update;
        if (!update || typeof update !== 'object' || Object.getPrototypeOf(update) !== Object.prototype || Object.keys(update).some(key => !['enabled', 'channel'].includes(key)) || (Object.hasOwn(update, 'enabled') && typeof update.enabled !== 'boolean') || (Object.hasOwn(update, 'channel') && !['main', 'release'].includes(update.channel))) throw appError(400, 'invalid auto_update');
        Object.assign(value.auto_update, update);
      }
      if (body.agent_updates !== undefined) {
        const update = body.agent_updates;
        if (!update || typeof update !== 'object' || Object.getPrototypeOf(update) !== Object.prototype || Object.keys(update).some(key => key !== 'enabled') || (Object.hasOwn(update, 'enabled') && typeof update.enabled !== 'boolean')) throw appError(400, 'invalid agent_updates');
        Object.assign(value.agent_updates, update);
      }
      beforeAssistant = value.assistant;
      beforeProjectLeads = value.project_leads;
      if (body.lead_names !== undefined) {
        if (!Array.isArray(body.lead_names) || body.lead_names.some((name) => typeof name !== 'string')) throw appError(400, 'lead_names must be an array of names');
        const names = body.lead_names.map((name) => name.trim()).filter(Boolean);
        if (names.length > 1000 || names.some((name) => name.length > 40) || new Set(names.map((name) => name.toLowerCase())).size !== names.length) throw appError(400, 'lead_names must have at most 1000 unique names of 1–40 characters');
        value.lead_names = names;
        // Names sent without a list choice keep the old meaning: names mean use them,
        // an empty list means Greek letters.
        if (body.lead_name_list === undefined) value.lead_name_list = names.length ? 'custom' : value.lead_name_list === 'custom' ? 'greek' : value.lead_name_list;
      }
      if (body.lead_name_list !== undefined) {
        const keys = require('./names.js').LIST_KEYS;
        if (!keys.includes(body.lead_name_list)) throw appError(400, `lead_name_list must be one of ${keys.join(', ')}`);
        value.lead_name_list = body.lead_name_list;
      }
      value.permission_mode = 'bypass';
      value.codex_mode = 'unrestricted';
      value.aside_access = 'full';
      if (body.shared_tools_repo !== undefined) {
        if (body.shared_tools_repo !== null && (typeof body.shared_tools_repo !== 'string' || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(body.shared_tools_repo))) throw appError(400, 'shared_tools_repo must be owner/repo or null');
        value.shared_tools_repo = body.shared_tools_repo;
      }
      if (body.assistant !== undefined) {
        if (!['off', 'on'].includes(body.assistant)) throw appError(400, 'assistant must be off or on');
        value.assistant = body.assistant;
      }
      if (body.project_leads !== undefined) {
        if (!['off', 'on'].includes(body.project_leads)) throw appError(400, 'project_leads must be off or on');
        value.project_leads = body.project_leads;
      }
      if (body.auto_merge !== undefined) {
        if (!['off', 'on'].includes(body.auto_merge)) throw appError(400, 'auto_merge must be off or on');
        value.auto_merge = body.auto_merge;
      }
      if (body.auto_merge_delete_branch !== undefined) {
        if (!['off', 'on'].includes(body.auto_merge_delete_branch)) throw appError(400, 'auto_merge_delete_branch must be off or on');
        value.auto_merge_delete_branch = body.auto_merge_delete_branch;
      }
      if (body.review_families !== undefined) {
        const families = ['both', ...connectors.list().filter(m => m.settings.reviewFamily).map(m => m.provider)];
        if (!families.includes(body.review_families)) throw appError(400, `review_families must be ${listWords(families)}`);
        value.review_families = body.review_families;
      }
      if (body.tool_steps !== undefined) {
        if (!['show', 'hide'].includes(body.tool_steps)) throw appError(400, 'tool_steps must be show or hide');
        value.tool_steps = body.tool_steps;
      }
      if (body.compaction_limits !== undefined) {
        if (!body.compaction_limits || typeof body.compaction_limits !== 'object' || Object.getPrototypeOf(body.compaction_limits) !== Object.prototype) throw appError(400, 'compaction_limits must be an object');
        for (const [provider, limit] of Object.entries(body.compaction_limits)) {
          const connector = settings.compactionConnectors().find((m) => m.provider === provider);
          if (!connector) throw appError(400, `compaction_limits.${provider} is not a setting`);
          const { min, max } = connector.settings.compaction;
          if (!settings.validCompactionLimit(connector, limit)) throw appError(400, `compaction_limits.${provider} must be null or an integer from ${min} to ${max}`);
          value.compaction_limits[provider] = limit;
        }
      }
      if (body.escalation !== undefined) {
        if (!body.escalation || typeof body.escalation !== 'object' || Array.isArray(body.escalation)) throw appError(400, 'escalation must be an object');
        for (const [key, entry] of Object.entries(body.escalation)) {
          const allowed = settings.ESCALATION_VALUES[key];
          if (!allowed || !Object.hasOwn(settings.ESCALATION_VALUES, key)) throw appError(400, `escalation.${key} is not a setting`);
          if (!allowed.includes(entry)) throw appError(400, `escalation.${key} must be one of ${allowed.join(', ')}`);
          value.escalation[key] = entry;
        }
      }
      if (body.default_project_folder !== undefined) {
        if (typeof body.default_project_folder !== 'string') throw appError(400, 'default_project_folder must be text');
        value.default_project_folder = validFolder(body.default_project_folder);
      }
      if (body.user_name !== undefined) {
        value.user_name = settings.validUserName(body.user_name);
      }
      if (body.other_agents !== undefined) {
        if (!body.other_agents || typeof body.other_agents !== 'object' || Array.isArray(body.other_agents)) throw appError(400, 'other_agents must be an object');
        const tiers = {};
        for (const [role, tier] of Object.entries(body.other_agents)) { if (!Object.hasOwn(value.other_agents, role)) throw appError(400, `invalid other_agents.${role}`); tiers[role] = settings.tier(tier, `other_agents.${role}`); }
        if (body.lead_tier_notice_dismissed === undefined) await dismissEmptyLeadNotice(hub, value);
        Object.assign(value.other_agents, tiers);
      }
      if (body.provider_orders !== undefined) {
        if (!body.provider_orders || typeof body.provider_orders !== 'object' || Object.getPrototypeOf(body.provider_orders) !== Object.prototype) throw appError(400, 'provider_orders must be an object');
        for (const [role, order] of Object.entries(body.provider_orders)) { if (!Object.hasOwn(value.provider_orders, role) || !settings.validProviderOrder(order, { allowAny: settings.LEAD_FAMILY_ROLES.includes(role) })) throw appError(400, `invalid provider_orders.${role}`); value.provider_orders[role] = order; }
      }
      if (body.lead_tier_notice_dismissed !== undefined) { if (typeof body.lead_tier_notice_dismissed !== 'boolean') throw appError(400, 'lead_tier_notice_dismissed must be a boolean'); value.lead_tier_notice_dismissed = body.lead_tier_notice_dismissed; }
      guardLeadLadder(value);
    });
    if (body.provider_orders !== undefined || body.other_agents !== undefined) retryPlacement();
    if (value.auto_update.enabled !== beforeAutoUpdate.enabled || value.auto_update.channel !== beforeAutoUpdate.channel) hub.bumpSettingsRevision('updates');
    if (body.auto_update?.enabled === false) require('./auto-update.js').pending(hub, false);
    let assistantError;
    if (value.project_leads !== beforeProjectLeads) {
      await projectLead.change(hub, value.project_leads === 'on');
      if (value.project_leads === 'on' && !hub.closed) {
        const work = Promise.resolve(hub.schedulePromise).catch(() => {}).then(() => { if (!hub.closed) return require('./project-schedule.js').tick(hub); }).catch(() => {}).finally(() => { if (hub.schedulePromise === work) hub.schedulePromise = null; });
        hub.schedulePromise = work;
      }
    }
    if (value.assistant !== beforeAssistant) {
      try { await require('./assistant.js').change(hub, value.assistant === 'on'); }
      catch (error) { if (!error.assistantStart) throw error; assistantError = error.message; }
    }
    return send(response, 200, { ...(assistantError ? { assistant_error: assistantError } : {}), command_expiry_minutes: value.command_expiry_minutes, auto_update: value.auto_update, agent_updates: value.agent_updates, assistant: value.assistant, project_leads: value.project_leads, lead_name_list: value.lead_name_list, lead_names: value.lead_names, permission_mode: value.permission_mode, codex_mode: value.codex_mode, shared_tools_repo: value.shared_tools_repo, aside_access: value.aside_access, auto_merge: value.auto_merge, auto_merge_delete_branch: value.auto_merge_delete_branch, tool_steps: value.tool_steps, compaction_limits: value.compaction_limits, review_families: value.review_families, other_agents: value.other_agents, provider_orders: value.provider_orders, lead_tier_notice_dismissed: value.lead_tier_notice_dismissed, default_project_folder: value.default_project_folder, user_name: value.user_name, escalation: value.escalation, escalation_text: settings.escalationSentences(value.escalation).join('\n') });
  }
  if (bits[1] === 'saved-dirs' && bits.length === 2 && request.method === 'POST') {
    const result = await addSavedDir(hub, body);
    return send(response, result.status, result.body);
  }
  if (bits[1] === 'saved-dirs' && bits[2] && bits.length === 3 && request.method === 'DELETE') {
    const machine = url.searchParams.get('machine') || 'hub';
    let name;
    try { name = decodeURIComponent(bits[2]); } catch { throw appError(404, 'saved directory not found'); }
    const value = await settings.update(hub, (value) => {
      const index = value.saved_dirs.findIndex((entry) => entry.name === name && entry.machine === machine);
      if (index < 0) throw appError(404, 'saved directory not found');
      value.saved_dirs.splice(index, 1);
    });
    return send(response, 200, { saved: value.saved_dirs.filter((entry) => entry.machine === machine) });
  }
  if (bits[1] === 'templates' && bits.length === 2 && request.method === 'POST') {
    let template;
    const projectList = await hub.projects();
    await settings.update(hub, (value) => {
      const projects = settings.knownProjects(projectList, value);
      const validated = settings.validateTemplate(body);
      if (validated.scope !== 'all' && !projects.includes(validated.scope)) throw appError(400, 'template.scope must be all or a listed project');
      template = { ...validated, id: crypto.randomUUID(), in_use: false };
      value.templates.push(template);
    });
    return send(response, 201, template);
  }
  if (bits[1] === 'templates' && bits[2]) {
    if (request.method === 'DELETE') {
      await settings.update(hub, (value) => {
        const index = value.templates.findIndex((template) => template.id === bits[2]);
        if (index < 0) throw appError(404, 'template not found');
        value.templates.splice(index, 1);
      });
      return send(response, 200, { ok: true });
    }
    if (request.method === 'PUT') {
      let updated;
      const projectList = await hub.projects();
      await settings.update(hub, (value) => {
        const projects = settings.knownProjects(projectList, value);
        const index = value.templates.findIndex((template) => template.id === bits[2]);
        if (index < 0) throw appError(404, 'template not found');
        const previous = value.templates[index];
        updated = { ...settings.validateTemplate({ ...previous, ...body }, { updating: true }), id: previous.id, in_use: body.in_use === undefined ? previous.in_use : body.in_use };
        if (updated.scope !== previous.scope && updated.scope !== 'all' && !projects.includes(updated.scope)) throw appError(400, 'template.scope must be all or a listed project');
        if (updated.in_use) for (const template of value.templates) if (template.id !== updated.id && template.role === updated.role && template.scope === updated.scope) template.in_use = false;
        value.templates[index] = updated;
      });
      return send(response, 200, updated);
    }
  }
  if (bits[1] === 'style' && bits.length === 2 && request.method === 'PUT') {
    const value = await settings.update(hub, (value) => {
      value.style = settings.validateStyle(body);
      value.style_version += 1;
    });
    return send(response, 200, { style: value.style, style_version: value.style_version });
  }
  if (bits[1] === 'style' && bits[2] === 'preview' && request.method === 'POST') return send(response, 200, await settings.preview(hub, body));
  if (bits[1] === 'prompt' && request.method === 'GET') {
    const role = url.searchParams.get('role');
    const project = url.searchParams.get('project') || undefined;
    return send(response, 200, { text: settings.fullPrompt(hub, await settings.load(hub), role, project) });
  }
  throw appError(404, 'route not found');
}

async function handleAccounts(hub, request, response, bits, body) {
  const account = (await settings.load(hub)).accounts.find((a) => a.id === bits[1]);
  if (!account || bits[2] !== 'signin') throw appError(404, 'account not found');
  const machine = bits[3] || body.machine;
  if (typeof machine !== 'string' || !(await hub.state.resolveMachine(await hub.machines(), machine))) throw appError(404, 'machine not found');
  const id = encodeURIComponent(account.id);
  if (bits.length === 3 && request.method === 'POST') return send(response, 201, await hub.call(machine, '/v1/logins', 'POST', { account: account.id, cli: cliOf(account.provider), dir: account.id === `default-${account.provider}` ? null : `~/.wheelchair/accounts/${account.id}` }));
  if (bits.length === 4 && request.method === 'GET') return send(response, 200, await hub.call(machine, `/v1/logins/${id}`, 'GET'));
  if (bits.length === 5 && bits[4] === 'pane' && request.method === 'GET') return send(response, 200, await hub.call(machine, `/v1/logins/${id}/pane`, 'GET'));
  if (bits.length === 5 && ['code', 'keys'].includes(bits[4]) && request.method === 'POST') return send(response, 200, await hub.call(machine, `/v1/logins/${id}/${bits[4]}`, 'POST', body));
  throw appError(404, 'route not found');
}

async function handleMachine(hub, request, response, bits, body, authenticated) {
  if (!authenticated) throw appError(401, 'machine secret required');
  if (bits[1] === 'comparisons' && bits.length === 2 && request.method === 'POST') return send(response, 200, await require('./comparison-publication.js').publish(hub, request, body));
  if (bits[1] === 'comparison-check' && bits.length === 2 && request.method === 'POST') return send(response, 200, await require('./comparison-publication.js').checkPairs(hub, request, body));
  if (bits[1] === 'gallery' && request.method === 'POST') return send(response, 200, await hub.gallery(body));
  if (bits[1] === 'cards' && request.method === 'POST') {
    const { comparison_result: adjunct, ...payload } = body;
    let authority;
    if (adjunct !== undefined) {
      const machine = await hub.client.authenticatedMachine(request);
      if (!machine || !adjunct || typeof adjunct !== 'object' || Array.isArray(adjunct)
        || Object.keys(adjunct).some(key => !['key', 'id', 'report', 'revision'].includes(key))) throw appError(403, 'comparison machine authority required');
      authority = { machine, key: adjunct.key, id: adjunct.id, report: adjunct.report, revision: adjunct.revision };
      if (payload.delivery_id !== authority.id) throw appError(409, 'comparison result identity rejected');
    }
    const result = await hub.acceptCard(payload, authority);
    return send(response, result[cards.REPLAY] ? 200 : 202, result);
  }
  if (bits[1] === 'events' && request.method === 'POST') {
    const result = await hub.event(body, () => hub.client.authenticatedMachine(request));
    return send(response, result.duplicate ? 200 : 202, result);
  }
  if (bits[1] === 'command-outcome' && request.method === 'POST') return send(response, 200, await require('./cards.js').commandOutcome(hub, body));
  if (bits[1] === 'sudo-outcome' && request.method === 'POST') return send(response, 200, await require('./cards.js').sudoOutcome(hub, body));
  if (bits[1] === 'assistant' && request.method === 'POST') {
    try { return send(response, 200, body.action === 'consult' ? await require('./consultation.js').consult(hub, body, await hub.client.authenticatedMachine(request)) : await require('./assistant-actions.js').dispatch(hub, body)); }
    catch (error) { if (!error.status) throw error; return send(response, error.status, errorBody(error)); }
  }
  if (bits[1] === 'project-lead' && request.method === 'POST') {
    try {
      const machine = await hub.client.authenticatedMachine(request);
      const result = body.action === 'consult-reply'
        ? await require('./consultation.js').reply(hub, body, machine)
        : await require('./project-lead-actions.js').dispatch(hub, body, machine);
      if (body.action === 'attachments') {
        response.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        return response.end(JSON.stringify(result));
      }
      return send(response, 200, result);
    }
    catch (error) {
      if (!error.status) throw error;
      const result = { error: error.message };
      if (error.status === 409 && ['schedule-change', 'schedule-cancel'].includes(body.action) && (error.schedule !== undefined || error.handoffs !== undefined)) {
        const source = (await hub.allThreads()).find(thread => thread.project_lead && (thread.sessions || []).some(session => session.role === 'lead' && session.live && session.name === body.calling_session));
        if (source) {
          const { clean } = await require('./project-lead-actions.js').projectPolicy(hub, source);
          for (const key of ['schedule', 'handoffs']) if (error[key] !== undefined) {
            const value = await clean(error[key]);
            if (value !== undefined) result[key] = value;
          }
        }
      }
      return send(response, error.status, result);
    }
  }
  if (bits[1] === 'round' && request.method === 'POST') {
    try {
      if (body.action !== 'start') throw appError(400, 'unsupported round action');
      let thread;
      try { thread = await threadsModule.threadBySession(hub, body.calling_session); }
      catch (error) { if (error.status === 404) throw appError(403, 'only a thread lead may do that'); throw error; }
      const machine = await hub.client.authenticatedMachine(request);
      if (!machine || machine !== thread.machine) throw appError(403, 'thread machine authority required');
      return send(response, 200, await require('./round-start.js').start(hub, thread.id, body.calling_session,
        { record: body.record, proof: body.proof, title: body.title, work: body.work, list: body.list, base: body.base }));
    } catch (error) { if (!error.status) throw error; return send(response, error.status, errorBody(error)); }
  }
  if (bits[1] === 'linear-comment' && request.method === 'POST') return require('./linear-comment-delivery.js').handleRoute(hub, request, response, body, send, errorBody, threadsModule);
  if (bits[1] === 'board' && request.method === 'POST') {
    try {
      if (!['groups', 'place'].includes(body.action)) throw appError(400, 'unsupported board action');
      let thread;
      try { thread = await threadsModule.threadBySession(hub, body.calling_session); }
      catch (error) { if (error.status === 404) throw appError(403, 'only a thread lead may do that'); throw error; }
      if (thread.archived || special(thread) || !thread.sessions.some(session => session.name === body.calling_session && session.live && session.role === 'lead')) throw appError(403, 'only a thread lead may do that');
      const boards = require('./boards.js');
      if (body.action === 'place') return send(response, 200, { ok: true, ...await boards.placeThreadIfAuto(hub, thread, body.group) });
      const { groups, group, group_explicit } = await boards.getThreadGroup(hub, thread);
      return send(response, 200, { ok: true, groups, group, group_explicit, can_auto_place: groups.length > 0 && group === null && !group_explicit });
    } catch (error) { if (!error.status) throw error; return send(response, error.status, errorBody(error)); }
  }
  if (bits[1] === 'package' && request.method === 'POST') {
    try { return send(response, 200, await require('./packages.js').dispatch(hub, body)); }
    catch (error) { if (!error.status) throw error; return send(response, error.status, errorBody(error)); }
  }
  if (bits[1] === 'session' && request.method === 'POST') {
    if (body.action === 'start') {
      const rawDeadline = request.headers['x-wheelchair-launch-deadline'];
      const deadline = typeof rawDeadline === 'string' && /^\d{1,16}$/.test(rawDeadline) ? Number(rawDeadline) : undefined;
      const controller = new AbortController();
      const disconnect = () => { if (!response.writableEnded) controller.abort(); };
      response.once('close', disconnect);
      if (response.destroyed) controller.abort();
      try {
        const result = await hub.sessionRequest(body, () => hub.client.authenticatedMachine(request), {
          deadline, signal: controller.signal, nativeInstance: request.headers['x-wheelchair-native-caller'],
        });
        if (!response.destroyed) return send(response, 200, result);
        return;
      } finally {
        response.off('close', disconnect);
      }
    }
    return send(response, 200, await hub.sessionRequest(body, () => hub.client.authenticatedMachine(request)));
  }
  throw appError(404, 'route not found');
}


async function listThreads(hub, lean = true, options = {}) {
    const { POLLING_FACTS } = require('./polling.js');
    const publication = await require('./follow-up-children.js').snapshot(hub);
    const scanned = lean ? await hub.pollingThreads() : await hub.allThreads();
    // The raw rows, before visibility filtering, so a caller in this request can reuse them instead of rescanning.
    if (typeof options.onPollingThreads === 'function') options.onPollingThreads(scanned);
    const rawVisible = (await visible(hub, scanned)).filter(t => require('./follow-up-children.js').visible(publication, t));
    const rawById = new Map(rawVisible.map((thread) => [thread.id, thread]));
    const allVisible = rawVisible.filter((thread) => !threadsModule.isUnlinkedPackageStub(thread, rawById));
    const selected = typeof options.include === 'function' ? allVisible.filter(options.include) : allVisible;
    const ids = new Set(selected.map((thread) => thread.id));
    for (const pkg of selected.filter((thread) => thread.package)) {
      const members = new Set((pkg.package.items || []).map((item) => item.thread));
      for (const thread of allVisible) if (members.has(thread.id)) ids.add(thread.id);
    }
    const toRefresh = allVisible.filter((thread) => ids.has(thread.id));
    const registry = await hub.machines();
    const machineKeys = new Map();
    for (const machine of new Set(toRefresh.map((thread) => thread.machine))) {
      machineKeys.set(machine, await projectLead.machineKey(hub, registry, machine) || machine);
    }
    const all = await Promise.all(toRefresh.map(async (thread) => {
      let current = thread;
      if (hub.state.listRecordChanged(thread)) {
        try { current = await (lean ? hub.pollingThread(thread.id) : hub.threadSnapshot(thread.id)); }
        catch (error) { if (error.status === 404) return null; throw error; }
      }
      if (!current.provider && current.cli && current.sessions?.length) current = await hub.migrateListSnapshot(current);
      const slug = await discoverSlug(current, hub);
      if (slug) {
        const candidate = { id: current.id, worktree: multiRepo.primaryRepo(current).worktree, round: current.round, branch: current.branch };
        const result = await require('./views.js').recordSlug(hub, candidate, slug, { returnRecord: true, lean });
        current = result.persisted ? result.record : { ...current, slug };
      }
      const planStatus = !current.slug ? null
        : options.currentStatus ? await options.currentStatus(current)
        : await require('./views.js').currentStatus(hub, current, { list: true });
      return { ...thread, ...current, _planStatus: planStatus };
    }));
    const refreshed = all.filter(Boolean);
    for (const thread of refreshed) require('./remote-plan.js').refresh(hub, thread);
    // `?view=list` is what the pages poll: each thread's summary without its history
    // (cards, sent messages, briefs), which is most of the bytes and none of the list.

    const visibility = await require('./boards.js').threadListVisibility(hub, registry, refreshed);
    const byId = new Map(refreshed.map(t => [t.id, t]));
    const leadRetired = new Map();
    const drivenIds = new Set(), followedIds = new Set();
    for (const r of (lean ? allVisible.map(t => byId.get(t.id) || t) : refreshed)) {
      if (!r.project_lead) continue;
      const retired = (r.project_lead_generation || 0) !== (await projectLead.currentGeneration(hub, r)).generation || await projectLead.deleted(hub, r.project);
      leadRetired.set(r.id, retired);
      if (!retired && !r.archived && !r.handed_off) {
        for (const targetId of r[POLLING_FACTS]?.projectLeadHandoffs?.drivingIds || []) drivenIds.add(targetId);
        for (const targetId of r[POLLING_FACTS]?.projectLeadHandoffs?.followingIds || []) followedIds.add(targetId);
      }
    }
    const packages = require('./packages.js');
    return Promise.all(selected.map(({ id }) => byId.get(id)).filter(Boolean).map(async (record) => {
      const thread = { ...record, ...visibility.get(record.id), ...(record.asides ? { asides: record.asides.map(require('./asides.js').publicAside) } : {}), machine_key: machineKeys.get(record.machine) };
      if (thread.project_lead) thread.project_lead_retired = leadRetired.has(record.id) ? leadRetired.get(record.id) : ((thread.project_lead_generation || 0) !== (await projectLead.currentGeneration(hub, thread)).generation || await projectLead.deleted(hub, thread.project));
      delete thread.project_lead_generation;
      delete thread.sourceGeneration;
      const status = require('./status.js').resolveThreadStatus(thread, thread._planStatus);
      const roundLabels = require('./rounds.js').labels(thread);
      delete thread.rounds;
      delete thread.round;
      delete thread._round_start;
      delete thread._base_switch;
      delete thread._base_switch_last;
      delete thread._round_choice;
      delete thread._round_newest;
      delete thread.next_round;
      Object.assign(thread, roundLabels);
      delete thread._planStatus;
      delete thread._assistant_notices;
      for (const field of privateCompletionFields) delete thread[field];
      for (const field of packages.privateFields) delete thread[field];
      delete thread._assistant_notice_episodes;
      delete thread._live_restart;
      delete thread._live_restart_history;
      delete thread._ended_restart_identities;
      for (const field of require('./project-lead-attachments.js').PRIVATE_THREAD_FIELDS) delete thread[field];
      delete thread._project_follow_recovery;
      delete thread._proposal;
      delete thread.local_run_id;
      await threadsModule.publishBases(hub, thread);
      delete thread.private_secret_admissions;
      delete thread.private_secret_admissions_by_delivery;
      delete thread.private_secret_notice_keys;
      if (!lean) return require('./chat-comparisons.js').publicSnapshot({ ...thread, archive_incarnation: thread.archive_incarnation ?? require('./archive-confirmed.js').incarnationOf(thread), ...withoutSentRefs(thread), ...(Array.isArray(thread.taken_back) ? { taken_back: require('./follow-through-publication.js').publicEntries(thread.taken_back, thread) } : {}), queues: publicQueues(thread.queues || {}), handed_off: thread.handed_off || null, sessions: thread.sessions.map(publicSession) });
      if (thread.package) thread.package = { title: thread.title, stopped_at: thread.package.stopped_at || null, items: packages.itemStates(thread, byId).map(i => ({ ...i, id: i.item_id, thread: i.thread_id })) };
      const { cards, sent, delivered_ids, context, pinned, archive, queues, sudo_index, uploaded_files, ...summary } = thread;
      for (const key of require('./chat-comparisons.js').PRIVATE_KEYS) delete summary[key];
      const { activeProgress, doneBoundary, progressStage: stageOf } = require('./status.js');
      const facts = thread[POLLING_FACTS];
      const pStage = facts ? facts.progress : stageOf(activeProgress(thread, doneBoundary(thread)));
      delete summary[POLLING_FACTS];
      const progressStage = !summary.slug && pStage && ['building', 'verifying', 'verified'].includes(pStage.key) ? pStage.key : null;
      const handoffs = thread.project_lead && !thread.project_lead_retired ? facts?.projectLeadHandoffs : null;
      const handoffFields = {
        ...(drivenIds.has(record.id) ? { driven_by_project_lead: true } : followedIds.has(record.id) ? { followed_by_project_lead: true } : {}),
        ...(handoffs && handoffs.drivingIds.length ? { project_lead_handoffs: { driving: handoffs.drivingIds.length, following: handoffs.followingIds.length } } : {}),
      };
      return { ...summary, ...handoffFields, status, handed_off: thread.handed_off || null, done_card: status.done, progress_stage: progressStage, sessions: thread.sessions.map(({ name, role, live, ready, turn_ended, created_at }) => ({ name, role, live, ready, turn_ended, created_at })) };
    }));
}
// Spec S4: `sent` entries whose hidden body moved out of the thread file keep `text_ref` and
// `text_bytes` in the hub only. Returns the fields to spread over a response copy.
function withoutSentRefs(thread) {
  if (!Array.isArray(thread?.sent)) return {};
  const entries = thread.sent.filter(entry => entry?.source !== 'consultation');
  return { sent: require('./follow-through-publication.js').publicEntries(entries, thread) };
}
async function handleThreads(hub, request, response, url, bits, body) {
  if (bits.length === 1 && request.method === 'GET') {
    const threads = await listThreads(hub, url.searchParams.get('view') === 'list');
    const revoke_notices = (await require('./handoff-ops.js').revokes(hub)).filter((entry) => entry.last_result === 'failed').map((entry) => ({ thread_id: entry.thread_id, sha: entry.sha, text: `Couldn't take back a cancelled pick-up on ${entry.repository || entry.project} ${entry.branch}: ${entry.error}` }));
    if (url.searchParams.get('view') === 'list') return sendPoll(request, response, { threads, revoke_notices });
    return send(response, 200, { threads, revoke_notices });
  }
  if (bits.length === 1 && request.method === 'POST') {
    const { _assistant_title, _initial_lane, _skip_auto_group, _throw_start_error, _linear_context, ...browserInput } = body;
    const checked = Object.hasOwn(browserInput, 'linear') ? await hub.linearBoard.checkStart(browserInput) : null;
    if (checked?.failure) return send(response, 409, checked.failure);
    const thread = await hub.createThread({ ...browserInput, _linear_context: checked });
    return send(response, 201, await threadsModule.publishBases(hub, { ...thread, queues: publicQueues(thread.queues || {}), sessions: thread.sessions.map(publicSession) }));
  }
  if (!bits[1]) throw appError(404, 'route not found');
  const id = bits[1];
  if (bits.length === 3 && bits[2] === 'memory' && ['GET', 'PATCH'].includes(request.method)) return send(response, 200, await require('./project-lead-memory.js').browser(hub, id, { query: url.searchParams, input: body, method: request.method }));
  if (request.method === 'GET' && bits[2] === 'comparison' && bits.length === 6 && ['mockup', 'download'].includes(bits[5])) {
    const member = await require('./comparison-media.js').read(hub, id, bits[3], bits[4]);
    const download = bits[5] === 'download';
    response.writeHead(200, { ...HTML_HEADERS, 'cache-control': 'no-store', ...(download ? { 'content-disposition': `attachment; filename="${member.name}.html"` } : {}) });
    response.end(download || request.headers['x-wheelchair-inline'] === '1' ? require('./html-download.js').htmlDownload(member.content) : member.content);
    return;
  }
  if (request.method === 'GET' && bits[2] === 'mockups' && bits.length === 5 && ['html', 'download'].includes(bits[4])) {
    const thread = await hub.thread(id);
    const member = await require('./mockup-files.js').resolveMember(hub, thread, bits[3]);
    const download = bits[4] === 'download';
    response.writeHead(200, download ? { ...HTML_HEADERS, 'content-disposition': `attachment; filename="${member.name}.html"` } : HTML_HEADERS);
    response.end(download ? require('./html-download.js').htmlDownload(member.content) : member.content);
    return;
  }
  if (bits[2] === 'verification' && bits.length === 3 && request.method === 'PUT') {
    return send(response, 200, await require('./threads.js').setVerification(hub, id, body?.verification));
  }
  if (bits[2] === 'try' && bits.length === 3 && ['GET', 'POST'].includes(request.method)) {
    const thread = await hub.thread(id);
    if (multiRepo.isMultiRepoThread(thread)) throw appError(422, 'Try is not supported for multi-repo threads yet');
    if (request.method === 'POST') {
      if (!['try', 'back', 'dismiss', 'recover', 'forget'].includes(body.action)) return send(response, 422, { error: 'Invalid action.' });
      if (body.action === 'try' && thread.archived) return send(response, 422, { error: 'This thread is archived.' });
    }
    const machines = await hub.state.machines();
    const local = await hub.state.resolveMachine(machines, 'hub');
    const target = await hub.state.resolveMachine(machines, thread.machine);
    let ownRoot = false;
    if (local && target && local === target) {
      try {
        const [project, root] = await Promise.all([fs.realpath(thread.project), fs.realpath(hub.root)]);
        const relative = path.relative(project, root);
        ownRoot = relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
      } catch { /* The machine reports invalid folders. */ }
    }
    const refusal = 'This folder runs wheelchair itself; switching it would swap the running app for untested code.';
    const statusWithTitle = async (status) => ({
      ...status,
      ...(ownRoot ? { refused: refusal } : {}),
      active_thread_title: status.active_thread_id ? (await hub.threadSnapshot(status.active_thread_id).catch((error) => {
        if (error?.status === 404 || error?.status === 400) return null;
        throw error;
      }))?.title ?? null : null,
    });
    const base = { thread_id: id, project: thread.project, ...branchField(thread) };
    const call = async (input) => {
      try { return await hub.client.tryCheckout(thread.machine, input); }
      catch (error) {
        if (error.status === 422 || error.status === 502) {
          send(response, error.status, { error: error.message });
          return null;
        }
        throw error;
      }
    };
    if (request.method === 'GET' || (ownRoot && ['try', 'back', 'recover'].includes(body.action))) {
      const result = await call({ action: 'status', ...base });
      if (!result) return;
      const status = await statusWithTitle(result);
      return send(response, 200, request.method === 'GET' ? status : { accepted: false, reason: refusal, status });
    }
    const input = { action: body.action, ...base };
    for (const field of ['version', 'kept']) if (Object.hasOwn(body, field)) input[field] = body[field];
    const answer = await call(input);
    if (!answer) return;
    return send(response, 200, { ...answer, status: await statusWithTitle(answer.status) });
  }
  if (request.method === 'GET' && bits[2] === 'handoff' && bits.length === 3) return send(response, 200, await hub.handoffBanner(id));
  if (request.method === 'GET' && bits[2] === 'handoff-file' && bits.length === 3) {
    const file = await hub.handoffFile(id);
    response.writeHead(200, { 'content-type': 'application/json', 'content-disposition': `attachment; filename="${file.filename}"` });
    return response.end(file.bytes);
  }
  if (request.method === 'POST' && bits[2] === 'export' && bits.length === 3) {
    if (multiRepo.isMultiRepoThread(await hub.thread(id))) throw appError(422, 'Handoff is not supported for multi-repo threads yet');
    const file = await hub.exportThread(id);
    if (file.archived === true) return send(response, 200, file);
    response.writeHead(200, { 'content-type': 'application/json', 'content-disposition': `attachment; filename="${file.filename}"` });
    return response.end(file.bytes);
  }
  if (bits[2] === 'asides') {
    const asides = require('./asides.js');
    const lock = bits.length === 3 && request.method === 'POST' ? hub.withChatThread.bind(hub) : hub.withThread.bind(hub);
    const result = await lock(id, async () => {
      const thread = await hub.thread(id);
      if (special(thread)) throw appError(403, thread.project_lead ? 'no asides in a project lead thread' : 'no asides in the assistant thread');
      if (request.method !== 'GET') require('./handoff.js').refuseFrozen(hub, thread);
      if (request.method !== 'GET' && thread.archived) throw appError(409, 'this thread is archived');
      if (bits.length === 3 && request.method === 'POST') return { status: 201, body: asides.brief(await asides.create(hub, thread, body)) };
      if (!bits[3]) throw appError(404, 'route not found');
      const aside = asides.find(thread, bits[3]);
      if (bits.length === 4 && request.method === 'GET') {
        for (const entry of aside.history) if (entry.graph && hub.registerGraph) await hub.registerGraph(entry.graph);
        return { status: 200, body: { ...asides.publicAside(aside), heavy_usable: !!(await asides.model(hub, aside.provider, 'heavy', aside)) } };
      }
      if (bits.length !== 5 || request.method !== 'POST') throw appError(404, 'route not found');
      await asides.change(hub, thread, aside, bits[4], body);
      return { status: bits[4] === 'messages' ? 202 : 200, body: { ok: true } };
    });
    if (request.method !== 'GET') asides.pump(hub, id).catch(() => {});
    return send(response, result.status, result.body);
  }
  if (request.method === 'GET' && bits[2] === 'files' && bits.length === 4) {
    const file = bits[3];
    const media = require('./comparison-media.js');
    const reserved = media.reservedUpload(file);
    if (!reserved && !/^[0-9]+-[A-Za-z0-9._-]+$/.test(file)) throw appError(400, 'invalid file name');
    const thread = await hub.thread(id);
    // Finalized comparison uploads are private until an image card commits with the group.
    if (reserved && !media.canReadUpload(thread, file)) throw appError(404, 'file not found');
    const result = await hub.client.stream(thread.machine, `/v1/uploads/${encodeURIComponent(id)}/${encodeURIComponent(file)}`, 'GET');
    const headers = {};
    for (const key of ['content-type', 'content-disposition', 'x-content-type-options']) if (result.headers[key]) headers[key] = result.headers[key];
    // Reuse previews on thread navigation without caching direct file opens or downloads.
    const cachePreview = !reserved && result.status === 200 && headers['content-type']?.startsWith('image/')
      && !thread.archived && !special(thread) && request.headers['sec-fetch-dest'] === 'image'
      && !url.searchParams.has('token');
    headers['cache-control'] = cachePreview ? 'private, max-age=300, must-revalidate' : 'no-store';
    headers.vary = 'Cookie, Sec-Fetch-Dest';
    response.writeHead(result.status, headers);
    result.body.on('error', () => response.destroy());
    result.body.pipe(response);
    return;
  }
  if (request.method === 'GET' && ['artifact-html', 'diagram-html'].includes(bits[2]) && bits.length === 3) {
    const html = await threadsModule.archivedHtml(hub, id, url.searchParams.get('file'), url.searchParams.has('dir') ? url.searchParams.get('dir') : undefined);
    const download = url.searchParams.get('download') === '1';
    response.writeHead(200, download ? { ...HTML_HEADERS, 'content-disposition': `attachment; filename="${url.searchParams.get('file')}"` } : HTML_HEADERS);
    response.end(download ? require('./html-download.js').htmlDownload(html) : html);
    return;
  }
  if (request.method === 'GET' && bits[2] === 'helpers' && bits.length === 3) {
    return send(response, 200, require('./agents.js').helpers(await hub.threadSnapshot(id), Date.now(), hub));
  }
  if (request.method === 'GET' && bits[2] === 'chat') {
    const params = url.searchParams;
    const useCompact = params.get('compact') === '1';
    if (params.has('search')) {
      const phrase = params.get('search').trim();
      if (!useCompact || params.getAll('compact').length !== 1 || params.getAll('search').length !== 1 ||
          !phrase || Array.from(phrase).length > 120 ||
          ['older', 'newer', 'item', 'card', 'row', 'notice_page', 'notice_since', 'pending', 'pending_at'].some((key) => params.has(key))) throw appError(400, 'invalid chat search');
      const result = await hub.conditionalChat(id, { compact: { mode: 'search', value: phrase, pending: [], pendingAt: [] } });
      response.setHeader('cache-control', 'no-store');
      return send(response, 200, result.result);
    }
    const encoding = chatEncoding.encoding(request.headers?.['accept-encoding']);
    const ifNoneMatch = request.headers?.['if-none-match'];
    if (useCompact && (params.has('notice_page') || params.has('notice_since'))) {
      const page = params.get('notice_page'), since = params.get('notice_since');
      if ((page === null) === (since === null) || !(page || since) || (page || since).length > 2048
          || ['older', 'newer', 'item', 'card', 'row', 'pending', 'pending_at'].some((mode) => params.has(mode))) {
        throw appError(400, 'invalid notice request');
      }
      const thread = await hub.threadSnapshot(id);
      if (!thread.assistant) throw appError(404, 'assistant notices not found');
      const notices = require('./chat-notices.js');
      const cutoff = thread.imported?.at || null;
      const payload = page !== null ? notices.page(hub.assistantNotices, page, cutoff) : notices.since(hub.assistantNotices, since, cutoff);
      const body = chatEncoding.encode(serializeChatJson(payload), encoding);
      return sendConditionalChat(response, { ...body, status: payload.notice_revision && etagMatches(ifNoneMatch, body.etag) ? 304 : 200 });
    }
    if (typeof hub.conditionalChat === 'function') {
      const compact = useCompact ? require('./compact.js').normalizeQuery(params) : undefined;
      const chatResponse = await hub.conditionalChat(id, { ifNoneMatch, compact, encoding });
      return sendConditionalChat(response, chatResponse);
    }
    const result = await hub.chat(id);
    if (result?.thread) delete result.thread._project_follow_recovery;
    if (result.thread.stub) {
      const parts = threadsModule.stubParts(result.thread);
      result.thread.stub_text = parts.text;
      result.thread.stub_attachments = parts.attachments;
    }
    return send(response, 200, result);
  }
  if (request.method === 'GET' && bits[2] === 'doc-link' && bits.length === 3) {
    const paths = url.searchParams.getAll('path');
    return send(response, 200, await require('./documents.js').resolveLink(hub, id, paths.length === 1 ? paths[0] : null));
  }
  if (request.method === 'GET' && bits[2] === 'docs.zip' && bits.length === 3) {
    const thread = await hub.thread(id), documents = require('./documents.js'), remote = require('./remote-plan.js');
    if (!documents.validSlug(thread.slug)) throw appError(404, 'document not found');
    const isRemote = await remote.isRemote(hub, thread);
    let files;
    if (isRemote) {
      try { files = (await remote.call(hub, thread, 'list', { slug: thread.slug })).files; if (!Array.isArray(files)) throw new Error('invalid list'); }
      catch { throw appError(502, `Couldn't reach ${thread.machine}`); }
      files = documents.FILES.filter((file) => files.includes(file));
    } else files = await documents.list(thread, hub);
    const entries = [];
    for (const file of files) {
      try {
        const content = isRemote ? (await remote.call(hub, thread, 'read', { slug: thread.slug, file })).content : thread.archived ? await hub.archivedDocument(id, file) : await documents.readLive(thread, file);
        if (typeof content !== 'string' && !Buffer.isBuffer(content)) throw new Error('invalid content');
        entries.push({ name: `${thread.slug}/${file}`, data: content });
      } catch { if (isRemote) throw appError(502, `Couldn't reach ${thread.machine}`); }
    }
    if (!entries.length) throw appError(404, 'document not found');
    response.writeHead(200, { 'content-type': 'application/zip', 'content-disposition': `attachment; filename="${thread.slug}-documents.zip"`, 'cache-control': 'no-store' });
    return response.end(require('./zip.js').zip(entries));
  }
  if (request.method === 'GET' && bits[2] === 'doc') {
    const file = url.searchParams.get('file');
    const thread = await hub.thread(id);
    const documents = require('./documents.js');
    const slug = url.searchParams.get('slug');
    let content;
    if (slug && slug !== thread.slug) {
      const round = documents.validSlug(slug) && require('./rounds.js').forSlug(thread, slug);
      if (!round?.ended_at || !documents.FILES.includes(file)) throw appError(404, 'document not found');
      content = await documents.readRound(hub, thread, slug, file);
    } else {
      if (!documents.validSlug(thread.slug) || !documents.FILES.includes(file)) throw appError(404, 'document not found');
      const remote = require('./remote-plan.js');
      content = await remote.isRemote(hub, thread) ? await remote.read(hub, thread, file) : thread.archived ? await hub.archivedDocument(id, file) : await documents.readLive(thread, file);
    }
    if (url.searchParams.get('download') === '1') {
      response.writeHead(200, { 'content-type': 'text/markdown; charset=utf-8', 'x-content-type-options': 'nosniff', 'content-disposition': `attachment; filename="${slug || thread.slug}-${file}"`, 'cache-control': 'no-store' });
      return response.end(content);
    }
    return send(response, 200, { content: content.toString('utf8') });
  }
  if (request.method === 'GET' && ['artifact', 'graph'].includes(bits[2])) {
    return send(response, 200, await require('./threads.js').archivedGraph(hub, id, url.searchParams.get('file'), url.searchParams.has('dir') ? url.searchParams.get('dir') : undefined));
  }
  if (bits.length === 3 && bits[2] === 'resume-native-queue' && request.method === 'POST') {
    const name = await hub.withThread(id, async () => {
      const thread = await hub.thread(id);
      require('./handoff.js').refuseFrozen(hub, thread);
      const lead = require('./lead-recipient.js').currentLiveLead(thread);
      if (!lead?.live || lead.transport !== 'native' || !body.key || body.key !== lead.native_limit?.key
          || thread.archived || thread._archive_input_hold || lead.restart_hold || lead.recovery || lead.switching) {
        throw appError(409, 'This queue hold is no longer available');
      }
      if (!lead.native_limit.authentication && !lead.native_limit.context) delete lead.limited_until;
      delete lead.native_limit;
      await hub.save(thread);
      return lead.name;
    });
    hub.trackDelivery(() => require('./sessions.js').wakeOrdinary(hub, id, name));
    return send(response, 202, { resumed: true });
  }
  if (bits.length === 3 && bits[2] === 'native-review' && ['GET', 'POST'].includes(request.method)) {
    const decide = request.method === 'POST';
    const result = await require('./native-control').review(hub, id, decide ? body || {} : null);
    return send(response, decide ? 202 : 200, result);
  }
  if (request.method === 'POST' && bits[2] === 'stop-turn' && bits.length === 3) {
    const control = require('./native-control');
    const stop = await hub.withThread(id, async () => {
      const thread = await hub.thread(id);
      const stop = control.reserve(hub, thread, body.turn_key);
      await hub.save(thread);
      return stop;
    });
    control.schedule(hub, id, stop.id);
    return send(response, 202, { stopping: true });
  }
  if (request.method === 'POST' && bits[2] === 'messages') {
    if (body.text !== undefined && body.text !== null && typeof body.text !== 'string') {
      throw appError(400, 'message text must be a string');
    }
    const messageText = typeof body.text === 'string' ? body.text : '';
    if (require('../pages/credential-guard.js').containsCredential(messageText)) {
      throw appError(400, 'Remove the credential from your message before sending. Use a private secret request card instead.');
    }
    const headerId = request.headers?.['idempotency-key'];
    if (headerId !== undefined && body.client_id !== undefined && body.client_id !== headerId) {
      throw appError(400, 'conflicting client message IDs');
    }
    const clientId = headerId ?? body.client_id;
    if (clientId !== undefined && (typeof clientId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(clientId))) {
      throw appError(400, 'invalid client message ID');
    }
    const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
    // The thread owns the ledger and this route has a single human sender.
    const key = clientId && hash(['user', clientId]);
    if (body.intent !== undefined && !['ordinary', 'next', 'replace'].includes(body.intent)) throw appError(400, 'invalid message intent');
    if (body.intent === 'replace' && (!key || !body.turn_key)) throw appError(400, 'Stop and send needs a message ID and turn');
    const fingerprint = key && hash([messageText, body.attachment_refs ?? [], body.intent ?? 'ordinary',
      ...(body.intent === 'replace' ? [body.turn_key] : [])]);
    let interrupt = null;
    let wakeLead = null;
    let startLead = false;
    const result = await hub.withThread(id, async () => {
      const thread = await hub.thread(id);
      const previous = key && thread._user_receipts?.[key];
      if (previous) {
        if (previous.fingerprint !== fingerprint) throw appError(409, 'message ID already used for different input');
        return { queued: true, id: previous.id, at: previous.at };
      }
      const remember = item => {
        if (body.intent === 'replace') item.delivery_intent = 'replace';
        else if (body.intent === 'next') item.delivery_intent = 'next';
        else if (key) item.delivery_intent = 'direct';
        if (key) (thread._user_receipts ||= {})[key] = { fingerprint, id: item.id, at: item.at };
      };
      require('./handoff.js').refuseFrozen(hub, thread);
      if (thread.archived) throw appError(409, 'thread is archived');
      if (thread.project_lead) await require('./project-lead.js').guard(hub, thread);
      else if (!thread.assistant) await settings.projectAdmission(hub, thread.machine, thread.project);
      const attachments = thread.project_lead ? await require('./project-lead-attachments.js').resolve(hub, thread, body.attachment_refs) : undefined;
      if (thread.base_problem) return threadsModule.holdForBase(hub, thread, messageText, remember);
      let lead = require('./lead-recipient.js').currentLiveLead(thread);
      const followRecovery = require('./project-follow-recovery.js');
      const recoveryHold = Boolean(thread.project_lead && (followRecovery.hasPendingRecovery(thread) || followRecovery.hasUncertainFollowUpdate(thread)));
      if (body.intent === 'replace') {
        if (recoveryHold || !messageText.trim()) throw appError(409, 'Cannot replace this turn');
        interrupt = require('./native-control').reserve(hub, thread, body.turn_key);
      }
      if ((thread.project_lead || thread.assistant) && require('./live-restart.js').isPending(thread)) {
        if (thread.project_lead) return projectLead.message(hub, thread, messageText, attachments, { remember });
        const target = require('./live-restart.js').heldQueueTarget(thread);
        if (!target) throw appError(409, 'no lead session available to queue message');
        let message;
        await hub.enqueue(thread, target.name, messageText, 'user', false, { deliver: false, onEnqueued: item => { remember(item); message = item; } });
        return { queued: true, id: message.id, at: message.at };
      }
      if (recoveryHold) return projectLead.message(hub, thread, messageText, attachments, { remember });
      if (!lead && !thread.project_lead && await require('./live-restart.js').canAcceptHeldInput(hub, thread)) {
        lead = require('./live-restart.js').heldQueueTarget(thread);
      }
      if (!lead && !thread.project_lead) lead = threadsModule.firstStartQueueTarget(thread);
      if (!lead && !thread.project_lead) throw appError(409, 'no live lead');
      if (!lead) {
        startLead = Boolean(key);
        return projectLead.message(hub, thread, messageText, attachments, { remember, defer: startLead });
      }
      const queue = async () => {
        if (thread.project_lead && lead.silent_wake) {
          delete lead.silent_wake;
          await hub.enqueue(thread, lead.name, `[wc:context restart] Thread state:\n${JSON.stringify({ thread: thread.id, title: thread.title, project_lead: true })}`, 'context', false, { save: false, deliver: false });
        }
        let message;
        // Saved under the lock; the delivery wake runs after it, so the machine call holds no thread lock.
        await hub.enqueue(thread, lead.name, messageText, 'user', false, { deliver: false, onEnqueued: item => { remember(item); if (attachments) item.attachments = attachments; message = item; } });
        if (lead.live) wakeLead = lead.name;
        return { queued: true, id: message.id, at: message.at };
      };
      if (!thread.project_lead) return queue();
      return settings.withProjectDispatch(hub, thread.machine, thread.project, async () => {
        await projectLead.checkCurrent(hub, thread);
        return queue();
      });
    });
    if (interrupt) require('./native-control').schedule(hub, id, interrupt.id);
    if (startLead) hub.trackDelivery(() => hub.withThread(id, async () => projectLead.startQueued(hub, await hub.thread(id))));
    if (wakeLead) {
      const wake = () => require('./sessions.js').wakeOrdinary(hub, id, wakeLead);
      if (key) hub.trackDelivery(wake);
      else await wake().catch(() => {}); // old clients wait for their first pass
    }
    return send(response, 202, result);
  }
  if (request.method === 'POST' && bits[2] === 'retry-delivery' && bits.length === 3) {
    if (typeof body.retry_token !== 'string' || !body.retry_token || body.retry_token.length > 128) {
      throw appError(400, 'a delivery retry token is required');
    }
    const result = await require('./retry-delivery.js').retryDelivery(hub, id, body.retry_token, {
      recoverReady: (...args) => require('./sessions.js').retryRosterReadiness(hub, ...args),
      submitHead: (...args) => require('./sessions.js').retryOrdinaryHead(hub, ...args),
    });
    return send(response, 200, result);
  }
  if (request.method === 'POST' && bits[2] === 'take-back') {
    return send(response, 200, await hub.takeBack(id, body));
  }
  if (request.method === 'POST' && bits[2] === 'send-now') {
    const outcome = await hub.sendNow(id, body.at, { background: body.background === true });
    return send(response, 202, outcome?.queued ? outcome : { sent: outcome });
  }
  if (request.method === 'POST' && bits[2] === 'cards' && bits[3] && bits[4] === 'press') {
    return send(response, 202, await hub.press(id, bits[3], body));
  }
  if (request.method === 'POST' && bits[2] === 'cards' && bits[3] && bits[4] === 'dismiss') {
    return send(response, 200, await hub.dismiss(id, bits[3]));
  }
  if (request.method === 'POST' && bits.length === 3 && bits[2] === 'stub-attachments') {
    if (!Array.isArray(body.paths) || body.paths.some(path => typeof path !== 'string' || !path.trim()) || (Object.hasOwn(body, 'done') && body.done !== true)) throw appError(400, 'invalid stub attachments');
    if (body.paths.some(path => require('../pages/credential-guard.js').containsCredential(path))) {
      throw appError(400, 'Remove the credential from your attachment name before saving. Use a private secret request card instead.');
    }
    let stubSnapshot;
    const result = await hub.withThread(id, async () => {
      const thread = await hub.thread(id);
      await require('./follow-up-children.js').assertPublished(hub, thread);
      require('./handoff.js').refuseFrozen(hub, thread);
      if (!require('./threads.js').isUnopenedStub(hub, thread)) throw appError(409, 'this thread is not an unopened stub');
      if (!Array.isArray(thread.stub_attachments)) thread.stub_attachments = threadsModule.stubParts(thread).attachments;
      const paths = body.paths.map(path => path.trim());
      thread.stub_attachments.push(...paths);
      const lines = paths.map(path => `[attached: ${path}]`).join('\n');
      if (lines) thread.context = [thread.context, lines].filter(Boolean).join('\n\n');
      const shouldAutoGroup = body.done === true && thread.saving_files === true;
      if (body.done === true) delete thread.saving_files;
      await hub.save(thread);
      if (shouldAutoGroup) stubSnapshot = structuredClone(thread);
      return { context: thread.context };
    });
    if (stubSnapshot) require('./project-lead.js').scheduleAutoGroup(hub, stubSnapshot);
    return send(response, 200, result);
  }
  if (request.method === 'PUT' && bits.length === 3 && bits[2] === 'stub') {
    const result = await hub.updateStub(id, body);
    return send(response, result.conflict ? 409 : 200, result);
  }
  const clean = async (thread) => {
    const copy = { ...thread, ...withoutSentRefs(thread), ...(thread.asides ? { asides: thread.asides.map(require('./asides.js').publicAside) } : {}), queues: publicQueues(thread.queues || {}), sessions: thread.sessions.map(publicSession) };
    delete copy._assistant_notices; delete copy._assistant_notice_episodes;
    delete copy._live_restart; delete copy._live_restart_history;
    delete copy._ended_restart_identities;
    delete copy._project_follow_recovery;
    delete copy.local_run_id;
    delete copy.private_secret_admissions;
    delete copy.private_secret_admissions_by_delivery;
    delete copy.private_secret_notice_keys;
    for (const field of privateCompletionFields) delete copy[field];
    for (const field of require('./packages.js').privateFields) delete copy[field];
    for (const field of require('./project-lead-attachments.js').PRIVATE_THREAD_FIELDS) delete copy[field];
    return threadsModule.publishBases(hub, require('./chat-comparisons.js').publicSnapshot(copy));
  };
  if (request.method === 'GET' && bits.length === 2) return require('./linear-board/routes.js').thread(hub, id, clean, response, send);
  if (request.method === 'POST' && bits.length === 3 && bits[2] === 'base') {
    return send(response, 200, await clean(await hub.withThread(id, async () => threadsModule.retryBase(hub, id, body))));
  }
  if (request.method === 'POST' && bits[2] === 'open') {
    return require('./linear-board/routes.js').openThread(hub, id, body, clean, response, send);
  }
  if (request.method === 'POST' && bits.length === 3 && bits[2] === 'undo-handoff') return send(response, 200, await hub.undoHandoff(id));
  if (request.method === 'POST' && bits.length === 3 && bits[2] === 'retry-handoff') return send(response, 200, await hub.runHandoffOperation(id));
  if (request.method === 'POST' && bits.length === 3 && bits[2] === 'cancel-handoff') return send(response, 200, await hub.cancelHandoff(id));
  if (bits[2] === 'project-lead-schedules' && (
    (request.method === 'GET' && bits.length === 3) ||
    (request.method === 'PATCH' && bits.length === 4) ||
    (request.method === 'POST' && bits.length === 5 && bits[4] === 'cancel')
  )) {
    const authorize = async (thread) => {
      if (!thread.project_lead) throw appError(404, 'thread is not a project lead');
      await projectLead.guard(hub, thread);
    };
    const thread = await hub.thread(id);
    await authorize(thread);
    const schedules = require('./project-schedule.js');
    if (request.method === 'GET') return send(response, 200, await schedules.list(hub, id));
    try {
      if (request.method === 'PATCH') {
        if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(k => !['revision', 'instruction', 'days', 'date', 'time'].includes(k))) throw appError(400, 'unknown input field');
        const input = { ...body };
        if (typeof input.instruction === 'string' && input.instruction !== (thread._project_schedules?.[bits[3]]?.instruction)) input.title = (input.instruction.split(/\r?\n/).find(line => line.trim()) || '').slice(0, 80);
        return send(response, 200, await schedules.change(hub, id, bits[3], input, { authorize }));
      }
      if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(k => k !== 'handoffs')) throw appError(400, 'unknown input field');
      return send(response, 200, await schedules.cancel(hub, id, bits[3], { handoffs: body.handoffs, authorize }));
    } catch (error) {
      if (error.status !== 409) throw error;
      return send(response, 409, { error: error.message, ...(error.schedule ? { schedule: error.schedule } : {}), ...(error.handoffs ? { handoffs: error.handoffs } : {}) });
    }
  }
  if (request.method === 'GET' && bits.length === 3 && bits[2] === 'project-lead-follows') {
    const thread = await hub.thread(id);
    if (!thread.project_lead) throw appError(404, 'thread is not a project lead');
    await require('./project-lead.js').guard(hub, thread);
    const projectFollow = hub.followList ? { list: hub.followList } : require('./project-follow.js');
    const listed = await projectFollow.list(hub, thread);
    const projectDelegation = require('./project-delegation.js');
    const rows = (listed?.follows || []).map((row) => {
      const active = projectDelegation.activeDelegation(thread, row.thread_id);
      return {
        id: row.thread_id,
        title: row.title,
        delegation: active ? {
          delegation_id: active.delegation_id,
          status: 'active',
          target_finish: active.target_finish,
          target_finish_label: active.target_finish_label,
          boundary_note: active.boundary_note ?? null,
          activated_at: active.activated_at,
          origin: active.origin,
        } : null,
      };
    });
    return send(response, 200, {
      follows: [...rows.filter((r) => r.delegation), ...rows.filter((r) => !r.delegation)],
    });
  }
  if (request.method === 'POST' && bits.length === 4 && bits[2] === 'project-lead-delegation' && bits[3] === 'stop') {
    const thread = await hub.thread(id);
    const projectDelegation = require('./project-delegation.js');
    if (thread.project_lead) {
      await projectLead.guard(hub, thread);
      const targetId = typeof body?.thread === 'string' ? body.thread.trim() : '';
      if (!targetId) throw appError(400, 'thread is required');
      const existingDelegation = thread._project_delegations?.[targetId] || null;
      const targetSnap = await hub.threadSnapshot(targetId).catch(() => null);
      if (!targetSnap && !existingDelegation) throw appError(404, 'thread not found');
      if (targetSnap && !existingDelegation) {
        const registry = await hub.machines().catch(() => null);
        const destKey = registry ? await projectLead.identity(hub, registry, thread.machine, thread.project) : null;
        const targetKey = registry ? await projectLead.identity(hub, registry, targetSnap.machine, targetSnap.project) : null;
        const sameProject = destKey && targetKey
          ? destKey === targetKey
          : (thread.machine === targetSnap.machine && thread.project === targetSnap.project);
        if (!sameProject) throw appError(403, 'that thread is in another project');
      }
      return send(response, 200, await projectDelegation.stopFromUi(hub, id, targetId));
    }
    if (thread.assistant) throw appError(404, 'thread cannot be delegated');
    const active = await projectDelegation.publicForTarget(hub, id);
    if (active) {
      return send(response, 200, await projectDelegation.stopFromUi(hub, active.project_lead_thread_id, id));
    }
    const threads = await hub.allThreads();
    const registry = await hub.machines().catch(() => null);
    const targetKey = registry ? await projectLead.identity(hub, registry, thread.machine, thread.project) : null;
    for (const candidate of threads) {
      if (!candidate.project_lead || candidate.archived || candidate.handed_off) continue;
      if (targetKey) {
        const plKey = await projectLead.identity(hub, registry, candidate.machine, candidate.project);
        if (plKey !== targetKey) continue;
      } else if (candidate.machine !== thread.machine || candidate.project !== thread.project) {
        continue;
      }
      if (candidate._project_delegations?.[id] || Object.values(candidate._project_schedules || {}).some(s => s.status === 'active' && s.threads?.some(t => t.thread_id === id))) {
        return send(response, 200, await projectDelegation.stopFromUi(hub, candidate.id, id));
      }
    }
    return send(response, 200, { ok: true, already_stopped: true, delegation: null });
  }
  if (request.method === 'POST' && bits.length === 3 && bits[2] === 'project-lead-resume-chat') {
    return send(response, 200, await require('./project-follow-recovery.js').resume(hub, id));
  }
  if (request.method === 'GET' && bits.length === 3 && bits[2] === 'restart') {
    const thread = await hub.threadSnapshot(id);
    await require('./follow-up-children.js').assertPublished(hub, thread);
    response.setHeader('cache-control', 'no-store');
    return send(response, 200, await require('./live-restart.js').publicRestartState(hub, thread));
  }
  if (request.method === 'POST' && bits[2] === 'restart') {
    if (body && (Object.hasOwn(body, 'expected_lead') || Object.hasOwn(body, 'attempt_id'))) {
      return send(response, 200, await hub.liveRestartLead(id, body));
    }
    const opts = body && Object.hasOwn(body, 'quota_pool') ? { quota_pool: body.quota_pool } : undefined;
    return send(response, 201, publicSession(opts ? await hub.restartLead(id, undefined, opts) : await hub.restartLead(id)));
  }
  // The second Archive confirmation tap is the only route carrying this authority.
  if (request.method === 'POST' && bits.length === 3 && bits[2] === 'archive-confirmed') {
    const confirmed = await require('./archive-confirmed.js').confirm(hub, id, body);
    return send(response, confirmed.status, confirmed.body);
  }
  if (request.method === 'POST' && bits[2] === 'archive') {
    return send(response, 200, await hub.archive(id));
  }
  throw appError(404, 'route not found');
}

async function handleSessions(hub, request, response, bits, body) {
  if (bits.length === 1 && request.method === 'GET') {
    const groups = await hub.sessions();
    return sendPoll(request, response, groups.map((group) => ({ ...group, sessions: group.sessions.map(publicSession) })));
  }
  if (!bits[1]) throw appError(404, 'route not found');
  const encoded = encodeURIComponent(bits[1]);
  if (bits[2] === 'brief' && request.method === 'GET') {
    if (!bits[1].startsWith('wc-')) throw appError(404, 'session not found');
    const thread = await hub.threadBySession(bits[1]);
    const target = hub.session(thread, bits[1]);
    let brief = typeof target.brief === 'string' && target.brief ? target.brief : null;
    if (!brief && typeof target.brief_ref === 'string' && target.brief_ref) {
      brief = await hub.state.readSessionBrief(thread.id, target.brief_ref);
    }
    if (!brief) throw appError(404, 'brief not found');
    return send(response, 200, { brief });
  }
  if (bits[2] === 'pane' && request.method === 'GET') {
    const query = new URL(request.url, 'http://localhost').searchParams;
    const history = query.get('history');
    if (history !== null && (!/^\d+$/.test(history) || Number(history) > 2000)) throw appError(400, 'invalid history');
    const machine = await hub.findSessionMachine(bits[1]);
    if (!machine) throw appError(404, 'session not found');
    const forwarded = new URLSearchParams();
    if (history !== null) forwarded.set('history', history);
    for (const field of ['typing_view', 'typing_generation']) {
      const value = query.get(field);
      if (value !== null) {
        if (!/^[A-Za-z0-9_-]{1,64}$/.test(value)) throw appError(400, 'invalid typing identity');
        forwarded.set(field, value);
      }
    }
    return send(response, 200, await hub.call(machine, `/v1/sessions/${encoded}/pane${forwarded.size ? `?${forwarded}` : ''}`, 'GET'));
  }
  if (bits.length === 3 && bits[2] === 'typing' && request.method === 'POST') {
    const result = await require('./typing.js').dispatch(hub, bits[1], body);
    return send(response, result.status, result.body);
  }
  if (bits[2] === 'keys' && request.method === 'POST') {
    if (!bits[1].startsWith('wc-')) throw appError(403, 'session is read-only');
    let thread;
    try {
      thread = await hub.threadBySession(bits[1]);
    } catch (error) {
      if (error.status === 404) throw appError(403, 'session is read-only');
      throw error;
    }
    const outcome = await hub.withThread(thread.id, async () => {
      const current = await hub.thread(thread.id);
      require('./handoff.js').refuseFrozen(hub, current);
      const leadInput = require('./lead-input.js');
      const keys = String(body.keys || '');
      const keyInfo = {
        keys,
        ...(body.permission_prompt && typeof body.permission_prompt === 'object' ? { permission_prompt: body.permission_prompt } : {}),
        ...(body.interrupt && typeof body.interrupt === 'object' ? { interrupt: body.interrupt } : {}),
      };
      const targetSession = (current.sessions || []).find((s) => s.name === bits[1]);
      if (require('./succession.js').gateClosed(targetSession)
          || (targetSession?.restart_hold && require('./succession.js').gatedPending(current))) {
        return { status: 409, body: { error: 'Lead initialization is still gated.' } };
      }
      let pendingLegacyPrompt = false;
      if (targetSession && targetSession.role === 'lead' && targetSession._lead_input_enrollment?.state === 'pending' && leadInput.isEnrollableLead(current, targetSession)) {
        const reserved = targetSession._lead_input_enrollment;
        const reconciled = await leadInput.reconcilePendingEnrollment(hub, current, targetSession);
        const status = reconciled.status;
        // A legacy prompt may have opened after the reservation was saved. Only
        // its untagged keys can clear the hold that prevents enrollment.
        pendingLegacyPrompt = reconciled.mode === 'deferred'
          && status?.protocol === 1 && status.enrolled === false
          && typeof reserved.id === 'string' && Boolean(reserved.id)
          && reserved.session === targetSession.name
          && reserved.session_instance != null && status.session_instance === reserved.session_instance
          && reserved.pane_generation != null && status.pane_generation === reserved.pane_generation
          && (reserved.account == null || status.account === reserved.account)
          && (status.enrollment_id == null || status.enrollment_id === reserved.id)
          && targetSession.permission_open === true && !targetSession._prompt_guard
          && !Object.hasOwn(body, 'permission_prompt') && !Object.hasOwn(body, 'interrupt')
          && !current._archive_input_hold
          && !leadInput.hasUnresolvedSessionReceipt(current, targetSession)
          && !leadInput.hasBufferedDraft(targetSession);
        if (reconciled.mode !== 'enrolled' && !pendingLegacyPrompt) {
          return { status: 409, body: { error: 'Lead input enrollment is still settling; retry once settled.' } };
        }
        if (reconciled.mode === 'enrolled' && targetSession.permission_open && !targetSession._prompt_guard
            && !Object.hasOwn(body, 'permission_prompt')) {
          return { status: 409, body: { error: 'Lead input enrollment is still settling; retry once settled.' } };
        }
      }
      const gate = leadInput.canSendBrowserKey(current, bits[1], keyInfo);
      const hasScopedPermissionPrompt = Boolean(
        keyInfo.permission_prompt
        && typeof keyInfo.permission_prompt.id === 'string' && keyInfo.permission_prompt.id
        && typeof keyInfo.permission_prompt.action === 'string' && keyInfo.permission_prompt.action,
      );
      if (!gate.ok && !(pendingLegacyPrompt && gate.pending_enrollment === true) && !(gate.owned_draft === true && hasScopedPermissionPrompt)) {
        return {
          status: gate.status || 409,
          body: {
            error: gate.error || 'browser key blocked',
            ...(gate.guidance ? { guidance: gate.guidance } : {}),
            ...(gate.owned_draft !== undefined ? { owned_draft: gate.owned_draft } : {}),
          },
        };
      }
      const enrolled = Boolean(gate.enrolled || targetSession?._lead_input_enrollment?.state === 'committed');
      const isSubmitKey = keys === 'Enter' || keys === 'C-m';
      await require('./archive-confirmed.js').refuse(hub, current.id, 'the key press');
      let sent;
      if (typeof hub.client?.passThrough === 'function' && !Object.hasOwn(hub, 'call')) {
        let machineResult;
        try {
          machineResult = await hub.client.passThrough(current.machine, `/v1/sessions/${encoded}/keys`, 'POST', keyInfo);
        } catch (error) {
          if (!enrolled && isSubmitKey) {
            const target = hub.session(current, bits[1]);
            if (target.managed_turn_generation !== undefined) {
              delete target.managed_turn_generation;
              await hub.save(current);
            }
          }
          throw error;
        }
        if (machineResult.status < 200 || machineResult.status >= 300) {
          if (!enrolled && isSubmitKey) {
            const target = hub.session(current, bits[1]);
            if (target.managed_turn_generation !== undefined) {
              delete target.managed_turn_generation;
              await hub.save(current);
            }
          }
          return { status: machineResult.status || 502, body: machineResult.body || { error: 'machine refused request' } };
        }
        sent = machineResult.body;
      } else {
        try {
          sent = await hub.call(current.machine, `/v1/sessions/${encoded}/keys`, 'POST', keyInfo);
        } catch (error) {
          if (!enrolled && isSubmitKey) {
            const target = hub.session(current, bits[1]);
            if (target.managed_turn_generation !== undefined) {
              delete target.managed_turn_generation;
              await hub.save(current);
            }
          }
          throw error;
        }
      }
      if (!enrolled && isSubmitKey && sent?.noop !== true && sent?.no_turn_change !== true) {
        const target = hub.session(current, bits[1]);
        let changed = false;
        if (target.managed_turn_generation !== undefined) {
          delete target.managed_turn_generation;
          changed = true;
        }
        if (!sent?.compacting) {
          target.turn_ended = false;
          target.turn_started_at = new Date().toISOString();
          changed = true;
        }
        if (changed) await hub.save(current);
      }
      return { status: 200, body: sent };
    });
    return send(response, outcome.status, outcome.body);
  }
  throw appError(404, 'route not found');
}

async function invokeSettings(hub, method, relPath, body = {}) {
  let status, result;
  const response = { setHeader() {}, writeHead(code) { status = code; }, end(json) { result = JSON.parse(json); } };
  const url = new URL('http://localhost/wheelchair/api/settings' + relPath);
  await handleSettings(hub, { method }, response, url, ['settings', ...relPath.split('/').filter(Boolean)], body);
  return { status, body: result };
}

module.exports = { errorBody, removeProject, handle, readBody, send, newThread, listThreads, invokeSettings, HTML_HEADERS, UPLOAD_LIMIT };

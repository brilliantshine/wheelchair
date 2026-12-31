'use strict';
const { savedBranch, branchField } = require('./branch-name.js');
const { matches } = require('../../machine/lib/thread-branch.js');

const COMMAND_STARTING_CUTOFF_MS = 11 * 60 * 1000;

// Spec "Branches and checkouts", "Stub threads", and worktree archiving.
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const crypto = require('node:crypto');
const { appError, normalizeProjectPath } = require('./state.js');
const { special } = require('./assistant.js');
const { currentLiveLead } = require('./lead-recipient.js');
const multi = require('./multi-repo.js');
const completion = require('./completion-merges.js');
const status = require('./status.js');
const { truncateTitle } = require('./card.js');
const { publicSession, startSession, newSessionName, deliver, confirmOriginalStopped } = require('./sessions.js');
const { check: readyCheck, checkWithStatus: readyCheckWithStatus, same: sameReady } = require('./ready.js');
const { antigravitySelection } = require('../../connectors');

const SAVED_IDEA = '(saved from the New thread screen)';

const ARCHIVED_DOCUMENTS = new Set(['MAP.md', 'IDEA.md', 'PLAN.md']);

const execFileAsync = promisify(execFile);

function newId() {
  return crypto.randomBytes(6).toString('hex');
}

function defaultProjectTools() { return { boot: null, seq: 0, created_at: null, state: null, card: null, card_names: [] }; }
function antigravityStartConstraints(input) {
  const { PHYSICAL_PROVIDER, PHYSICAL_CLI } = antigravitySelection;
  const { provider, cli, quota_pool } = input;
  if (provider !== PHYSICAL_PROVIDER && cli !== PHYSICAL_CLI && quota_pool === undefined) return {};
  return { ...(provider === undefined ? {} : { provider }), ...(cli === undefined ? {} : { cli }), ...(quota_pool === undefined ? {} : { quota_pool }) };
}

function emptyThread(input) {
  return {
    id: newId(),
    local_run_id: crypto.randomUUID(),
    project: input.project,
    machine: input.machine || 'hub',
    stub: false,
    verification: null,
    context: '',
    depends_on_parent: false,
    waiting_on_parent: false,
    sessions: [],
    cards: [],
    asides: [],
    pinned: {},
    queues: {},
    sent: [],
    archived: false,
    project_tools: defaultProjectTools(),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

// Spec "Hub", Starting a thread: ask the machine itself whether `project` is a git repository
// there. The machine expands `~`; a missing answer is a 502, an older service a 502 too.
async function checkProject(hub, machine, project) {
  await hub.state.machine(machine);
  let result;
  try {
    result = await hub.call(machine, `/v1/projects?check=${encodeURIComponent(project)}`, 'GET');
  } catch (error) {
    if (error.status === 404) throw appError(502, `${machine} needs updating`);
    throw appError(502, `${machine} is not reachable`);
  }
  const checked = result && result.checked;
  if (!checked || typeof checked.ok !== 'boolean') throw appError(502, `${machine} needs updating`);
  return checked;
}

function validateBaseChoice(thread, choice) {
  if (choice == null) return {};
  if (typeof choice !== 'object' || Array.isArray(choice)) throw appError(400, 'invalid base choice');
  if (Object.values(choice).some(branch => typeof branch !== 'string')) throw appError(400, 'invalid base choice');
  return parseBases(thread, Object.entries(choice).map(([alias, branch]) => thread.multi_repo ? `${alias}:${branch}` : alias === 'primary' ? branch : `${alias}:${branch}`));
}

const baseSourceId = thread => thread.package_of || (thread.depends_on_parent ? thread.parent : null);

async function baseSource(hub, thread) {
  const id = baseSourceId(thread);
  if (!id) return null;
  // A parent that no longer exists has no base to build on.
  try { return await hub.thread(id); } catch (error) { if (error.status !== 404) throw error; return null; }
}

// Spec S1's table without a pick for this thread: {alias or 'primary': branch, or null for the repository default}.
function baseDefaults(thread, settings, source) {
  const settingsStore = require('./settings.js');
  if (!baseSourceId(thread)) source = null;
  let bases = {};
  if (source) {
    const rounds = require('./rounds.js');
    bases = rounds.basesOf(source, thread.package_of ? null : rounds.builtOn(source, thread));
  }
  const sourceMembers = !source ? [] : source.multi_repo?.repos || [{ ...source, alias: 'primary', path: source.project }];
  const defaults = {};
  for (const member of thread.multi_repo?.repos || [thread]) {
    const alias = thread.multi_repo ? member.alias : 'primary';
    const repoPath = thread.multi_repo ? member.path : thread.project;
    const matched = sourceMembers.find(repo => normalizeProjectPath(repo.path) === normalizeProjectPath(repoPath));
    const inherited = matched ? bases[matched.alias] : null;
    let base = (thread.imported && member.base_branch) || null;
    if (!base && inherited) {
      // A parent that merely sat on the repository default chose nothing: start as today.
      const isDefault = matched.repository_default ? inherited === matched.repository_default : !matched.base_branch;
      if (!isDefault) base = inherited;
    } else if (!base) base = settingsStore.projectBaseBranchFor(settings, repoPath);
    defaults[alias] = base || null;
  }
  return defaults;
}

// What an unopened saved idea would start from without a pick; undefined once a thread has started.
function baseFallback(thread, settings, source) {
  return thread.stub && !thread.sessions?.length ? baseDefaults(thread, settings, source) : undefined;
}

// A thread as pages see it: an unopened saved idea carries the fallback the resolver would use,
// and none of the base values copied from its parent, which its first start ignores.
function publicBases(copy, settings, source) {
  delete copy._base_held;
  delete copy._base_start;
  const fallback = baseFallback(copy, settings, source);
  if (!fallback) return copy;
  copy.base_fallback = fallback;
  delete copy.default_branch;
  delete copy.base_branch;
  if (copy.multi_repo) copy.multi_repo = { ...copy.multi_repo, repos: copy.multi_repo.repos.map(({ default_branch, base_branch, ...repo }) => repo) };
  return copy;
}

async function publishBases(hub, copy) {
  if (!copy.stub || copy.sessions?.length) return publicBases(copy);
  return publicBases(copy, await require('./settings.js').load(hub), await baseSource(hub, copy));
}

// Spec S5: what a first start that could not get its branch leaves waiting.
async function holdFailedStart(hub, thread, error, held, constraints) {
  if (error.baseProblem) {
    if (held && !(thread._base_held || []).some(item => item.id === held.id)) (thread._base_held ||= []).push(held);
    if (Object.keys(constraints).length) thread._base_start = constraints;
    await hub.save(thread);
  }
  throw error;
}

// Keep the first input even if admission failed before startSession could save a lead.
async function keepFailedFirst(hub, thread, error, entry) {
  let lead = [...thread.sessions].reverse().find(session => session.role === 'lead');
  if (!lead) {
    lead = { name: newSessionName(thread, 'lead'), role: 'lead', live: false, status: 'failed',
      error: error.message, launch_confirmed: false, created_at: new Date().toISOString(), ended_at: new Date().toISOString(), queue: [] };
    thread.sessions.push(lead);
  }
  if (lead.launch_confirmed !== true) lead.launch_confirmed = false;
  if (entry && !(thread._base_held || []).some(item => item.id === entry.id)
      && !(lead.queue || []).some(item => item.id === entry.id)) {
    await hub.enqueue(thread, lead.name, entry.text, entry.source, false, {
      _entry: entry, save: false, deliver: false,
    });
  }
  thread.queues ||= {};
  thread.queues[lead.name] = lead.queue || [];
  await hub.save(thread);
}

// A failed first lead owns input until a replacement can start.
function firstStartQueueTarget(thread) {
  const leads = (thread.sessions || []).filter(session => session.role === 'lead');
  if (!leads.length || leads.some(session => session.launch_confirmed !== false)) return null;
  return [...leads].reverse().find(session => !session.live) || null;
}

// A message written while the start waits for another branch joins the ones already held.
async function holdForBase(hub, thread, text, remember) {
  const held = { id: crypto.randomUUID(), text, source: 'user', at: new Date().toISOString() };
  remember(held);
  (thread._base_held ||= []).push(held);
  thread.user_at = held.at;
  await hub.save(thread);
  return { queued: true, id: held.id, at: held.at };
}

// Each entry leaves the held list in the same save that queues it, so it is delivered once.
async function deliverHeld(hub, thread, lead) {
  while (thread._base_held?.length) {
    const held = thread._base_held.shift();
    if (!thread._base_held.length) delete thread._base_held;
    await hub.enqueue(thread, lead.name, held.text, held.source, false, {
      onEnqueued: message => Object.assign(message, held),
      ...(held.follow ? { followThrough: { first: held.follow.kind === 'first', text: held.follow.text } } : {}),
    });
  }
}

// `POST /threads/:id/base`: save the new pick and run the failed start again.
async function retryBase(hub, id, input) {
  const thread = await hub.thread(id);
  require('./handoff.js').refuseFrozen(hub, thread);
  if (thread.archived) throw appError(409, 'this thread is archived');
  if (!thread.base_problem) throw appError(409, 'this thread has no failed start to retry');
  if (!input || !Object.hasOwn(input, 'base_choice')) throw appError(400, 'base_choice is required');
  await assertPackageMemberStartAllowed(hub, thread);
  const picked = validateBaseChoice(thread, input.base_choice);
  const choice = input.base_choice === null ? {} : { ...thread.base_choice, ...picked };
  if (Object.keys(choice).length) thread.base_choice = choice;
  else delete thread.base_choice;
  const problem = thread.base_problem;
  delete thread.base_problem;
  await hub.save(thread);
  let lead;
  try {
    await resolveThreadBases(hub, thread);
    lead = await startSession(hub, thread, { role: 'lead', cli: thread.cli, ...thread._base_start, brief: '', tier: 'top' });
  } catch (error) {
    // Any other failure must leave the thread retryable.
    if (!thread.base_problem) { thread.base_problem = problem; await hub.save(thread); }
    throw error;
  }
  delete thread._base_start;
  await deliverHeld(hub, thread, lead);
  await hub.save(thread);
  return thread;
}

// Spec S1's table. The one place a thread's base is chosen; runs before its first start.
async function resolveThreadBases(hub, thread) {
  if (thread.assistant || thread.project_lead) return;
  const settings = await require('./settings.js').load(hub);
  const choice = validateBaseChoice(thread, thread.base_choice);
  const defaults = baseDefaults(thread, settings, await baseSource(hub, thread));
  const members = thread.multi_repo?.repos || [thread];
  for (const member of members) {
    const alias = thread.multi_repo ? member.alias : 'primary';
    const base = choice[alias] || defaults[alias];
    delete member.default_branch;
    delete member.base_branch;
    delete member.repository_default;
    if (base) { member.base_branch = base; member.default_branch = base; }
  }
  if (thread.multi_repo) {
    const primary = members.find(repo => repo.alias === thread.multi_repo.primary) || members[0];
    if (primary.default_branch) thread.default_branch = primary.default_branch;
    else delete thread.default_branch;
  }
  await hub.save(thread);
}

function saveBaseChoice(thread, input) {
  const choice = validateBaseChoice(thread, input);
  if (Object.keys(choice).length) thread.base_choice = choice;
  else delete thread.base_choice;
}
async function createThread(hub, input) {
  if (!input || typeof input.project !== 'string' || !input.project) {
    throw appError(400, 'project is required');
  }
  const { containsCredential } = require('../pages/credential-guard.js');
  for (const key of ['message', 'title', '_assistant_title', 'context']) {
    const val = input[key];
    if (val !== undefined && val !== null) {
      if (typeof val !== 'string') throw appError(400, `${key} must be a string`);
      if (containsCredential(val)) {
        throw appError(400, 'Remove the credential from your message before sending. Use a private secret request card instead.');
      }
    }
  }
  if (input.verification != null && input.verification !== '' && !require('./settings.js').VERIFICATION_LEVELS.includes(input.verification)) throw appError(400, 'invalid verification level');
  const isStub = input.stub === true;
  const files = input.files === undefined ? 0 : input.files;
  const message = typeof input.message === 'string' ? input.message.trim() : '';
  if (isStub && (!Number.isInteger(files) || files < 0)) throw appError(400, 'invalid files');
  if (isStub && !message && files < 1) throw appError(400, 'a stub needs a message');
  const machine = input.machine || 'hub';
  let snapshot, project = input.project;
  if (multi.isMultiRepoKey(project)) {
    const group = await require('./settings.js').getMultiRepoProject(hub, multi.multiRepoId(project));
    if (!group) throw appError(404, 'project not found');
    if (!await require('./peers.js').sameMachine(hub, await hub.machines(), machine, group.machine)) throw appError(400, 'project belongs to another machine');
    const checked = await hub.call(machine, '/v1/projects/validate-multi', 'POST', { repos: group.repos }, 15000);
    snapshot = { id: group.id, name: group.name, primary: group.primary, repos: checked.repos.map(r => ({ alias: r.alias, path: r.path, default_branch: null, worktree: null, origin_slug: r.origin_slug || null })) };
  } else {
    const checked = await checkProject(hub, machine, project);
    if (!checked.ok) throw appError(400, `${checked.path || project} ${checked.reason || 'is not usable'} on ${machine}`);
    project = normalizeProjectPath(checked.path);
  }
  const boards = require('./boards.js');
  const explicitGroup = input.group !== undefined && input.group !== 'auto';
  let resolvedGroup = null;
  if (explicitGroup && input.group !== null && input.group !== '' && input.group !== 'none') {
    resolvedGroup = boards.resolveGroup(await boards.getBoard(hub, { machine, project }), input.group);
    if (!resolvedGroup) throw appError(404, 'group not found');
  }
  const thread = emptyThread({ ...input, project });
  if (snapshot) thread.multi_repo = snapshot;
  saveBaseChoice(thread, input.base_choice);
  thread.verification = input.verification || null;
  // `title` names a thread whose first message comes later (the New thread screen sends it
  // after uploading attachments, which need the thread's id first).
  if (isStub) Object.assign(thread, { stub: true, stub_attachments: [], context: message, parent: null, depends_on_parent: false, commits: [], ...(files >= 1 ? { saving_files: true } : {}) });
  const named = isStub ? (input.title || message) : input._assistant_title !== undefined ? input._assistant_title : typeof input.message === 'string' ? input.message : input.title;
  if (typeof named === 'string') {
    const title = truncateTitle(named.split(/\r?\n/, 1)[0], 60);
    if (title) thread.title = title;
  }
  await require('./settings.js').withProject(hub, thread.machine, thread.project, async () => {
    await require('./settings.js').withProjectDispatch(hub, thread.machine, thread.project, async () => {
      await require('./settings.js').projectAdmission(hub, thread.machine, thread.project);
      if (!thread.assistant && !thread.project_lead) {
        thread.sourceGeneration = (await require('./project-lead.js').currentGeneration(hub, thread)).generation;
        thread.created_at = new Date().toISOString();
      }
      await hub.save(thread);
    });
    if (explicitGroup) await boards.setThreadBoard(hub, thread, { lane: input._initial_lane || (isStub ? 'backlog' : 'active'), group: resolvedGroup?.id || null, group_explicit: true });
    else if (input._initial_lane) await boards.setThreadLane(hub, thread, input._initial_lane);
    await hub.state.addProject(thread.project);
  });
  if (input._linear_context) await hub.linearBoard.start(thread, input._linear_context, explicitGroup ? resolvedGroup?.id || null : undefined);
  if (isStub) {
    if (!explicitGroup && !input._skip_auto_group && files < 1) require('./project-lead.js').scheduleAutoGroup(hub, thread);
    return thread;
  }
  const first = input.message ? { id: crypto.randomUUID(), text: input.message, source: 'user', at: new Date().toISOString() } : null;
  await hub.withThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    const constraints = antigravityStartConstraints(input);
    try {
      await resolveThreadBases(hub, current);
      await startSession(hub, current, {
        role: 'lead', cli: current.cli, ...constraints, brief: '', tier: 'top',
        ...(first ? { _first_message: first } : {}),
      }).catch(error => holdFailedStart(hub, current, error, first, constraints));
    } catch (error) {
      if (!error.baseProblem) await keepFailedFirst(hub, current, error, first);
      if (input._throw_start_error) { error.savedThread = thread.id; throw error; }
    }
  });
  Object.assign(thread, await hub.thread(thread.id));
  return thread;
}

// Spec S1: production session names carry their thread id (`wc-<12 hex>-...`), so the lookup
// reads only that thread. Names that do not (test fixtures) fall back to one full scan.
const SESSION_THREAD_ID = /^wc-([0-9a-f]{12})-/;
async function threadBySession(hub, name) {
  const id = typeof name === 'string' ? SESSION_THREAD_ID.exec(name)?.[1] : null;
  if (!id) {
    for (const thread of await hub.allThreads()) {
      if (thread.sessions.some((session) => session.name === name)) return structuredClone(thread);
    }
    throw appError(404, 'calling session is unknown');
  }
  let snapshot;
  try { snapshot = await hub.threadSnapshot(id); }
  catch (error) { if (error?.status === 404) throw appError(404, 'calling session is unknown'); throw error; }
  if (!(snapshot?.sessions || []).some((session) => session.name === name)) throw appError(404, 'calling session is unknown');
  return structuredClone(snapshot);
}

async function createStub(hub, parent, card, reservation = null) {
  const boards = require('./boards.js');
  let resolvedGroup = null;
  if (!reservation && card.group !== undefined) {
    resolvedGroup = boards.resolveGroup(await boards.getBoard(hub, { machine: parent.machine, project: parent.project }), card.group);
    if (!resolvedGroup) throw appError(422, 'no such group');
  }
  const child = {
    ...emptyThread({ project: parent.project, machine: parent.machine }),
    ...(reservation ? { id: reservation.child_id, _proposal: { parent: parent.id, proposal: reservation.proposal } } : {}),
    stub: true,
    stub_attachments: [],
    title: card.title,
    context: card.summary,
    parent: parent.id,
    // A follow-up from an earlier round's card or saved list waits on that round.
    parent_round: card.parent_round ?? require('./rounds.js').number(parent),
    parent_title: parent.title || parent.id,
    depends_on_parent: card.depends_on_parent,
    commits: card.commits || [],
    ...(card.package_of ? { package_of: card.package_of, package_item: card.package_item } : {}),
  };
  if (multi.isMultiRepoThread(parent)) {
    const group = !card.depends_on_parent && !(card.commits || []).length && await require('./settings.js').getMultiRepoProject(hub, parent.multi_repo.id);
    child.multi_repo = structuredClone(group ? { id: group.id, name: group.name, primary: group.primary, repos: group.repos.map(r => ({ alias: r.alias, path: r.path, default_branch: null, worktree: null, origin_slug: r.origin_slug || null })) } : parent.multi_repo);
    for (const repo of child.multi_repo.repos) repo.worktree = null;
    for (const commit of child.commits) { const parsed = multi.parseQualifiedCommit(commit); if (!parsed || !child.multi_repo.repos.some(r => r.alias === parsed.repo)) throw appError(422, 'invalid multi-repo commit'); }
  }
  await require('./settings.js').withProject(hub, child.machine, child.project, async () => {
    await require('./settings.js').projectAdmission(hub, child.machine, child.project);
    card.thread_id = child.id;
    await hub.withThread(child.id, async () => {
      if (reservation) {
        let existing;
        try { existing = await hub.thread(child.id); } catch (error) { if (error.status !== 404) throw error; }
        if (existing) {
          if (!require('./follow-up-children.js').witness(existing, parent.id, reservation.proposal)) throw appError(409, 'reserved child identity belongs to another thread');
          return;
        }
      }
      await require('./settings.js').withProjectDispatch(hub, child.machine, child.project, async () => {
        await require('./settings.js').projectAdmission(hub, child.machine, child.project);
        child.sourceGeneration = (await require('./project-lead.js').currentGeneration(hub, child)).generation;
        child.created_at = new Date().toISOString();
        await hub.save(child);
      });
    });
    if (reservation) return;
    if (resolvedGroup) await boards.setThreadBoard(hub, child, { lane: 'up_next', group: resolvedGroup.id, group_explicit: false, ifAuto: true });
    else await boards.setThreadLane(hub, child, 'up_next');
  });
  return child;
}

function isUnopenedStub(hub, thread) {
  return thread.stub === true && !thread.sessions.length && !thread.archived && !require('./handoff.js').frozen(hub, thread);
}

function isUnlinkedPackageStub(thread, threadsById) {
  if (!thread?.package_of || !thread.stub || (Array.isArray(thread.sessions) && thread.sessions.length)) return false;
  const packages = require('./packages.js');
  const coordinator = threadsById instanceof Map ? threadsById.get(thread.package_of) : threadsById?.[thread.package_of];
  if (!packages.ownedHere(coordinator) || !coordinator.package) return false;
  return !(coordinator.package.items || []).some(i => i.thread === thread.id && (!thread.package_item || i.id === thread.package_item));
}

async function assertPackageMemberStartAllowed(hub, thread) {
  if (!thread.package_of) return;
  const packages = require('./packages.js');
  const coordinator = hub.threadSnapshot
    ? await hub.threadSnapshot(thread.package_of).catch(() => null)
    : await hub.thread(thread.package_of).catch(() => null);
  if (!packages.ownedHere(coordinator)) return;
  if (coordinator.archived) throw appError(409, 'this package is archived');
  if (coordinator.package?.stopped_at) throw appError(422, 'this package was stopped');
  const linked = (coordinator.package?.items || []).some(i => i.thread === thread.id && (!thread.package_item || i.id === thread.package_item));
  if (!linked) throw appError(403, 'that thread is not a member of this package');
}

function stubParts(thread) {
  const lines = (thread.context || '').replace(/\r\n/g, '\n').split('\n');
  const explicit = Array.isArray(thread.stub_attachments);
  const attachments = explicit ? thread.stub_attachments.slice() : [];
  const remove = (index) => {
    lines.splice(index, 1);
    let start = index;
    while (start > 0 && !lines[start - 1].trim()) start--;
    let end = index;
    while (end < lines.length && !lines[end].trim()) end++;
    if (end - start > 1) lines.splice(start, end - start, '');
  };
  if (explicit) {
    for (const path of attachments) {
      const index = lines.lastIndexOf(`[attached: ${path}]`);
      if (index !== -1) remove(index);
    }
  } else {
    const indexes = [];
    for (let i = 0; i < lines.length; i++) {
      const match = /^\[attached:\s+(.+)\]$/.exec(lines[i]);
      if (match) { attachments.push(match[1].trim()); indexes.push(i); }
    }
    for (const index of indexes.reverse()) remove(index);
  }
  return { text: lines.join('\n').trim(), attachments };
}

function joinStubContext(text, attachments) {
  const cleanText = String(text || '').trim();
  const lines = (attachments || []).map((p) => `[attached: ${p}]`).join('\n');
  if (!lines) return cleanText;
  if (!cleanText) return lines;
  const paragraphs = cleanText.split(/\n\n+/);
  const idx = paragraphs.findIndex((p) => p.trim().startsWith('Added from "') || p.trim().startsWith('Also came up in "'));
  return idx < 0 ? [cleanText, lines].join('\n\n') : [...paragraphs.slice(0, idx), lines, ...paragraphs.slice(idx)].join('\n\n');
}

async function updateStub(hub, id, input) {
  if (!input || typeof input !== 'object' || typeof input.title !== 'string' || typeof input.context !== 'string') throw appError(400, 'title and context must be strings');
  const { containsCredential } = require('../pages/credential-guard.js');
  if (containsCredential(input.title) || containsCredential(input.context)) {
    throw appError(400, 'Remove the credential from your saved idea before saving. Use a private secret request card instead.');
  }
  if ((input.expected_title !== undefined && typeof input.expected_title !== 'string') || (input.expected_text !== undefined && typeof input.expected_text !== 'string')) throw appError(400, 'invalid expected stub state');
  const thread = await hub.thread(id);
  await require('./follow-up-children.js').assertPublished(hub, thread);
  require('./handoff.js').refuseFrozen(hub, thread);
  if (thread.package_of) throw appError(409, 'package parts are managed by the coordinator');
  if (!isUnopenedStub(hub, thread)) throw appError(409, 'this thread is not an unopened stub');
  const latest = stubParts(thread);
  if ((input.expected_title !== undefined && (thread.title || '') !== input.expected_title) || (input.expected_text !== undefined && latest.text !== input.expected_text)) {
    return { error: 'this stub changed while you were editing it', detail: 'this stub changed while you were editing it', conflict: true, title: thread.title || '', context: thread.context || '', stub_text: latest.text, stub_attachments: latest.attachments, updated_at: thread.updated_at };
  }
  const existingTitle = typeof thread.title === 'string' ? thread.title : '';
  let nextTitle;
  if (input.title === existingTitle) {
    if (!existingTitle.trim()) throw appError(400, 'title is required');
    nextTitle = existingTitle;
  } else {
    nextTitle = input.title.replace(/\s+/g, ' ').trim();
    if (!nextTitle) throw appError(400, 'title is required');
    if (nextTitle.length > 80) throw appError(400, 'title must be 80 characters or fewer');
  }
  const attachments = latest.attachments;
  const incomingText = input.context.trim();
  if (!incomingText && !attachments.length && !thread.saving_files) throw appError(400, 'a stub needs a message');
  if (Object.hasOwn(input, 'base_choice')) saveBaseChoice(thread, input.base_choice);
  thread.title = nextTitle;
  thread.context = joinStubContext(incomingText, attachments);
  thread.stub_attachments = attachments;
  thread.updated_at = new Date().toISOString();
  await hub.save(thread);
  return { title: thread.title, context: thread.context, stub_text: incomingText, stub_attachments: attachments, updated_at: thread.updated_at };
}

function stubCommits(thread) {
  if (!thread.commits?.length) return '';
  if (!multi.isMultiRepoThread(thread)) return `\ncommits to cherry-pick: ${thread.commits.join(', ')}`;
  const groups = new Map();
  for (const value of thread.commits) { const commit = multi.parseQualifiedCommit(value); if (!groups.has(commit.repo)) groups.set(commit.repo, []); groups.get(commit.repo).push(commit.commit); }
  return '\ncommits to cherry-pick:\n' + [...groups].map(([alias, commits]) => `${alias}:\n${commits.map(sha => `wc.js git cherry-pick --repo ${alias} ${sha}`).join('\n')}`).join('\n');
}
async function openStub(hub, id, input = {}) {
  const thread = await hub.thread(id);
  await require('./follow-up-children.js').assertPublished(hub, thread);
  require('./handoff.js').refuseFrozen(hub, thread);
  if (thread.archived) throw appError(409, 'this thread is archived');
  if (!thread.stub || thread.sessions.length) return thread;
  await assertPackageMemberStartAllowed(hub, thread);
  if (thread.depends_on_parent && !thread.ready && !input.start_now) {
    thread.waiting_on_parent = true;
    await hub.save(thread);
    return { waiting: true, thread };
  }
  await require('./boards.js').setThreadLane(hub, thread, input._lane || 'active');
  await hub.linearBoard.open(thread, input._linear_context);
  delete thread.saving_files;
  await resolveThreadBases(hub, thread);
  const commits = stubCommits(thread);
  const context = `[wc:context stub] ${thread.parent ? '' : SAVED_IDEA + '\n'}${thread.context}${commits}`;
  const constraints = antigravityStartConstraints(input);
  const first = { id: crypto.randomUUID(), text: context, source: 'context', at: new Date().toISOString() };
  require('./follow-through.js').prepare(first, { kind: 'first', text: thread.context });
  try {
    await startSession(hub, thread, {
      role: 'lead', cli: thread.cli, ...constraints, brief: '', tier: 'top', _first_message: first,
    }).catch(error => holdFailedStart(hub, thread, error, first, constraints));
  } catch (error) {
    if (!error.baseProblem) await keepFailedFirst(hub, thread, error, first);
    if (error.baseProblem || input._throw_start_error) throw error;
  }
  return thread;
}

function isFirstImport(thread) {
  return Boolean(
    thread.imported
    && !thread.sessions.some((session) => session.role === 'lead' && Object.hasOwn(session, 'first_message') && Date.parse(session.created_at) > Date.parse(thread.imported.at))
  );
}

const UNCERTAIN_FIRST = 'Information only, not a request or permission: the app cannot tell whether the lead before you received or acted on this first message. Handle queued messages first. Look read-only at your checkout, the cards and any pull request. If that does not settle the next step, ask with a question card whether to continue, unless the cards or later messages already answer that. Never repeat anything that may already have been done.';

// The effective base as agents are told it: one branch, or one per repository.
function baseBranchField(thread) {
  const bases = require('./rounds.js').basesOf(thread);
  const value = thread.multi_repo ? bases : bases.primary;
  return value && Object.keys(value).length ? { base_branch: value } : {};
}

function restartContextState(thread, by, queued = []) {
  const rounds = require('./rounds.js');
  const currentCards = rounds.currentCards(thread);
  const tracked = special(thread) ? {} : require('./follow-through-consent.js').restartState(thread);
  // A tracked first message is the authority on a saved idea: only without one is its summary a request.
  const first = special(thread) ? null : require('./follow-through.js').firstState(thread, queued);
  const summary = first?.state === 'uncertain' ? { uncertain_first_message: { note: UNCERTAIN_FIRST, request: first.request } }
    : first ? { stub_history: thread.context, ...(first.state === 'unsent' ? { first_message_unsent: true } : {}) }
      : (thread.stub && !thread.parent) ? { stub_summary: `${SAVED_IDEA}\n${thread.context}` } : { stub_summary: thread.context };
  const hidePrivateCode = card => {
    if (card.kind !== 'private_secret' || !Object.hasOwn(card.data || {}, 'code')) return card;
    const { code, ...data } = card.data;
    return { ...card, data };
  };
  const state = special(thread) ? {
    thread: thread.id,
    title: thread.project_lead ? thread.title : 'Personal assistant',
    ...(thread.project_lead ? { project_lead: true } : { assistant: true }),
  } : {
    slug: thread.slug,
    ...baseBranchField(thread),
    ...require('./base-switch.js').contextField(thread),
    ...require('./archive-confirmed.js').copiesContext(thread),
    ...(thread.round ? { round: thread.round, earlier_rounds: rounds.earlier(thread).map(({n,title,slug,prs}) => ({n,title,slug,prs})) } : {}),
    cards: currentCards.filter((card) => !card.replaced).map(hidePrivateCode),
    pinned: Object.fromEntries(Object.entries(thread.pinned || {}).filter(([, card]) => card && (!thread.round || currentCards.some(c => c.id === card.id))).map(([kind, card]) => [kind, hidePrivateCode(card)])),
    gallery: { current: thread.gallery?.current || null, versions: (thread.gallery?.versions || []).map(({id,label,members}) => ({id,label,members})),
      replies: (thread.gallery?.replies || []).map(({id,version_id,caption,reply_to}) => ({id,version_id,caption,reply_to})),
      agreements: Object.values(thread.gallery?.agreements || {}).map(({question_id,group_id,version_id,decision}) => ({question_id,group_id,version_id,decision})),
      open_approvals: currentCards.filter(card => card.kind === 'question' && card.mockups && !card.answered && !card.retracted_at && !card.replaced).map(card => ({question_id: card.id, group_id: card.mockups.group_id, version_id: card.mockups.version_id, members: card.mockups.members.map(m => m.id)})) },
    accepted_publications: Object.keys(thread.gallery?.publications || {}),
    unpublished_mockup_results: currentCards.filter(card => card.kind === 'result' && card.task === 'mockups' && card.outcome === 'done' && Array.isArray(card.manifest) && !thread.gallery?.publications?.[card.id] && thread.sessions.some(s => s.name === card.session && s.role === 'designer')).map(({id,session,manifest}) => ({id,session,manifest})),
    build_result_cards: currentCards.filter((card) => {
      const author = thread.sessions.find((session) => session.name === card.session);
      const starter = thread.sessions.find((session) => session.name === author?.started_by);
      return card.kind === 'result' && card.task === 'build' && card.outcome === 'done' && (card.commit || card.commits)
        && author?.role === 'sub-lead' && author.purpose !== 'planning' && starter?.role === 'lead';
    }).map((card) => ({ id: card.id, ...(card.commit ? { commit: card.commit } : {}), ...(card.commits ? { commits: card.commits } : {}) })),
    card_kinds: Object.fromEntries(currentCards.map((card) => [card.id, card.kind])),
    ...(thread.context ? summary : {}),
    // Metadata only: a draft is read after inherited messages, never from this context.
    ...(require('./planning.js').assignments(thread).length ? { planning_assignments: require('./planning.js').assignments(thread) } : {}),
    ...(tracked.follow_through ? { follow_through: tracked.follow_through } : {}),
    recent_messages: (thread.sent || [])
      .filter((message) => message.source === 'user' || message.source === 'card')
      .slice(-20)
      .map((message) => require('./follow-through-publication.js').publicEntries([message], thread)[0]).filter(Boolean),
  };
  const helperRecovery = require('./helper-recovery.js').restartSummary(thread);
  if (helperRecovery.length) state.helper_recovery = helperRecovery;
  if (by === 'assistant') state.by = 'assistant';
  const unacknowledged = queued.filter((message) => message.submit_id).map((message) => ({ id: message.id, at: message.at, text: message.text }));
  if (!special(thread) && unacknowledged.length) {
    state.may_have_reached_outgoing_lead = true;
    state.unacknowledged_messages = unacknowledged;
  }
  const peerMessages = (thread.peer_log || []).filter(item => ['sent', 'received'].includes(item.direction) && (!thread.imported || Date.parse(item.at) > Date.parse(thread.imported.at))).slice(-20);
  if (!special(thread) && peerMessages.length) state.cross_thread_messages = peerMessages;
  if (rounds.imported(thread)) state.import = { stage: thread.imported.stage, exported_at: thread.imported.exported_at, pr_url: thread.imported.pr_url, history: (thread.imported.history || []).slice(-50) };
  if (thread.lead_succession?.length) state.children = require('./succession.js').childrenContext(thread);
  return state;
}

function buildRestartContext(thread, by, queued = []) {
  const state = restartContextState(thread, by, queued);
  const firstImport = isFirstImport(thread);
  const packageContext = firstImport && thread.package_of && thread.package_of_info ? `\nPart of package ${thread.package_of_info.title}; your part: ${thread.package_of_info.item_title} — ${thread.package_of_info.scope}` : '';
  return `[wc:context ${firstImport ? 'import' : 'restart'}] Thread state:\n${JSON.stringify(state)}${packageContext}`;
}

function queueTimestamp(entry) {
  const parsed = Date.parse(entry?.at);
  return Number.isFinite(parsed) ? parsed : 0;
}

function mergeQueuesByHead(queues) {
  const active = queues.map((queue) => (Array.isArray(queue) ? queue : [])).filter((queue) => queue.length > 0);
  const cursors = new Array(active.length).fill(0);
  const merged = [];
  while (true) {
    let bestQueue = -1;
    let bestTime = Infinity;
    for (let i = 0; i < active.length; i++) {
      const idx = cursors[i];
      if (idx >= active[i].length) continue;
      const time = queueTimestamp(active[i][idx]);
      if (bestQueue === -1 || time < bestTime) {
        bestQueue = i;
        bestTime = time;
      }
    }
    if (bestQueue === -1) break;
    merged.push(active[bestQueue][cursors[bestQueue]++]);
  }
  return merged;
}

function filterLeadQueueItems(thread, raw, { followUpdateRecovery = false } = {}) {
  // An old lead's continuation is not carried over: the guarded path decides again for the new one.
  const followThrough = require('./follow-through.js');
  const excludedSources = ['context', 'initialize', followThrough.SOURCE, 'native_refusal', 'native_empty_turn'];
  if (followUpdateRecovery) excludedSources.push('follow_update');
  const kept = (Array.isArray(raw) ? raw : []).filter((message) => followThrough.unsentFirst(thread, message)
    || (!require('./helper-recovery.js').privateEntry(message) && !require('./planning.js').unsentNotice(message) && message.restart_context !== true && !excludedSources.includes(message.source)
      && (!special(thread) || message.auto_group !== true)));
  for (const message of kept) if (followThrough.unsentFirst(thread, message)) message.follow.carried = true;
  return special(thread) ? kept.map((entry) => attachCardDecisionProvenance(thread, entry)) : kept;
}

function attachCardDecisionProvenance(thread, entry) {
  if (!entry || entry.source !== 'card' || typeof entry.text !== 'string') return entry;
  const match = /^\[card ([^\]]+)\]\s*(.*)$/s.exec(entry.text);
  if (!match) return entry;
  const card = (thread.cards || []).find((c) => c.id === match[1]);
  if (!card || !['question', 'needs'].includes(card.kind)) return entry;
  const { FOLLOW_MARKER, splitFollowTrailer, followHash } = require('../../connectors/hub-common');
  const pub = require('./follow-through-publication.js');
  const question = card.question || card.body || card.text || card.title || '';
  const choices = Array.isArray(card.options)
    ? card.options.map((o) => (typeof o === 'string' ? o : o.label || o.id || String(o)))
    : Array.isArray(card.actions)
      ? card.actions.map((a) => (typeof a === 'string' ? a : a.label || a.action || String(a)))
      : undefined;
  const provenance = {
    card_id: card.id,
    kind: card.kind,
    ...(question ? { question } : {}),
    ...(card.title && card.title !== question ? { title: card.title } : {}),
    ...(choices?.length ? { choices } : {}),
    action: card.answered_action || (card.dismissed ? 'dismissed' : null),
    answer: card.answered_value ?? (card.dismissed ? 'dismissed' : match[2] || null),
  };
  const { trailer } = splitFollowTrailer(entry.text);
  if (trailer) {
    if (trailer.includes('decision:')) return entry;
    const prevShow = thread.follow_publication?.[followHash(trailer)] || 'chat';
    const nextText = pub.recordTrailer(thread, `${entry.text}\ndecision: ${JSON.stringify(provenance)}`, prevShow);
    return { ...entry, text: nextText };
  }
  const safeRef = `card-${String(card.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const nextText = pub.appendTrailer(thread, entry.text, {
    show: 'chat',
    ref: safeRef,
    body: `decision: ${JSON.stringify(provenance)}`,
  });
  return nextText !== entry.text && nextText.includes(FOLLOW_MARKER) ? { ...entry, text: nextText } : entry;
}

function endedLeadQueueItems(thread, session, { followUpdateRecovery = false } = {}) {
  const raw = (session.queue?.length ? session.queue : thread.queues?.[session.name]) || [];
  const unresolvedFiltered = (thread.lead_succession?.length || followUpdateRecovery)
    ? raw.filter((entry) => !require('./lead-input.js').shouldPreserveOnEndedLead(entry, session))
    : raw;
  const filtered = filterLeadQueueItems(thread, unresolvedFiltered, { followUpdateRecovery });
  return followUpdateRecovery ? filtered.map((entry) => attachCardDecisionProvenance(thread, entry)) : filtered;
}

function clearMigratedLeadQueue(thread, session, { preserveUntracked = false, followUpdateRecovery = false } = {}) {
  const raw = (session.queue?.length ? session.queue : thread.queues?.[session.name]) || [];
  const { shouldPreserveOnEndedLead } = require('./lead-input.js');
  session.queue = raw.filter((entry) => (preserveUntracked || followUpdateRecovery || thread.lead_succession?.length || entry._lead_input)
    && shouldPreserveOnEndedLead(entry, session));
  if (session.queue.length) thread.queues[session.name] = session.queue;
  else delete thread.queues[session.name];
}

function recordRestartLead(thread, lead) {
  if (thread._succession && thread._succession.candidate === thread.active_lead) delete thread._succession.recovery_required;
  thread.active_lead = lead.name;
}

function migrateEndedLeadQueues(hub, thread, targetLead, by = null, { contextEntry: includeContext = true, followUpdateRecovery = false } = {}) {
  const { hasInheritedPermissionHold, shouldPreserveOnEndedLead } = require('./lead-input.js');
  const endedLeads = thread.sessions.filter((session) => session.role === 'lead'
    && !session.live && session.name !== targetLead.name && !hasInheritedPermissionHold(thread, session));
  const endedLeadNames = new Set(endedLeads.map((session) => session.name));
  const endedQueues = endedLeads.map((session) => endedLeadQueueItems(thread, session, { followUpdateRecovery })
    .filter((entry) => !(followUpdateRecovery ? shouldPreserveOnEndedLead(entry, session) : (entry._lead_input && shouldPreserveOnEndedLead(entry, session)))));
  // Unfinished requests move to the replacement with their budgets, behind what the user queued.
  require('./follow-through.js').transfer(thread, targetLead.name);
  thread.queues ||= {};
  for (const session of endedLeads) {
    clearMigratedLeadQueue(thread, session, { followUpdateRecovery });
  }
  for (const card of thread.cards) {
    if (
      card.kind === 'needs'
      && ['Sessions ended', "The lead's turn failed"].includes(card.title)
      && !card.answered
      && (!card.session || endedLeadNames.has(card.session))
    ) {
      card.answered = true;
    }
  }
  targetLead.queue ||= [];
  const followThrough = require('./follow-through.js');
  const existingWithoutContext = targetLead.queue
    .filter((entry) => followThrough.unsentFirst(thread, entry)
      || (entry.restart_context !== true && entry.source !== 'context' && (!followUpdateRecovery || entry.source !== 'follow_update')))
    .map((entry) => ((followUpdateRecovery || special(thread)) ? attachCardDecisionProvenance(thread, entry) : entry));
  const allQueued = followThrough.firstLast(thread, mergeQueuesByHead([...endedQueues, existingWithoutContext]));
  const context = includeContext ? buildRestartContext(thread, by, allQueued) : null;
  const contextEntry = includeContext
    ? { id: crypto.randomUUID(), text: context, source: 'context', ...(isFirstImport(thread) ? {} : { restart_context: true }), at: new Date().toISOString() }
    : null;
  require('./planning.js').inherit(targetLead, endedQueues.flat());
  targetLead.queue = contextEntry ? [contextEntry, ...allQueued] : allQueued;
  thread.queues[targetLead.name] = targetLead.queue;
  return { context, queued: allQueued };
}

function validQuotaPool(value) {
  return antigravitySelection.selectionKeyForPool(value) ? value : null;
}

function recoverLeadQuotaPool(session) {
  if (!session) return null;
  const { poolForModel } = antigravitySelection;
  return validQuotaPool(session.quota_pool)
    || validQuotaPool(session.pending_start?.quota_pool)
    || poolForModel(session.model)
    || poolForModel(session.pending_start?.model)
    || poolForModel(session.recovery_start?.model)
    || poolForModel(session.model_evidence?.model)
    || null;
}

async function resolveStoppedRestartQuotaPool(hub, thread, previousLead, options = {}) {
  const { PHYSICAL_PROVIDER, PHYSICAL_CLI } = antigravitySelection;
  const hasExplicit = options.quota_pool !== undefined;
  const explicitPool = hasExplicit ? validQuotaPool(options.quota_pool) : null;
  if (hasExplicit && !explicitPool) throw appError(400, 'invalid quota_pool; use gemini or third-party');

  const isAntigravityLead = Boolean(previousLead && (
    previousLead.provider === PHYSICAL_PROVIDER
    || previousLead.cli === PHYSICAL_CLI
    || validQuotaPool(previousLead.quota_pool) !== null
    || validQuotaPool(previousLead.pending_start?.quota_pool) !== null
  ));
  if (!isAntigravityLead) {
    if (!previousLead && hasExplicit) {
      if ((thread.provider && thread.provider !== PHYSICAL_PROVIDER) || (thread.cli && thread.cli !== PHYSICAL_CLI)) {
        throw appError(400, 'quota_pool applies only to Antigravity sessions');
      }
      return explicitPool;
    }
    if (hasExplicit) throw appError(400, 'quota_pool applies only to Antigravity sessions');
    return null;
  }

  const sourcePool = recoverLeadQuotaPool(previousLead);
  if (sourcePool && explicitPool && explicitPool !== sourcePool) {
    throw appError(409, `Antigravity session belongs to ${sourcePool} and cannot restart with quota_pool ${explicitPool}`);
  }
  const effectivePool = sourcePool || explicitPool;
  if (!effectivePool) {
    throw appError(409, 'Antigravity quota_pool is required to restart a legacy lead without model evidence');
  }

  if (!hasExplicit) {
    const checked = await require('./succession-policy.js').checkStartPlacement(hub, thread, { quota_pool: effectivePool, inherited_pool: true });
    if (checked.blocked[PHYSICAL_PROVIDER]) return effectivePool;
  }
  const slot = await require('./balancer.js').slotFor(hub, 'lead', 'top', thread);
  const admission = await require('./agy-admission.js').resolveAntigravityAdmission(hub, {
    machine: thread.machine,
    quota_pool: effectivePool,
    slot,
    modelOnly: true,
  });
  if (!admission.ok) throw appError(409, admission.reason || 'Antigravity restart is unavailable');
  return effectivePool;
}

async function restartLead(hub, id, by, options = {}) {
  const thread = await hub.thread(id);
  const { checkGuard, checkGuardNow } = require('./succession.js');
  checkGuard(options.guard, thread);
  if (thread.base_problem) throw appError(409, thread.base_problem.message);
  await require('./branch-name.js').requireSettled(hub, thread);
  if (thread.project_lead) await require('./project-lead.js').checkCurrent(hub, thread);
  const liveRestart = require('./live-restart.js');
  const succession = require('./succession.js');
  if (liveRestart.isPending(thread) || succession.gatedPending(thread)) throw appError(409, 'A lead restart is already in progress');
  const followRecovery = require('./project-follow-recovery.js');
  if (followRecovery.hasPendingRecovery(thread) || (options.followUpdateRecovery !== true && followRecovery.hasActiveRecovery(hub, thread))) {
    throw appError(409, 'A follow-update recovery restart is already in progress');
  }
  if (require('./succession.js').pending(thread)) throw appError(409, 'Lead succession is settling');
  if (thread.sessions.some(session => session.role === 'lead' && session.live && session.switching)) throw appError(409, 'A lead account switch is in progress');
  if (!thread.assistant) await require('./settings.js').projectAdmission(hub, thread.machine, thread.project);
  if ((by === 'assistant' || thread.package_of) && thread.archived) throw appError(409, 'this thread is archived');
  require('./handoff.js').refuseFrozen(hub, thread);
  await assertPackageMemberStartAllowed(hub, thread);
  const previous = thread.sessions.find(session => session.name === thread.active_lead);
  const unconfirmed = thread.sessions.filter(session => session.role === 'lead' && !session.live && session.start_unconfirmed
    && !(thread.project_lead && session.unanswered_start));
  for (const session of unconfirmed) {
    let result;
    try {
      result = await hub.client.call(thread.machine, `/v1/sessions/${encodeURIComponent(session.name)}/settle-start`, 'POST', { thread_id: thread.id }, 15000);
    } catch {}
    if (!['stopped', 'absent'].includes(result?.state)) throw appError(409, "Couldn't confirm the previous lead stopped. Try again in a minute.");
  }
  for (const session of unconfirmed) { delete session.start_unconfirmed; delete session.unanswered_start; }
  if (unconfirmed.length) await hub.save(thread);
  if (!options.preparationCancelled && !previous?.live && succession.inSuccessionLineage(thread, previous)) {
    await succession.requestGatedRestart(hub, thread, previous, { by, quotaPool: options.quota_pool, guard: options.guard });
    return previous;
  }
  const liveLead = thread.sessions.some((session) => session.role === 'lead' && session.live);
  if (liveLead) {
    throw appError(409, 'lead is still live');
  }
  const nonCandidateLeads = (thread.sessions || []).filter((session) => session.role === 'lead' && !session.succession_candidate && !session.succession_failed);
  const previousLead = previous || nonCandidateLeads.at(-1) || null;
  const restartQuotaPool = await resolveStoppedRestartQuotaPool(hub, thread, previousLead, options);
  const { PHYSICAL_PROVIDER, PHYSICAL_CLI } = antigravitySelection;
  const restartAntigravityInput = restartQuotaPool ? { provider: PHYSICAL_PROVIDER, quota_pool: restartQuotaPool, ...(options.quota_pool === undefined ? { inherited_pool: true } : {}) } : {};
  const leadInput = require('./lead-input.js');
  await checkGuardNow(hub, id, options.guard);
  const inheritedPermissionHolds = thread.sessions.filter((session) => leadInput.hasInheritedPermissionHold(thread, session)
    && !liveRestart.isEndedRestartIdentity(thread, session.name));
  for (const session of inheritedPermissionHolds) {
    if (!(await confirmOriginalStopped(hub, thread, session))) {
      throw appError(409, `cannot confirm ${session.name} stopped; try again`);
    }
  }
  for (const session of inheritedPermissionHolds) {
    liveRestart.closeSessionHolds(thread, session.name);
  }
  if (inheritedPermissionHolds.length) await hub.save(thread);
  if (thread.checkout_sha && thread.worktree) {
    try {
      const inspected = await hub.client.handoff(thread.machine, { action: 'inspect', thread_id: thread.id, project: thread.project, branch: savedBranch(thread), head: thread.checkout_sha, slug: thread.slug, worktree: thread.worktree });
      if (inspected.worktree_exists === false) { thread.worktree = null; await hub.save(thread); }
    } catch {}
  }
  if (!special(thread) && thread.stub && !thread.sessions.length) await require('./boards.js').setThreadLane(hub, thread, (thread.package_of || by === 'assistant') ? 'up_next' : 'active');
  if (!special(thread)) await require('./follow-through.js').settleOutgoing(hub, thread);
  if (thread.imported) {
    const running = await hub.client.handoff(thread.machine, { action: 'running', thread_id: thread.id });
    const prefix = `wc-${thread.id}-lead`;
    const isExactLeadName = (name) => name.startsWith(prefix) && (name === prefix || /^-\d+$/.test(name.slice(prefix.length)));
    const names = (running.names || []).filter((name) => isExactLeadName(name) && !thread.sessions.some((session) => session.name === name && session.live));
    if (names.length) {
      const killed = await hub.client.handoff(thread.machine, { action: 'kill', thread_id: thread.id, names });
      if ((killed.names || []).some((name) => names.includes(name))) throw appError(409, 'The previous agent is still stopping; try again in a minute');
    }
    const ended = thread.sessions.filter((session) => session.role === 'lead'
      && !session.live && !leadInput.hasInheritedPermissionHold(thread, session));
    const sessionNames = new Set(thread.sessions.map((session) => session.name));
    const extraQueueNames = [...new Set([...names, ...Object.keys(thread.queues || {})])]
      .filter((name) => isExactLeadName(name) && !sessionNames.has(name));
    const queued = require('./follow-through.js').firstLast(thread, mergeQueuesByHead([
      ...ended.map((session) => endedLeadQueueItems(thread, session).filter((entry) => !leadInput.shouldPreserveOnEndedLead(entry, session))),
      ...extraQueueNames.map((name) => filterLeadQueueItems(thread, thread.queues?.[name])),
    ]));
    const importContext = buildRestartContext(thread, by, queued);
    const firstImport = isFirstImport(thread);
    thread.queues ||= {};
    for (const session of ended) clearMigratedLeadQueue(thread, session, { preserveUntracked: true });
    for (const name of extraQueueNames) delete thread.queues[name];
    const contextEntry = {
      id: crypto.randomUUID(),
      text: importContext,
      source: 'context',
      ...(firstImport ? {} : { restart_context: true }),
      at: new Date().toISOString(),
    };
    await checkGuardNow(hub, id, options.guard);
    thread.local_run_id ||= crypto.randomUUID();
    const pending = { name: newSessionName(thread, 'lead'), role: 'lead', token: crypto.randomBytes(32).toString('hex'), started_by: null, attempt_id: null, local_run_id: thread.local_run_id, ...(restartQuotaPool ? { provider: PHYSICAL_PROVIDER, cli: PHYSICAL_CLI, quota_pool: restartQuotaPool } : {}), status: 'pending', live: false, ready: false, created_at: new Date().toISOString(), queue: [contextEntry, ...queued] };
    require('./planning.js').inherit(pending, queued);
    thread.sessions.push(pending);
    thread.queues[pending.name] = pending.queue;
    for (const card of thread.cards) if (card.kind === 'needs' && ['Sessions ended', "The lead's turn failed"].includes(card.title) && !card.answered) card.answered = true;
    await hub.save(thread);
    const lead = await startSession(hub, thread, { role: 'lead', cli: thread.cli, ...restartAntigravityInput, brief: '', tier: 'top', worktree: thread.worktree, branch: thread.branch, ...(!thread.worktree && thread.checkout_sha ? { from_remote_branch: { sha: thread.checkout_sha } } : {}), _waiting: pending });
    recordRestartLead(thread, lead);
    await hub.save(thread);
    if (lead.status !== 'waiting') await deliver(hub, thread, lead);
    return lead;
  }
  const endedLeadsPreview = thread.sessions.filter((session) => session.role === 'lead' && !session.live);
  const queuedPreview = mergeQueuesByHead(endedLeadsPreview.map((session) => endedLeadQueueItems(thread, session)));
  const context = buildRestartContext(thread, by, queuedPreview);
  await checkGuardNow(hub, id, options.guard);
  // The thread keeps its worktree across leads; asking for a new one would fail on the
  // existing saved branch.
  const lead = await startSession(hub, thread, {
    role: 'lead', cli: thread.cli, ...restartAntigravityInput, brief: '', tier: 'top', worktree: thread.worktree, branch: thread.branch,
    ...(!thread.worktree && thread.checkout_sha ? { from_remote_branch: { sha: thread.checkout_sha } } : {}),
  });
  recordRestartLead(thread, lead);
  liveRestart.settleReplacedPermissionHolds(thread, lead);
  const isFollowUpdateRecovery = options.followUpdateRecovery === true && Boolean(thread.project_lead);
  const endedLeads = thread.sessions.filter((session) => session.role === 'lead'
    && !session.live && !leadInput.hasInheritedPermissionHold(thread, session));
  // Move, not copy: each ended lead's waiting messages go to the new lead once, and an older
  // restart's context note is dropped because the fresh one below replaces it.
  const queued = require('./follow-through.js').firstLast(thread, mergeQueuesByHead(endedLeads.map((session) => endedLeadQueueItems(thread, session, { followUpdateRecovery: isFollowUpdateRecovery })
    .filter((entry) => !(isFollowUpdateRecovery ? leadInput.shouldPreserveOnEndedLead(entry, session) : (entry._lead_input && leadInput.shouldPreserveOnEndedLead(entry, session)))))));
  require('./follow-through.js').transfer(thread, lead.name);
  for (const session of endedLeads) {
    clearMigratedLeadQueue(thread, session, { followUpdateRecovery: isFollowUpdateRecovery });
  }
  // The restart is the answer to every "Sessions ended" card the dead leads left open.
  for (const card of thread.cards) {
    if (card.kind === 'needs' && ['Sessions ended', "The lead's turn failed"].includes(card.title) && !card.answered) card.answered = true;
  }
  require('./planning.js').inherit(lead, queued);
  lead.queue.push(...queued);
  thread.queues[lead.name] = lead.queue;
  if (isFollowUpdateRecovery) {
    await hub.save(thread);
  } else if (options.silent === true && thread.project_lead && !queued.some((message) => message.source === 'user')) {
    lead.silent_wake = true;
    await hub.save(thread);
  } else await hub.enqueue(thread, lead.name, context, 'context', true, { restartContext: true });
  return lead;
}

const DEFINITIVE_PRE_CLEANUP_REFUSAL = new Set([400, 401, 403, 404, 409, 422]);

async function archive(hub, id, by) {
  const confirmed = require('./archive-confirmed.js');
  const whileLegacy = async (apply) => {
    const { taken, value } = await confirmed.whileOpen(hub, id, apply);
    return taken || value;
  };
  try { return await archiveLegacy(hub, id, by, confirmed, whileLegacy); }
  catch (error) {
    // Refusals and lost replies from the old operation give way to the canonical Archive outcome.
    return whileLegacy(() => { throw error; });
  }
}

async function archiveLegacy(hub, id, by, confirmed, whileLegacy) {
  const leadInput = require('./lead-input.js');
  let thread = await hub.thread(id);
  const existing = confirmed.legacyReply(thread);
  if (existing) return existing;
  if (require('./round-start.js').pending(thread)) throw appError(409, 'a new round is starting');
  if (require('./live-restart.js').isPending(thread)) throw appError(409, 'A lead restart is in progress. Wait for it to finish before archiving.');
  if (special(thread)) throw appError(409, thread.project_lead ? "a project lead can't be archived" : "the assistant can't be archived");
  if (require('./handoff.js').unfinished(hub, thread)) throw appError(409, 'Retry the unfinished import first');
  const commands = (thread.cards || []).filter(card => card.kind === 'command' && !card.replaced);
  if (commands.some(card => card.state === 'running')) throw appError(409, 'A command is still running. Wait for it to finish before archiving.');
  const now = hub.now ? hub.now() : Date.now();
  if (commands.some(card => card.state === 'starting' && typeof card.starting_at === 'number' && now - card.starting_at < (hub.commandStartingCutoffMs ?? COMMAND_STARTING_CUTOFF_MS))) throw appError(409, 'A command may still be starting. Wait for it to finish or confirm its state before archiving.');
  if (require('./private-secrets.js').hasUnresolvedRequest(thread)) throw appError(409, 'A private secret request is still unresolved. Wait for it to finish or cancel it before archiving.');
  let deliveryBlock = leadInput.archiveBlockReason(thread);
  if (deliveryBlock && !thread._archive_input_hold && leadInput.hasArchiveReceiptsToRefresh(thread)) {
    await require('./sessions.js').reconcileLeadThread(hub, thread);
    deliveryBlock = leadInput.archiveBlockReason(thread);
  }
  if (deliveryBlock) throw appError(409, deliveryBlock);
  const leads = new Set((thread.sessions || []).filter((s) => ['lead', 'sub-lead'].includes(s.role)).map((s) => s.name));
  const keep = [...new Set((thread.cards || []).filter((c) => ['file', 'image'].includes(c.kind) && !c.retracted_at && leads.has(c.session) && typeof c.file === 'string').map((c) => c.file))];
  const asideTurnIds = [...new Set([
    ...(thread.pending_cancels || []),
    ...(thread.asides || []).map((aside) => aside.turn?.id).filter((turnId) => typeof turnId === 'string' && turnId),
  ])];
  const archiveBody = { thread_id: thread.id, keep, ...(asideTurnIds.length ? { aside_turn_ids: asideTurnIds } : {}) };
  if (!await require('./planning.js').retireForArchive(hub, thread, { legacy: true })) {
    throw appError(409, 'A planning assignment is still stopping; try again in a minute');
  }
  const cancelAttempts = await whileLegacy(() => require('./succession.js').cancelForArchive(hub, thread));
  if (!Array.isArray(cancelAttempts)) return cancelAttempts;
  if (cancelAttempts.length) archiveBody.cancel_attempts = cancelAttempts;
  if (thread.slug) {
    const remote = require('./remote-plan.js');
    if (await remote.isRemote(hub, thread)) {
      try {
        const content = await remote.read(hub, thread, 'PLAN.md');
        const status = content?.match(/^status:\s*([^\s#]+)/m)?.[1];
        if (status) thread.last_status = status;
      } catch {}
    } else {
      const status = await require('./views.js').readStatus(thread, { isRemote: false });
      if (status != null) thread.last_status = status;
    }
    const taken = await whileLegacy(async () => { await hub.save(thread); return null; });
    if (taken) return taken;
  }
  { const taken = await whileLegacy(() => null); if (taken) return taken; }
  // The legacy input hold is created only on an affirmative answer that the machine does not protect
  // Archive itself. An unanswered probe (offline, timed out) is not evidence either way: no hold is
  // made on that guess, so a lost call can never strand one.
  const machineStatus = await hub.call(thread.machine, '/v1/status', 'GET', undefined, 5000).catch(() => null);
  const machineProtectsArchive = machineStatus === null || machineStatus?.lead_input_protocol === 1;
  const dispatchArchive = await hub.prepareCall(thread.machine, '/v1/archive', 'POST', archiveBody, 30000);
  let holdId = null;
  const packages = require('./packages.js');
  let checkUnderSettings;
  if (thread.package) {
    await packages.recompute(hub, thread);
    thread = await hub.thread(id);
    checkUnderSettings = async () => {
      thread = await hub.thread(id);
      const map = new Map((await hub.allThreads()).map(t => [t.id, t]));
      const states = packages.itemStates(thread, map);
      if (states.some(i => i.owned && !['merged', 'archived'].includes(i.state))) {
        throw appError(409, 'parts are still running: archive or merge them first');
      }
      const fullyEligible = thread.package.rev === thread.package.confirmed_rev && states.length > 0 && states.every(i => ['merged', 'archived'].includes(i.state));
      if (fullyEligible && (!packages.effectiveFinishedAt(thread, map) || !packages.hasClosing(thread))) {
        throw appError(409, "the coordinator hasn't posted its closing summary yet");
      }
    };
  }
  let dispatch;
  try {
    dispatch = await confirmed.dispatchPrepared(hub, id, dispatchArchive, {
      beforeDispatch: async () => { if (!machineProtectsArchive) holdId = await leadInput.beginArchiveInputHold(hub, thread); },
      checkUnderSettings,
    });
  } catch (error) {
    return whileLegacy(async () => {
      if (holdId) await leadInput.clearArchiveInputHold(hub, thread, holdId);
      throw error;
    });
  }
  if (dispatch.taken) return dispatch.taken;
  let result;
  try { result = await dispatch.promise; }
  catch (error) {
    return whileLegacy(async () => {
      if (holdId && DEFINITIVE_PRE_CLEANUP_REFUSAL.has(error.status) && error.pre_cleanup !== false) {
        await leadInput.clearArchiveInputHold(hub, thread, holdId);
      }
      throw error;
    });
  }
  const taken = await whileLegacy(async () => {
    const stoppedTurns = new Set(Array.isArray(result?.aside_turns_stopped) ? result.aside_turns_stopped : []);
    if (thread.package && !thread.package.finished_at) thread.package.stopped_at ||= new Date().toISOString();
    for (const aside of thread.asides || []) {
      if (aside.status === 'open') require('./asides.js').close(aside);
      if (aside.turn && !stoppedTurns.has(aside.turn.id)) {
        const pending = thread.pending_cancels ||= [];
        if (!pending.includes(aside.turn.id)) pending.push(aside.turn.id);
      }
      aside.turn = null;
    }
    if (thread.pending_cancels?.length && stoppedTurns.size) {
      thread.pending_cancels = thread.pending_cancels.filter((turnId) => !stoppedTurns.has(turnId));
    }
    await hub.save(thread);
    return null;
  });
  if (taken) return taken;
  await require('./asides.js').sweepCancels(hub, id);
  return whileLegacy(async () => applyLegacyArchiveResult(hub, await hub.thread(id), result, { by, holdId, cancelAttempts }));
}

async function applyLegacyArchiveResult(hub, thread, result, { by, holdId, cancelAttempts }) {
  const leadInput = require('./lead-input.js');
  thread.archive = result;
  if (result.pending === true) {
    const names = result.pending_sessions?.join(', ') || 'a session';
    require('./cards.js').addCard(thread, { kind: 'needs', title: 'Archive waiting for a session to stop', body: `Waiting for ${names} to stop on ${thread.machine}. Archive again to retry.` }, { system: true });
    thread.archived = false;
    delete thread.archived_at;
    if (holdId) await leadInput.clearArchiveInputHold(hub, thread, holdId);
    else await hub.save(thread);
    return result;
  }
  const rebases = (result.kept || []).filter((item) => item.reason === 'rebase in progress');
  if (rebases.length || result.uploads_removed === false) {
    for (const kept of rebases) {
      const worktree = kept.worktree || kept.path || String(kept);
      const { addCard } = require('./cards.js');
      addCard(thread, { kind: 'needs', title: 'Rebase needs attention', body: `finish or abort the rebase in ${worktree}, then archive again` }, { system: true });
    }
    if (result.uploads_removed === false) {
      const { addCard } = require('./cards.js');
      addCard(thread, { kind: 'needs', title: 'Uploads could not be removed', body: `Could not remove ~/.local/state/wheelchair/uploads/${thread.id}/ on ${thread.machine}: ${result.uploads_error || 'unknown error'}. Archive again to retry.` }, { system: true });
      for (const session of thread.sessions) { session.live = false; session.ended_at ||= new Date().toISOString(); }
      require('./sessions.js').refreshProjectTools(thread);
    }
    thread.archived = false;
    delete thread.archived_at;
    if (holdId) await leadInput.clearArchiveInputHold(hub, thread, holdId);
    else await hub.save(thread);
    return result;
  }
  for (const card of thread.cards) {
    if (card.kind === 'command' && !card.replaced && card.state === 'starting') card.state = 'declined';
  }
  for (const card of thread.cards) if (card.kind === 'post_verify' && card.state === 'running' && !card.answered && !card.retracted_at) require('./cards.js').retractCard(card, 'app', 'Thread archived');
  require('./planning.js').closeAll(thread, 'cancelled');
  thread.archived = true;
  require('./start-problems.js').closeForArchive(thread);
  if (cancelAttempts.length) require('./succession.js').finishArchiveCancellation(thread, cancelAttempts);
  thread.archived_at = new Date().toISOString();
  if (by === 'assistant') thread.archived_by = by; else delete thread.archived_by;
  thread.kept_files = Array.isArray(result.kept_uploads) ? result.kept_uploads.filter((name) => typeof name === 'string') : [];
  for (const card of thread.cards) {
    if (card.kind === 'merged' && !card.answered) require('./cards.js').resolveCard(card, 'user', 'Archived');
    require('./quiet.js').closeForArchive(card);
  }
  for (const session of thread.sessions) { session.live = false; session.ended_at ||= new Date().toISOString(); }
  require('./sessions.js').refreshProjectTools(thread);
  require('./peer-log.js').dropHeld(thread);
  if (holdId) await leadInput.clearArchiveInputHold(hub, thread, holdId);
  else await hub.save(thread);
  return result;
}

async function archivedMulti(hub, thread, file, error) {
  const primary = multi.primaryRepo(thread);
  try { const result = await hub.call(thread.machine, '/v1/plan-files', 'POST', { thread_id: thread.id, ...branchField(thread), project: primary.path, default_branch: primary.default_branch || 'main', slug: thread.slug, action: 'read', file }); return result.content; }
  catch { throw appError(404, error); }
}

// While the Archive keeps the thread's own checkout (cleanup pending, or kept with a reason), plan
// files are read from it only when `documents.retainedFile` proves the whole chain (checkout, docs,
// plans, slug, any artifacts directory and the file) is real and inside the checkout: a regular file of at
// most 2 MiB. A removed checkout, a remote machine or any link in the chain falls back to the saved ref;
// the caller never guesses which one answered.
async function retainedPlanFile(hub, thread, ...parts) {
  const held = require('./archive-confirmed.js').checkoutState(thread);
  if (held.state !== 'retained' || !require('./documents.js').validSlug(thread.slug) || multi.isMultiRepoThread(thread)) return null;
  try {
    if (await require('./remote-plan.js').isRemote(hub, thread)) return null;
    const file = await require('./documents.js').retainedFile(held.path, thread.slug, parts);
    return file ? await require('node:fs/promises').readFile(file, 'utf8') : null;
  } catch { return null; }
}

async function archivedDocument(hub, id, file) {
  const thread = await hub.thread(id);
  if (!thread.archived || !thread.branch || !require('./documents.js').validSlug(thread.slug) || !ARCHIVED_DOCUMENTS.has(file)) {
    throw appError(404, 'archived document not found');
  }
  if (multi.isMultiRepoThread(thread)) return archivedMulti(hub, thread, file, 'archived document not found');
  const retained = await retainedPlanFile(hub, thread, file);
  if (retained !== null) return retained;
  const object = `${thread.branch}:docs/plans/${thread.slug}/${file}`;
  try {
    return (await execFileAsync(
      'git',
      ['-C', thread.project, 'show', object],
      { maxBuffer: 2 * 1024 * 1024 },
    )).stdout;
  } catch {
    throw appError(404, 'archived document not found');
  }
}

// Spec "Branches and checkouts": an archived thread's diagrams read from its branch too. Only a
// plain filename under the plan's artifacts/ or legacy graphs/ is accepted: no separators, no `..`.
async function archivedGraph(hub, id, file, dir = 'graphs') {
  const thread = await hub.thread(id);
  if (!['artifacts', 'graphs'].includes(dir) || !thread.archived || !thread.branch || !thread.slug || !/^[A-Za-z0-9][A-Za-z0-9._-]*\.json$/.test(String(file))
    || String(file).includes('..')) {
    throw appError(404, 'archived graph not found');
  }
  if (multi.isMultiRepoThread(thread)) { try { return JSON.parse(await archivedMulti(hub, thread, `${dir}/${file}`, 'archived graph not found')); } catch { throw appError(404, 'archived graph not found'); } }
  const retained = await retainedPlanFile(hub, thread, dir, file);
  const object = `${thread.branch}:docs/plans/${thread.slug}/${dir}/${file}`;
  try {
    const out = retained !== null ? { stdout: retained } : await execFileAsync('git', ['-C', thread.project, 'show', object], { maxBuffer: 2 * 1024 * 1024 });
    const parsed = JSON.parse(out.stdout);
    if (parsed && typeof parsed === 'object' && typeof parsed.form !== 'string' && parsed.schema === 1 && Array.isArray(parsed.nodes)) {
      const { validateGraph, needsLayout, positionGraph } = require('../server.js');
      if (needsLayout(parsed)) {
        const graph = validateGraph(parsed);
        positionGraph(graph);
        return graph;
      }
    }
    return parsed;
  } catch {
    throw appError(404, 'archived graph not found');
  }
}

async function archivedHtml(hub, id, file, dir = 'graphs') {
  const thread = await hub.thread(id);
  if (!['artifacts', 'graphs'].includes(dir) || !thread.archived || !thread.branch || !thread.slug || !/^[A-Za-z0-9][A-Za-z0-9._-]*\.html$/.test(String(file)) || String(file).includes('..')) throw appError(404, 'archived diagram not found');
  if (multi.isMultiRepoThread(thread)) return archivedMulti(hub, thread, `${dir}/${file}`, 'archived diagram not found');
  const retained = await retainedPlanFile(hub, thread, dir, file);
  if (retained !== null) return retained;
  try {
    return (await execFileAsync('git', ['-C', thread.project, 'show', `${thread.branch}:docs/plans/${thread.slug}/${dir}/${file}`], { maxBuffer: 2 * 1024 * 1024 })).stdout;
  } catch { throw appError(404, 'archived diagram not found'); }
}

// Spec "Decline" and "What reaches the lead": a sudo card has two presses. Talk about it tells
// the lead and leaves the card waiting and open (nothing runs). Decline is one synchronous call
// to the lead's machine; nothing is saved on the card until the machine answers, and the card's
function requireLiveLead(thread, lead) {
  if (lead) return lead;
  if (require('./live-restart.js').isPending(thread)) throw appError(409, 'A lead restart is in progress; wait for it to finish before pressing this action');
  throw appError(409, 'no live lead');
}

function recoveryHoldTarget(thread) {
  const followRecovery = require('./project-follow-recovery.js');
  const recoveryHold = Boolean(thread.project_lead && (followRecovery.hasPendingRecovery(thread) || followRecovery.hasUncertainFollowUpdate(thread)));
  const lead = recoveryHold
    ? requireLiveLead(thread, followRecovery.heldQueueTarget(thread))
    : requireLiveLead(thread, currentLiveLead(thread));
  return { recoveryHold, lead };
}

// state then moves only through applySudoState, which tells the lead.
async function pressSudo(hub, thread, card, input) {
  if (!['talk', 'decline'].includes(input.action)) throw appError(400, 'unknown card press');
  if (card.state !== 'waiting') throw appError(409, 'this sudo request is no longer waiting');
  if (input.action === 'talk') {
    const { recoveryHold, lead } = recoveryHoldTarget(thread);
    await hub.enqueue(thread, lead.name, `[card ${card.id}] talk about: sudo request`, 'card', false, recoveryHold ? { deliver: false } : {});
    return { queued: true, text: 'talk about: sudo request' };
  }
  const failure = () => appError(502, `Couldn't reach ${thread.machine} to decline. Try again.`);
  let status;
  try {
    status = await hub.client.sudoCancel(thread.machine, card.request_id);
  } catch {
    throw failure();
  }
  if (!require('./cards.js').validSudoStatus(status)) throw failure();
  await require('./cards.js').applySudoState(hub, thread, card.request_id, status);
  return { queued: false, state: card.state };
}

async function pressCommand(hub, thread, card, input) {
  if (!['run', 'decline', 'talk', 'stop'].includes(input.action)) throw appError(400, 'unknown card press');
  if (input.action === 'stop') {
    if (card.state !== 'running') throw appError(409, 'this command is not running');
    const { applyCommandState, validCommandStatus } = require('./cards.js');
    let status;
    try {
      status = await hub.client.commandCancel(thread.machine, { id: card.id, thread_id: thread.id });
      if (!validCommandStatus(status, { allowDeclined: true })) throw new Error('invalid response');
    } catch (error) {
      if (error.machineAnswer && error.status === 409) throw appError(409, error.message || 'this command is already finishing');
      const detail = error.machineAnswer ? error.message : 'no answer';
      throw appError(502, `Couldn't reach ${thread.machine} to stop the command: ${detail}. Try again.`);
    }
    await applyCommandState(hub, thread, card.id, status);
    return { queued: false, state: card.state, ...(card.cancelling ? { cancelling: true } : {}) };
  }
  if (card.state === 'waiting') {
    const expiry = (await require('./settings.js').load(hub)).command_expiry_minutes;
    if (require('./cards.js').isCommandExpired(card, expiry)) {
      await require('./cards.js').applyCommandState(hub, thread, card.id, { state: 'expired' });
      throw appError(409, 'this command is no longer waiting');
    }
  }
  if (!['waiting', 'starting'].includes(card.state)) throw appError(409, 'this command is no longer waiting');
  if (card.retracted_at) throw appError(422, 'this card was withdrawn');
  if (input.action === 'talk') {
    const { recoveryHold, lead } = recoveryHoldTarget(thread);
    await hub.enqueue(thread, lead.name, `[card ${card.id}] talk about: command request`, 'card', false, recoveryHold ? { deliver: false } : {});
    return { queued: true, text: 'talk about: command request' };
  }
  const { applyCommandState, validCommandStatus } = require('./cards.js');
  const now = () => hub.now ? hub.now() : Date.now();
  let status = { state: 'declined' };
  if (input.action === 'run') {
    const firstDispatch = card.state === 'waiting';
    card.state = 'starting';
    card.starting_at = now();
    await hub.save(thread);
    // Fence after the awaited setup: a command refused here never reached the machine, so its card is
    // closed from that evidence (the thread is Archived; nothing runs).
    if (await require('./archive-confirmed.js').closedNow(hub, thread.id)) {
      await applyCommandState(hub, thread, card.id, { state: 'declined' });
      throw appError(409, 'this thread is archived; the command was not started');
    }
    try {
      status = await hub.client.commandStart(thread.machine, { id: card.id, thread_id: thread.id, command: card.command, cwd: thread.worktree });
      if (!validCommandStatus(status, { allowDeclined: true })) throw new Error('invalid response');
    } catch (error) {
      if (error.machineAnswer && (firstDispatch ? error.status >= 400 && error.status < 500 : [400, 409, 422].includes(error.status))) {
        await applyCommandState(hub, thread, card.id, { state: 'failed', reason: error.message || `machine refused start (HTTP ${error.status})` });
        return { queued: false, state: card.state };
      }
      const detail = error.machineAnswer ? error.message : 'no answer';
      throw appError(502, `Couldn't confirm it started on ${thread.machine}: ${detail}. Try again.`);
    }
  } else if (card.state === 'starting') {
    try {
      status = await hub.client.commandDecline(thread.machine, { id: card.id, thread_id: thread.id });
      if (!validCommandStatus(status, { allowDeclined: true })) throw new Error('invalid response');
    } catch (error) {
      const cutoff = hub.commandStartingCutoffMs ?? COMMAND_STARTING_CUTOFF_MS;
      const elapsed = now() - (card.starting_at || 0);
      if (elapsed >= cutoff) {
        await applyCommandState(hub, thread, card.id, { state: 'declined' });
        return { queued: false, state: 'declined' };
      }
      const mins = Math.max(1, Math.ceil((cutoff - elapsed) / 60_000));
      const detail = error.machineAnswer ? error.message : 'no answer';
      throw appError(502, `Couldn't confirm with ${thread.machine} whether it started (${detail}). Try again, or wait about ${mins} min to decline locally.`);
    }
  }
  await applyCommandState(hub, thread, card.id, status);
  return { queued: false, state: card.state };
}

async function press(hub, id, cardId, input, by) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw appError(400, 'invalid card press');
  if (typeof input.action !== 'string' || !input.action) throw appError(400, 'invalid card press action');
  if (input.value !== undefined && input.value !== null && typeof input.value !== 'string') throw appError(400, 'invalid card press value');
  const { containsCredential } = require('../pages/credential-guard.js');
  if (containsCredential(input.action) || (input.action !== 'removed' && typeof input.value === 'string' && containsCredential(input.value))) {
    throw appError(400, 'Remove the credential from your reply before sending. Use a private secret request card instead.');
  }
  const thread = await hub.thread(id);
  require('./handoff.js').refuseFrozen(hub, thread);
  const card = thread.cards.find((item) => item.id === cardId && !item.replaced);
  if (!card) throw appError(404, 'card not found');
  if (input.action === 'start-building' && require('./round-start.js').pending(thread)) throw appError(409, 'a new round is starting');
  const attribution = by === 'assistant' ? (input?.attribution === 'project-lead' ? 'project-lead' : 'assistant') : null;
  const attribute = () => { if (attribution) card.answered_by = attribution; else delete card.answered_by; };
  const prefix = attribution === 'project-lead' ? '[wc:project-lead] ' : attribution === 'assistant' ? '[wc:assistant] ' : '';
  if (card.reason === 'start_problem') {
    if (thread.archived) throw require('./state.js').refusal(409, 'thread is archived');
    if (card.retracted_at) throw require('./state.js').refusal(422, 'this card was withdrawn');
    if (card.answered) throw require('./state.js').refusal(422, 'card is already answered');
    const action = require('./start-problems.js').press(card, input);
    attribute();
    thread.user_at = new Date().toISOString();
    await hub.save(thread);
    return { ok: true, _postStartProblem: action };
  }
  if (input.action === 'stop-and-restart') {
    if (by === 'assistant' && attribution !== 'project-lead') throw appError(403, 'Restart needs you');
    if (card.reason === 'lead_restart') {
      const quiet = require('./quiet.js');
      const lead = quiet.restartCardLead(thread, card);
      if (card.answered || card.retracted_at) return { ok: true, state: 'closed' };
      if (quiet.restartInProgress(hub, thread)) return { ok: true, state: 'running' };
      if (!lead) return { ok: true, state: 'open' };
      const at = new Date(hub.now()).toISOString();
      const attemptId = crypto.randomUUID();
      card.attempt = { id: attemptId, at };
      const calls = hub._leadRestartCalls ||= new Set();
      calls.add(id);
      try {
        quiet.syncRestartCards(hub, thread);
        await hub.save(thread);
      } catch (error) {
        calls.delete(id);
        throw error;
      }
      return { ok: true, state: 'running', _postLeadRestart: { cardId, attemptId, stallId: lead._stall.id, by: attribution || by } };
    }
    return require('./succession.js').pressRecovery(hub, thread, card, attribution ? { by: attribution } : undefined);
  }
  if (card.kind === 'post_verify') {
    if (thread.archived) throw appError(409, 'thread is archived');
    if (input.action !== 'skip') throw appError(400, 'a post_verify card takes skip');
    if (card.retracted_at) throw appError(422, 'this card was withdrawn');
    if (card.answered || card.state !== 'running') throw appError(422, 'card is already answered');
    Object.assign(card, { answered: true, answered_at: new Date().toISOString(), state: 'skipped', answered_action: 'skip', answered_value: 'skip' });
    attribute();
    for (const s of thread.sessions.filter(s => s.post_verify_card === card.id)) {
      if (s.status === 'waiting') { Object.assign(s, { live: false, status: 'stopped', ended_at: new Date().toISOString() }); delete s.pending_start; }
      else if (s.live || s.unanswered_start) s.post_verify_cancel_pending = true;
    }
    await require('./start-problems.js').syncCard(hub, thread);
    const liveLead = currentLiveLead(thread);
    if (liveLead) await require('./sessions.js').enqueue(hub, thread, liveLead.name, `${prefix}[card ${card.id}] skipped post-verification`, 'card', false, { save: false, deliver: false });
    await hub.save(thread);
    return { queued: Boolean(liveLead), text: 'skipped post-verification', _postVerifySkip: { cardId: card.id, deliverTo: liveLead?.name || null } };
  }
  if (card.kind === 'command') {
    if (input.action === 'run' && require('./round-start.js').pending(thread)) throw appError(409, 'a new round is starting');
    if (thread.archived) throw appError(409, 'thread is archived');
    if (by === 'assistant') throw appError(403, 'a command to run needs you');
    thread.user_at = new Date().toISOString();
    return pressCommand(hub, thread, card, input);
  }
  if (card.kind === 'private_secret') {
    if (thread.archived) throw appError(409, 'thread is archived');
    if (by === 'assistant') throw appError(403, 'a private secret request needs you');
    if (card.retracted_at) throw appError(422, 'this card was withdrawn');
    if (input.action === 'talk') {
      const state = card.data?.state || card.state;
      if (['supplied', 'expired', 'cancelled', 'unconfirmed', 'refused'].includes(state)) {
        throw appError(409, `this private secret request is already ${state}`);
      }
      const { recoveryHold, lead } = recoveryHoldTarget(thread);
      await hub.enqueue(thread, lead.name, `${prefix}[card ${card.id}] talk about: private secret request`, 'card', false, recoveryHold ? { deliver: false } : {});
      return { queued: true, text: 'talk about: private secret request' };
    }
    if (input.action !== 'decline') throw appError(400, 'a private_secret card takes decline or talk');
    const admissionId = require('./private-secrets.js').markCancelIntentLocked(hub, thread, card, { retract: false });
    await hub.save(thread);
    return { queued: false, state: 'cancelling', _privateSecretCancel: admissionId };
  }
  if (card.retracted_at) throw appError(422, 'this card was withdrawn');
  if (card.kind === 'question' && card.mockups?.read_only) throw appError(409, 'an imported mockup approval is read-only');
  if (by === 'assistant' && card.kind === 'sudo') throw appError(403, 'a root command needs you');
  if (card.kind === 'reach') {
    if (input.action !== 'picked' || !['allow', "don't allow"].includes(input.value)) throw appError(400, 'unknown card press');
    if (card.answered) throw appError(422, 'card is already answered');
    const { recoveryHold, lead } = recoveryHoldTarget(thread);
    let text = `picked: ${input.value}`;
    if (input.value === 'allow') {
      const peers = require('./peers.js');
      const { target, reason } = await peers.reachTarget(hub, thread, card.thread);
      if (reason) { card.allow_failed = reason; text = `allow failed: ${reason}`; }
      else if (!peers.linked(thread, target)) {
        thread.lead_links ||= [];
        thread.lead_links.push(target.id);
      }
    }
    card.answered = true;
    card.answered_at = new Date().toISOString();
    attribute();
    card.answered_action = 'picked';
    card.answered_value = input.value;
    thread.user_at = new Date().toISOString();
    await hub.enqueue(thread, lead.name, `${prefix}[card ${card.id}] ${text}`, 'card', false, recoveryHold ? { deliver: false } : {});
    return { queued: true, text };
  }
  if (card.kind === 'permit') {
    if (input.action !== 'picked' || !['allow', "don't allow"].includes(input.value)) throw appError(400, 'unknown card press');
    if (card.answered) throw appError(422, 'card is already answered');
    const { recoveryHold, lead } = recoveryHoldTarget(thread);
    let text = `picked: ${input.value}`;
    if (input.value === 'allow') {
      const { others, multiMachines } = await require('./cards.js').permitContext(hub, thread);
      // No await from here to the assignment: the checks and the claim are one step.
      const reason = require('./cards.js').permitConflict(thread, others, card.pr_url, card.head_branch, multiMachines);
      if (reason) { card.allow_failed = reason; text = `allow failed: ${reason}`; }
      else thread.target_pr = { url: card.pr_url, number: card.pr_number, head_branch: card.head_branch, title: card.pr_title, author: card.pr_author, card: card.id, allowed_at: new Date().toISOString() };
    }
    card.answered = true;
    card.answered_at = new Date().toISOString();
    attribute();
    card.answered_action = 'picked';
    card.answered_value = input.value;
    thread.user_at = new Date().toISOString();
    await hub.enqueue(thread, lead.name, `${prefix}[card ${card.id}] ${text}`, 'card', false, recoveryHold ? { deliver: false } : {});
    return { queued: true, text };
  }
  // A press is the user acting in the thread, so it moves the thread up the list like a message.
  thread.user_at = new Date().toISOString();
  const roundStart = require('./round-start.js');
  if (card.kind === 'merged' && input.action === 'next-round') return roundStart.pressNext(hub, thread, card, input.value, { prefix, attribute });
  if (card.kind === 'deferred' && ['start-saved', 'move-saved', 'leave-saved'].includes(input.action)) {
    if (!card.saved) throw appError(400, 'this list is not saved for later');
    return roundStart.pressList(hub, thread, card, input.action, { prefix, attribute });
  }
  if (card.kind === 'next_round') {
    if (input.action !== 'removed') throw appError(400, 'a next round takes removed');
    return roundStart.removeNext(hub, thread, card, { prefix, attribute });
  }
  if (card.kind === 'merged') {
    if (input.action !== 'keep') throw appError(400, 'a merged card takes keep or next-round');
    if (card.answered) throw appError(422, 'card is already answered');
    require('./cards.js').resolveCard(card, 'user', 'Kept');
    attribute();
    await hub.save(thread);
    return { queued: false };
  }
  if (card.kind === 'check') {
    if (!['fix', 'leave'].includes(input.action)) throw appError(400, 'a check card has no buttons');
    if (!card.steps.some((step) => step.agent === 'broken')) throw appError(400, 'this check card has nothing to fix');
    const checkDone = require('./follow-through-consent.js').currentCheckDone(thread, card);
    if (!checkDone) throw appError(422, 'a newer version was finished since');
    if (card.answered) throw appError(422, 'card is already answered');
    const { recoveryHold, lead } = recoveryHoldTarget(thread);
    card.answered = true;
    card.answered_at = new Date().toISOString();
    attribute();
    card.answered_action = input.action;
    card.answered_value = input.value ?? null;
    const text = input.action === 'fix' ? 'fix what the check found' : 'leave it';
    await hub.enqueue(thread, lead.name, `${prefix}[card ${card.id}] ${text}`, 'card', false, {
      ...(recoveryHold ? { deliver: false } : {}),
      ...(input.action === 'fix' ? { followThrough: { card_id: card.id, choice: 'fix', check_done: checkDone.id } } : {}),
    });
    return { queued: true, text };
  }
  if (input.action === 'removed') {
    if (!['idea', 'deferred'].includes(card.kind)) throw appError(400, 'removed requires an idea or deferred card');
    if (!(card.bullets || []).some((bullet) => bullet.text === input.value)) throw appError(400, 'removed text must match a bullet');
    if (card.kind === 'deferred' && card.locked) throw appError(422, 'this card is locked');
  }
  if (card.kind === 'sudo') return pressSudo(hub, thread, card, input);
  if (input.action === 'recheck') {
    if (card.kind !== 'approval') throw appError(400, 're-check requires an approval card');
    card.ready = await readyCheck(hub, thread);
    await hub.save(thread);
    return { queued: false, ready: card.ready };
  }
  if (input.action === 'start-building' && thread.package) throw appError(422, 'this thread is a package');
  let pressedRevision = null;
  let comparisonBuild = null;
  if (input.action === 'start-building') {
    if (card.kind !== 'approval') throw appError(400, 'start building requires an approval card');
    const { ready, status: machineStatus } = await readyCheckWithStatus(hub, thread);
    if (!sameReady(card.ready, ready)) {
      card.ready = ready;
      await hub.save(thread);
      return { queued: false, ready };
    }
    if (!ready.ok) return { queued: false, ready };
    if (!machineStatus) throw appError(503, 'machine service status unavailable');
    // On a delegated thread the press accepts only the plan revision this card was posted on.
    pressedRevision = await require('./planning.js').bindPress(hub, thread, card);
    thread.local_run_id ||= crypto.randomUUID();
    const previousStandalone = require('./rounds.js').currentSessions(thread).some(session => session.role === 'sub-lead'
      && !require('./planning.js').is(session) && (!session.local_run_id || session.local_run_id === thread.local_run_id)
      && session.comparison_build?.mode !== 'comparison'
      && (session.launch_confirmed || session.worktree || session.unanswered_start || session.status === 'waiting'));
    comparisonBuild = { run_id: thread.local_run_id, approval_id: card.id,
      mode: !previousStandalone && machineStatus.comparison_launch === 1 ? 'comparison' : 'standalone' };
  }
  if (card.kind === 'needs' && (card.system || card.answered)) {
    throw appError(422, card.system ? 'a system needs card closes itself' : 'card is already answered');
  }
  if (input.action === 'keep-going' && card.kind !== 'needs') throw appError(400, 'keep going requires a needs card');
  // A question or offer takes one answer: a second press (a double tap, a stale tab) is not news for the lead.
  if (card.kind === 'question' || card.kind === 'offer') {
    if (input.action === 'answered' && card.kind !== 'question') throw appError(400, 'a typed answer requires a question card');
    if (card.answered) throw appError(422, 'card is already answered');
  }
  if (input.action === 'answered') {
    if (card.kind !== 'question') throw appError(400, 'a typed answer requires a question card');
    input = { ...input, value: typeof input.value === 'string' ? input.value.trim() : '' };
    if (!input.value) throw appError(400, 'a typed answer needs text');
  }
  if (input.action === 'start-thread') {
    if ((by && attribution !== 'project-lead') || card.kind !== 'done' || card.replaced
      || typeof input.value !== 'string' || ![...(card.can_do || []), ...(card.left_as_is || [])].includes(input.value)) {
      throw appError(400, 'start thread requires a row on a visible done card');
    }
  }
  const { recoveryHold, lead } = recoveryHoldTarget(thread);
  if (input.action === 'start-thread') {
    thread._done_row_presses ||= [];
    if (!thread._done_row_presses.some(item => item.card === card.id && item.text === input.value)) {
      const legacy = require('./cards.js').legacyDoneRowLookup(thread)(card, input.value);
      thread._done_row_presses.push({ card: card.id, text: input.value, ...(legacy ? { legacy: true } : {}) });
    }
  }
  if (card.kind === 'offer' && card.package && input.action === 'picked' && input.value === 'take it on as a package') {
    if (!require('./packages.js').canConvert(thread)) throw appError(422, 'this thread cannot become a package');
    thread.package = { created_at: new Date().toISOString(), rev: 0, confirmed_rev: null, items: [], finished_at: null };
    delete thread.pinned.deferred; delete thread.pinned.progress; delete thread.pinned.approval;
    for (const other of thread.cards) if (['question', 'approval', 'deferred'].includes(other.kind) && !other.answered && !other.replaced && !other.retracted_at) require('./cards.js').retractCard(other, 'app', 'Became a package');
  }
  if (card.kind === 'question' && input.action === 'picked' && thread.package && card.roadmap_rev === thread.package.rev && card.options.find(o => o.label === input.value)?.id === 'confirm') thread.package.confirmed_rev = card.roadmap_rev;
  const suffixes = {
    'keep-going': 'keep going',
    picked: `picked: ${input.value}`,
    answered: `answered: ${input.value}`,
    removed: `removed: ${input.value}`,
    talk: `talk about: ${input.value}`,
    'start-building': 'start building',
    'start-thread': `start thread about: ${input.value}`,
  };
  if (!(input.action in suffixes)) throw appError(400, 'unknown card press');
  const saveConsent = card.kind === 'question' && ['picked', 'answered'].includes(input.action)
    ? require('./follow-through-consent.js').pressConsent(thread, card, input) : null;
  if (!(card.kind === 'approval' && input.action === 'talk') && !(card.kind === 'deferred' && input.action === 'removed')) {
    card.answered = true;
    card.answered_at = new Date().toISOString();
    attribute();
    card.answered_action = input.action;
    card.answered_value = input.value ?? null;
  }
  // A needs card the user answers is closed by them, so it dims like a resolved one.
  if (card.kind === 'needs') {
    require('./cards.js').resolveCard(card, 'user', input.action === 'keep-going' ? 'Keep going' : 'Talking it over');
  }
  if (card.kind === 'approval' && input.action === 'start-building' && thread.pinned.approval?.id === card.id) {
    delete thread.pinned.approval;
    // Once building starts the idea list has done its job; it stays in the conversation.
    delete thread.pinned.idea;
  }
  if (input.action === 'start-building') {
    card._build_approved_at ||= new Date().toISOString();
    if (pressedRevision) card._plan_revision_pressed = pressedRevision;
    card._comparison_build = comparisonBuild;
  }
  // An answered offer leaves the pin; it stays in the conversation.
  if (card.kind === 'offer' && thread.pinned.offer?.id === card.id) delete thread.pinned.offer;
  const notice = `${prefix}[card ${card.id}] ${suffixes[input.action]}`;
  const enqueueOpts = recoveryHold ? { deliver: false } : {};
  if (card.review_stub && input.action === 'answered') {
    await hub.enqueue(thread, lead.name, notice, 'card', false, { ...enqueueOpts, followThrough: { card_id: card.id, choice: input.value }, onEnqueued: (message) => { card._review_answer = { option: card.review_stub.option, notification: message.id }; } });
  } else if (card.review_stub && input.action === 'picked') {
    const option = card.options.find(item => item.label === input.value);
    if (!option) throw appError(400, 'that is not one of the card options');
    await hub.enqueue(thread, lead.name, notice, 'card', false, { ...enqueueOpts, followThrough: { card_id: card.id, choice: input.value }, onEnqueued: (message) => { card._review_press = { option: option.id, notification: message.id }; } });
  } else if (saveConsent) await hub.enqueue(thread, lead.name, notice, 'card', false, { ...enqueueOpts, followThrough: { card_id: card.id, choice: input.value }, onEnqueued: saveConsent });
  else await hub.enqueue(thread, lead.name, notice, 'card', false, enqueueOpts);
  if (card.kind === 'question' && card.roadmap_rev !== undefined && thread.package) await require('./packages.js').recompute(hub, thread);
  return { queued: true, text: suffixes[input.action] };
}

async function dismiss(hub, id, cardId, options = {}) {
  const thread = await hub.thread(id);
  require('./handoff.js').refuseFrozen(hub, thread);
  const card = thread.cards.find((item) => item.id === cardId);
  const by = options?.by === 'project-lead' ? 'project-lead' : 'user';
  if (by === 'project-lead' && !(card?.kind === 'needs' && card.system)) {
    throw appError(403, 'only system needs cards can be dismissed by a project lead');
  }
  if (card?.kind === 'needs' && card.system) {
    if (card.answered || card.replaced) throw appError(422, 'card is already answered');
    if (card.reason === 'initialization_recovery' || card.init_submit_id) throw appError(422, 'Initialization recovery closes when the attempt settles');
    if (require('./card.js').blockingNeeds(thread, cardId)) throw appError(422, 'a session is waiting on this; it closes itself');
    const quiet = require('./quiet.js');
    const lead = card.reason === 'lead_restart' ? quiet.dismissibleRestartCardLead(thread, card) : null;
    if (card.reason === 'lead_restart' && !lead) {
      throw appError(422, 'This closes itself when the lead moves again');
    }
    require('./cards.js').resolveCard(card, by, 'Dismissed');
    if (lead) quiet.clear(thread, lead, 'dismissed', hub);
    if (by === 'project-lead') card.answered_by = 'project-lead';
    else thread.user_at = new Date().toISOString();
    await hub.save(thread);
    return { ok: true };
  }
  const found = require('./card.js').resolvable(thread, cardId);
  if (!found.ok) throw appError(found.reason === 'no such card in this thread' ? 404 : 422, found.reason);
  require('./cards.js').resolveCard(found.card, 'user', null);
  thread.user_at = new Date().toISOString();
  await hub.save(thread);
  // A dismissal is the user's answer, like a press: the live lead hears it so it stops waiting.
  const followRecovery = require('./project-follow-recovery.js');
  const recoveryHold = Boolean(thread.project_lead && (followRecovery.hasPendingRecovery(thread) || followRecovery.hasUncertainFollowUpdate(thread)));
  const lead = recoveryHold ? followRecovery.heldQueueTarget(thread) : currentLiveLead(thread);
  if (lead) await hub.enqueue(thread, lead.name, `[card ${cardId}] dismissed`, 'card', false, recoveryHold ? { deliver: false } : {});
  return { ok: true };
}

const sameCompletion = (a, b) => (!a && !b) || completion.sameSnapshot(a, b);

function legacyNeedBelongs(thread, selected, boundary, card, index) {
  const at = Date.parse(card.created_at || card.at) || 0;
  if (selected.source === 'import') {
    if (!at || at <= selected.at) return false;
    return !thread.cards.slice(0, index).some(c => c.kind === 'done' && !c.replaced && !c.retracted_at && (Date.parse(c.created_at || c.at) || 0) > selected.at);
  }
  const sourceIndex = thread.cards.indexOf(boundary?.card);
  if (sourceIndex < 0 || sourceIndex >= index || (at && selected.at && at < selected.at)) return false;
  return !thread.cards.slice(sourceIndex + 1, index).some(c => c.kind === 'done' && !c.replaced && !c.retracted_at);
}

async function observeMergeSnapshots(hub, thread, selected, pending) {
  const snapshots = [...(selected && !completion.sameSnapshot(thread._completion_sweeps?.[selected.identity]?.snapshot, selected) ? [selected] : []), ...pending];
  const urls = [...new Set(snapshots.flatMap(s => s.prs.map(p => p.pr_url)).filter(u => /^https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/pull\/\d+$/.test(u)))];
  const responses = await Promise.allSettled(urls.map(u => execFileAsync('gh', ['pr', 'view', u, '--json', 'state,headRefOid,statusCheckRollup'], { timeout: 15000 }).then(r => JSON.parse(r.stdout))));
  const observations = responses.flatMap((response, i) => {
    if (response.status !== 'fulfilled' || !['OPEN', 'CLOSED', 'MERGED'].includes(response.value?.state)) return [];
    const { state, headRefOid } = response.value;
    return [{ pr_url: urls[i], state, head: typeof headRefOid === 'string' ? headRefOid : undefined }];
  });
  const seenPaths = responses.flatMap((r, i) => {
    if (r.status !== 'fulfilled' || !Array.isArray(r.value?.statusCheckRollup) || !r.value.statusCheckRollup.length) return [];
    if (!multi.isMultiRepoThread(thread)) return [thread.project];
    return snapshots.flatMap(s => s.prs.filter(p => p.pr_url === urls[i]).map(p => multi.memberRepo(thread, p.repo)?.path).filter(Boolean));
  });
  if (seenPaths.length) await require('./settings.js').recordProjectCiSeen(hub, seenPaths).catch(() => {});
  return observations;
}

function applyCurrentMergeEffects(current, selected) {
  if (!status.activeProgress(current) && !status.activePostVerify(current) && current.pinned) delete current.pinned.progress;
  const boundary = status.doneBoundary(current);
  for (const card of require('./rounds.js').currentCards(current)) {
    const i = current.cards.indexOf(card);
    if (card.kind !== 'needs' || !card.auto_merge || card.answered || card.replaced || card.retracted_at) continue;
    const ownHead = boundary?.head || selected.prs[0]?.head;
    const headMatch = card.auto_merge_head && ownHead && card.auto_merge_head === ownHead;
    const legacy = !card.auto_merge_head && legacyNeedBelongs(current, selected, boundary, card, i);
    if (headMatch || legacy) require('./cards.js').resolveCard(card, 'app', 'Merged');
  }
}

function applyMergeObservations(current, canonical, selected, observations) {
  let changed = false, callback = false;
  const observedFor = snapshot => completion.scopedObservations(current, snapshot, observations);
  // Include snapshots queued while the GitHub requests were in flight.
  for (const earlier of [...completion.pending(current)]) {
    const seen = observedFor(earlier);
    if (!earlier.prs.some(p => seen.some(o => o.pr_url === p.pr_url))) continue;
    completion.record(current, earlier, seen);
    changed = true;
  }
  const latest = completion.canonical(current), watcher = completion.watchers(current)[0];
  if (selected && sameCompletion(canonical, latest) && sameCompletion(selected, watcher) && !completion.sameSnapshot(current._completion_sweeps?.[selected.identity]?.snapshot, selected)) {
    const seen = observedFor(selected);
    const result = completion.match(selected, seen);
    const primary = selected.prs.find(p => p.repo === current.multi_repo?.primary)?.pr_url || selected.prs[0]?.pr_url;
    const currentSource = sameCompletion(selected, latest);
    if (currentSource && multi.isMultiRepoThread(current) && selected.prs.every(p => seen.some(o => o.pr_url === p.pr_url))) {
      current.pr_states = Object.fromEntries(selected.prs.map(p => [p.pr_url, seen.find(o => o.pr_url === p.pr_url).state]));
      current.pr_states_head = status.doneBoundary(current)?.head;
      changed = true;
    }
    if (result.allRawMerged) {
      current._completion_pr_reports ||= {};
      if (current.merge_noticed_url) current._completion_pr_reports[current.merge_noticed_url] = true;
      const historicalRaw = current.cards.some(c => c.kind === 'merged' && !c.retracted_at && !c.replaced && c.pr_url === primary);
      callback = !current._completion_pr_reports[primary] && !historicalRaw;
      current._completion_pr_reports[primary] = true;
      current.merge_noticed_url = primary;
      current.merge_noticed_at = new Date().toISOString();
      changed = true;
    }
    let verdict = result;
    if (currentSource) {
      if (selected.prs.some(p => seen.some(o => o.pr_url === p.pr_url))) {
        verdict = completion.record(current, selected, seen) || result;
        changed = true;
      }
    }
    if (verdict.merged) {
      if (!completion.historicalCard(current, selected)) require('./cards.js').addCard(current, { kind: 'merged', title: 'Pull request merged', pr_url: primary, ...(multi.isMultiRepoThread(current) ? { prs: selected.prs } : {}), completion_identity: selected.identity }, { system: true });
      if (currentSource) applyCurrentMergeEffects(current, selected);
      if (result.allRawMerged) {
        current._completion_sweeps ||= {};
        current._completion_sweeps[selected.identity] = { snapshot: selected, merged: true };
      }
      changed = true;
    } else if (result.conflict) {
      current._completion_sweeps ||= {};
      current._completion_sweeps[selected.identity] = { snapshot: selected, conflict: true };
      changed = true;
    }
  }
  return { changed, callback };
}

async function applyMergeUnderLock(hub, thread, canonical, selected, observations) {
  return hub.withThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    if (special(current) || (current.archived && !current.package_of)) return false;
    const { changed, callback } = applyMergeObservations(current, canonical, selected, observations);
    if (changed) await hub.save(current);
    return callback;
  });
}

async function pollMerged(hub) {
  const work = require('./thread-work.js');
  const eligible = (await work.snapshotsFor(hub, 'merge_watch')).filter(t => !special(t) && (!t.archived || t.package_of))
    .map(thread => ({ thread, canonical: completion.canonical(thread), selected: completion.watchers(thread)[0], pending: completion.pending(thread) }))
    .filter(({ thread, selected, pending }) => (selected && !completion.sameSnapshot(thread._completion_sweeps?.[selected.identity]?.snapshot, selected)) || pending.length);
  let next = 0;
  async function worker() {
    while (next < eligible.length) {
      const { thread, canonical, selected, pending } = eligible[next++];
      try {
        const observations = await observeMergeSnapshots(hub, thread, selected, pending);
        const callback = await applyMergeUnderLock(hub, thread, canonical, selected, observations);
        if (callback) await require('./packages.js').memberEvent(hub, thread.id, 'merged', { force: true });
      } catch {
        // An unavailable GitHub or a changed thread can be retried on the next sweep.
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, eligible.length) }, worker));
  const packages = require('./packages.js');
  for (const coordinator of (await work.snapshotsFor(hub, 'package_merge_watch')).filter(t => packages.ownedHere(t) && !t.archived && !special(t) && t.package?.repository)) {
    const repository = coordinator.package.repository.replace(/^github\.com\//, '');
    const unmerged = [];
    for (const i of coordinator.package.items.filter(i => i.thread && !i.merged_url)) {
      // The projection keeps handed_off; a missing member reads as null, as the scan's map did.
      const member = hub.pollingThread ? await hub.pollingThread(i.thread).catch(() => null) : await hub.thread(i.thread).catch(() => null);
      if (!packages.ownedHere(member)) unmerged.push(i);
    }
    if (!unmerged.length) continue;
    try {
      const date = (coordinator.package.created_at || coordinator.created_at).slice(0, 10);
      const result = await execFileAsync('gh', ['pr', 'list', '--repo', repository, '--state', 'merged', '--search', `merged:>=${date}`, '--limit', '1000', '--json', 'url,headRefName'], { timeout: 15000, maxBuffer: 4 * 1024 * 1024 });
      const rows = JSON.parse(result.stdout);
      for (const item of unmerged) {
        try {
        const url = rows.find(row => matches(row.headRefName, item.thread))?.url;
        if (!url) continue;
        await hub.withThread(coordinator.id, async () => {
          const current = await hub.thread(coordinator.id);
          const currentItem = current.package?.items.find(i => i.id === item.id && i.thread === item.thread);
          const member = await hub.thread(item.thread).catch(() => null);
          if (!packages.ownedHere(current) || current.archived || special(current) || !currentItem || currentItem.merged_url || packages.ownedHere(member)) return;
          currentItem.merged_url = url;
          await hub.save(current);
          await packages.notify(hub, current, `${currentItem.title} merged`);
          await packages.recompute(hub, current);
        });
        } catch { /* Retry changed records on the next sweep. */ }
      }
    } catch { /* Retry unavailable GitHub or changed records on the next sweep. */ }
  }
}

async function pollWaiting(hub) {
  for (const listedThread of await require('./thread-work.js').snapshotsFor(hub, 'waiting_on_parent')) {
    await hub.withThread(listedThread.id, async () => {
      const thread = await hub.thread(listedThread.id);
    // Every stub that builds on an unmerged parent is watched, opened or not: leaving it alone
    // is waiting, and it shows "ready" once the parent's pull request merges.
    if (!thread.depends_on_parent || thread.ready || thread.archived || thread.sessions.length || !thread.parent) return;
    const parent = await hub.thread(thread.parent).catch(() => null);
    if (!parent?.branch) return;
    const rounds = require('./rounds.js');
    const parentRound = rounds.builtOn(parent, thread);
    if (parentRound.n !== rounds.number(parent)) {
      if (parentRound.prs?.length) { thread.waiting_on_parent = false; thread.ready = true; await hub.save(thread); }
      return;
    }
    try {
      if (multi.isMultiRepoThread(parent)) {
        const urls = require('./handoff.js').donePrs(parent);
        if (!urls.length) return;
        const states = await Promise.all(urls.map(url => execFileAsync('gh', ['pr', 'view', url, '--json', 'state'], { timeout: 15000 }).then(r => JSON.parse(r.stdout).state)));
        if (states.every(state => state === 'MERGED')) { thread.waiting_on_parent = false; thread.ready = true; await hub.save(thread); }
        return;
      }
      const result = await execFileAsync('gh', [
        'pr', 'list', '--head', parent.branch, '--state', 'merged', '--json', 'number',
      ], { cwd: thread.project }); // gh has no -C: it runs in the project's clone
      if (JSON.parse(result.stdout).length) {
        thread.waiting_on_parent = false;
        thread.ready = true;
        await hub.save(thread);
      }
    } catch {
      // A missing gh binary or an unavailable remote leaves the stub waiting.
    }
    });
  }
}

async function setVerification(hub, id, level) {
  const settings = require('./settings.js');
  const verification = level === 'default' ? null : level;
  if (verification !== null && verification !== '' && !settings.VERIFICATION_LEVELS.includes(verification)) {
    throw appError(400, 'invalid verification level');
  }
  return hub.withThread(id, async () => {
    const thread = await hub.thread(id);
    const handoff = require('./handoff.js');
    if (special(thread) || thread.archived || handoff.frozen(hub, thread)) throw appError(422, 'verification cannot be changed for this thread');
    if (await require('./views.js').readStatusLocked(hub, thread, { mutable: true }) === 'verifying' || (thread.sessions || []).some(s => s.role === 'verifier' && s.live === true)) {
      throw appError(422, "can't change verification while verification is running");
    }
    const config = await settings.load(hub);
    const before = settings.effectiveVerification(thread, config);
    thread.verification = verification || null;
    thread.updated_at = new Date().toISOString();
    const effective = settings.effectiveVerification(thread, config);
    if (before !== effective) {
      const notice = `[wc:from app] Verification level changed to ${effective} (${thread.verification ? 'override' : 'project default'}).`;
      for (const session of (thread.sessions || []).filter(s => s.live && ['lead', 'sub-lead'].includes(s.role) && s.purpose !== 'planning')) {
        await require('./sessions.js').enqueue(hub, thread, session.name, notice, 'app', false, { save: false, deliver: false });
      }
    }
    await hub.save(thread);
    if (before !== effective) {
      for (const session of (thread.sessions || []).filter(s => s.live && ['lead', 'sub-lead'].includes(s.role))) {
        await require('./sessions.js').deliver(hub, thread, session);
      }
    }
    return { verification: thread.verification, project_verification: settings.projectVerificationFor(config, thread.project), effective_verification: effective, verification_locked: false };
  });
}

function parseBases(threadOrMembers, base) {
  if (base == null) return {};
  if (!Array.isArray(base)) throw appError(400, 'base must be an array');
  const members = Array.isArray(threadOrMembers) ? threadOrMembers : threadOrMembers?.multi_repo?.repos;
  const result = Object.create(null);
  for (const item of base) {
    if (typeof item !== 'string') throw appError(400, 'invalid base');
    const separator = item.indexOf(':');
    const alias = separator < 0 ? 'primary' : item.slice(0, separator);
    const branch = separator < 0 ? item : item.slice(separator + 1);
    if (members ? separator < 0 || !members.some(member => member.alias === alias) : separator >= 0) throw appError(400, 'invalid base repository');
    if (Object.hasOwn(result, alias)) throw appError(400, 'duplicate base repository');
    const problem = require('../../machine/lib/branches.js').nameProblem(branch);
    if (problem) throw appError(400, problem.message);
    Object.defineProperty(result, alias, { value: branch, enumerable: true, writable: true, configurable: true });
  }
  return { ...result };
}

module.exports = {
  baseBranchField,
  holdForBase,
  baseFallback,
  publicBases,
  publishBases,
  retryBase,
  parseBases,
  resolveThreadBases,
  defaultProjectTools,
  emptyThread,
  archive,
  archivedDocument,
  archivedGraph,
  archivedHtml,
  checkProject,
  createStub,
  stubCommits,
  createThread,
  firstStartQueueTarget,
  dismiss,
  setVerification,
  openStub,
  isUnopenedStub,
  isUnlinkedPackageStub,
  assertPackageMemberStartAllowed,
  stubParts,
  joinStubContext,
  updateStub,
  pollWaiting,
  pollMerged,
  press,
  publicSession,
  restartLead,
  recordRestartLead,
  resolveStoppedRestartQuotaPool,
  buildRestartContext,
  restartContextState,
  filterLeadQueueItems,
  migrateEndedLeadQueues,
  threadBySession,
};

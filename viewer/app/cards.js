'use strict';
const rounds = require('./rounds.js');
const { savedBranch } = require('./branch-name.js');
const { idOnly } = require('../../machine/lib/thread-branch.js');

// Spec "How the app reads and drives a session" and protocol/app/cards.md.
const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs/promises');
const { execFile } = require('node:child_process');
const execFileAsync = require('node:util').promisify(execFile);
const { appError, refusal } = require('./state.js');
const { special } = require('./assistant.js');
const { resolvable, retractable, truncateTitle, validate, reviewOptionMatches, reviewStubDetails } = require('./card.js');
const { DESIGNER_FEEDBACK_MARKER, resolveLeadRecipient, isEligibleDesignerFeedback, currentLiveLead } = require('./lead-recipient.js');

const REPLAY = Symbol('replay');
const ASSISTANT_REFUSED_CARDS = new Set(['title', 'artifact', 'diagram', 'offer', 'idea', 'deferred', 'approval', 'progress', 'done', 'package_done', 'check', 'stub', 'sudo', 'command', 'reach', 'linear_create', 'private_secret', 'disposition']);
const PROJECT_LEAD_CARDS = new Set(['question', 'needs', 'resolve', 'retract', 'file', 'image']);
const SINGLETONS = new Set(['offer', 'idea', 'deferred', 'progress']);

// Spec §1 "The permit card": the hub's own checks on a pull request the lead wants to push to.
const PR_URL = /^https:\/\/github\.com\/([^/\s]+)\/([^/\s]+)\/pull\/\d+$/;
const repoOf = (url) => { const m = PR_URL.exec(String(url || '')); return m ? `${m[1]}/${m[2]}`.toLowerCase() : null; };

// Checks 7 and 8, synchronous so the press can run them and assign in one step.
function permitConflict(thread, others, url, headRefName, multiMachines = new Set()) {
  const mine = repoOf(url);
  const other = others.find((item) => item.id !== thread.id && !item.archived && (
    (item.project === thread.project && item.branch === headRefName)
    || (item.multi_repo?.repos?.some(r => ((multiMachines.has(item.id) && r.path === thread.project) || (mine && r.origin_slug?.toLowerCase() === mine)) && item.branch === headRefName))
    || (item.target_pr && mine && repoOf(item.target_pr.url) === mine && item.target_pr.head_branch === headRefName)));
  if (other) return `that branch belongs to the thread "${other.title}" on this hub`;
  return thread.target_pr ? `this thread already has an OK for ${thread.target_pr.url}` : null;
}

async function permitContext(hub, thread) {
  const registry = await hub.machines();
  const names = new Set([...Object.keys(registry), 'hub', thread.machine]);
  const resolved = new Map(await Promise.all([...names].map(async name => [name, await hub.state.resolveMachine(registry, name)])));
  const others = await hub.pollingThreads(), mine = resolved.get(thread.machine);
  const multiMachines = new Set(others.filter(item => item.multi_repo && mine && resolved.get(item.machine) === mine).map(item => item.id));
  return { others, multiMachines };
}

async function checkPermit(hub, thread, card) {
  const refuse = (reason) => { throw appError(422, reason); };
  if (!PR_URL.test(card.pr_url)) refuse('the pull request link is not a GitHub pull request');
  let view;
  try {
    const result = await execFileAsync('gh', ['pr', 'view', card.pr_url, '--json', 'number,title,state,author,headRefName,baseRefName,isCrossRepository,isDraft'], { timeout: 15000 });
    view = JSON.parse(result.stdout);
    if (!view || typeof view !== 'object' || Array.isArray(view)) throw new Error('invalid response');
  } catch (error) {
    const stderr = String(error.stderr || '');
    if (/authentication|gh auth login|HTTP 401|HTTP 403|HTTP 404|Could not resolve to/i.test(stderr)) refuse(`the app's GitHub login can't read this pull request: ${stderr.split(/\r?\n/)[0]}`);
    refuse("couldn't reach GitHub to check the pull request; try again in a minute");
  }
  if (view.state !== 'OPEN') refuse('that pull request is closed');
  if (view.isCrossRepository) refuse("that pull request comes from a fork; pushing to forks isn't supported yet");
  if (view.isDraft) refuse('that pull request is a draft; ask the author to mark it ready first');
  if (thread.default_branch && view.baseRefName !== thread.default_branch) refuse(`that pull request targets ${view.baseRefName}, not ${thread.default_branch}`);
  if (view.headRefName === thread.branch) refuse("that is this thread's own branch");
  const { others, multiMachines } = await permitContext(hub, thread);
  const conflict = permitConflict(thread, others, card.pr_url, view.headRefName, multiMachines);
  if (conflict) refuse(conflict);
  if (rounds.currentCards(thread).some((item) => item.kind === 'permit' && !item.answered && !item.retracted_at)) refuse('a permit request is already open');
  return { pr_number: view.number, pr_title: view.title, pr_author: view.author?.login ?? '', head_branch: view.headRefName };
}

function addCard(thread, card, meta = {}) {
  const at = new Date().toISOString();
  const record = {
    ...card,
    id: meta.deliveryId || crypto.randomUUID(),
    session: meta.session || null,
    at,
    created_at: at,
    answered: false,
    system: Boolean(meta.system),
  };
  if (card.kind === 'post_verify') record.state = 'running';
  if (SINGLETONS.has(card.kind)) {
    const old = [...rounds.currentCards(thread)].reverse().find((item) => item.kind === card.kind && !item.replaced && !item.retracted_at);
    const leadWithSublead = (meta.role === 'lead' || (thread.sessions || []).some((session) => session.name === meta.session && session.role === 'lead'))
      && rounds.currentSessions(thread).some((session) => session.role === 'sub-lead' && session.live && session.purpose !== 'planning');
    if (card.kind === 'progress' && (card.stage === undefined || card.stage === 'build')
        && old && (old.stage === undefined || old.stage === 'build') && Array.isArray(old.tasks)
        && card.tasks === undefined && leadWithSublead) {
      record.done = old.done;
      record.total = old.total;
      record.machines = [...old.machines];
      record.tasks = old.tasks.map((task) => ({ ...task }));
    }
    if (card.kind === 'progress' && card.stage === 'verify' && card.gaps === undefined && leadWithSublead
        && old && old.stage === 'verify' && old.pass === card.pass && old.phase === card.phase && Array.isArray(old.gaps)) {
      record.gaps = old.gaps.map((gap) => ({ ...gap }));
      if (old.found !== undefined) record.found = old.found;
      if (old.fixed !== undefined) record.fixed = old.fixed;
    }
    // An answered offer is history: a second offer leaves it in the conversation.
    if (old && !old.saved && !(card.kind === 'offer' && old.answered)) old.replaced = true;
    thread.pinned[card.kind] = record;
  }
  if (card.kind === 'approval') {
    const old = [...rounds.currentCards(thread)].reverse().find((item) => item.kind === 'approval' && !item.replaced && !item.answered && !item.retracted_at);
    if (old) old.replaced = true;
    thread.pinned.approval = record;
  }
  if (card.kind === 'done') delete thread.pinned.progress;
  if (card.kind === 'done' && Array.isArray(card.prs)) {
    thread.pr_states = {};
    if (card.head) thread.pr_states_head = card.head;
  }
  thread.cards.push(record);
  return record;
}

function resolveCard(card, by, note) {
  const at = new Date().toISOString();
  card.answered = true;
  card.answered_at = at;
  if (card.kind === 'post_verify') card.state = 'finished';
  card.resolved_by = by;
  card.resolved_note = note || null;
  card.resolved_at = at;
}

function retractCard(card, by, note) {
  const at = new Date().toISOString();
  card.answered = true;
  card.answered_at = at;
  card.retracted_by = by;
  card.retracted_note = note;
  card.retracted_at = at;
}

function currentDone(thread) {
  const imported = rounds.imported(thread);
  return [...rounds.currentCards(thread)].reverse().find((card) => card.kind === 'done' && !card.retracted_at && !card.replaced
    && (!imported?.at || Date.parse(card.created_at || card.at) > Date.parse(imported.at)));
}

function deferredForStub(thread, done, stub) {
  if (!done || !stub.depends_on_parent || stub.adds_to) return null;
  const cards = rounds.cardsOf(thread, rounds.forCard(thread, done));
  const doneIndex = cards.indexOf(done);
  const deferred = cards.slice(0, doneIndex).findLast(card =>
    card.kind === 'deferred' && !card.retracted_at && !card.replaced);
  return deferred?.locked === true && deferred.mode === 'two-part' && deferred.bullets?.length ? deferred : null;
}

function ownsDeferredStub(thread, done, stub, deferred, slug) {
  if (!deferred || !slug) return false;
  const doneIndex = thread.cards.indexOf(done);
  const prefix = `Two-part follow-up for plan ${slug}.`;
  return stub.summary.startsWith(prefix)
    && stub.summary.includes(`docs/plans/${slug}/PLAN.md`)
    && (stub.summary.includes(savedBranch(thread)) || stub.summary.includes(idOnly(thread.id)))
    && deferred.bullets.every(item => stub.summary.includes(item.text))
    && !thread.cards.slice(doneIndex + 1).some(card => card.kind === 'stub' && card.thread_id
      && card.depends_on_parent && !card.adds_to && card.summary?.startsWith(prefix));
}

function visibleDone(card) {
  return card.kind === 'done' && !card.retracted_at && !card.replaced;
}

// Match complete row occurrences, excluding a shorter row embedded in another row.
function summaryHasRow(summary, text, rows) {
  if (typeof summary !== 'string') return false;
  for (let pos = summary.indexOf(text); pos !== -1; pos = summary.indexOf(text, pos + 1)) {
    const end = pos + text.length;
    if ((pos && /[\p{L}\p{N}]/u.test(summary[pos - 1]) && /[\p{L}\p{N}]/u.test(text[0]))
      || (end < summary.length && /[\p{L}\p{N}]/u.test(summary[end]) && /[\p{L}\p{N}]/u.test(text[text.length - 1]))) continue;
    const embedded = rows.some(row => row !== text && row.includes(text) && (() => {
      for (let at = summary.indexOf(row); at !== -1; at = summary.indexOf(row, at + 1)) {
        if (at <= pos && at + row.length >= end) return true;
      }
      return false;
    })());
    if (!embedded) return true;
  }
  return false;
}

// Build the trusted notification index lazily and at most once per card admission.
function legacyDoneRowLookup(thread) {
  let notices;
  return (done, text) => {
    if (done.answered && done.answered_action === 'start-thread' && done.answered_value === text && !done.answered_by) return true;
    if (!notices) {
      notices = new Set();
      const collect = item => {
        if (item.source !== 'card' || typeof item.text !== 'string') return;
        const match = /^(?:\[wc:(?:assistant|project-lead)\] )?\[card ([^\]]+)\] start thread about: ([\s\S]*)$/.exec(item.text);
        if (match) notices.add(JSON.stringify([match[1], match[2]]));
      };
      for (const item of thread.sent || []) collect(item);
      for (const queue of Object.values(thread.queues || {})) for (const item of queue) collect(item);
      for (const session of thread.sessions || []) for (const item of session.queue || []) collect(item);
    }
    return notices.has(JSON.stringify([done.id, text]));
  };
}

function doneRowPress(thread, done, text, legacyPress) {
  if (!done || (!done.can_do?.includes(text) && !done.left_as_is?.includes(text))) return null;
  const saved = thread._done_row_presses?.find(item => item.card === done.id && item.text === text);
  if (saved && !saved.legacy) return saved.used ? null : saved;
  if (saved?.used || (!saved && !legacyPress(done, text))) return null;
  const doneIndex = thread.cards.indexOf(done);
  // Only an older press makes an ambiguous child summary evidence of replay.
  const existing = thread.cards.slice(doneIndex + 1).some(card =>
    card.kind === 'stub' && card.thread_id && !card.adds_to
    && summaryHasRow(card.summary, text, [...(done.can_do || []), ...(done.left_as_is || [])]));
  if (existing) return null;
  if (saved) return saved.used ? null : saved;
  return { card: done.id, text, legacy: true };
}

// A build result is the sub-lead's saved verified-build claim. Bind the exact
// missed commits to it and to the approval under which the lead started that build.
async function buildHandoff(hub, thread, session, stub) {
  const binding = stub.build_handoff;
  const cards = rounds.currentCards(thread);
  const approval = cards.find(c => c.id === binding.approval && c.kind === 'approval'
    && c.answered === true && c.answered_action === 'start-building' && !c.answered_by && !c.retracted_at && !c.replaced);
  const result = cards.find(c => c.id === binding.result && c.kind === 'result' && c.task === 'build' && c.outcome === 'done');
  const builder = result && rounds.currentSessions(thread).find(s => s.name === result.session && s.role === 'sub-lead' && s.purpose !== 'planning');
  const starter = builder && (thread.sessions || []).find(s => s.name === builder.started_by && s.role === 'lead');
  const approvalTime = card => Date.parse(card._build_approved_at || (thread.sent || []).find(item =>
    item.to === starter?.name && item.source === 'card' && item.text?.endsWith(`[card ${card.id}] start building`))?.at);
  const approvedAt = approval ? approvalTime(approval) : NaN;
  const startAt = Date.parse(builder?.created_at), resultAt = Date.parse(result?.created_at || result?.at);
  if (!approval || !result || !builder || !starter || !Number.isFinite(approvedAt) || !Number.isFinite(startAt)
    || !Number.isFinite(resultAt) || approvedAt > startAt || startAt > resultAt || cards.indexOf(approval) >= cards.indexOf(result)
    || currentDone(thread) || rounds.imported(thread)?.stage === 'done'
    || thread.sessions.findLast(s => s.live && s.role === 'lead') !== session
    || (thread._build_handoffs || []).some(item => item.approval === approval.id || item.result === result.id)) return false;
  // Do not attach an old approval to a build started under a newer accepted one.
  if (cards.some(c => {
    if (c.kind !== 'approval' || c.id === approval.id || c.answered !== true || c.answered_action !== 'start-building') return false;
    const at = approvalTime(c);
    return at > approvedAt && at <= startAt;
  })) return false;
  const sha = value => typeof value === 'string' && /^[0-9a-f]{40}$/.test(value);
  let builds;
  if (require('./multi-repo.js').isMultiRepoThread(thread)) {
    const members = new Set(thread.multi_repo.repos.map(repo => repo.alias));
    const aliases = result.commits && Object.keys(result.commits).sort();
    if (result.commit !== undefined || !aliases?.length || !aliases.every(alias => members.has(alias) && sha(result.commits[alias]))) return false;
    builds = aliases.map(alias => ({ ...thread.multi_repo.repos.find(repo => repo.alias === alias), head: result.commits[alias] }));
  } else {
    if (!stub.depends_on_parent || result.commits !== undefined || !sha(result.commit)) return false;
    builds = [{ path: thread.project, worktree: thread.worktree, default_branch: thread.default_branch, head: result.commit }];
  }
  if (!Array.isArray(stub.commits) || await require('./remote-plan.js').isRemote(hub, thread)) return false;
  let matched = 0;
  try {
    for (const build of builds) {
      if (!build.worktree || !path.isAbsolute(build.worktree) || !build.default_branch || !thread.branch) return false;
      const cwd = await fs.realpath(build.worktree);
      const run = async (program, args) => (await execFileAsync(program, args, { cwd, timeout: 15000, maxBuffer: 1024 * 1024, env: { ...process.env, GIT_NO_REPLACE_OBJECTS: '1' } })).stdout.trim();
      if (await fs.realpath(await run('git', ['rev-parse', '--show-toplevel'])) !== cwd) return false;
      if (await run('git', ['rev-parse', '--is-shallow-repository']) !== 'false') return false;
      const origin = require('../../machine/lib/projects.js').parseGitHubRepo(await run('git', ['remote', 'get-url', 'origin']));
      if (!origin || (build.origin_slug && origin.slug !== build.origin_slug.toLowerCase())) return false;
      const prs = JSON.parse(await run('gh', ['pr', 'list', '--repo', origin.slug, '--head', thread.branch, '--state', 'all', '--limit', '100', '--json', 'url']));
      if (!Array.isArray(prs) || prs.length !== 1) return false;
      const match = PR_URL.exec(prs[0]?.url || '');
      if (!match || `${match[1]}/${match[2]}`.toLowerCase() !== origin.slug) return false;
      const number = prs[0].url.match(/\/(\d+)$/)[1];
      const pr = JSON.parse(await run('gh', ['api', `repos/${origin.slug}/pulls/${number}`]));
      const observedHead = pr?.head?.sha, base = pr?.base?.sha;
      if (pr?.head?.ref !== thread.branch || pr.base?.ref !== build.default_branch
        || pr.head?.repo?.full_name?.toLowerCase() !== origin.slug || pr.base?.repo?.full_name?.toLowerCase() !== origin.slug
        || !sha(observedHead) || !sha(base)) return false;
      const prefix = build.alias ? `${build.alias}:` : '';
      const supplied = build.alias ? stub.commits.filter(id => id.startsWith(prefix)) : stub.commits;
      if (build.alias && pr.state === 'open' && pr.merged === false && observedHead === build.head && !supplied.length) continue;
      if (pr.merged !== true || pr.state !== 'closed') return false;
      await run('git', ['merge-base', observedHead, build.head]);
      const commits = await run('git', ['rev-list', '--reverse', '--topo-order', '--no-merges', build.head, `^${observedHead}`, `^${base}`]);
      const ids = commits ? commits.split('\n') : [];
      if (ids.length !== supplied.length || ids.some((id, index) => !sha(id) || `${prefix}${id}` !== supplied[index])) return false;
      matched += ids.length;
    }
  } catch { return false; }
  return matched > 0 && matched === stub.commits.length;
}

async function artifactFallback(plan, name, ext) {
  try { await fs.stat(path.join(plan, 'graphs', `${name}${ext}`)); return false; }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  try { await fs.stat(path.join(plan, 'artifacts', `${name}${ext}`)); return true; }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}

async function acceptCard(hub, payload, doneHead, doneDeadline, observations, authenticatedMachine) {
  let pendingClosing = null, decidedBranch = false;
  const result = await hub.updateThread(payload.thread_id, async (thread) => {
    const session = hub.session(thread, payload.session);
    if (thread.project_lead) await require('./project-lead.js').checkCurrent(hub, thread);
    if (special(thread)) {
      const refused = thread.project_lead ? !PROJECT_LEAD_CARDS.has(payload.kind) : ASSISTANT_REFUSED_CARDS.has(payload.kind);
      if (refused) throw (payload.kind === 'done' ? appError : refusal)(422, `${thread.project_lead ? 'a project lead' : 'the assistant'} doesn't post ${payload.kind}`);
    }
    require('./handoff.js').refuseFrozen(hub, thread);
    if (thread.archived) throw appError(409, 'thread is archived');
    if (['command', 'sudo'].includes(payload.kind) && require('./round-start.js').pending(thread)) throw appError(409, 'a new round is starting');
    if (payload.kind === 'done' && require('./base-switch.js').pendingAny(thread)) throw appError(409, require('./base-switch.js').refusal(thread));
    thread.delivered_ids ||= [];
    const comparisonWorker = session.role === 'worker' && session.comparison_build?.mode === 'comparison' && payload.kind === 'result' && payload.outcome === 'done';
    if (!comparisonWorker && payload.delivery_id && (thread.delivered_ids.includes(payload.delivery_id) || thread.cards.some((card) => card.id === payload.delivery_id))) {
      const failed = thread.cards.find(card => card.id === payload.delivery_id && card.kind === 'message' && card.delivery_error);
      if (failed) throw appError(422, failed.delivery_error);
      const pending = thread._peer_outbox?.find(item => item.id === payload.delivery_id);
      if (pending) {
        const card = thread.cards.find(item => item.id === pending.id);
        if (card?.kind === 'message' && card.session === session.name && payload.kind === 'message'
            && card.to === payload.to && card.text === payload.text && !!card.asks === !!payload.asks)
          return { card, targetThread: pending.target };
        throw appError(409, 'conflicting cross-thread delivery');
      }
      const repeat = (thread.follow_through || []).find(record => record.workflow?.repeat_link?.delivery_id === payload.delivery_id)?.workflow.repeat_link;
      if (repeat) return { replay: { ok: true, id: repeat.card } };
      const original = thread.cards.find(card => card.id === payload.delivery_id && card.kind === 'stub' && card.thread_id && !card.adds_to);
      const child = original && await hub.thread(original.thread_id).catch(() => null);
      return child?._proposal ? { card: original } : { replay: { ok: true, duplicate: true, id: payload.delivery_id } };
    }
    if (payload.kind !== 'lesson' && require('./succession.js').gateClosed(session)) throw appError(409, 'Lead initialization is still gated: finish the context-only turn first.');
    const {
      session: ignoredSession,
      thread_id: ignoredThread,
      delivery_id: ignoredDelivery,
      follow_update_submit_id: followUpdateSubmitId,
      ...input
    } = payload;
    if (thread.project_lead) {
      const scope = require('./project-follow-delivery.js').followTurnScope(thread, session.name, followUpdateSubmitId);
      if (scope.fenced) {
        if (scope.mode !== 'delegated') {
          throw (payload.kind === 'done' ? appError : refusal)(409, 'a follow-update turn may not post cards');
        }
        if (!['question', 'needs', 'resolve', 'retract'].includes(payload.kind)) {
          throw (payload.kind === 'done' ? appError : refusal)(409, 'a delegated follow-update turn may only post question, needs, resolve, or retract cards');
        }
        // A scheduled run that went quiet changes nothing more, cards included (S4).
        if (scope.run?.quiet) throw (payload.kind === 'done' ? appError : refusal)(403, 'follow update turns are read-only');
      }
    }
    if (comparisonWorker) delete input.comparison;
    if (payload.kind === 'lesson' && typeof input.for === 'string' && !['lead', 'sub-lead', 'worker', 'mapper'].includes(session.role)) {
      throw refusal(422, `a ${session.role} may not save lessons for ${input.for}s`);
    }
    const checked = validate(payload.kind, input, session.role, { machine: true });
    if (!checked.ok) throw (payload.kind === 'done' ? appError : refusal)(payload.kind === 'lesson' ? 400 : 422, checked.reason);
    let comparisonReservation;
    if (comparisonWorker) {
      if (!authenticatedMachine || payload.delivery_id !== authenticatedMachine.id) throw appError(409, 'comparison result identity rejected');
      comparisonReservation = require('./comparison-results.js').reserveWorker(thread, session, checked.card, authenticatedMachine);
      if (comparisonReservation.replay) return { replay: { ok: true, duplicate: true, id: comparisonReservation.entry.id } };
    }
    if (session.role === 'sub-lead' && checked.card.kind === 'progress' && (!checked.card.stage || checked.card.stage === 'build')) {
      const previous = thread.pinned.progress;
      if (previous?.stage === 'verify') return { replay: { ok: true, id: previous.id } };
      const currentBuild = previous && (!previous.stage || previous.stage === 'build') ? previous : null;
      if (currentBuild) checked.card.choice_waiting = currentBuild.choice_waiting;
      if (!checked.card.machines.length) checked.card.machines = currentBuild?.machines.length
        ? currentBuild.machines : [thread.machine];
      const fields = ['done', 'total', 'tasks', 'machines', 'choice_waiting'];
      if (currentBuild && fields.every(field => JSON.stringify(checked.card[field]) === JSON.stringify(currentBuild[field]))) {
        return { replay: { ok: true, id: currentBuild.id } };
      }
    }
    const planning = require('./planning.js');
    if (planning.is(session)) {
      if (checked.card.kind !== 'result') throw (payload.kind === 'done' ? appError : refusal)(422, `a planning assignment may not post ${checked.card.kind}; it posts only its planning result`);
      const accepted = planning.acceptResult(hub, thread, session, checked.card, payload.delivery_id);
      if (accepted.card) require('./quiet.js').clear(thread, session, 'result', hub);
      if (payload.delivery_id) thread.delivered_ids = [...thread.delivered_ids, payload.delivery_id].slice(-500);
      return accepted;
    } else if (checked.card.kind === 'result' && checked.card.task === 'planning') {
      throw refusal(422, 'only a planning assignment may report task planning');
    }
    // Both run under the thread lock, so a draft cannot claim the slot once approval opens.
    if (checked.card.kind === 'approval' && rounds.currentSessions(thread).some((item) => planning.is(item) && item.live)) {
      throw refusal(422, 'stop the planning assignment and wait for it to settle before asking for approval');
    }
    const activePostVerify = c => c.kind === 'post_verify' && c.state === 'running' && !c.answered && !c.retracted_at;
    if (checked.card.kind === 'post_verify') {
      const multi = require('./multi-repo.js').isMultiRepoThread(thread);
      if (!multi && checked.card.commits) throw appError(422, 'post_verify commits is only supported on multi-repo threads');
      if (multi && checked.card.head) throw appError(422, 'post_verify head is only supported on single-repo threads');
      if (multi) {
        const aliases = thread.multi_repo.repos.map(r => r.alias).sort();
        if (JSON.stringify(Object.keys(checked.card.commits).sort()) !== JSON.stringify(aliases)) throw appError(422, 'post_verify commits must name every repository in the thread');
      }
      if (rounds.currentCards(thread).some(activePostVerify)) throw appError(422, 'post-verification is already running');
    }
    if (checked.card.kind === 'done') {
      if (rounds.currentCards(thread).some(activePostVerify)) throw appError(422, 'post-verification is still running; finish or skip it before posting done');
      const cards = rounds.currentCards(thread);
      const previous = cards.findLastIndex(c => c.kind === 'done' && !c.retracted_at);
      const pv = cards.slice(previous + 1).findLast(c => c.kind === 'post_verify' && !c.retracted_at);
      if (pv && ['finished', 'skipped'].includes(pv.state) && (checked.card.prs ? checked.card.prs.every(pr => pv.commits?.[pr.repo] === pr.head) : pv.head === checked.card.head)) { checked.card.post_verify_card = pv.id; checked.card.post_verify_state = pv.state; }
      if (!thread.package_of && !thread.package && !cards.some(c => c.kind === 'done')) {
        const deferred = cards.findLast(c => c.kind === 'deferred' && !c.retracted_at && !c.replaced);
        if (deferred?.locked && deferred.mode === 'two-part' && deferred.bullets?.length) checked.card._save_deferred = deferred.id;
      }
      const multi = require('./multi-repo.js').isMultiRepoThread(thread);
      if (multi !== Boolean(checked.card.prs)) throw appError(422, multi ? 'prs required for multi-repo threads' : 'prs is only supported on multi-repo threads');
      if (multi) checked.card.head = doneHead;
    }

    if (checked.card.kind === 'lesson') {
      const lesson = await require('./settings.js').applyLesson(hub, checked.card, session.role, thread.project, thread.id);
      if (!lesson.changed) return { card: { ok: true, lesson: lesson.id }, targetName: null };
      checked.card.lesson = lesson.id;
      checked.card.snapshot = lesson.snapshot;
    }

    if (checked.card.passes_on !== undefined && !thread.cards.some((item) => item.id === checked.card.passes_on && item.kind === 'message' && item.asks === true)) {
      throw appError(422, 'passes_on names no question in this thread');
    }

    // Register the plan before a card can expose its iframe.
    if (['artifact', 'diagram'].includes(checked.card.kind)) {
      const card = checked.card;
      const plan = path.join(require('./multi-repo.js').primaryRepo(thread).worktree || require('./multi-repo.js').primaryRepo(thread).path, 'docs', 'plans', card.plan);
      if (hub.registerPlan) await hub.registerPlan(plan);
      if (card.kind === 'diagram') {
        const ext = ['html', 'mockup'].includes(card.format) ? '.html' : '.json';
        if (await artifactFallback(plan, card.graph, ext)) {
          card.kind = 'artifact'; card.artifact = card.graph; delete card.graph;
        }
      }
      if ((!card.format || card.format === 'graph') && hub.registerGraph) {
        await hub.registerGraph(path.join(plan, card.kind === 'artifact' ? 'artifacts' : 'graphs', `${card.artifact || card.graph}.json`));
      }
    }

    if (checked.card.kind === 'image' && checked.card.mockup) {
      thread.slug ||= await require('./views.js').discoverSlug(thread, hub);
      if (!thread.slug) throw appError(422, 'this thread has no plan for a mockup');
      const plan = path.join(require('./multi-repo.js').primaryRepo(thread).worktree || require('./multi-repo.js').primaryRepo(thread).path, 'docs', 'plans', thread.slug);
      if (hub.registerPlan) await hub.registerPlan(plan);
      let mockup = checked.card.mockup;
      if (mockup.graph && await artifactFallback(plan, mockup.graph, '.html')) {
        mockup = checked.card.mockup = { artifact: mockup.graph, width: mockup.width, height: mockup.height };
      }
      const dir = mockup.artifact ? 'artifacts' : 'graphs';
      const folder = path.join(plan, dir);
      const file = path.join(folder, `${mockup.artifact || mockup.graph}.html`);
      let realFolder, realFile, stat;
      try {
        realFolder = await fs.realpath(folder);
        realFile = await fs.realpath(file);
        stat = await fs.stat(realFile);
      } catch { throw appError(422, 'mockup file does not exist'); }
      if (!realFile.startsWith(realFolder + path.sep)) throw appError(422, `mockup file must be inside the ${dir} directory`);
      if (!stat.isFile()) throw appError(422, 'mockup file is not a regular file');
      if (stat.size > 2 * 1024 * 1024) throw appError(422, 'mockup file exceeds 2 MiB');
    }

    // A card that carries out a recorded decision is checked before it has any effect.
    const workflowDecision = checked.card.decision;
    let linkWorkflow = null;
    if (checked.card.decision) {
      linkWorkflow = await require('./follow-through-consent.js').prepareWorkflowCard(thread, session, checked.card);
      delete checked.card.decision;
    }

    if (checked.card.kind === 'resolve') {
      // A resolve is an instruction, never a card: it marks its target and is not stored.
      const found = resolvable(thread, checked.card.card, 'lead');
      if (!found.ok) throw appError(422, found.reason);
      if (require('./follow-through-consent.js').entryFor(thread, found.card.id)) throw appError(422, 'a consent card can only be answered on that card');
      resolveCard(found.card, session.name, checked.card.note);
      // A card closed while the lead is idle (a queued card arriving late) can release a wait.
      require('./follow-through.js').wake(hub, thread);
      if (payload.delivery_id) thread.delivered_ids = [...thread.delivered_ids, payload.delivery_id].slice(-500);
      return { card: { ok: true, resolved: found.card.id }, targetName: null };
    }

    if (checked.card.kind === 'disposition') {
      // Like resolve, an instruction about a record and never a card.
      await require('./follow-through-consent.js').applyDisposition(hub, thread, session, checked.card);
      if (payload.delivery_id) thread.delivered_ids = [...thread.delivered_ids, payload.delivery_id].slice(-500);
      return { card: { ok: true }, targetName: null };
    }

    if (checked.card.kind === 'retract') {
      const found = retractable(thread, checked.card.card);
      if (!found.ok) throw appError(422, found.reason);
      const target = found.card;
      if (target.kind === 'deferred' && target.saved) throw appError(422, 'A saved list cannot be retracted.');
      if (target.kind === 'sudo') {
        if (target.state !== 'waiting') throw appError(422, `the sudo request is already ${target.state}`);
        let status;
        try { status = await hub.client.sudoCancel(thread.machine, target.request_id); } catch {}
        if (!validSudoStatus(status)) throw appError(422, `couldn't reach ${thread.machine} to cancel the sudo request; try again`);
        if (status.state !== 'declined') throw appError(422, `the sudo request is already ${status.state}`);
        target.state = 'declined';
      }
      if (target.kind === 'command') {
        if (target.state !== 'waiting') throw appError(422, `the command is already ${target.state}`);
        target.state = 'declined';
      }
      if (target.kind === 'private_secret') {
        const admissionId = require('./private-secrets.js').markCancelIntentLocked(hub, thread, target, { retract: true, by: session.name, note: checked.card.note });
        if (thread.pinned[target.kind]?.id === target.id) delete thread.pinned[target.kind];
        if (payload.delivery_id) thread.delivered_ids = [...thread.delivered_ids, payload.delivery_id].slice(-500);
        return { card: { ok: true, retracted: target.id }, targetName: null, _privateSecretCancel: admissionId };
      }
      retractCard(target, session.name, checked.card.note);
      require('./follow-through.js').wake(hub, thread);
      if (thread.pinned[target.kind]?.id === target.id) delete thread.pinned[target.kind];
      if (payload.delivery_id) thread.delivered_ids = [...thread.delivered_ids, payload.delivery_id].slice(-500);
      return { card: { ok: true, retracted: target.id }, targetName: null };
    }

    if (checked.card.kind === 'title') {
      thread.title = truncateTitle(checked.card.title, 80);
      decidedBranch = require('./branch-name.js').decide(thread, thread.title);
      if (payload.delivery_id) thread.delivered_ids = [...thread.delivered_ids, payload.delivery_id].slice(-500);
      return { card: { ok: true, title: thread.title }, targetName: null };
    }

    if (checked.card.kind === 'offer') {
      if (checked.card.package && !require('./packages.js').canConvert(thread)) throw appError(422, 'this thread cannot become a package');
      const offers = rounds.currentCards(thread).filter((item) => item.kind === 'offer' && Boolean(item.package) === Boolean(checked.card.package));
      if (offers.length > 1 || (offers.length === 1 && offers[0].answered_value !== 'keep talking first' && !offers[0].retracted_at)) {
        throw appError(422, 'the offer was already asked');
      }
    }

    if (checked.card.kind === 'package_done') {
      if (!thread.package?.finished_at) throw appError(422, 'this package is not finished; refresh package status');
      if (checked.card.finished_at !== thread.package.finished_at) throw appError(422, 'package finish has changed; refresh package status and try again');
      pendingClosing = checked.card.finished_at;
    }

    if (checked.card.kind === 'check') {
      const done = currentDone(thread);
      if (!done) throw appError(422, 'post the done card first');
      if (done.head !== checked.card.head) throw appError(422, 'check head must match the latest done card');
      if (rounds.cardsOf(thread, rounds.forCard(thread, done)).some((item) => item.kind === 'check' && !item.retracted_at && item.head === checked.card.head)) throw appError(422, 'this done card already has a check card');
    }

    if (checked.card.kind === 'sudo') {
      // The request_id → card id index is written in the same save as the card itself.
      thread.sudo_index ||= {};
      if (Object.hasOwn(thread.sudo_index, checked.card.request_id)) throw appError(422, 'that sudo request already has a card');
    }

    if (checked.card.kind === 'reach') {
      if (rounds.currentCards(thread).some(item => item.kind === 'reach' && !item.answered && !item.retracted_at)) throw appError(422, 'a reach request is already open');
      const peers = require('./peers.js');
      const { target, reason } = await peers.reachTarget(hub, thread, checked.card.thread);
      if (reason) throw appError(422, reason);
      if (target.project === thread.project) throw appError(422, 'already in your project; no OK needed');
      if (peers.linked(thread, target)) throw appError(422, 'already allowed');
      const targetName = peers.threadName(target);
      Object.assign(checked.card, { target_title: targetName, target_project: target.project, title: `Let this lead talk to ${targetName}?` });
    }

    if (checked.card.kind === 'permit' && require('./multi-repo.js').isMultiRepoThread(thread)) throw appError(422, 'permit is only supported on single-repo threads');
    if (checked.card.kind === 'permit') Object.assign(checked.card, await checkPermit(hub, thread, checked.card));

    const helperRecovery = require('./helper-recovery.js');
    const sameThreadRecipient = checked.card.kind === 'message'
      && thread.sessions.find(item => item.name === resolveLeadRecipient(thread, checked.card.to));
    if (helperRecovery.helper(sameThreadRecipient) && !sameThreadRecipient.live && !helperRecovery.terminal(sameThreadRecipient)) {
      const roster = await hub.call(thread.machine, '/v1/sessions', 'GET').catch(() => null);
      const remote = helperRecovery.exactObservation(thread, sameThreadRecipient, roster);
      if (remote?.running === false) {
        if (remote.end_reason) sameThreadRecipient.end_reason = remote.end_reason;
        helperRecovery.capture(thread, sameThreadRecipient, helperRecovery.rosterProof(sameThreadRecipient, remote));
      }
    }
    if (helperRecovery.terminal(sameThreadRecipient)) {
      return { refusalStatus: 409, refusal: `Cannot send a message to ${sameThreadRecipient.name}. That helper has ended.` };
    }
    let crossThread = null;
    if (checked.card.kind === 'message' && !thread.sessions.some((item) => item.name === checked.card.to) && session.role === 'lead') {
      const peers = require('./peers.js');
      let match = null;
      try { match = await require('./threads.js').threadBySession(hub, checked.card.to); }
      catch (error) { if (error?.status !== 404) throw error; }
      if (!match || !match.sessions.some((s) => s.name === checked.card.to && s.role === 'lead')) throw appError(422, 'no lead by that name');
      const target = await hub.state.thread(match.id);
      if (target.project_lead) throw appError(422, await require('./project-lead.js').inboundRefusal(hub));
      if (!(await peers.sameMachine(hub, await hub.machines(), thread.machine, target.machine))) throw appError(422, 'that lead is on another machine');
      if (target.archived) throw appError(422, 'that thread is archived');
      if (require('./handoff.js').frozen(hub, target)) throw appError(422, 'that thread was handed off');
      if (target.project !== thread.project && !peers.linked(thread, target)) throw appError(422, 'that lead is in another project; ask the user with a reach card first');
      const { PAIR_LIMIT, PAIR_WINDOW_MS, append } = require('./peer-log.js');
      const now = new Date().toISOString(), since = Date.parse(thread.user_at) || 0;
      const paused = Date.parse(thread.peer_pauses?.[target.id]) > since;
      const count = (thread.peer_log || []).filter(item => item.direction === 'sent' && item.thread === target.id && Date.parse(item.at) > since && Date.parse(item.at) > Date.now() - PAIR_WINDOW_MS).length;
      if (paused || count >= PAIR_LIMIT) {
        const title = peers.threadName(target);
        if (!paused) {
          thread.peer_pauses ||= {}; thread.peer_pauses[target.id] = now;
          append(thread, { at: now, thread: target.id, title, session: checked.card.to, direction: 'limit', text: '' });
        }
        return { refusal: `message limit reached with ${title}: 20 messages within an hour; messaging that thread is paused until the user writes in this thread` };
      }
      crossThread = target.id;
      checked.peerTitle = peers.threadName(target);
    }

    if (checked.card.kind === 'question' && checked.card.review_stub && thread.sessions.findLast(item => item.live && item.role === 'lead') !== session) {
      throw appError(409, 'the current lead must offer the review choice');
    }
    if (checked.card.kind === 'question' && checked.card.review_stub) await require('./follow-through-consent.js').prepareReviewCard(hub, thread, checked.card);
    if (checked.card.kind === 'question' && checked.card.mockups) {
      const admitted = require('./gallery-approval.js').admit(thread, checked.card, session);
      if (admitted) return admitted;
    }
    let reviewApproval = null, pressedDone = null;
    if (checked.card.kind === 'stub' && checked.card.review_approval) {
      const question = thread.cards.find(item => item.id === checked.card.review_approval && item.kind === 'question');
      const approval = question?.review_stub;
      const press = question?._review_press;
      const details = reviewStubDetails(checked.card);
      const author = thread.sessions.find(item => item.name === question?.session);
      const option = question?.options?.find(item => question.answered_action === 'answered' ? item.id === approval?.option : item.label === question.answered_value);
      const decision = workflowDecision;
      const picked = question?.answered === true && question.answered_action === 'picked';
      // A card the hub stamped saved its scope itself; an older one needs the exact fields in its visible option.
      const visibleScope = approval && (question._review_scope_saved === true ? option?.id === approval.option : reviewOptionMatches(approval.type, option, approval.stub));
      const recorded = picked && visibleScope && details === reviewStubDetails(approval.stub)
        && press?.notification && press.option === approval.option && option?.id === press.option;
      const typedRecord = decision && require('./follow-through.js').find(thread, decision.record);
      const typedConsent = typedRecord && require('./follow-through-consent.js').consentOf(thread, typedRecord);
      const typed = question?.answered_action === 'answered' && approval && visibleScope && details === reviewStubDetails(approval.stub)
        && question._review_answer?.option === approval.option && typedRecord?.card_id === question.id
        && typedConsent?.action === 'follow-up' && typedConsent.option === approval.option && Boolean(linkWorkflow);
      // An old question has no private press record. Its saved answer and visible option
      // can establish the same exact scope, but only when every child detail is explicit.
      const legacy = !approval && picked
        && question.options?.filter(item => item.label === question.answered_value).length === 1
        && ['split', 'replacement'].some(type => reviewOptionMatches(type, option, checked.card));
      const priorChild = question && thread.cards.slice(thread.cards.indexOf(question) + 1).some(item =>
        item.kind === 'stub' && item.thread_id && !item.adds_to && reviewStubDetails(item) === details);
      if (thread.sessions.findLast(item => item.live && item.role === 'lead') !== session || author?.role !== 'lead'
        || question?.retracted_at || question?.replaced || question?._review_child || priorChild || !(legacy || recorded || typed)) {
        throw appError(422, picked && (!approval || !visibleScope)
          ? 'The saved choice does not establish an unused exact follow-up. Preserve the pending work and clarify its title, summary, dependency, commits and group before proceeding.'
          : 'that review approval has no unused matching press and stub');
      }
      if (checked.card.group && !question._review_group_id) throw appError(422, 'the original group identity was not saved; offer fresh scope before placing this follow-up');
      reviewApproval = question;
      delete checked.card.review_approval;
    }
    let handoff = null;
    if (checked.card.kind === 'stub' && checked.card.build_handoff) {
      if (!require('./follow-through.js').eligible(thread, session) || !await buildHandoff(hub, thread, session, checked.card)) {
        throw appError(422, 'that build handoff has no unused matching build or missed-merge evidence');
      }
      handoff = checked.card.build_handoff;
      delete checked.card.build_handoff;
    }
    if (checked.card.kind === 'stub' && !linkWorkflow && !handoff && !reviewApproval && require('./follow-through.js').eligible(thread, session)) {
      const stub = checked.card;
      const row = stub.done_row;
      let press = null;
      const legacyPress = legacyDoneRowLookup(thread);
      // Legacy queued requests contain no binding. Infer only an unambiguous saved press
      // whose row exactly matches the title, never an approval from the stub text alone.
      if (row) {
        const done = thread.cards.find(card => card.id === row.card && visibleDone(card));
        press = doneRowPress(thread, done, row.text, legacyPress);
        if (!press || stub.adds_to || !stub.summary.includes(row.text)) {
          throw appError(422, 'that done row has no unused matching press');
        }
      } else if (!stub.adds_to && stub.summary.includes(stub.title)) {
        const candidates = thread.cards.filter(visibleDone)
          .map(card => doneRowPress(thread, card, stub.title, legacyPress)).filter(Boolean);
        if (candidates.length === 1) press = candidates[0];
      }
      if (press) {
        if (thread.sessions.findLast(item => item.live && item.role === 'lead') !== session) {
          throw appError(409, 'the current lead must carry out the done row press');
        }
        if (press.legacy) {
          delete press.legacy;
          (thread._done_row_presses ||= []).push(press);
        }
        press.used = true;
        pressedDone = press.card;
        delete stub.done_row;
      } else {
        const done = currentDone(thread);
        const deferred = deferredForStub(thread, done, stub);
        const slug = deferred && (thread.slug || await require('./views.js').discoverSlug(thread, hub).catch(() => null));
        if (deferred?.saved && ownsDeferredStub(thread, done, stub, deferred, slug)) throw appError(422, 'Keep the two-part list in this thread for a later round instead of posting a follow-up.');
        const sent = thread.sent || [];
        const queued = Object.values(thread.queues || {}).flat();
        const tracked = thread.follow_through || [];
        const chat = tracked.some(record => record.kind === 'chat') || sent.some(item => {
          if (item.source !== 'user' || item.restart_context || item.auto_group || item.linear_setup) return false;
          const record = tracked.find(r => r.input_id && r.input_id === item.queue_id);
          return !record || record.kind === 'chat';
        }) || queued.some(item => {
          if (item.source !== 'user' || item.restart_context || item.auto_group || item.linear_setup || item.follow?.kind === 'first') return false;
          const record = tracked.find(r => r.input_id && r.input_id === item.id);
          return !record || record.kind === 'chat';
        });
        const review = rounds.currentCards(thread).some(item => item.kind === 'question' && item.review_stub);
        if ((done || rounds.imported(thread)?.stage === 'done' || chat || review) && !ownsDeferredStub(thread, done, stub, deferred, slug)) {
          if (review) throw appError(422, 'this follow-up needs its linked review approval or another saved authorization');
          throw appError(422, 'a follow-up needs the linked affirmative decision for this request');
        }
      }
    } else if (checked.card.kind === 'stub' && checked.card.done_row) {
      throw appError(422, 'that done row has no unused matching press');
    }

    if (checked.card.kind === 'stub' && checked.card.adds_to !== undefined) {
      const peers = require('./peers.js');
      await hub.withThread(checked.card.adds_to, async () => {
        let target;
        try { target = await hub.thread(checked.card.adds_to); }
        catch (error) { if (error.status === 404) throw appError(422, 'no such stub'); throw error; }
        if (!target.stub || target.project !== thread.project || !(await peers.sameMachine(hub, await hub.machines(), thread.machine, target.machine))) throw appError(422, 'no such stub');
        await require('./follow-up-children.js').assertPublished(hub, target);
        if (!peers.candidateStub(hub, target)) throw appError(422, 'that stub is archived, handed off or finished');
        if (target.package_of || (target.sessions || []).length) throw appError(422, 'that stub has started; post your own stub');
        const label = checked.card.duplicate ? 'Also came up in' : 'Added from';
        await require('./stub-append.js').appendLocked(hub, target, { title: peers.threadName(thread), date: new Date().toISOString().slice(0, 10), text: checked.card.summary, label });
        Object.assign(checked.card, { thread_id: target.id, target_title: peers.threadName(target) });
      });
    }

    if (checked.card.kind === 'done' && doneDeadline) {
      if (Date.now() >= doneDeadline) throw appError(422, 'timed out checking pull requests on GitHub; try again');
      const latest = currentDone(thread);
      const fields = ['title', 'can_do', 'left_as_is', 'prs', 'note', 'verified', 'verification'];
      const normalized = value => JSON.stringify(fields.map(key => key === 'prs' && Array.isArray(value.prs) ? value.prs.map(({ repo, pr_url, head }) => [repo, pr_url, head]) : value[key] ?? null));
      if (latest && normalized(latest) === normalized(checked.card)) {
        const replacement = thread.package_of
          && checked.card.post_verify_card
          && checked.card.post_verify_card !== latest.post_verify_card
          && require('./package-completion.js').isReopenedForDone(thread, checked.card.post_verify_card);
        if (!replacement) return { replay: { id: latest.id, kind: 'done', head: latest.head } };
      }
    }
    const completions = require('./completion-merges.js');
    const previousCompletion = checked.card.kind === 'done' ? completions.canonical(thread) : null;
    if (previousCompletion?.usable && !completions.isMerged(thread, previousCompletion) && !completions.evidence(thread, previousCompletion)?.anyMismatch) {
      thread._completion_pending ||= [];
      if (!thread._completion_pending.some(p => completions.sameSnapshot(p, previousCompletion))) thread._completion_pending.push(previousCompletion);
    }
    if (checked.card.kind === 'done' && observations) for (const queued of [...completions.pending(thread)]) completions.record(thread, queued, observations);
    // The proof and record binding stay in follow-through state, never on the card.
    let linkConsent = null;
    if (checked.card.consent) {
      linkConsent = await require('./follow-through-consent.js').prepareConsentCard(hub, thread, session, checked.card);
      delete checked.card.consent;
    }
    // An approval on a delegated thread is bound to the committed plan revision shown with it.
    const planRevision = checked.card.kind === 'approval' ? await planning.captureRevision(hub, thread) : null;
    // A follow-up builds on the round of the card it came from, which may have ended since.
    if (checked.card.kind === 'stub' && !checked.card.adds_to) {
      const about = pressedDone ? { id: pressedDone } : reviewApproval;
      const n = about ? rounds.forCard(thread, about)
        : workflowDecision && require('./follow-through-consent.js').originRound(thread, require('./follow-through.js').find(thread, workflowDecision.record));
      if (n && n !== rounds.number(thread)) checked.card.parent_round = n;
    }
    // A separately approved repeat links the original effect, never a second public card.
    if (checked.card.kind === 'stub' && workflowDecision && !checked.card.adds_to) {
      const consent = require('./follow-through-consent.js');
      const record = require('./follow-through.js').find(thread, workflowDecision.record);
      const scope = record && consent.entryFor(thread, record.card_id)?.offer.scope;
      if (scope?.op === 'open' && scope.repeat_of) {
        const evidence = await consent.repeatEvidence(hub, thread, scope.proposal, record.id);
        if (evidence.state === 'blocked') throw appError(409, `repeat blocked: ${evidence.reason}`);
        if (evidence.state === 'published' || evidence.state === 'recoverable') {
          if (evidence.state === 'recoverable') {
            consent.assertScopedStub(evidence.original, checked.card);
            await require('./follow-up-children.js').firstEffect(hub, thread, { ...checked.card }, scope.proposal, evidence.reservation);
          }
          let original = thread.cards.find(item => item.id === evidence.card);
          if (!original && evidence.reservation) {
            const first = (thread.follow_through || []).find(item => item.id === evidence.reservation.decision_id);
            const source = thread.cards.find(item => consent.proposalOf(thread, item) === scope.proposal && item.review_stub);
            original = addCard(thread, { ...checked.card, thread_id: evidence.child }, {
              session: first?.lead || source?.session || session.name, role: session.role, deliveryId: evidence.card,
            });
            if (source) source._review_child = original.id;
            if (first?.workflow) (first.workflow.cards ||= []).push(original.id);
          }
          if (!original || original.thread_id !== evidence.child) throw appError(409, 'repeat original card is unavailable');
          record.workflow.repeat_link = { card: original.id, child: evidence.child, proof: workflowDecision.proof, digest: consent.scopeDigest(scope), delivery_id: payload.delivery_id || null };
          if (payload.delivery_id) thread.delivered_ids = [...thread.delivered_ids, payload.delivery_id].slice(-500);
          return { replay: { ok: true, id: original.id } };
        }
        if (scope.stub.group_name && !scope.stub.group_id) throw appError(422, 'the original group identity was not saved; offer fresh scope');
      }
    }
    // Reserve only after the decision and review authorization above have been checked.
    let childReservation = null, childProposal = null;
    if (checked.card.kind === 'stub' && !checked.card.adds_to) {
      const consent = require('./follow-through-consent.js');
      const record = workflowDecision && require('./follow-through.js').find(thread, workflowDecision.record);
      const scope = record && consent.entryFor(thread, record.card_id)?.offer.scope;
      const source = reviewApproval || (record && thread.cards.find(item => item.id === record.card_id));
      childProposal = scope?.op === 'open' ? scope.proposal : (reviewApproval ? consent.proposalOf(thread, reviewApproval) : null);
      if (childProposal) {
        const groupId = scope?.op === 'open' ? scope.stub.group_id : (source._review_group_id || null);
        const decisionId = workflowDecision?.record || source.id;
        childReservation = await require('./follow-up-children.js').reserve(hub, thread, childProposal, groupId, payload.delivery_id, decisionId);
      }
    }
    const stored = ['image', 'file'].includes(checked.card.kind) ? { ...checked.card, file: path.basename(checked.card.path) } : checked.card;
    const saveDeferred = checked.card._save_deferred;
    delete checked.card._save_deferred;
    const card = addCard(thread, ['sudo', 'command'].includes(checked.card.kind) ? { ...stored, state: 'waiting' } : stored, { session: session.name, role: session.role, deliveryId: childReservation?.card_id || comparisonReservation?.entry.id || payload.delivery_id });
    if (saveDeferred) thread.cards.find(c => c.id === saveDeferred).saved = 'open';
    if (planRevision) card._plan_revision = planRevision;
    if (crossThread) require('./peer-log.js').reserve(thread, card, crossThread);
    if (crossThread) require('./peer-log.js').append(thread, { at: card.at, thread: crossThread, title: checked.peerTitle, session: card.to, direction: 'sent', text: card.text, ...(card.asks === true ? { question: card.id } : {}) });
    if (card.kind === 'done') {
      const snapshot = completions.canonical(thread);
      if (snapshot && observations) completions.record(thread, snapshot, observations);
      for (const needs of rounds.currentCards(thread)) if (needs.kind === 'needs' && needs.auto_merge === true && !needs.answered && needs.auto_merge_head !== card.head) resolveCard(needs, 'app', 'Replaced by a newer version');
    }
    if (['approval', 'done'].includes(card.kind)) planning.closeAll(thread, 'superseded');
    if (card.kind === 'sudo') thread.sudo_index[card.request_id] = card.id;
    linkConsent?.(card);
    linkWorkflow?.(card);
    // A plain status message mid-task is not a reply the starter can act on: only a question or a result
    // clears the debt. A finished agent answering a follow-up has nothing left to do, so any message does.
    if ((card.kind === 'message' && (card.asks === true || session.finished === true)) || card.kind === 'result') { session.owes_reply = false; require('./quiet.js').reset(thread, session); }
    // A live agent waiting on someone other than its starter (a worker's question to the lead) still
    // counts as work its starter is waiting on; the next message delivered to it clears this.
    if (card.kind === 'message' && card.asks === true && card.to !== session.started_by && session.finished !== true) session.awaiting_answer = true;
    if (card.kind === 'result') delete session.awaiting_answer;
    if (card.kind === 'question' && card.passes_on) require('./quiet.js').passedToUser(hub, thread, card);
    let targetName = null;
    if (card.kind === 'message' && !crossThread) {
      const target = hub.session(thread, resolveLeadRecipient(thread, card.to));
      target.queue ||= [];
      const message = {
        text: `[wc:from ${session.name}] ${card.asks === true ? `[question ${card.id}] ` : ''}${card.text}`,
        source: 'session',
        _helper_card_id: card.id,
        _message_sender: { name: session.name, session_instance: session.session_instance || null },
        at: new Date().toISOString(),
        ...(target.role === 'designer' ? { [DESIGNER_FEEDBACK_MARKER]: isEligibleDesignerFeedback(thread, session, target) } : {}),
      };
      target.queue.push(message);
      const starter = thread.sessions.find(item => item.name === target.started_by);
      const inheritedLead = starter?.role === 'lead' && session.name === currentLiveLead(thread)?.name;
      if (target.started_by === session.name || inheritedLead) require('./quiet.js').revive(hub, thread, target);
      thread.queues[target.name] = target.queue;
      targetName = target.name;
    }
    if (card.kind === 'result') {
      require('./quiet.js').clear(thread, session, 'result', hub);
      delete session._carry_on_at;
      session.finished = true;
      session._finished_at = card.created_at;
      delete session._working_after_finish;
      if (session.started_by) {
        const target = hub.session(thread, resolveLeadRecipient(thread, session.started_by));
        target.queue ||= [];
        const buildResult = session.role === 'sub-lead' && target.role === 'lead' && card.task === 'build' && card.outcome === 'done'
          && (card.commit || card.commits);
        const comparisonNotice = comparisonReservation ? `\n\nComparison result ${card.id} in cohort ${comparisonReservation.entry.binding.acceptance_id}.` : '';
        target.queue.push({ text: `[wc:from ${session.name}] result${buildResult ? ` [build-result-card ${card.id}]` : ''}${session.role === 'designer' && card.task === 'mockups' ? ` [result-card ${card.id}]` : ''}${card.commit ? ` (commit ${card.commit})` : ''}${card.commits ? ` (commits: ${Object.entries(card.commits).map(([alias, sha]) => `${alias}=${sha}`).join(', ')})` : ''}: ${card.summary}${comparisonNotice}`, source: 'result', _helper_card_id: card.id, _message_sender: { name: session.name, session_instance: session.session_instance || null }, at: new Date().toISOString(), ...(comparisonReservation ? { private_comparison_report: true } : {}) });
        thread.queues[target.name] = target.queue;
        helperRecovery.capture(thread, target);
        targetName = target.name;
      }
    }
    if (card.kind === 'stub' && !card.adds_to) {
      const child = childReservation
        ? await require('./follow-up-children.js').firstEffect(hub, thread, card, childProposal, childReservation)
        : await hub.createStub(thread, card);
      card.thread_id = child.id;
      if (reviewApproval) reviewApproval._review_child = card.id;
      if (handoff) (thread._build_handoffs ||= []).push({ ...handoff, card: card.id });
    }
    if (payload.delivery_id) thread.delivered_ids = [...thread.delivered_ids, payload.delivery_id].slice(-500);
    // The card, queue and durable delivery id commit together. Delivery happens afterwards:
    // a dead target must not turn a valid card into a rejected one.
    return { card, targetName, ...(crossThread ? { targetThread: crossThread, senderTitle: require('./peers.js').threadName(thread) } : {}) };
  }, payload.kind === 'package_done' ? {
    beforeCommit: async (_thread, previous) => {
      if (pendingClosing !== null) await require('./packages.js').assertClosing(hub, previous, pendingClosing);
    },
  } : undefined);
  require('./round-start.js').wake(hub, payload.thread_id);
  if (decidedBranch) hub.trackDelivery(() => require('./branch-name.js').settle(hub, payload.thread_id));
  if (result.refusal) throw appError(result.refusalStatus || 422, result.refusal);
  if (result.replay) return Object.defineProperty(result.replay, REPLAY, { value: true });
  if (result._privateSecretCancel) {
    return { ...result.card, _privateSecretCancel: result._privateSecretCancel };
  }
  if (result.card?.kind === 'check') require('./auto-merge.js').afterCheck(hub, payload.thread_id, result.card.id);
  if (result.targetName) {
    const thread = await hub.thread(payload.thread_id);
    await hub.deliver(thread, result.targetName);
  }
  if (result.targetThread) return { card: result.card, targetThread: result.targetThread, senderTitle: result.senderTitle };
  return result.card;
}

const SUDO_STATES = ['running', 'ran', 'declined', 'expired', 'failed'];
const SUDO_RANK = { waiting: 0, running: 1, ran: 2, declined: 2, expired: 2, failed: 2 };

// Spec "One state handler in the hub": every sudo card state change goes through here. It
// ignores `waiting` and any state not newer than the card's, sets the state and result, and on
// the card's first terminal state queues exactly one message to the lead, in the same save.
// The caller holds the thread's lock. Returns true when the card changed.
async function applySudoState(hub, thread, requestId, status) {
  const cardId = thread.sudo_index?.[requestId];
  const card = cardId && thread.cards.find((item) => item.id === cardId && item.kind === 'sudo');
  if (!card) throw appError(409, 'unknown sudo request');
  const next = status && SUDO_RANK[status.state];
  if (!next || next <= (SUDO_RANK[card.state] ?? 0)) return false;
  card.state = status.state;
  if (next === 1) {
    await hub.save(thread);
    return true;
  }
  for (const key of ['exit_code', 'output', 'truncated', 'reason']) {
    if (status[key] !== undefined && status[key] !== null) card[key] = status[key];
  }
  const leads = thread.sessions.filter((item) => item.role === 'lead');
  const lead = currentLiveLead(thread) || leads.find((item) => item.name === card.session && !item.succession_candidate && !item.succession_failed) || [...leads].reverse().find((item) => !item.succession_candidate && !item.succession_failed);
  // After Archive the outcome is evidence on the card only: nothing is sent to a lead.
  if (!lead || thread.archived) {
    await hub.save(thread);
    return true;
  }
  const line = {
    ran: `sudo ran: exit ${card.exit_code}\n${card.output || ''}`,
    declined: 'declined',
    expired: 'sudo expired',
    failed: `sudo failed: ${card.reason || 'no reason given'}`,
  }[status.state];
  await hub.enqueue(thread, lead.name, `[card ${card.id}] ${line}`, 'card');
  return true;
}

function validSudoStatus(body) {
  const optional = (value, check) => value === undefined || value === null || check(value);
  return Boolean(body && typeof body === 'object' && !Array.isArray(body)
    && SUDO_STATES.includes(body.state)
    && optional(body.exit_code, Number.isInteger)
    && optional(body.output, (value) => typeof value === 'string')
    && optional(body.truncated, (value) => typeof value === 'boolean')
    && optional(body.reason, (value) => typeof value === 'string')
    && (body.state !== 'ran' || Number.isInteger(body.exit_code)));
}

// POST /api/machine/sudo-outcome: find the thread by request_id and apply the state.
async function sudoOutcome(hub, body) {
  if (!body || typeof body.request_id !== 'string' || !/^[0-9a-f]{32}$/.test(body.request_id)
    || typeof body.delivery_id !== 'string' || !body.delivery_id || !validSudoStatus(body)) {
    throw appError(400, 'invalid sudo outcome');
  }
  const owner = (await hub.allThreads()).find((item) => item.sudo_index && Object.hasOwn(item.sudo_index, body.request_id));
  if (!owner) throw appError(409, 'unknown sudo request');
  return hub.withThread(owner.id, async () => {
    const thread = await hub.thread(owner.id);
    return { ok: true, changed: await applySudoState(hub, thread, body.request_id, body) };
  });
}

const COMMAND_RANK = { waiting: 0, starting: 1, running: 2, ran: 3, declined: 3, failed: 3, expired: 3, cancelled: 3 };
const COMMAND_TERMINAL_STATES = new Set(['ran', 'declined', 'failed', 'expired', 'cancelled']);

function isCommandExpired(card, expiryMinutes, now = Date.now()) {
  const createdMs = Date.parse(card.created_at);
  return expiryMinutes > 0 && card.kind === 'command' && card.state === 'waiting' && !card.replaced && !card.retracted_at && Number.isFinite(createdMs) && now - createdMs >= expiryMinutes * 60_000;
}

function terminalSafe(text) {
  return text.replace(/\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][\s\S]*?(?:\x07|\x1b\\)/g, '')
    .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, (char) => {
      const n = char.charCodeAt(0);
      if (n === 13) return '\\r';
      return n >= 128 ? `\\u00${n.toString(16).padStart(2, '0')}` : `\\x${n.toString(16).padStart(2, '0')}`;
    });
}

async function applyCommandState(hub, thread, cardId, status) {
  const card = thread.cards.find((item) => item.id === cardId && item.kind === 'command');
  if (!card) throw appError(409, 'unknown command card');
  const currentRank = COMMAND_RANK[card.state] ?? 0;
  if (status?.state === 'running') {
    if (currentRank > COMMAND_RANK.running) return false;
    let changed = currentRank < COMMAND_RANK.running;
    if (changed) card.state = 'running';
    if (status.cancelling === true && !card.cancelling) { card.cancelling = true; changed = true; }
    if (typeof status.output === 'string') {
      const output = terminalSafe(status.output);
      if (card.output !== output) { card.output = output; changed = true; }
    }
    if (typeof status.truncated === 'boolean' && card.truncated !== status.truncated) { card.truncated = status.truncated; changed = true; }
    if (changed) await hub.save(thread);
    return changed;
  }
  if (!COMMAND_TERMINAL_STATES.has(status?.state) || currentRank >= COMMAND_RANK[status.state]) return false;
  card.state = status.state;
  delete card.cancelling;
  if (Number.isInteger(status.exit_code)) card.exit_code = status.exit_code;
  if (typeof status.truncated === 'boolean') card.truncated = status.truncated;
  if (!['declined', 'expired'].includes(status.state)) {
    if (typeof status.output === 'string') card.output = terminalSafe(status.output);
    if (typeof status.reason === 'string') card.reason = terminalSafe(status.reason);
  }
  const leads = thread.sessions.filter((item) => item.role === 'lead');
  const lead = currentLiveLead(thread) || leads.find((item) => item.name === card.session && !item.succession_candidate && !item.succession_failed) || [...leads].reverse().find((item) => !item.succession_candidate && !item.succession_failed);
  if (lead && !thread.archived) {
    const line = { ran: `ran: exit ${card.exit_code}\n${card.output || ''}`, declined: 'declined', failed: `run failed: ${card.reason || 'no reason given'}${card.output ? `\n${card.output}` : ''}`, expired: 'expired', cancelled: `cancelled${card.output ? `\n${card.output}` : ''}` }[card.state];
    await hub.enqueue(thread, lead.name, `[card ${card.id}] ${line}`, 'card');
    return true;
  }
  await hub.save(thread);
  return true;
}

function validCommandStatus(body, { allowDeclined = false } = {}) {
  const optional = (value, check) => value === undefined || check(value);
  return Boolean(body && typeof body === 'object' && !Array.isArray(body)
    && (allowDeclined ? ['running', 'ran', 'failed', 'cancelled', 'declined'] : ['running', 'ran', 'failed', 'cancelled']).includes(body.state)
    && optional(body.exit_code, Number.isInteger) && optional(body.output, (v) => typeof v === 'string')
    && optional(body.cancelling, (v) => typeof v === 'boolean') && optional(body.truncated, (v) => typeof v === 'boolean') && optional(body.reason, (v) => typeof v === 'string')
    && (body.state !== 'ran' || Number.isInteger(body.exit_code)));
}

async function commandOutcome(hub, body) {
  if (!body || typeof body.id !== 'string' || !body.id || typeof body.thread_id !== 'string' || !body.thread_id
    || typeof body.delivery_id !== 'string' || !body.delivery_id || !validCommandStatus(body)) throw appError(400, 'invalid command outcome');
  let owner = null;
  try { owner = await hub.threadSnapshot(body.thread_id); }
  catch (error) { if (error?.status !== 404 && error?.status !== 400) throw error; }
  if (!owner) throw appError(409, 'unknown command card');
  return hub.withThread(owner.id, async () => {
    const thread = await hub.thread(owner.id);
    const changed = await applyCommandState(hub, thread, body.id, body);
    return { ok: true, changed, state: thread.cards.find((item) => item.id === body.id).state };
  });
}

module.exports = { buildHandoff, permitConflict, permitContext, REPLAY, currentDone, legacyDoneRowLookup, SINGLETONS, addCard, acceptCard, isCommandExpired, applyCommandState, commandOutcome, terminalSafe, validCommandStatus, applySudoState, resolveCard, retractCard, sudoOutcome, validSudoStatus };

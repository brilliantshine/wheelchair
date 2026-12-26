'use strict';

// The hub half of switching a running thread to another base (Spec S7): the saved pending switch,
// the thread's base and the pull request's base. The machine does the Git work and its checks.
// `thread._base_switch = {[alias or 'primary']: {operation, from, to, step, before, tip, remote_tip,
// commit?, pr?: {url, base}, prior?, at}}`, saved before every step it names. `step` is `starting`,
// `conflicts`, `moved` or `finishing`. `thread._base_switch_last` keeps how each member's last switch
// ended, so a command repeated after a lost reply answers the same.
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const rounds = require('./rounds.js');
const { appError } = require('./state.js');
const run = promisify(execFile);
const flights = new WeakMap();
const FIELDS = ['default_branch', 'base_branch'];
const PHASE_ONE = ['starting', 'conflicts'];

const marks = thread => Object.entries(thread?._base_switch || {});
const pendingAny = thread => marks(thread).length > 0;
// Until phase 1 is complete only the lead may start.
const preparing = thread => marks(thread).some(([, mark]) => PHASE_ONE.includes(mark.step));

const flag = (thread, key) => (thread.multi_repo ? ` --repo ${key}` : '');
function nextCommand(thread, key, mark) {
  const form = mark.step === 'starting' ? mark.to : mark.step === 'conflicts' ? '--continue' : '--finish <commit>';
  return `wc.js session switch-base ${form}${flag(thread, key)}`;
}
const abortCommand = (thread, key) => `wc.js session switch-base --abort${flag(thread, key)}`;

// Why other work waits for a switch, or null.
function refusal(thread) {
  const first = marks(thread)[0];
  if (!first) return null;
  const [key, mark] = first;
  return `a switch to \`${mark.to}\` is pending; continue it with \`${nextCommand(thread, key, mark)}\` or end it with \`${abortCommand(thread, key)}\``;
}

// What a replacement lead and the session list are told about each pending switch.
function contextField(thread) {
  const list = marks(thread).map(([key, mark]) => ({ ...(thread.multi_repo ? { repo: key } : {}), from: mark.from, to: mark.to,
    step: mark.step, next: nextCommand(thread, key, mark), abort: abortCommand(thread, key) }));
  return list.length ? { base_switch: list } : {};
}

function memberOf(thread, repo) {
  if (!thread.multi_repo) {
    if (repo !== undefined) throw appError(400, '--repo is only for a thread with several repositories');
    return { key: 'primary', record: thread, path: thread.project, primary: true };
  }
  if (!repo) throw appError(400, 'name the repository with --repo <alias>');
  const record = thread.multi_repo.repos.find(item => item.alias === repo);
  if (!record) throw appError(400, `unknown repository: ${repo}`);
  return { key: repo, alias: repo, record, path: record.path, primary: thread.multi_repo.primary === repo };
}
const savedMember = (thread, key) => memberOf(thread, thread.multi_repo ? key : undefined);

// The member's pull request, as the thread's completions recorded it.
function pullRequest(thread, alias) {
  const done = rounds.currentCards(thread).filter(card => card.kind === 'done').reverse();
  for (const card of [...done, rounds.imported(thread)].filter(Boolean)) {
    const url = alias ? card.prs?.find(pr => pr.repo === alias)?.pr_url : card.pr_url;
    if (url) return url;
  }
  return null;
}
const readPr = url => require('./pr-gate.js').readPrView(url, 'state,baseRefName,headRefOid');
const editBase = (url, base) => run('gh', ['pr', 'edit', url, '--base', base], { timeout: 30000 });

const answer = (ok, outcome, message, extra = {}) => ({ ok, outcome, message, ...extra });
const no = (message, extra) => answer(false, 'refused', message, extra);
const unanswered = (mark, reason) => answer(false, 'unanswered', `The machine didn't answer (${reason}). The switch to \`${mark.to}\` is saved; run the same command again.`);

async function ask(hub, thread, key, mark, action, extra = {}) {
  const member = savedMember(thread, key);
  const body = { operation: mark.operation, thread_id: thread.id, action, ...(member.alias ? { alias: member.alias } : {}),
    project: member.path, from_base: mark.from, to_base: mark.to, ...extra };
  try {
    const reply = await hub.call(thread.machine, '/v1/base-switch', 'POST', body, 300000);
    return reply?.outcome ? reply : { outcome: 'unanswered', reason: 'invalid reply' };
  } catch (error) {
    if (error.status === 404 && error.message === 'not found') return { outcome: 'refused', code: 'outdated', reason: 'this machine needs updating' };
    return { outcome: 'unanswered', reason: error.message };
  }
}

// One saved step. A closed hub writes nothing more; the saved step is resumed by the next one.
async function update(hub, id, key, operation, change) {
  if (hub.closed) throw appError(503, 'the app is restarting; run the same command again');
  return hub.withThread(id, async () => {
    const thread = await hub.thread(id);
    const mark = thread._base_switch?.[key];
    if (mark?.operation !== operation) throw appError(409, 'the switch changed; run the command again');
    await change(thread, mark);
    await hub.save(thread);
    return thread;
  });
}

function drop(thread, key, ended) {
  const mark = thread._base_switch[key];
  delete thread._base_switch[key];
  if (!Object.keys(thread._base_switch).length) delete thread._base_switch;
  if (ended) (thread._base_switch_last ||= {})[key] = { to: mark.to, ...ended };
}
async function end(hub, id, key, mark, result, ended = {}) {
  await update(hub, id, key, mark.operation, thread => drop(thread, key, { ...ended, answer: result }));
  return result;
}

// The live lead's own record of the base, where the hub keeps one.
function setSessions(thread, member, base) {
  for (const session of thread.sessions || []) {
    if (session.role !== 'lead' || !session.live) continue;
    const repos = thread.multi_repo
      ? [session.repos?.[member.key], ...(session.multi_repo?.repos || []).filter(repo => repo.alias === member.key)].filter(Boolean)
      : [];
    for (const record of [...repos, ...(member.primary ? [session] : [])]) {
      if (!base) continue;
      if (record.default_branch) record.default_branch = base;
      if (record.base_branch) record.base_branch = base;
    }
  }
}
// A multi-repository thread repeats its primary member's base on the thread itself.
const targets = (thread, member) => ({ member: member.record, ...(thread.multi_repo && member.primary ? { thread } : {}) });
const pick = record => Object.fromEntries(FIELDS.filter(field => Object.hasOwn(record, field)).map(field => [field, record[field]]));

function applyBases(thread, key, mark) {
  if (mark.prior) return;
  // Before the thread's base changes: rounds finished without one keep the old base.
  rounds.keepBases(thread);
  const member = savedMember(thread, key);
  mark.prior = {};
  for (const [name, record] of Object.entries(targets(thread, member))) {
    mark.prior[name] = pick(record);
    for (const field of FIELDS) record[field] = mark.to;
  }
  setSessions(thread, member, mark.to);
}
function restoreBases(thread, key, mark) {
  if (!mark.prior) return;
  const member = savedMember(thread, key);
  for (const [name, record] of Object.entries(targets(thread, member))) {
    for (const field of FIELDS) {
      if (Object.hasOwn(mark.prior[name] || {}, field)) record[field] = mark.prior[name][field];
      else delete record[field];
    }
  }
  setSessions(thread, member, mark.prior.member.default_branch);
  delete mark.prior;
}

const restoredText = (mark, reply) => `The thread is back on \`${mark.from}\`.${reply.new_work && reply.ref ? ` Work done since the switch began is kept at ${reply.ref}.${reply.copies && !reply.protected?.length ? ' Bring that work back from there.' : ''}` : ''}${copiedText(reply)}${keptText(mark, reply)}`;
// The kept commits add a protected file: bringing them back whole would publish it.
const keptText = (mark, reply) => (reply.protected?.length
  ? ` The commits kept at ${reply.ref} add ${listed(reply.protected)}, which ${reply.protected.length === 1 ? 'was' : 'were'} ignored before the thread moved to another base, so ${reply.protected.length === 1 ? 'it stays' : 'they stay'} protected: do not pick, merge or revert that commit back whole. Do the other changes again on \`${mark.from}\` without ${reply.protected.length === 1 ? 'that file' : 'those files'} (\`git show ${reply.ref}:<path>\` reads them), then switch again.`
  : '');
// Copies of private files: those the checkout still holds, and those that are now only copies.
const copiedText = reply => {
  if (!reply.copies) return '';
  const { folder, files, in_checkout: stays = [] } = reply.copies;
  const only = files.filter(file => !stays.includes(file));
  return ` Protected files were copied out of the checkout to ${folder}.${stays.length
    ? ` Still in the checkout, and also copied there: ${listed(stays)}.` : ''}${only.length
    ? ` Now only there, not in the checkout: ${listed(only)}.` : ''} Tell the user where the copies are, and never commit these files.`;
};

// The machine kept nothing for this operation, so nothing is pending.
async function nothingKept(hub, thread, key, mark, reply) {
  if (reply.code === 'outdated') return true;
  const status = await ask(hub, thread, key, mark, 'status');
  return status.outcome === 'status' && status.pending === false;
}
async function forget(hub, id, key, mark) {
  await update(hub, id, key, mark.operation, (thread, saved) => { restoreBases(thread, key, saved); drop(thread, key); });
}

const movedText = mark => mark.nothing ? 'The thread had no changes of its own, so it now starts' : 'Your changes are moved';
const NAMED = 10;
const listed = files => files.length > NAMED ? `${files.slice(0, NAMED).join(', ')} and ${files.length - NAMED} more` : files.join(', ');
const leftOut = (thread, key, mark) => (mark.unstaged
  ? ` Left out of the commit because they were ignored before the switch: ${listed(mark.unstaged)}.` : '') + (mark.untracked
  ? ` These files were not committed: ${listed(mark.untracked)}; commit them with \`wc.js git commit${flag(thread, key)}\` if they belong to the change, otherwise move them out of the checkout before \`--finish\`.` : '');

// The end of phase 1 for a branch that was never pushed: there is nothing on GitHub to finish. Every
// command that still finds the moved mark comes here, so a lost `clear` is sent again.
async function closeUnpushed(hub, thread, key, mark, ended) {
  const cleared = await ask(hub, thread, key, mark, 'clear');
  if (cleared.outcome !== 'cleared') return unanswered(mark, cleared.reason || 'the switch could not be closed');
  return end(hub, thread.id, key, mark, answer(true, 'moved', `${movedText(mark)} onto \`${mark.to}\`. The branch was never pushed, so the switch is finished.${leftOut(thread, key, mark)}`, { tip: mark.tip }), ended);
}

// Phase 1: `start` (also resuming it) or `continue`.
async function move(hub, id, key, action) {
  let thread = await hub.thread(id);
  const mark = thread._base_switch[key];
  const reply = await ask(hub, thread, key, mark, action);
  if (reply.outcome === 'moved') {
    thread = await update(hub, id, key, mark.operation, (fresh, saved) => {
      applyBases(fresh, key, saved);
      Object.assign(saved, { step: 'moved', before: reply.before, tip: reply.tip, remote_tip: reply.remote_tip,
        ...(reply.nothing_to_replay ? { nothing: true } : {}), ...(reply.untracked ? { untracked: reply.untracked } : {}), ...(reply.unstaged ? { unstaged: reply.unstaged } : {}) });
    });
    if (reply.remote_tip) {
      const changed = movedText(thread._base_switch[key]);
      return answer(true, 'moved', `${changed} onto \`${mark.to}\`. Check the work, commit any fixes, then run \`${nextCommand(thread, key, thread._base_switch[key])}\`.${leftOut(thread, key, thread._base_switch[key])}`, { tip: reply.tip });
    }
    return closeUnpushed(hub, thread, key, thread._base_switch[key]);
  }
  if (reply.outcome === 'conflicts') {
    thread = await update(hub, id, key, mark.operation, (fresh, saved) => Object.assign(saved, { step: 'conflicts', remote_tip: reply.remote_tip }));
    return answer(false, 'conflicts', `These files conflict with \`${mark.to}\`: ${reply.files.join(', ')}. Resolve them, then run \`${nextCommand(thread, key, thread._base_switch[key])}\`, or \`${abortCommand(thread, key)}\`.`, { files: reply.files });
  }
  if (reply.outcome === 'contained' || reply.outcome === 'aborted') {
    const result = reply.outcome === 'contained'
      ? answer(true, 'contained', `\`${mark.to}\` already has the whole change, so nothing moved. ${restoredText(mark, reply)}`)
      : answer(true, 'aborted', `The switch had been undone. ${restoredText(mark, reply)}`);
    await update(hub, id, key, mark.operation, (fresh, saved) => { restoreBases(fresh, key, saved); drop(fresh, key, { answer: result }); });
    return result;
  }
  if (reply.outcome === 'unanswered') return unanswered(mark, reply.reason);
  const dropped = await nothingKept(hub, thread, key, mark, reply);
  if (dropped) await forget(hub, id, key, mark);
  const create = reply.code === 'base_missing' ? ` To create it, ask the user first, then run \`wc.js session create-branch ${mark.to}${flag(thread, key)}\`.` : '';
  // A switch the machine dropped itself may still have kept something.
  const back = reply.new_work || reply.copies || reply.protected ? ` ${restoredText(mark, reply)}` : '';
  const next = dropped ? back || ' Nothing changed.' : `${back} The switch is still pending; fix that and run the command again, or \`${abortCommand(thread, key)}\`.`;
  return no(`${reply.reason}${/[.!?]$/.test(reply.reason) ? '' : '.'}${create}${next}`, { code: reply.code, ...(reply.files ? { files: reply.files } : {}) });
}

// Why a switch cannot begin or finish now: anything unsettled, or a merge attempt running here.
function unsettled(hub, thread) {
  const why = require('./round-start.js').refusal(hub, thread, { switching: false });
  if (why) return why;
  return require('./auto-merge.js').running(hub, thread.id) ? 'an automatic merge is running' : null;
}

async function startRefusal(hub, thread, member) {
  const why = unsettled(hub, thread);
  if (why) return why;
  if (!member.record.default_branch) return 'this thread has no base yet';
  if (thread.target_pr) return "this thread fixes someone else's pull request, whose base stays as it is";
  if (thread.package?.items?.some(item => item.thread)) return 'a part of this package is already open, and later parts build on merged earlier ones';
  const url = pullRequest(thread, member.alias);
  if (!url) return null;
  let view;
  try { view = await readPr(url); }
  catch { return "couldn't reach GitHub to check the pull request; try again in a minute"; }
  return view.state === 'MERGED' ? 'the pull request is merged; a switch does not move merged work' : null;
}

function alreadyMoved(hub, thread, key, mark) {
  if (!mark.remote_tip) return closeUnpushed(hub, thread, key, mark);
  return answer(true, 'moved', `Your changes are already on \`${mark.to}\`. Check the work, then run \`${nextCommand(thread, key, mark)}\`.${leftOut(thread, key, mark)}`, { tip: mark.tip });
}

async function start(hub, id, repo, branch) {
  const thread = await hub.thread(id);
  const { key } = memberOf(thread, repo);
  const mark = thread._base_switch?.[key];
  if (mark) {
    if (mark.to !== branch) return no(`${refusal({ ...thread, _base_switch: { [key]: mark } })}.`);
    return PHASE_ONE.includes(mark.step) ? move(hub, id, key, 'start') : alreadyMoved(hub, thread, key, mark);
  }
  const last = thread._base_switch_last?.[key];
  if (last?.to === branch && last.answer.outcome === 'moved' && memberOf(thread, repo).record.default_branch === branch) return last.answer;
  // The pending mark and an automatic merge's start are both saved under the thread's lock.
  const why = await hub.withThread(id, async () => {
    const fresh = await hub.thread(id);
    const member = memberOf(fresh, repo);
    const reason = await startRefusal(hub, fresh, member);
    if (reason) return reason;
    (fresh._base_switch ||= {})[key] = { operation: crypto.randomUUID(), from: member.record.default_branch, to: branch, step: 'starting', at: new Date().toISOString() };
    await hub.save(fresh);
    return null;
  });
  if (why) return no(`Nothing changed: ${why}.`);
  return move(hub, id, key, 'start');
}

async function resume(hub, id, repo) {
  const thread = await hub.thread(id);
  const { key } = memberOf(thread, repo);
  const mark = thread._base_switch?.[key];
  if (!mark) return thread._base_switch_last?.[key]?.answer || no('No switch is pending.');
  if (!PHASE_ONE.includes(mark.step)) return alreadyMoved(hub, thread, key, mark);
  // A start whose answer never arrived is asked again rather than continued.
  return move(hub, id, key, mark.step === 'conflicts' ? 'continue' : 'start');
}

async function finish(hub, id, repo, commit) {
  let thread = await hub.thread(id);
  const { key } = memberOf(thread, repo);
  let mark = thread._base_switch?.[key];
  if (!mark) {
    const last = thread._base_switch_last?.[key];
    return last && last.commit === commit ? last.answer : no('No switch is pending.');
  }
  if (PHASE_ONE.includes(mark.step)) return no(`Phase 1 of the switch is not complete; run \`${nextCommand(thread, key, mark)}\` first.`);
  if (!mark.remote_tip) return closeUnpushed(hub, thread, key, mark, { commit });
  const done = async note => {
    const cleared = await ask(hub, thread, key, mark, 'clear');
    if (cleared.outcome !== 'cleared') return unanswered(mark, cleared.reason || 'the switch could not be closed');
    return end(hub, id, key, mark, answer(true, 'finished', `The switch to \`${mark.to}\` is finished.${note}`), { commit });
  };
  // A repeated finish reads the machine's answer first: the push may already have landed.
  let pushing = false;
  if (mark.step === 'finishing') {
    const status = await ask(hub, thread, key, mark, 'status');
    if (status.outcome !== 'status') return unanswered(mark, status.reason);
    if (status.step === 'pushed' || status.step === 'cleared') return done('');
    pushing = status.step === 'pushing';
  }
  const member = savedMember(thread, key);
  const why = await hub.withThread(id, async () => unsettled(hub, await hub.thread(id)));
  if (why) return no(`Not finished: ${why}. The switch is still pending.`);
  // Everything the machine refuses a push for is asked before anything is saved or changed.
  const checked = await ask(hub, thread, key, mark, 'check', { commit });
  if (checked.outcome === 'unanswered') return unanswered(mark, checked.reason);
  // A branch that moved may be a merged pull request's deleted one, so that is read before answering.
  const other = checked.outcome === 'not_pushed' && checked.remote === 'other';
  if (!other && checked.outcome !== 'ready' && checked.outcome !== 'pushed') return notPushed(thread, key, checked);
  const url = pullRequest(thread, member.alias);
  let view = null;
  if (url) {
    try { view = await readPr(url); }
    catch { return no("Couldn't reach GitHub to check the pull request. The switch is still pending; run the same command again."); }
  }
  const landed = view?.state === 'MERGED' && pushing && view.baseRefName === mark.to && view.headRefOid === commit;
  if (landed) return done('');
  if (view?.state === 'MERGED') {
    return no(`The pull request was merged meanwhile. Stop: run \`${abortCommand(thread, key)}\` and follow the merged path.`);
  }
  if (other) return notPushed(thread, key, checked);
  // Saved before the pull request changes; the base it had first is the one an abort puts back.
  thread = await update(hub, id, key, mark.operation, (fresh, saved) => {
    Object.assign(saved, { step: 'finishing', commit });
    if (view && !saved.pr) saved.pr = { url, base: view.baseRefName };
  });
  mark = thread._base_switch[key];
  let note = '';
  if (!url) note = ` No pull request is recorded for this thread; if one is open, change its base with gh pr edit --base ${mark.to}.`;
  else if (view.state === 'CLOSED') note = ' The pull request is closed, so its base was left as it is.';
  if (view?.state === 'OPEN' && view.baseRefName !== mark.to) {
    try { await editBase(url, mark.to); }
    catch (error) { return no(`Couldn't change the pull request's base (${firstLine(error)}). The switch is still pending; run the same command again.`); }
  }
  const reply = await ask(hub, thread, key, mark, 'push', { commit });
  if (reply.outcome === 'pushed') return done(note);
  if (reply.outcome === 'unanswered') return unanswered(mark, reply.reason);
  if (reply.outcome === 'not_pushed' && ['unreadable', 'other'].includes(reply.remote)) return notPushed(thread, key, reply);
  // Nothing was sent: the pull request keeps the base that matches its branch. An earlier push whose
  // result is unknown may have landed, so after one only a reading of the old tip moves it back.
  let restored = '';
  if (view?.state === 'OPEN' && mark.pr.base !== mark.to && (reply.outcome === 'not_pushed' || !pushing)) {
    try { await editBase(url, mark.pr.base); restored = ` The pull request is back on \`${mark.pr.base}\`.`; }
    catch (error) { restored = ` The pull request's base could not be put back to \`${mark.pr.base}\` (${firstLine(error)}).`; }
  }
  return notPushed(thread, key, reply, restored);
}
// Why a push, or the check before it, did not go through.
function notPushed(thread, key, reply, restored = '') {
  const pushes = `run \`wc.js session switch-base --finish <commit>${flag(thread, key)}\` again`;
  if (reply.remote === 'unreadable') {
    return no(`The branch on GitHub could not be read (${reply.reason}). Nothing more changed and the switch is still pending; ${pushes}.`, { remote: 'unreadable' });
  }
  if (reply.remote === 'other') {
    return no(`Someone else moved the thread's branch on GitHub. Nothing more changed and the switch is still pending: run \`${abortCommand(thread, key)}\`, merge their commits in and switch again.`, { remote: 'other' });
  }
  return no(`The push did not happen: ${reply.reason}.${restored} The switch is still pending; fix that and ${pushes}.`, reply.remote ? { remote: reply.remote } : {});
}
const firstLine = error => String(error.stderr || error.message).trim().split(/\r?\n/)[0];

// `archive` settles without asking GitHub when finishing never began.
async function abort(hub, id, repo, { archive = false } = {}) {
  const thread = await hub.thread(id);
  const { key } = memberOf(thread, repo);
  const mark = thread._base_switch?.[key];
  if (!mark) {
    const last = thread._base_switch_last?.[key];
    return last?.answer.outcome === 'aborted' ? last.answer : no('No switch is pending.');
  }
  const still = 'The switch is still pending; run the same command again.';
  const offline = archive && !mark.commit ? { offline_ok: true } : {};
  // Everything the machine refuses an abort for is asked before the pull request changes.
  let reply = await ask(hub, thread, key, mark, 'check', offline);
  if (reply.outcome === 'ready') {
    if (mark.pr) {
      let view;
      try { view = await readPr(mark.pr.url); }
      catch { return no(`Couldn't reach GitHub to put the pull request's base back. ${still}`); }
      if (view.state === 'OPEN' && view.baseRefName === mark.to && mark.pr.base !== mark.to) {
        try { await editBase(mark.pr.url, mark.pr.base); }
        catch (error) { return no(`Couldn't put the pull request's base back (${firstLine(error)}). ${still}`); }
      }
    }
    reply = await ask(hub, thread, key, mark, 'abort', offline);
  }
  if (reply.outcome === 'aborted') {
    const result = answer(true, 'aborted', `The switch is undone. ${restoredText(mark, reply)}`);
    await update(hub, id, key, mark.operation, (fresh, saved) => { restoreBases(fresh, key, saved); drop(fresh, key, { answer: result }); });
    return result;
  }
  if (reply.outcome === 'unanswered') return unanswered(mark, reply.reason);
  // GitHub has the moved branch, so the pull request stays on the new base.
  if (reply.code === 'pushed') {
    return no(`GitHub already has the moved branch, so only finishing is possible: run \`wc.js session switch-base --finish <commit>${flag(thread, key)}\`.`, { code: 'pushed' });
  }
  if (await nothingKept(hub, thread, key, mark, reply)) {
    await forget(hub, id, key, mark);
    return answer(true, 'aborted', `The switch is dropped. The thread is on \`${mark.from}\`.`);
  }
  return no(`Not undone: ${reply.reason}. ${still}`, { code: reply.code });
}

// Commands of one thread run one at a time; a repeated one joins the running one.
function inTurn(hub, id, signature, work) {
  let map = flights.get(hub);
  if (!map) flights.set(hub, map = new Map());
  const running = map.get(id);
  if (running?.signature === signature) return running.promise;
  const promise = (running ? running.promise.catch(() => {}) : Promise.resolve()).then(work);
  const entry = { signature, promise };
  map.set(id, entry);
  promise.catch(() => {}).then(() => { if (map.get(id) === entry) map.delete(id); });
  return promise;
}

// Archive settles each pending switch before cleanup, without the thread lock: the machine may take
// a while.
async function settleForArchive(hub, id) {
  for (const [key] of marks(await hub.thread(id))) {
    await inTurn(hub, id, `archive ${key}`, async () => {
      const thread = await hub.thread(id);
      const mark = thread._base_switch?.[key];
      if (!mark) return;
      const result = await abort(hub, id, thread.multi_repo ? key : undefined, { archive: true });
      if (result.ok) return;
      let message = result.message;
      // GitHub has the moved branch: only the bookkeeping is left.
      if (result.code === 'pushed') {
        const cleared = await ask(hub, thread, key, mark, 'clear');
        if (cleared.outcome === 'cleared') return end(hub, id, key, mark, answer(true, 'finished', `The switch to \`${mark.to}\` is finished.`), { commit: mark.commit });
        message = cleared.reason;
      }
      throw appError(409, `A switch to \`${mark.to}\` is still pending (${message}). Try archiving again in a minute.`);
    });
  }
}

// `session create-branch` uses the same machine path as `POST /branches`.
async function createBranch(hub, thread, { repo, name, from }) {
  const member = memberOf(thread, repo);
  if (typeof name !== 'string' || !name || (from !== undefined && typeof from !== 'string')) throw appError(400, 'create-branch takes a branch name and an optional --from <branch>');
  const result = await hub.client.passThrough(thread.machine, '/v1/branches/create', 'POST', { project: member.path, name, from }, 120000);
  if (result.status !== 200 || result.body?.outcome !== 'created') return no(result.body?.message || result.body?.error || 'the branch could not be created', { code: result.body?.code });
  return answer(true, 'created', `Created \`${result.body.name}\`. To move this thread onto it, run \`wc.js session switch-base ${result.body.name}${flag(thread, member.key)}\`.`, { name: result.body.name, commit: result.body.commit });
}

async function request(hub, thread, caller, payload) {
  const lead = require('./lead-recipient.js').currentLiveLead(thread);
  if (caller.role !== 'lead' || lead?.name !== caller.name || require('./assistant.js').special(thread)) throw appError(403, 'only a thread lead may do that');
  if (payload.action === 'create-branch') return createBranch(hub, thread, payload);
  const { repo, branch, step, commit } = payload;
  const forms = [branch !== undefined, step !== undefined].filter(Boolean).length;
  if (forms !== 1 || (branch !== undefined && (typeof branch !== 'string' || !branch || branch.startsWith('-')))
      || (step !== undefined && !['continue', 'abort', 'finish'].includes(step))
      || (step === 'finish') !== (commit !== undefined)) throw appError(400, 'use one of: switch-base <branch>, --continue, --abort or --finish <commit>');
  if (commit !== undefined && !/^[0-9a-f]{40,64}$/.test(commit)) throw appError(400, '--finish takes the full commit id');
  memberOf(thread, repo);
  const work = { continue: () => resume(hub, thread.id, repo), abort: () => abort(hub, thread.id, repo), finish: () => finish(hub, thread.id, repo, commit) }[step]
    || (() => start(hub, thread.id, repo, branch));
  return inTurn(hub, thread.id, JSON.stringify([repo, branch, step, commit]), work);
}

module.exports = { request, settleForArchive, refusal, contextField, pendingAny, preparing };

'use strict';

const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const run = promisify(execFile);
const { judgePr } = require('./pr-gate.js');
const { currentDone, addCard } = require('./cards.js');
const settings = require('./settings.js');
const { special } = require('./assistant.js');
const { isMerged } = require('./status.js');
const rounds = require('./rounds.js');
const completions = require('./completion-merges.js');
const timing = { retryMs: 20000, waitMs: 120000, mergeTimeoutMs: 60000 };
const runsByHub = new WeakMap();
const allRuns = new Set();
const multiQueues = new WeakMap();
const live = new WeakMap();
function count(hub, id, change) {
  let map = live.get(hub); if (!map) live.set(hub, map = new Map());
  map.set(id, (map.get(id) || 0) + change);
}
const running = (hub, id) => Boolean(live.get(hub)?.get(id));
const unavailable = "couldn't reach GitHub to check the pull request; try again in a minute";

function notice(thread, head, reason, outcome) {
  const sentence = reason ? reason.charAt(0).toUpperCase() + reason.slice(1).replace(/[.!?]+$/, '') + '.' : '';
  const body = outcome === 'unknown' ? "GitHub didn't answer in time; check the pull request on GitHub." : `${sentence} The pull request is still open; you can merge it on GitHub.`;
  return addCard(thread, { kind: 'needs', title: 'Not merged automatically', body, auto_merge: true, auto_merge_head: head }, { system: true });
}

async function attempt(hub, threadId, checkCardId, state) {
  let context;
  await hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    // Gates 1–4: silently stop when the setting, head, attempt or check disallows it.
    if (special(thread) || (await settings.load(hub)).auto_merge !== 'on') return;
    const check = rounds.currentCards(thread).find(c => c.id === checkCardId && c.kind === 'check');
    const done = currentDone(thread);
    if (!check || !done || ['quick', 'skip'].includes(done.verification) || check.head !== done.head || isMerged(thread)) return;
    if (thread.target_pr && done.pr_url === thread.target_pr.url) return;
    const head = done.head;
    if (thread.auto_merge_attempts?.[head]) return;
    if (check.steps.some(s => s.agent === 'broken')) return;
    if (require('./base-switch.js').pendingAny(thread)) return;
    // Gates 5–7: retain a reason for a held attempt and notify in the same save.
    let reason;
    if (rounds.imported(thread)) reason = "this thread was handed over from another machine, so its earlier checks can't be confirmed";
    else if (rounds.currentCards(thread).some(c => c.kind === 'done' && !c.retracted_at && !c.replaced && (!rounds.imported(thread)?.at || (Date.parse(c.created_at || c.at) || 0) >= Date.parse(rounds.imported(thread).at)) && c.verified !== true)) reason = 'not every change in this pull request has a recorded passing check';
    else if (!check.steps.some(s => s.agent === 'matched')) reason = 'no agent could try any of the Check it yourself steps';
    thread.auto_merge_attempts ||= {};
    const at = new Date().toISOString();
    const completion = done.prs ? completions.canonical(thread)?.identity : undefined;
    if (reason) {
      const record = thread.auto_merge_attempts[head] = { at, outcome: 'held', reason, ...(done.prs ? { merged: [], prs: done.prs, completion_identity: completion } : {}) };
      record.card = notice(thread, head, reason, 'held').id;
    } else {
      thread.auto_merge_attempts[head] = { at, outcome: 'started', ...(done.prs ? { merged: [], prs: done.prs, completion_identity: completion } : {}) };
      context = { thread, done, head, url: done.pr_url };
      state.live = true; count(hub, threadId, 1);
    }
    await hub.save(thread);
  });
  if (!context) return;
  const { thread, done, head, url } = context;
  if (done.prs) return queueMulti(hub, threadId, () => attemptMulti(hub, threadId, context));
  let outcome, reason, branch, branchDeleted;
  const match = /^https:\/\/github\.com\/([^/\s]+)\/([^/\s]+)\/pull\/(\d+)$/.exec(url);
  if (!match) { outcome = 'not-ready'; reason = 'the pull request link is not a GitHub pull request'; }
  // Step 8: check GitHub until ready or the retry window expires.
  const start = Date.now();
  while (!outcome) {
    let view;
    try {
      const result = await run('gh', ['pr', 'view', url, '--json', 'state,mergeStateStatus,headRefName,baseRefName,headRefOid,statusCheckRollup,isCrossRepository,headRepository,headRepositoryOwner'], { timeout: 15000 });
      view = JSON.parse(result.stdout);
      if (!view || typeof view !== 'object' || Array.isArray(view)) throw new Error('invalid response');
    } catch { reason = unavailable; }
    if (view) {
      if (view.state === 'MERGED') { outcome = 'already-merged'; break; }
      if (view.state === 'CLOSED') { outcome = 'closed'; break; }
      // The branch lives in the head repository: the base one, or a fork's when the pull request crosses repositories.
      const owner = view.isCrossRepository === true ? view.headRepositoryOwner?.login : view.isCrossRepository === false ? match[1] : undefined;
      const repo = view.isCrossRepository === true ? view.headRepository?.name : view.isCrossRepository === false ? match[2] : undefined;
      branch = typeof owner === 'string' && owner && typeof repo === 'string' && repo && typeof view.headRefName === 'string' && view.headRefName ? { owner, repo, name: view.headRefName } : undefined;
      const judged = judgePr(view, thread, done);
      if (judged.ok) {
        if (!['CLEAN', 'HAS_HOOKS'].includes(view.mergeStateStatus)) { outcome = 'not-ready'; reason = 'GitHub needs something before it can merge, such as a review'; }
        break;
      }
      reason = judged.reason;
      if (!reason.startsWith('GitHub is still working out')) { outcome = 'not-ready'; break; }
    }
    const remaining = timing.waitMs - (Date.now() - start);
    if (remaining <= 0) { outcome = 'not-ready'; break; }
    await new Promise(resolve => setTimeout(resolve, Math.min(timing.retryMs, remaining)));
  }
  // Step 9: honor a switch changed during the readiness wait.
  if (!outcome && (await settings.load(hub)).auto_merge !== 'on') outcome = 'switched-off';
  // Step 10: GitHub atomically checks the exact head and merges immediately.
  if (!outcome) {
    let stdout = '', stderr = '', error;
    try { ({ stdout, stderr } = await run('gh', ['api', '-X', 'PUT', `repos/${match[1]}/${match[2]}/pulls/${match[3]}/merge`, '-f', `sha=${head}`, '-f', 'merge_method=merge'], { timeout: timing.mergeTimeoutMs })); }
    catch (e) { error = e; stdout = e.stdout || ''; stderr = e.stderr || ''; }
    let response; try { response = JSON.parse(stdout); } catch {}
    if (error?.killed) outcome = 'unknown';
    else if (!error && response?.merged === true) outcome = 'merged';
    else { outcome = 'failed'; reason = response?.message || String(stderr).split(/\r?\n/).find(line => line.trim()) || 'GitHub refused the merge'; }
  }
  // Optional: delete the merged head branch on GitHub. A failure (for example GitHub already deleted it) is only recorded.
  // Skipped when GitHub did not say which repository holds the branch.
  if (outcome === 'merged' && branch && (await settings.load(hub)).auto_merge_delete_branch === 'on') {
    try { await run('gh', ['api', '-X', 'DELETE', `repos/${encodeURIComponent(branch.owner)}/${encodeURIComponent(branch.repo)}/git/refs/heads/${branch.name.split('/').map(encodeURIComponent).join('/')}`], { timeout: 15000 }); branchDeleted = true; }
    catch { branchDeleted = false; }
  }
  // Finishing: reload so a concurrent writer's cards survive.
  await hub.withThread(threadId, async () => {
    const fresh = await hub.thread(threadId);
    const record = fresh.auto_merge_attempts[head] = { ...fresh.auto_merge_attempts[head], at: new Date().toISOString(), outcome, reason, ...(branchDeleted === undefined ? {} : { branch_deleted: branchDeleted }) };
    const latest = currentDone(fresh);
    if (['not-ready', 'failed', 'unknown'].includes(outcome) && !isMerged(fresh) && (!latest || latest.head === head)) record.card = notice(fresh, head, reason, outcome).id;
    await hub.save(fresh);
  });
  if (outcome === 'merged') hub.triggerMergePoll().catch(() => {});
}

function queueMulti(hub, id, work) {
  let queues = multiQueues.get(hub); if (!queues) multiQueues.set(hub, queues = new Map());
  const prior = queues.get(id) || Promise.resolve();
  const next = prior.catch(() => {}).then(work);
  const retained = next.catch(() => {}).finally(() => { if (queues.get(id) === retained) queues.delete(id); });
  queues.set(id, retained); return next;
}
const multiFields = 'state,mergeStateStatus,headRefName,baseRefName,headRefOid,statusCheckRollup,isCrossRepository,headRepository,headRepositoryOwner';
async function viewMulti(entry) {
  const result = await run('gh', ['pr', 'view', entry.pr_url, '--json', multiFields], { timeout: 15000 });
  return JSON.parse(result.stdout);
}
function multiNotice(thread, head, text) {
  return addCard(thread, { kind: 'needs', title: 'Not merged automatically', body: text, auto_merge: true, auto_merge_head: head }, { system: true });
}
function attemptConfirmed(thread, attempt) {
  const sameMembers = snapshot => snapshot?.usable && snapshot.prs.length === attempt.prs?.length &&
    snapshot.prs.every(p => attempt.prs.some(a => a.repo === p.repo && a.pr_url === p.pr_url && a.head === p.head));
  const entries = attempt.completion_identity
    ? [thread._completion_evidence?.[attempt.completion_identity]]
    : Object.values(thread._completion_evidence || {});
  return entries.some(e => e && (!attempt.completion_identity || e.snapshot?.identity === attempt.completion_identity) &&
    sameMembers(e.snapshot) && e.merged && completions.match(e.snapshot, e.observations).merged);
}
async function recordMulti(hub, id, head, changes, noticeText) {
  await hub.withThread(id, async () => {
    const thread = await hub.thread(id);
    const record = thread.auto_merge_attempts[head];
    Object.assign(record, changes, { at: new Date().toISOString() });
    const latest = currentDone(thread);
    if (noticeText && !attemptConfirmed(thread, record) && (!latest || latest.head !== head || !isMerged(thread))) record.card = multiNotice(thread, head, noticeText).id;
    await hub.save(thread);
  });
  if (changes.outcome === 'merged') hub.triggerMergePoll().catch(() => {});
}
const mergedText = merged => merged.length ? `Confirmed merged: ${merged.join(', ')}. ` : '';
async function attemptMulti(hub, id, { thread, done, head }) {
  const merged = [], pending = [], blocked = [];
  const views = await Promise.all(done.prs.map(entry => viewMulti(entry).catch(() => null)));
  for (let i = 0; i < done.prs.length; i++) {
    const entry = done.prs[i], view = views[i];
    const member = thread.multi_repo.repos.find(r => r.alias === entry.repo);
    if (!view) { blocked.push(`${entry.repo}: ${unavailable}`); continue; }
    if (view.state === 'MERGED') { if (view.headRefOid === entry.head) merged.push(entry.repo); else blocked.push(`${entry.repo}: merged at a different head`); continue; }
    const judged = judgePr(view, { ...thread, default_branch: member.default_branch }, entry);
    if (!judged.ok || !['CLEAN', 'HAS_HOOKS'].includes(view.mergeStateStatus)) { blocked.push(`${entry.repo}: ${judged.ok ? 'review or other GitHub requirement' : judged.reason}`); continue; }
    pending.push({ entry, view });
  }
  if (blocked.length) return recordMulti(hub, id, head, { outcome: 'not-ready', merged, reason: blocked.join('; ') }, `${mergedText(merged)}Blocked: ${blocked.join('; ')}.`);
  if (!pending.length) return recordMulti(hub, id, head, { outcome: 'merged', merged });
  await recordMulti(hub, id, head, { merged: [...merged] });
  for (let i = 0; i < pending.length; i++) {
    const { entry, view } = pending[i];
    const fresh = await hub.thread(id);
    if ((await settings.load(hub)).auto_merge !== 'on' || currentDone(fresh)?.head !== head || require('./base-switch.js').pendingAny(fresh)) {
      return recordMulti(hub, id, head, { outcome: 'held', merged, reason: 'auto-merge switched off or done changed' }, merged.length ? `${mergedText(merged)}Remaining: ${pending.slice(i).map(x => x.entry.repo).join(', ')}.` : null);
    }
    const match = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)$/.exec(entry.pr_url);
    let response, error, stderr = '';
    try { const result = await run('gh', ['api', '-X', 'PUT', `repos/${match[1]}/${match[2]}/pulls/${match[3]}/merge`, '-f', `sha=${entry.head}`, '-f', 'merge_method=merge'], { timeout: timing.mergeTimeoutMs }); response = JSON.parse(result.stdout); }
    catch (e) { error = e; stderr = String(e.stderr || ''); try { response = JSON.parse(e.stdout); } catch {} }
    if (!error && response?.merged === true) {
      merged.push(entry.repo); await recordMulti(hub, id, head, { merged: [...merged] });
      if ((await settings.load(hub)).auto_merge_delete_branch === 'on') {
        const owner = view.isCrossRepository === true ? view.headRepositoryOwner?.login : view.isCrossRepository === false ? match[1] : null;
        const repo = view.isCrossRepository === true ? view.headRepository?.name : view.isCrossRepository === false ? match[2] : null;
        if (owner && repo && view.headRefName) try { const refPath = `repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/ref/heads/${view.headRefName.split('/').map(encodeURIComponent).join('/')}`; const ref = JSON.parse((await run('gh', ['api', refPath], { timeout: 15000 })).stdout); if (ref.object?.sha === entry.head) await run('gh', ['api', '-X', 'DELETE', refPath.replace('/git/ref/', '/git/refs/')], { timeout: 15000 }); } catch {}
      }
      continue;
    }
    const unknown = error instanceof SyntaxError || error?.killed || /timed out|timeout|connection|network|econn|socket|hang up|broken pipe/i.test(`${error?.message || ''} ${stderr}`);
    if (unknown) { try { const again = await viewMulti(entry); if (again.state === 'MERGED' && again.headRefOid === entry.head) merged.push(entry.repo); } catch {} }
    const reason = unknown ? `unclear whether ${entry.repo} merged` : `${entry.repo}: ${response?.message || stderr.split(/\r?\n/).find(Boolean) || 'GitHub refused the merge'}`;
    return recordMulti(hub, id, head, { outcome: unknown ? 'unknown' : 'failed', merged, reason }, `${mergedText(merged)}${reason}. Remaining: ${pending.slice(i + 1).map(x => x.entry.repo).join(', ') || 'none'}.`);
  }
  await recordMulti(hub, id, head, { outcome: 'merged', merged });
}
async function reconcile(hub) {
  for (const thread of await hub.allThreads()) for (const [head, attempt] of Object.entries(thread.auto_merge_attempts || {})) {
    if (attempt.outcome !== 'started' || !Array.isArray(attempt.prs)) continue;
    const views = await Promise.all(attempt.prs.map(entry => viewMulti(entry).catch(() => null)));
    const merged = attempt.prs.filter((entry, i) => views[i]?.state === 'MERGED' && views[i].headRefOid === entry.head).map(entry => entry.repo);
    const remaining = attempt.prs.filter(entry => !merged.includes(entry.repo)).map(entry => entry.repo);
    if (!remaining.length) await recordMulti(hub, thread.id, head, { outcome: 'merged', merged });
    else await recordMulti(hub, thread.id, head, { outcome: 'failed', merged, reason: 'hub restarted during multi-PR merge' }, `${mergedText(merged)}Hub restarted during multi-PR merge. Remaining: ${remaining.join(', ')}.`);
  }
}

function afterCheck(hub, threadId, checkCardId) {
  if (!runsByHub.has(hub)) runsByHub.set(hub, new Set());
  const runs = runsByHub.get(hub);
  const state = {};
  const promise = attempt(hub, threadId, checkCardId, state).catch(error => console.error('auto-merge:', error)).finally(() => { if (state.live) count(hub, threadId, -1); runs.delete(promise); allRuns.delete(promise); });
  runs.add(promise); allRuns.add(promise);
}
async function settled(hub) { const runs = hub ? (runsByHub.get(hub) || new Set()) : allRuns; while (runs.size) await Promise.all([...runs]); }
module.exports = { afterCheck, settled, timing, reconcile, running };

'use strict';

const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execFileAsync = promisify(execFile);
const unavailable = "couldn't reach GitHub to check the pull request; try again in a minute";
const githubPull = /^https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/pull\/\d+$/;

async function readPrView(url, fields) {
  if (!githubPull.test(url)) throw new Error('the pull request link is not a GitHub pull request');
  const { stdout } = await execFileAsync('gh', ['pr', 'view', url, '--json', fields], { timeout: 15000 });
  const view = JSON.parse(stdout);
  if (!view || typeof view !== 'object' || Array.isArray(view)) throw new Error('invalid response');
  return view;
}

function judgePr(view, thread, card) {
  const refuse = (reason) => ({ ok: false, reason });
  const branch = thread.target_pr && card.pr_url === thread.target_pr.url ? thread.target_pr.head_branch : thread.branch;
  if (branch && view.headRefName !== branch) return refuse(`that pull request is not this thread's (its branch is ${view.headRefName})`);
  if (thread.default_branch && view.baseRefName !== thread.default_branch) return refuse(`that pull request targets ${view.baseRefName}`);
  if (view.headRefOid !== card.head) return refuse(`the pull request is at ${String(view.headRefOid).slice(0, 7)}, not ${card.head.slice(0, 7)}`);
  if (view.state === 'MERGED') return { ok: true };
  if (view.state !== 'OPEN') return refuse('the pull request is closed');
  const checks = (view.statusCheckRollup || []).map((check) => {
    let result;
    if (check.__typename === 'CheckRun') {
      result = check.status !== 'COMPLETED' ? 'running' : !['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(check.conclusion) ? 'failed' : null;
    } else if (check.__typename === 'StatusContext') {
      result = ['FAILURE', 'ERROR'].includes(check.state) ? 'failed' : ['PENDING', 'EXPECTED'].includes(check.state) ? 'running' : null;
    }
    return result ? `${check.name || check.context}: ${result}` : null;
  }).filter(Boolean);
  if (['CLEAN', 'HAS_HOOKS', 'BLOCKED'].includes(view.mergeStateStatus) && !checks.length) return { ok: true };
  if (view.mergeStateStatus === 'DIRTY') return refuse(`the pull request conflicts with ${view.baseRefName}`);
  if (view.mergeStateStatus === 'BEHIND') return refuse(`${view.baseRefName} moved on and must be merged in`);
  if (['CLEAN', 'HAS_HOOKS', 'UNSTABLE', 'BLOCKED'].includes(view.mergeStateStatus) && checks.length) return refuse(`checks not passed yet: ${checks.slice(0, 5).join(', ')}`);
  return refuse('GitHub is still working out whether it can merge; try again in a minute');
}

async function checkPr(thread, card) {
  if (!githubPull.test(card.pr_url)) return { ok: false, reason: 'the pull request link is not a GitHub pull request', has_checks: false };
  let view;
  try {
    view = await readPrView(card.pr_url, 'state,mergeStateStatus,headRefName,baseRefName,headRefOid,statusCheckRollup');
  } catch (error) {
    const stderr = String(error.stderr || '');
    if (/authentication|gh auth login|HTTP 401|HTTP 403|HTTP 404|Could not resolve to/i.test(stderr)) return { ok: false, reason: `the app's GitHub login can't read this pull request: ${stderr.split(/\r?\n/)[0]}`, has_checks: false };
    return { ok: false, reason: unavailable, has_checks: false };
  }
  const branch = thread.target_pr && card.pr_url === thread.target_pr.url ? thread.target_pr.head_branch : thread.branch;
  const matches = (!branch || view.headRefName === branch) && (!thread.default_branch || view.baseRefName === thread.default_branch) && view.headRefOid === card.head;
  const has_checks = Boolean(matches && Array.isArray(view.statusCheckRollup) && view.statusCheckRollup.length);
  return { ...judgePr(view, thread, card), has_checks, pr_url: card.pr_url, head: view.headRefOid, state: view.state };
}

module.exports = { checkPr, judgePr, readPrView };

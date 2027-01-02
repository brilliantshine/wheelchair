'use strict';

const rounds = require('../rounds');

function runStep(thread, round, planStatus, run, members = new Map()) {
  if (round < rounds.number(thread)) {
    const saved = (thread.rounds || []).find(value => value.n === round);
    return saved ? { step: 'Merged', prs: (saved.prs || []).map(pr => pr.pr_url).filter(Boolean) } : null;
  }
  const packages = require('../packages');
  if (thread.package) {
    const pkg = thread.package, closing = packages.closingCard(thread);
    const states = packages.itemStates(thread, members);
    return { step: packageStep({ finished: Boolean(closing), abandoned: closing?.abandoned, stopped: pkg.stopped_at,
      archived: thread.archived, blocked: run?.blocked, confirmed: Boolean(pkg.confirmed_rev) }),
    prs: [], parts: states.length ? { merged: states.filter(item => item.state === 'merged').length, total: states.length } : undefined };
  }
  const status = require('../status');
  const stage = thread.package_of ? packages.memberStage(thread, planStatus).key : status.resolveThreadStatus(thread, planStatus).key;
  const boundary = status.doneBoundary(thread);
  const prs = boundary?.prs?.map(pr => pr.pr_url).filter(Boolean) || (boundary?.pr_url ? [boundary.pr_url] : []);
  return { step: stepOf({ stage, archived: thread.archived, blocked: run?.blocked }), prs };
}


function stepOf({ stage, archived, blocked }) {
  if (stage === 'merged') return 'Merged';
  if (archived) return 'Stopped';
  if (blocked) return 'Blocked';
  const stages = { done: 'Pull request ready', verifying: 'Checking', verified: 'Checking',
    building: 'Building', awaiting_done: 'Building', ready: 'Approved',
    planning: 'Planning', idea: 'Planning', review: 'Planning' };
  return Object.hasOwn(stages, stage) ? stages[stage] : null;
}

function packageStep({ finished, abandoned, stopped, archived, blocked, confirmed }) {
  if (finished && !abandoned) return 'Finished';
  if (abandoned || stopped || archived) return 'Stopped';
  if (blocked) return 'Blocked';
  if (!confirmed) return 'Planning';
  return 'Building';
}

function addresses(prs) {
  return (prs || []).filter(Boolean).join('\n');
}

function statusBody({ step, blocked, summary, prs, parts }) {
  const body = [step ? `**${step}**` : null, step === 'Blocked' ? blocked : summary];
  const details = [addresses(prs), parts ? `${parts.merged} of ${parts.total} parts merged` : null].filter(Boolean);
  if (details.length) body.push(details.join('\n'));
  return body.filter(Boolean).join('\n\n');
}

function readyBody({ prs, summary }) {
  const urls = (prs || []).filter(Boolean);
  return [urls.length === 1 ? 'The pull request is ready for review.' : 'The pull requests are ready for review.',
    addresses(urls), summary].filter(Boolean).join('\n\n');
}

function blockedBody({ reason }) {
  return ['The work is blocked.', reason].filter(Boolean).join('\n\n');
}

function mergedBody({ prs }) {
  const urls = (prs || []).filter(Boolean);
  return [urls.length === 1 ? 'The pull request was merged.' : 'The pull requests were merged.',
    addresses(urls)].filter(Boolean).join('\n\n');
}

function describe({ description, summary, suffix }) {
  return [description || summary, suffix].filter(Boolean).join('\n\n');
}

function followsSuffix(url) { return url ? `Follows ${url}` : null; }
function partOfSuffix(url) { return url ? `Part of ${url}` : null; }

module.exports = { runStep, stepOf, packageStep, statusBody, readyBody, blockedBody, mergedBody,
  describe, followsSuffix, partOfSuffix };

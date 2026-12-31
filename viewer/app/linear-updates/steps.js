'use strict';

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

module.exports = { stepOf, packageStep, statusBody, readyBody, blockedBody, mergedBody,
  describe, followsSuffix, partOfSuffix };

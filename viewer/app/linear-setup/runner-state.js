'use strict';

const crypto = require('node:crypto');
const { Store } = require('./store');
const { sentence } = require('../linear/refusals');

const identity = job => ({ workspace_id: job.workspace_id, person_id: job.person.id });
const input = key => { const [machine, project] = JSON.parse(key); return { machine, project }; };
const keyFor = (job, kind, index, attempt) => kind === 'label' ?
  `linear-setup:${job.id}:label:${index}:${attempt}` : `board:setup:${job.id}:${index}:${attempt}`;
const now = owner => new Date(owner.hub.now()).toISOString();
const pick = (job, kind, index) => kind === 'label' ? job.labels[index] : job.rows[index];

async function mutate(owner, key, jobId, fn) {
  return owner.store.change(key, draft => {
    if (!draft || draft.id !== jobId) return Store.NO_CHANGE;
    return fn(draft);
  });
}
async function result(owner, key, job, kind, index, status, text, extra = {}) {
  let stopped = false;
  await mutate(owner, key, job.id, draft => {
    const row = pick(draft, kind, index), before = pick(job, kind, index);
    if (!row || row.attempt !== before.attempt || row.action !== before.action || row.rev !== before.rev || row.wanted !== before.wanted || row.result?.status === 'done' || row.result?.status === 'skipped') return Store.NO_CHANGE;
    row.result = { status, text, at: now(owner), ...extra };
    draft.waiting = null;
    if (status === 'refused' && draft.state !== 'stopped') {
      draft.state = 'stopped'; draft.reason = `${text} Then resume.`; stopped = true;
    }
  });
  if (stopped) await require('./notice').changed(owner, key);
}
async function reserve(owner, key, job, kind, index) {
  let started = false;
  await mutate(owner, key, job.id, draft => {
    if (draft.state !== 'running') return Store.NO_CHANGE;
    const row = pick(draft, kind, index), previous = pick(job, kind, index);
    if (!row || row.attempt !== previous.attempt || row.action !== previous.action || row.rev !== previous.rev || row.wanted !== previous.wanted || row.result?.status === 'done' || row.result?.status === 'skipped') return Store.NO_CHANGE;
    const field = kind === 'label' ? 'id' : 'issue_id';
    row[field] ||= crypto.randomUUID();
    row.attempt = (row.attempt || 0) + 1;
    row.result = null;
    draft.waiting = null;
    started = true;
  });
  return started;
}
async function waiting(owner, key, job, text) {
  await mutate(owner, key, job.id, draft => {
    if (draft.waiting === text || draft.state !== 'running') return Store.NO_CHANGE;
    draft.waiting = text;
  });
}
async function refusal(owner, key, job, kind, index, failure, context) {
  const row = pick(job, kind, index);
  const team = context.entry.teams.find(value => value.id === row.team_id)?.name;
  // Only a create asks Linear to make something; other rows were refused while reading an issue.
  const subject = kind === 'label' ? { resource: 'label', name: row.name, team } :
    row.action === 'create' ? { resource: 'issue', name: row.title_new } :
      { resource: 'link', name: row.issue?.identifier || `the issue for ${row.title}` };
  const text = sentence({ kind: failure, ...subject,
    workspace: context.identity.workspace.name, role: await context.linear.role() });
  await result(owner, key, job, kind, index, 'refused', text, { kind: failure });
}
module.exports = { identity, input, keyFor, now, pick, mutate, result, reserve, waiting, refusal };

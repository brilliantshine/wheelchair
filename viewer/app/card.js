#!/usr/bin/env node
'use strict';

// Spec "How the app reads and drives a session" and protocol/app/cards.md.
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { PROVIDERS } = require('./providers.js');
const { REPORT_MAX, SUMMARY_MAX } = require('./planning-contract.js');

const shown = new Set([
  'lesson',
  'offer',
  'idea',
  'deferred',
  'question',
  'reach',
  'permit',
  'linear_create',
  'approval',
  'progress',
  'needs',
  'done',
  'post_verify',
  'package_done',
  'check',
  'artifact',
  'diagram',
  'image',
  'file',
  'stub',
  'sudo',
  'command',
  'private_secret',
]);

const legacyKinds = new Set(['diagram']);

const roles = {
  round: [],
  next_round: [],
  lesson: ['lead', 'sub-lead', 'worker', 'mapper'],
  offer: ['lead'],
  idea: ['lead'],
  deferred: ['lead'],
  question: ['lead'],
  reach: ['lead'],
  permit: ['lead'],
  linear_create: [],
  approval: ['lead'],
  progress: ['lead', 'sub-lead'],
  needs: ['lead'],
  done: ['lead'],
  post_verify: ['lead'],
  package_done: ['lead'],
  check: ['lead'],
  artifact: ['lead'],
  diagram: ['lead'],
  image: ['lead', 'sub-lead'],
  file: ['lead'],
  stub: ['lead'],
  sudo: ['lead'],
  command: ['lead'],
  private_secret: ['lead'],
  title: ['lead'],
  issue: ['lead'],
  resolve: ['lead'],
  disposition: ['lead'],
  retract: ['lead'],
  message: ['lead', 'sub-lead', 'worker', 'mapper', 'designer'],
  result: ['worker', 'mapper', 'sub-lead', 'designer'],
};

const text = (value) => typeof value === 'string' && value.trim().length > 0;
const artifactName = (v) => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(v) && !v.includes('..') && !v.endsWith('.');
const dimension = (value) => Number.isInteger(value) && value >= 200 && value <= 2560;
const line = (value) => text(value) && !/[\n\r]/.test(value);
const object = (value) => value && typeof value === 'object' && !Array.isArray(value);
const array = (value, check, minimum = 0) => (
  Array.isArray(value) && value.length >= minimum && value.every(check)
);

function truncateTitle(value, limit) {
  const title = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  if (title.length <= limit) return title;
  const space = title.lastIndexOf(' ', limit);
  return `${title.slice(0, space === -1 ? limit : space)}…`;
}

// A sudo card's agent-side fields. The machine service adds request_id, url and editable from
// the helper's answer; an agent may not send them, so only the hub's own acceptance of a
// machine-posted card uses `sudoMachineFields`.
const sudoFields = {
  command: (value) => text(value) && Buffer.byteLength(value, 'utf8') <= 4096 && !value.includes('\0'),
  does: text,
  why: text,
};
const sudoMachineFields = {
  ...sudoFields,
  request_id: (value) => typeof value === 'string' && /^[0-9a-f]{32}$/.test(value),
  url: (value) => typeof value === 'string' && value.startsWith('https://') && value.length > 'https://'.length,
  editable: (value) => array(value, (item) => typeof item === 'string'),
};
const hasUrl = (value) => /https?:\/\//i.test(value);
const privateSecretToken = (value) => text(value) && !/\s/.test(value) && value.length <= 128 && !hasUrl(value) && !require('../pages/credential-guard.js').containsCredential(value);
const privateSecretWhy = (value) => text(value) && !hasUrl(value) && !require('../pages/credential-guard.js').containsCredential(value);
const privateSecretFields = {
  tool_id: privateSecretToken,
  revision: privateSecretToken,
  why: privateSecretWhy,
  operation_id: (value) => value === undefined || privateSecretToken(value),
  replaces_exposed_key: (value) => value === undefined || typeof value === 'boolean',
};

const consentActions = ['plan', 'fix', 'follow-up', 'round', 'none'];
const REVIEW_LABELS = { split: 'Split it off', replacement: 'Open a replacement thread', proposal: 'Open a follow-up' };
const optionalText = (value) => value === undefined || text(value);
const decision = (value) => value === undefined || (object(value)
  && Object.keys(value).every((key) => ['record', 'proof'].includes(key))
  && text(value.record) && text(value.proof));

// follow_up: the scope of the one follow-up option on a consent card. Exactly one of `open` (fresh
// child fields), `repeat` (an earlier question's id in this thread) or `add` (an existing unopened
// stub and the exact text to add). The hub freezes it; nothing here is authority.
const followUpOpen = (v) => object(v) && Object.keys(v).every(k => ['title', 'summary', 'depends_on_parent', 'commits', 'group'].includes(k))
  && text(v.title) && text(v.summary) && typeof v.depends_on_parent === 'boolean' && (v.commits === undefined || array(v.commits, text))
  && (v.group === undefined || (text(v.group) && v.group.trim().length <= 60 && !['none', 'ungrouped'].includes(v.group.trim().toLowerCase())));
const followUp = (v) => v === undefined || (object(v) && Object.keys(v).every(k => ['option', 'open', 'repeat', 'add'].includes(k)) && text(v.option)
  && ['open', 'repeat', 'add'].filter(k => v[k] !== undefined).length === 1
  && (v.open === undefined || followUpOpen(v.open))
  && (v.repeat === undefined || text(v.repeat))
  && (v.add === undefined || (object(v.add) && Object.keys(v.add).length === 2 && /^[0-9a-f]{12}$/.test(v.add.adds_to || '') && text(v.add.summary))));

const optionalBases = v => v === undefined || (Array.isArray(v) && v.length > 0 && v.every(line));
const roundScope = v => v === undefined || (object(v) && Object.keys(v).every(k => ['option', 'when', 'title', 'work', 'summary', 'list', 'base'].includes(k))
  && text(v.option) && ['now', 'after-merge'].includes(v.when) && line(v.title)
  && ['fix', 'plan'].includes(v.work) && text(v.summary) && optionalText(v.list) && optionalBases(v.base));

const issueTitle = v => line(v) && v.length <= 120;
const issueDescription = v => text(v) && v.length <= 4000;
const issueParts = v => array(v, p => object(p) && Object.keys(p).every(k => ['item', 'title', 'description'].includes(k))
  && text(p.item) && (p.title !== undefined || p.description !== undefined)
  && (p.title === undefined || issueTitle(p.title)) && (p.description === undefined || issueDescription(p.description)), 1)
  && new Set(v.map(p => p.item)).size === v.length;

const fields = {
  issue: { title: v => v === undefined || issueTitle(v), description: v => v === undefined || issueDescription(v),
    summary: v => v === undefined || (text(v) && v.length <= 500), blocked: v => v === undefined || v === null || (text(v) && v.length <= 500),
    parts: v => v === undefined || issueParts(v) },
  round: { n: v => Number.isInteger(v) && v >= 2, title: text, work: v => ['fix', 'plan'].includes(v) },
  next_round: { title: text, work: v => ['fix', 'plan'].includes(v), summary: text, list: optionalText, base: optionalBases },
  post_verify: { head: v => v === undefined || (typeof v === 'string' && /^[0-9a-f]{40}$/.test(v)), commits: v => v === undefined || (object(v) && Object.entries(v).every(([alias, sha]) => text(alias) && typeof sha === 'string' && /^[0-9a-f]{40}$/.test(sha))) },
  lesson: {
    action: (v) => ['add', 'replace', 'remove'].includes(v),
    for: (v) => ['lead', 'sub-lead', 'worker', 'reviewer', 'verifier', 'mapper', 'designer', 'researcher'].includes(v),
    why: (v) => line(v) && !/[\v\f\u0085\u2028\u2029]/.test(v),
    text: (v) => v === undefined || (line(v) && v.length <= 300 && !/[\v\f\u0085\u2028\u2029]/.test(v)),
    lesson: (v) => v === undefined || (typeof v === 'string' && /^L[0-9a-f]{6}$/.test(v)),
    only_ai: (v) => v === undefined || v === 'any' || (typeof v === 'string' && Object.hasOwn(PROVIDERS, v)),
    only_project: (v) => v === undefined || typeof v === 'boolean',
  },
  offer: { decision, summary: text, package: (v) => v === undefined || typeof v === 'boolean' },
  idea: {
    bullets: (value) => array(value, (item) => object(item) && text(item.id) && text(item.text), 1),
  },
  deferred: {
    mode: (value) => ['two-part', 'proof-of-concept'].includes(value),
    bullets: (value) => array(value, (item) => object(item) && text(item.id) && text(item.text))
      && new Set(value.map((item) => item.id)).size === value.length
      && new Set(value.map((item) => item.text)).size === value.length,
    locked: (value) => value === undefined || typeof value === 'boolean',
  },
  question: {
    decision,
    follow_up: followUp,
    round: roundScope,
    review_stub: (v) => v === undefined || (object(v) && Object.keys(v).length === 3 && ['split', 'replacement', 'proposal'].includes(v.type) && text(v.option) && object(v.stub) && Object.keys(v.stub).every(k => ['title', 'summary', 'depends_on_parent', 'commits', 'group'].includes(k)) && text(v.stub.title) && text(v.stub.summary) && typeof v.stub.depends_on_parent === 'boolean' && (v.stub.commits === undefined || array(v.stub.commits, text)) && (v.stub.group === undefined || (text(v.stub.group) && v.stub.group.trim().length <= 60 && !['none', 'ungrouped'].includes(v.stub.group.trim().toLowerCase())))),
    mockups: (v) => v === undefined || (object(v) && Object.keys(v).every(k => ['version', 'members', 'key', 'approve', 'swap'].includes(k))
      && (v.version === undefined) !== (v.members === undefined) && (v.version === undefined || text(v.version))
      && (v.members === undefined || (array(v.members, text, 1) && v.members.length <= 50 && new Set(v.members).size === v.members.length))
      && text(v.key) && v.key.length <= 100 && text(v.approve) && (v.swap === undefined || text(v.swap))),
    roadmap_rev: (v) => v === undefined || (Number.isInteger(v) && v >= 0),
    fits: text,
    about_thread: (value) => value === undefined || (typeof value === 'string' && /^[0-9a-f]{12}$/.test(value)),
    question: text,
    options: (value) => (
      array(value, (item) => (
        object(item) && text(item.id) && text(item.label) && text(item.consequence)
      ), 2) && value.length <= 4
    ),
    leaning: text,
    why: text,
    progress: (value) => value === undefined || text(value),
    passes_on: (value) => value === undefined || text(value),
    doc: (value) => value === undefined || ['MAP.md', 'IDEA.md', 'PLAN.md'].includes(value),
    consent: (value) => value === undefined || (object(value)
      && Object.keys(value).every((key) => ['record', 'proof', 'actions'].includes(key))
      && text(value.record) && optionalText(value.proof) && object(value.actions)
      && Object.values(value.actions).every((action) => consentActions.includes(action))),
  },
  reach: { thread: text, why: line },
  permit: { pr_url: text, why: line },
  linear_create: { why: text, workspace: text, team: optionalText, items: (value) => array(value, object, 1) },
  approval: {
    decision,
    objections: (value) => array(value, (item) => (
      object(item)
      && text(item.id)
      && text(item.finding)
      && ['blocking', 'major'].includes(item.severity)
      && text(item.reason)
    )),
    ready: (value) => object(value) && typeof value.ok === 'boolean' && array(value.missing, text),
  },
  progress: {
    stage: (value) => value === undefined || ['build', 'review', 'verify'].includes(value),
    done: (value) => value === undefined || Number.isInteger(value),
    total: (value) => value === undefined || Number.isInteger(value),
    pass: (value) => value === undefined || (Number.isInteger(value) && value >= 1),
    phase: (value) => value === undefined || ['checking', 'fixing', 'clean'].includes(value),
    found: (value) => value === undefined || Number.isInteger(value),
    fixed: (value) => value === undefined || Number.isInteger(value),
    machines: (value) => array(value, text),
    tasks: (value) => value === undefined || (array(value, (item) => (
      object(item) && (Object.getPrototypeOf(item) === Object.prototype || Object.getPrototypeOf(item) === null)
      && Object.keys(item).length === 3 && Object.keys(item).every((key) => ['id', 'title', 'status'].includes(key))
      && text(item.id) && item.id.length <= 40
      && text(item.title) && item.title.length <= 200 && !/[\r\n\v\f\u0085\u2028\u2029]/.test(item.title)
      && ['pending', 'in_progress', 'done', 'blocked'].includes(item.status)
    ), 1) && value.length <= 100 && new Set(value.map((item) => item.id)).size === value.length),
    gaps: (value) => value === undefined || (array(value, (item) => (
      object(item) && (Object.getPrototypeOf(item) === Object.prototype || Object.getPrototypeOf(item) === null)
      && Object.keys(item).length === 4 && Object.keys(item).every((key) => ['id', 'summary', 'detail', 'outcome'].includes(key))
      && text(item.id) && item.id.length <= 40
      && text(item.summary) && item.summary.length <= 200 && !/[\r\n\v\f\u0085\u2028\u2029]/.test(item.summary)
      && text(item.detail) && item.detail.length <= 1200
      && ['fixing', 'fixed', 'rare', 'deferred', 'waiting', 'left'].includes(item.outcome)
    ), 1) && value.length <= 50 && new Set(value.map((item) => item.id)).size === value.length),
    choice_waiting: (value) => typeof value === 'boolean',
  },
  needs: {
    title: text,
    body: text,
    items: (value) => value === undefined || array(value, text),
  },
  package_done: { title: text, shipped: (v) => array(v, text), finished_at: (v) => v === undefined || text(v), note: (v) => v === undefined || text(v), abandoned: (v) => v === undefined || typeof v === 'boolean' },
  done: {
    decision,
    title: text,
    can_do: (value) => array(value, text),
    left_as_is: (value) => array(value, text),
    pr_url: (value) => value === undefined || text(value),
    head: (value) => value === undefined || (typeof value === 'string' && /^[0-9a-f]{40}$/.test(value)),
    prs: (value) => value === undefined || (array(value, item => object(item) && Object.keys(item).every(k => ['repo', 'pr_url', 'head'].includes(k)) && text(item.repo) && typeof item.pr_url === 'string' && /^https:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/\d+$/.test(item.pr_url) && typeof item.head === 'string' && /^[0-9a-f]{40}$/.test(item.head), 1) && new Set(value.map(p => p.repo)).size === value.length && new Set(value.map(p => p.pr_url)).size === value.length),
    note: (value) => value === undefined || text(value),
    verified: (value) => value === undefined || typeof value === 'boolean',
    verification: (value) => value === undefined || ['quick', 'skip'].includes(value),
  },
  check: {
    head: (value) => typeof value === 'string' && /^[0-9a-f]{40}$/.test(value),
    update: (value) => text(value) && value.length <= 300,
    steps: (value) => array(value, (step) => object(step)
      && Object.keys(step).every((key) => ['where', 'do', 'see', 'command', 'agent', 'note'].includes(key))
      && ['app', 'machine'].includes(step.where)
      && text(step.do) && step.do.length <= 300 && text(step.see) && step.see.length <= 300
      && (step.command === undefined || (step.where === 'machine' && text(step.command) && step.command.length <= 1000))
      && ['matched', 'not-tried', 'broken'].includes(step.agent)
      && (step.agent === 'matched' ? step.note === undefined
        : text(step.note) && step.note.length <= 300 && !/[\n\v\f\r\u0085\u2028\u2029]/.test(step.note)), 1) && value.length <= 6,
  },
  artifact: { plan: text, artifact: artifactName, title: text, format: (value) => value === undefined || ['graph', 'form', 'html', 'mockup'].includes(value), width: (value) => value === undefined || dimension(value), height: (value) => value === undefined || dimension(value) },
  diagram: { plan: text, graph: text, title: text, format: (value) => value === undefined || ['graph', 'form', 'html', 'mockup'].includes(value), width: (value) => value === undefined || dimension(value), height: (value) => value === undefined || dimension(value) },
  image: { path: (value) => text(value) && path.isAbsolute(value), title: text, mockup: (value) => value === undefined || (object(value) && Object.keys(value).length === 3 && (Object.hasOwn(value, 'artifact') ? artifactName(value.artifact) : text(value.graph)) && dimension(value.width) && dimension(value.height)) },
  file: { path: (value) => text(value) && path.isAbsolute(value), title: text },
  stub: {
    decision,
    review_approval: optionalText,
    done_row: (value) => value === undefined || (object(value) && Object.keys(value).length === 2 && text(value.card) && text(value.text)),
    build_handoff: (value) => value === undefined || (object(value) && Object.keys(value).length === 2 && text(value.approval) && text(value.result)),
    title: text,
    summary: text,
    depends_on_parent: (value) => typeof value === 'boolean',
    commits: (value) => value === undefined || array(value, text),
    group: (value) => value === undefined || (text(value) && value.trim().length <= 60 && !['none', 'ungrouped'].includes(value.trim().toLowerCase())),
    adds_to: (value) => value === undefined || (typeof value === 'string' && /^[0-9a-f]{12}$/.test(value)),
    duplicate: (value) => value === undefined || typeof value === 'boolean',
  },
  sudo: sudoFields,
  command: sudoFields,
  private_secret: privateSecretFields,
  title: { title: text },
  resolve: { card: text, note: text },
  disposition: {
    id: text,
    proof: optionalText,
    outcome: (value) => ['answered', 'done', 'waiting', 'working', 'stopped'].includes(value),
    reply: optionalText,
    card: optionalText,
    agent: optionalText,
    action: (value) => value === undefined || ['plan', 'fix', 'follow-up', 'round'].includes(value),
    consent: (value) => value === undefined || consentActions.includes(value),
    head: (value) => value === undefined || (typeof value === 'string' && /^[0-9a-f]{40}$/.test(value)),
  },
  retract: { card: text, note: (value) => text(value) && !/[\r\n]/.test(value) },
  message: { to: text, text, asks: (value) => value === undefined || typeof value === 'boolean', passes_on: (value) => value === undefined || text(value) },
  result: {
    comparison: v => v === undefined || comparisonAttachment(v),
    manifest: value => value === undefined || (Array.isArray(value) && value.length >= 1 && value.length <= 50 && value.every(e => object(e) && ((Object.keys(e).length === 1 && text(e.card)) || (Object.keys(e).sort().join(',') === 'artifact,height,title,width' && artifactName(e.artifact) && line(e.title) && dimension(e.width) && dimension(e.height))))),
    task: text,
    outcome: (value) => ['done', 'blocked'].includes(value),
    summary: text,
    report: (value) => value === undefined || text(value),
    commit: (value) => value === undefined || text(value),
    commits: (value) => value === undefined || (object(value) && Object.entries(value).every(([alias, sha]) => text(alias) && typeof sha === 'string' && /^[0-9a-f]{40}$/.test(sha))),
  },
};

// Bound the envelope here; the machine normalizes individual optional fields at intake.
const COMPARISON_MAX_BYTES = 128 * 1024;
const COMPARISON_MAX_ENTRIES = 100;
const boundedComparison = value => Buffer.byteLength(JSON.stringify(value), 'utf8') <= COMPARISON_MAX_BYTES;
const comparisonAttachment = value => object(value) && value.version === 1
  && Object.keys(value).every(k => ['version', 'entries'].includes(k))
  && Array.isArray(value.entries) && value.entries.length <= COMPARISON_MAX_ENTRIES
  && boundedComparison(value);
const onlyKeys = (value, keys) => object(value) && Object.keys(value).every(k => keys.includes(k));
const comparisonId = value => text(value) && value.length <= 128;
function comparisonInput(kind, file, rest) {
  if (rest.length) throw new Error(`usage: card.js ${kind} <json-file>`);
  let input;
  try {
    const bytes = fs.readFileSync(file);
    if (bytes.length > COMPARISON_MAX_BYTES) throw new Error('too large');
    input = JSON.parse(bytes.toString('utf8'));
  } catch { throw new Error('comparison file is invalid JSON or exceeds 128 KiB'); }
  const entry = e => onlyKeys(e, ['id', 'screen', 'device', 'state', 'screenshot', 'mockup', 'observations']);
  const selection = e => onlyKeys(e, ['id', 'note', 'mockup']) && comparisonId(e.id)
    && (e.note === undefined || text(e.note));
  let valid = false;
  if (kind === 'comparison-status') valid = onlyKeys(input, ['cohort_id', 'result_id'])
    && !(input.cohort_id !== undefined && input.result_id !== undefined)
    && (input.cohort_id === undefined || comparisonId(input.cohort_id))
    && (input.result_id === undefined || comparisonId(input.result_id));
  if (kind === 'intake-comparisons') valid = onlyKeys(input, ['result_id', 'entries'])
    && comparisonId(input.result_id) && (array(input.entries, entry) || array(input.entries, selection)) && input.entries.length <= COMPARISON_MAX_ENTRIES;
  if (kind === 'publish-comparisons') valid = onlyKeys(input, ['checkpoint_id', 'cohort_id', 'reports'])
    && comparisonId(input.checkpoint_id) && comparisonId(input.cohort_id)
    && array(input.reports, r => onlyKeys(r, ['result_id', 'summary', 'entries']) && comparisonId(r.result_id)
      && (r.summary === undefined || text(r.summary))
      && (r.entries === undefined || (array(r.entries, selection) && r.entries.length <= COMPARISON_MAX_ENTRIES)), 1)
    && input.reports.length <= COMPARISON_MAX_ENTRIES;
  if (!valid) throw new Error('invalid comparison request');
  return input;
}

const fileMachineFields = { ...fields.file, name: text, size: (value) => Number.isSafeInteger(value) && value >= 0 };

const approvalMachineFields = {
  ...fields.approval,
  warnings: (value) => value === undefined || (array(value, text, 1) && value.length <= 10),
};

// The visible consequence is also the durable evidence for older cards without metadata.
// Keep the field labels unambiguous, including empty optional fields.
function reviewStubDetails(stub) {
  return `Title: ${JSON.stringify(stub.title)}\nSummary: ${JSON.stringify(stub.summary)}\nDepends on parent: ${stub.depends_on_parent ? 'yes' : 'no'}\nCommits: ${JSON.stringify(stub.commits ?? null)}\nGroup: ${JSON.stringify(stub.group ?? null)}`;
}
const REVIEW_FIELD = /^(Title|Summary|Depends on parent|Commits|Group):/;
// Short review copy shows none of the labelled child fields; inline copy shows them and must match exactly.
const showsReviewFields = (option) => typeof option?.consequence === 'string' && option.consequence.split(/\r?\n/).some(line => REVIEW_FIELD.test(line));
function reviewOptionMatches(type, option, stub) {
  const labels = { split: 'Split it off', replacement: 'Open a replacement thread', proposal: 'Open a follow-up' };
  if (!stub || option?.label !== labels[type] || typeof option?.consequence !== 'string') return false;
  const fields = /^(Title|Summary|Depends on parent|Commits|Group):/;
  const shown = option.consequence.split(/\r?\n/).filter(line => fields.test(line));
  return shown.join('\n') === reviewStubDetails(stub);
}

// `options.machine` is true only where the hub accepts a card the machine service posted.
function validate(kind, card, role, options = {}) {
  if (!fields[kind]) return { ok: false, reason: `unknown card kind: ${kind}` };
  if (!object(card)) return { ok: false, reason: 'card must be one JSON object' };
  if (card.kind !== undefined && card.kind !== kind) {
    return { ok: false, reason: 'kind must equal the command-line kind' };
  }
  const spec = options.machine && kind === 'file' ? fileMachineFields
    : options.machine && kind === 'sudo' ? sudoMachineFields
    : options.machine && kind === 'approval' ? approvalMachineFields : fields[kind];
  const allowed = new Set([...Object.keys(spec), 'kind']);
  for (const key of Object.keys(card)) {
    if (!allowed.has(key)) return { ok: false, reason: `unknown field: ${key}` };
  }
  for (const [key, check] of Object.entries(spec)) {
    if (!check(card[key])) return { ok: false, reason: `invalid or missing field: ${key}` };
  }
  if (kind === 'issue' && !['title', 'description', 'summary', 'blocked', 'parts'].some(key => card[key] !== undefined)) return { ok: false, reason: 'issue needs at least one field' };
  if (kind === 'post_verify' && ((card.head === undefined) === (card.commits === undefined))) return { ok: false, reason: 'provide exactly one of head or commits' };
  if (kind === 'package_done' && card.finished_at === undefined) return { ok: false, reason: 'finished_at is required on package_done; refresh your coordinator instructions and read finished_at from package status' };
  if (kind === 'done') {
    if (card.prs !== undefined && (card.pr_url !== undefined || card.head !== undefined)) return { ok: false, reason: 'provide either pr_url and head or prs' };
    if (card.prs === undefined && !text(card.pr_url)) return { ok: false, reason: 'invalid or missing field: pr_url' };
    if (card.prs === undefined && !/^[0-9a-f]{40}$/.test(card.head || '')) return { ok: false, reason: 'invalid or missing field: head' };
  }
  if (kind === 'done' && card.verified === true && card.verification !== undefined) return { ok: false, reason: 'verified cannot be combined with verification' };
  if (['artifact', 'diagram'].includes(kind) && (card.format === 'mockup' ? !dimension(card.width) || !dimension(card.height) : card.width !== undefined || card.height !== undefined)) return { ok: false, reason: 'width and height are required only for mockup diagrams' };
  if (kind === 'question' && card.review_stub && (card.consent || card.decision || new Set(card.options.map(o => o.id)).size !== card.options.length || new Set(card.options.map(o => o.label)).size !== card.options.length || !card.options.some(o => o.id === card.review_stub.option && (showsReviewFields(o) ? reviewOptionMatches(card.review_stub.type, o, card.review_stub.stub) : o.label === REVIEW_LABELS[card.review_stub.type])))) return { ok: false, reason: 'review_stub needs a supported affirmative option; if its consequence shows the child fields they must match the exact child details' };
  if (kind === 'question' && card.follow_up && (!card.consent || card.review_stub || card.decision || card.mockups)) return { ok: false, reason: 'follow_up requires consent and cannot be combined with review_stub, decision or mockups' };
  if (kind === 'question' && card.consent && Object.values(card.consent.actions).includes('follow-up') && !card.follow_up) return { ok: false, reason: 'a follow-up offer needs its exact scope; post the card again with follow_up: {"option": <the follow-up option id>, "open": {title, summary, depends_on_parent, commits?, group?}} to open a new thread, {"option", "repeat": <earlier question id>} to confirm the same proposal again, or {"option", "add": {"adds_to", "summary"}} to add to an unopened stub' };
  if (kind === 'question' && card.follow_up && (Object.values(card.consent.actions).filter(v => v === 'follow-up').length !== 1 || card.consent.actions[card.follow_up.option] !== 'follow-up' || new Set(card.options.map(o => o.id)).size !== card.options.length || new Set(card.options.map(o => o.label)).size !== card.options.length)) return { ok: false, reason: 'follow_up.option must name the one option mapped to follow-up, and option ids and labels must be distinct' };
  if (kind === 'question' && card.round && (!card.consent || card.review_stub || card.decision || card.mockups)) return { ok: false, reason: 'round requires consent and cannot be combined with review_stub, decision or mockups' };
  if (kind === 'question' && card.consent && Object.values(card.consent.actions).includes('round') && !card.round) return { ok: false, reason: 'a round offer needs its exact scope in round' };
  if (kind === 'question' && card.round && (Object.values(card.consent.actions).filter(v => v === 'round').length !== 1 || card.consent.actions[card.round.option] !== 'round' || new Set(card.options.map(o => o.id)).size !== card.options.length || new Set(card.options.map(o => o.label)).size !== card.options.length)) return { ok: false, reason: 'round.option must name the one option mapped to round, and option ids and labels must be distinct' };
  if (kind === 'stub' && card.review_approval && (card.adds_to !== undefined || card.done_row || card.build_handoff || card.duplicate !== undefined)) return { ok: false, reason: 'review_approval requires its own child' };
  if (kind === 'stub' && card.group !== undefined && card.adds_to !== undefined) return { ok: false, reason: 'group cannot be used with adds_to' };
  if (kind === 'stub' && card.duplicate !== undefined && card.adds_to === undefined) return { ok: false, reason: 'duplicate requires adds_to' };
  if (kind === 'stub' && card.build_handoff && (card.adds_to !== undefined || card.decision !== undefined || card.done_row !== undefined)) return { ok: false, reason: 'build_handoff requires its own child' };
  if (kind === 'stub' && card.adds_to !== undefined && (card.depends_on_parent || card.commits !== undefined)) return { ok: false, reason: "an addition can't depend on this thread's unmerged work; post your own stub" };
  if (kind === 'lesson' && ((card.action !== 'remove' && card.text === undefined) || (card.action !== 'add' && card.lesson === undefined) || (card.action === 'add' && card.lesson !== undefined) || (card.action === 'remove' && (card.text !== undefined || card.only_ai !== undefined || card.only_project !== undefined)))) return { ok: false, reason: 'invalid fields for lesson action' };
  if (kind === 'question' && !card.options.some((option) => option.id === card.leaning)) {
    return { ok: false, reason: 'leaning must name an option' };
  }
  if (kind === 'question' && card.consent) {
    const ids = card.options.map((option) => option.id);
    const mapped = Object.keys(card.consent.actions);
    const values = Object.values(card.consent.actions);
    if (mapped.length !== ids.length || !ids.every((id) => mapped.includes(id))) return { ok: false, reason: 'consent actions must name every option' };
    if (!values.includes('none') || values.every((action) => action === 'none')) return { ok: false, reason: 'consent needs an offered action and a none option' };
  }
  if (kind === 'question' && card.consent && card.decision) return { ok: false, reason: 'a consent card cannot carry out a decision; post them separately' };
  if (kind === 'disposition' && ((card.outcome === 'answered' && !card.reply) || (card.outcome === 'waiting' && Boolean(card.card) === Boolean(card.agent)))) {
    return { ok: false, reason: card.outcome === 'answered' ? 'answered needs reply, copied from your public answer' : 'waiting needs exactly one of card or agent' };
  }
  if (kind === 'progress' && (card.done < 0 || card.total < card.done)) {
    return { ok: false, reason: 'progress counts are invalid' };
  }
  if (kind === 'progress') {
    const build = card.stage === undefined || card.stage === 'build';
    const required = build ? ['done', 'total'] : ['pass', 'phase'];
    const forbidden = build ? ['pass', 'phase', 'found', 'fixed'] : ['done', 'total', 'tasks'];
    if (card.stage !== 'verify' || !['fixing', 'clean'].includes(card.phase)) forbidden.push('gaps');
    if (!build && card.phase === 'fixing') required.push('found', 'fixed');
    else if (!build && (card.phase === 'checking' || card.stage === 'verify')) forbidden.push('found', 'fixed');
    else if (!build && card.phase === 'clean') {
      if (card.found !== undefined && card.fixed === undefined) required.push('fixed');
      if (card.fixed !== undefined && card.found === undefined) required.push('found');
    }
    for (const key of required) {
      if (card[key] === undefined) return { ok: false, reason: `invalid or missing field: ${key}` };
    }
    for (const key of forbidden) {
      if (card[key] !== undefined) return { ok: false, reason: `invalid or missing field: ${key}` };
    }
    if (build && card.tasks !== undefined && (card.tasks.length !== card.total
        || card.tasks.filter((task) => task.status === 'done').length !== card.done)) {
      return { ok: false, reason: 'progress counts are invalid' };
    }
    if (card.gaps && card.phase === 'clean' && card.gaps.some((gap) => !['rare', 'deferred'].includes(gap.outcome))) return { ok: false, reason: 'invalid or missing field: gaps' };
    if (card.gaps && card.phase === 'fixing' && (card.found !== card.gaps.length || card.fixed !== card.gaps.filter((gap) => gap.outcome === 'fixed').length)) return { ok: false, reason: 'progress counts are invalid' };
    if (card.found < 0 || card.fixed < 0 || card.fixed > card.found
        || (card.phase === 'fixing' && card.found < 1)
        || (card.phase === 'clean' && card.found !== undefined && card.fixed !== card.found)) {
      return { ok: false, reason: 'progress counts are invalid' };
    }
  }
  if (kind === 'result' && card.task === 'planning') {
    if (!line(card.summary) || card.summary.length > SUMMARY_MAX) return { ok: false, reason: `a planning summary is one line of at most ${SUMMARY_MAX} characters` };
    if (card.commit !== undefined || card.commits !== undefined || card.manifest !== undefined || card.comparison !== undefined) return { ok: false, reason: 'a planning result carries no commit or manifest' };
    if (card.outcome === 'done' && !text(card.report)) return { ok: false, reason: 'a planning result needs its report text' };
    if (Buffer.byteLength(card.report || '', 'utf8') > REPORT_MAX) return { ok: false, reason: `a planning report is at most ${REPORT_MAX} bytes` };
  }
  if (kind === 'linear_create' && !options.hub) {
    return { ok: false, reason: `${role || 'agent'} may not post linear_create` };
  }
  if (role && !roles[kind].includes(role)) {
    return { ok: false, reason: `${role} may not post ${kind}` };
  }
  return { ok: true, card: { ...card, kind } };
}

// Which card a resolve may close: an open needs card a lead posted in this thread, or, for a
// lead, an open question. The hub's own needs cards (system) close themselves or have their
// own button.
function blockingNeeds(thread, cardId) {
  return (thread.sessions || []).some((session) => session.live && session.needs_card === cardId && session.needs_open);
}

function resolvable(thread, cardId, mode) {
  const target = (thread.cards || []).find((item) => item.id === cardId && !item.replaced);
  if (!target) return { ok: false, reason: 'no such card in this thread' };
  if (target.kind !== 'needs' && !(mode === 'lead' && ['question', 'post_verify'].includes(target.kind))) {
    return { ok: false, reason: mode === 'lead' ? 'only a needs, question or post_verify card can be resolved' : 'only a needs card can be resolved' };
  }
  if (target.kind === 'needs' && target.system && !(target.auto_merge === true && mode !== 'lead')) return { ok: false, reason: 'a system needs card closes itself' };
  if (target.answered || target.retracted_at) return { ok: false, reason: 'card is already answered' };
  return { ok: true, card: target };
}

function retractable(thread, cardId) {
  const target = (thread.cards || []).find((item) => item.id === cardId && !item.replaced);
  if (!target) return { ok: false, reason: 'no such card in this thread' };
  if (!['question', 'offer', 'approval', 'needs', 'sudo', 'command', 'private_secret', 'deferred', 'reach', 'permit', 'linear_create', 'progress', 'post_verify'].includes(target.kind)) {
    return { ok: false, reason: 'only a question, offer, approval, needs, sudo, command, private_secret, deferred, reach, permit, linear_create, progress or post_verify card can be retracted' };
  }
  if (target.kind === 'needs' && target.system) return { ok: false, reason: 'a system needs card closes itself' };
  if (target.kind === 'post_verify') {
    if (target.retracted_at) return { ok: false, reason: 'card is already answered' };
    if (target.state === 'running' && !target.answered) return { ok: true, card: target };
    if (!thread.package_of || !['finished', 'skipped'].includes(target.state)) return { ok: false, reason: 'card is already answered' };
    const { doneBoundary, isNewerThanBoundary } = require('./status.js');
    const boundary = doneBoundary(thread);
    if (!boundary || !isNewerThanBoundary(thread, target, boundary)) {
      return { ok: false, reason: 'only a post-verification card newer than the last done card can be retracted' };
    }
    if ((thread.cards || []).some((c) => c.kind === 'done' && !c.retracted_at && c.post_verify_card === target.id)) {
      return { ok: false, reason: 'post-verification card is attached to a done card' };
    }
    return { ok: true, card: target };
  }
  if (target.kind === 'private_secret') {
    const state = target.data?.state || target.state;
    if (target.retracted_at) return { ok: false, reason: 'card is already answered' };
    if (['supplied', 'expired', 'cancelled', 'unconfirmed', 'refused'].includes(state)) {
      return { ok: false, reason: `the private secret request is already ${state}` };
    }
    return { ok: true, card: target };
  }
  if (!['sudo', 'command'].includes(target.kind) && (target.answered || target.retracted_at)) return { ok: false, reason: 'card is already answered' };
  return { ok: true, card: target };
}

function post(urlText, token, body, { timeout } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlText);
    const payload = JSON.stringify(body);
    const transport = url.protocol === 'https:' ? https : http;
    const request = transport.request(
      url,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(payload),
          'x-wheelchair-session-token': token,
        },
      },
      (response) => {
        let output = '';
        response.on('data', (chunk) => { output += chunk; });
        response.on('end', () => resolve({ status: response.statusCode, body: output }));
      },
    );
    request.on('error', reject);
    if (timeout) request.setTimeout(timeout, () => request.destroy(new Error('request timed out')));
    request.end(payload);
  });
}

function repoTop() {
  if (process.env.WHEELCHAIR_PRIMARY_WORKTREE) return process.env.WHEELCHAIR_PRIMARY_WORKTREE;
  try { return execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return process.cwd(); }
}

function cardFile(card, ext, top = repoTop()) {
  const base = path.join(top, 'docs', 'plans', card.plan);
  if (card.kind === 'artifact') return path.join(base, 'artifacts', `${card.artifact}${ext}`);
  const legacy = path.join(base, 'graphs', `${card.graph}${ext}`);
  try { fs.statSync(legacy); } catch (error) { if (error.code === 'ENOENT') return path.join(base, 'artifacts', `${card.graph}${ext}`); }
  return legacy;
}

function containedGraphPath(top, filePath) {
  let realPlans;
  let realFile;
  try {
    realPlans = fs.realpathSync(path.join(top, 'docs', 'plans'));
    realFile = fs.realpathSync(filePath);
  } catch {
    throw new Error(`graph file could not be read: ${filePath}`);
  }
  const rel = path.relative(realPlans, realFile);
  const parts = rel.split(path.sep);
  if (parts.length !== 3 || !parts[0] || parts[0] === '..' || !['artifacts', 'graphs'].includes(parts[1]) || !parts[2] || parts[2] === '..') {
    throw new Error(`graph file is outside docs/plans/<plan>/artifacts or graphs: ${filePath}`);
  }
  if (!fs.lstatSync(filePath).isFile()) {
    throw new Error(`graph file must be a regular file inside docs/plans/<plan>/artifacts or graphs: ${filePath}`);
  }
  return realFile;
}

function checkGraphFile(card) {
  const top = repoTop();
  const filePath = cardFile(card, '.json', top);
  const realFile = containedGraphPath(top, filePath);
  let bytes;
  try { bytes = fs.readFileSync(realFile); } catch { throw new Error(`graph file could not be read: ${filePath}`); }
  const { ClientError, parseJson, validateGraph, needsLayout, positionGraph, canonicalBytes } = require('../server.js');
  let parsed;
  let graph;
  try {
    parsed = parseJson(bytes);
    graph = validateGraph(parsed);
  } catch (error) {
    if (!(error instanceof ClientError)) throw error;
    const ids = Array.isArray(error.extra && error.extra.ids) && error.extra.ids.length ? ` (${error.extra.ids.join(', ')})` : '';
    throw new Error(`graph file would not draw: ${error.code}${ids}: ${error.detail} See protocol/${card.kind === 'artifact' ? 'artifacts' : 'graphs'}.md; fix ${filePath} and post again`);
  }
  if (needsLayout(parsed)) {
    positionGraph(graph);
    const tmp = `${realFile}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, canonicalBytes(graph));
    fs.renameSync(tmp, realFile);
  }
}

// Builds the gallery request; options are the lead's public caption, reply target and notes.
function galleryInput(kind, file, rest) {
  const flags = { 'publish-mockups': ['--caption', '--reply-to', '--notes-file'], 'agree-mockups': ['--decision', '--chat-message'], 'recover-mockups': [], 'restore-mockups': [], 'restore-baseline': ['--group'] }[kind];
  const given = {};
  for (let i = 0; i < rest.length; i += 2) {
    if (!flags.includes(rest[i]) || rest[i + 1] === undefined || Object.hasOwn(given, rest[i])) throw new Error(`usage: card.js ${kind} <${kind === 'recover-mockups' ? 'json-file' : kind === 'publish-mockups' ? 'result-card-id' : kind === 'restore-baseline' ? 'agreed-version-id' : 'question-card-id'}>${flags.map(f => ` [${f} <value>]`).join('')}`);
    given[rest[i]] = rest[i + 1];
  }
  if (kind === 'recover-mockups') return { op: 'recover', set: JSON.parse(fs.readFileSync(file, 'utf8')).set };
  if (kind === 'restore-baseline') return { op: 'restore-baseline', version_id: file, ...(given['--group'] !== undefined ? { group_id: given['--group'] } : {}) };
  if (kind === 'restore-mockups') return { op: 'restore-agreed', question_id: file };
  if (kind === 'agree-mockups') return { op: 'agree', question_id: file, ...(given['--decision'] !== undefined ? { decision: given['--decision'] } : {}), ...(given['--chat-message'] !== undefined ? { message_id: given['--chat-message'] } : {}) };
  let notes;
  if (given['--notes-file'] !== undefined) { try { notes = JSON.parse(fs.readFileSync(given['--notes-file'], 'utf8')); } catch { throw new Error('notes file is not valid JSON'); } }
  return { op: 'publish', result_id: file, ...(given['--caption'] !== undefined ? { caption: given['--caption'] } : {}), ...(given['--reply-to'] !== undefined ? { reply_to: given['--reply-to'] } : {}), ...(notes !== undefined ? { notes } : {}) };
}

async function main(argv) {
  const [kind, file] = argv;
  if (!kind || !file) throw new Error('usage: card.js <kind> <json-file>');
  const comparisonRoutes = { 'publish-comparisons': 'publish', 'comparison-status': 'status', 'intake-comparisons': 'intake' };
  if (Object.hasOwn(comparisonRoutes, kind)) {
    const input = comparisonInput(kind, file, argv.slice(2));
    const token = process.env.WHEELCHAIR_SESSION_TOKEN;
    if (!token) throw new Error('WHEELCHAIR_SESSION_TOKEN is required');
    const origin = process.env.WHEELCHAIR_MACHINE_URL || process.env.WHEELCHAIR_MACHINE_ORIGIN || 'http://127.0.0.1:7374';
    const endpoint = new URL(`/v1/agent/comparisons/${comparisonRoutes[kind]}`, origin).toString();
    let response;
    try { response = await post(endpoint, token, input, { timeout: 30000 }); } catch { throw new Error('could not confirm acceptance; run the same command again with the same file'); }
    if (response.status >= 500) throw new Error('could not confirm acceptance; run the same command again with the same file');
    if (response.status < 200 || response.status >= 300) throw new Error(response.body);
    process.stdout.write(`${JSON.stringify(JSON.parse(response.body))}\n`);
    return;
  }
  if (['publish-mockups', 'recover-mockups', 'agree-mockups', 'restore-mockups', 'restore-baseline'].includes(kind)) {
    const token = process.env.WHEELCHAIR_SESSION_TOKEN;
    if (!token) throw new Error('WHEELCHAIR_SESSION_TOKEN is required');
    const input = galleryInput(kind, file, argv.slice(2));
    const origin = process.env.WHEELCHAIR_MACHINE_ORIGIN || 'http://127.0.0.1:7374';
    const endpoint = process.env.WHEELCHAIR_MACHINE_URL ? new URL('/v1/agent/gallery', process.env.WHEELCHAIR_MACHINE_URL).toString() : `${origin}/v1/agent/gallery`;
    let response;
    try { response = await post(endpoint, token, input, { timeout: 30000 }); } catch { throw new Error('could not confirm acceptance; run the same command again'); }
    if (response.status >= 500) throw new Error('could not confirm acceptance; run the same command again');
    if (response.status < 200 || response.status >= 300) throw new Error(response.body);
    process.stdout.write(`${JSON.stringify(JSON.parse(response.body))}\n`);
    return;
  }
  let card;
  try {
    card = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    throw new Error('card file is not valid JSON');
  }
  const checked = validate(kind, card);
  if (!checked.ok) throw new Error(checked.reason);
  if (['artifact', 'diagram'].includes(kind) && card.format === 'mockup') {
    const filePath = cardFile(checked.card, '.html');
    let stat;
    try { stat = fs.statSync(filePath); } catch { throw new Error('mockup file does not exist'); }
    if (!stat.isFile()) throw new Error('mockup file is not a regular file');
    if (stat.size > 2 * 1024 * 1024) throw new Error('mockup file exceeds 2 MiB');
  }
  // A graph the viewer would refuse to draw shows only its error in the thread, so refuse it here.
  if (['artifact', 'diagram'].includes(kind) && (card.format === undefined || card.format === 'graph')) checkGraphFile(checked.card);
  const token = process.env.WHEELCHAIR_SESSION_TOKEN;
  if (!token) throw new Error('WHEELCHAIR_SESSION_TOKEN is required');
  // The service listens on its tailnet address only, and names it in each session's environment.
  const origin = process.env.WHEELCHAIR_MACHINE_ORIGIN || 'http://127.0.0.1:7374';
  const endpoint = process.env.WHEELCHAIR_MACHINE_URL || `${origin}/v1/agent/cards`;
  const result = await post(endpoint, token, checked.card);
  if (result.status < 200 || result.status >= 300) {
    throw new Error(`machine refused card (${result.status}): ${result.body}`);
  }
  const body = JSON.parse(result.body);
  const receipt = ['title', 'resolve', 'retract', 'disposition', 'issue'].includes(kind) ? { ok: true } : { id: body.id, kind };
  if (kind === 'issue') { receipt.linear = body.linear; process.stdout.write(`${JSON.stringify(receipt)}\n`); return; }
  // A lesson's receipt names the lesson, including a repeat the hub saved earlier (no new card id then).
  if (kind === 'done' && typeof body.head === 'string') receipt.head = body.head;
  if (kind === 'lesson' && typeof body.lesson === 'string') receipt.lesson = body.lesson;
  if (kind === 'question' && (body.mockups || body.group_id)) {
    // An exact-set question reports its frozen group; a repeat of the same retry key says replay.
    const m = body.mockups;
    Object.assign(receipt, { group_id: m ? m.group_id : body.group_id, version_id: (m ? m.version_id : body.version_id) ?? null, members: m ? m.members.map(x => x.id) : body.members, ...((m ? m.files : body.files) ? { files: m ? m.files : body.files } : {}), replay: body.replay === true });
  }
  if (body.spooled === true) receipt.queued = true;
  if (body.held === true) receipt.held = true;
  process.stdout.write(`${JSON.stringify(receipt)}\n`);
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`card: ${error.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = { galleryInput, blockingNeeds, fields, legacyKinds, resolvable, retractable, roles, shown, truncateTitle, validate, reviewStubDetails, reviewOptionMatches, showsReviewFields, REVIEW_LABELS };

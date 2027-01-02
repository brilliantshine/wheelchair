#!/usr/bin/env node
'use strict';

// Spec "Machine service on the hub": agent git, session, and screen requests via the local service.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { PHYSICAL_CLI } = require('../../connectors').antigravitySelection;

const RETRY_MS = 90_000;
const RETRY_DELAY_MS = 1_000;

function request(urlText, token, body, deadline) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlText);
    const payload = JSON.stringify(body);
    const transport = url.protocol === 'https:' ? https : http;
    let timer;
    const request = transport.request(
      url,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(payload),
          'x-wheelchair-session-token': token,
          ...(deadline === undefined ? {} : { 'x-wheelchair-launch-deadline': String(deadline) }),
        },
      },
      (response) => {
        let output = '';
        response.on('data', (chunk) => { output += chunk; });
        response.on('end', () => { clearTimeout(timer); resolve({ status: response.statusCode, output }); });
        response.on('error', (error) => { clearTimeout(timer); reject(error); });
      },
    );
    request.on('error', (error) => { clearTimeout(timer); reject(error); });
    if (deadline !== undefined) {
      timer = setTimeout(() => request.destroy(new Error('hub unavailable')), Math.max(0, deadline - Date.now()));
    }
    request.end(payload);
  });
}

function flags(args) {
  const output = { _: [] };
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '-m') output.message = args[++index];
    else if (args[index] === '--start-now') output['start-now'] = true;
    else if (!args[index].startsWith('--')) output._.push(args[index]);
    else { const name = args[index].slice(2), value = args[index + 1]; if (['round', 'verification-round', 'verification-slot', 'verification-replaces', 'task', 'attempt', 'pass', 'slots', 'result', 'generation', 'operation', 'finish', 'finish-label', 'boundary', 'reason', 'summary', 'summary-file', 'verification', 'level', 'expected-lead', 'token', 'text-file', 'expected-title', 'expected-text-file'].includes(name) && (value === undefined || value.startsWith('--'))) throw new Error(`--${name} requires a value`); output[name] = value; index += 1; }
  }
  return output;
}

function takeRepo(args, missingError) {
  const rest = []; let repo;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '-m' || arg === '--message') { rest.push(arg, args[++i]); }
    else if (arg === '--repo' || arg.startsWith('--repo=')) {
      if (repo !== undefined) throw new Error('invalid --repo');
      repo = arg === '--repo' ? args[++i] : arg.slice(7);
      if (!repo) throw new Error(missingError);
    } else rest.push(arg);
  }
  return { repo, rest };
}

function gitRequest(operation, tail) {
  const operations = ['fetch', 'commit', 'merge', 'cherry-pick', 'revert', 'push', 'pr', 'worktree-remove'];
  if (!operations.includes(operation)) throw new Error('unsupported git operation');
  const selection = takeRepo(tail, 'invalid --repo');
  const repo = selection.repo; tail = selection.rest;
  if (repo !== undefined && operation === 'worktree-remove') throw new Error('invalid --repo');
  const parsed = flags(tail);
  const paths = parsed.paths ? String(parsed.paths).split(',').filter(Boolean) : [];
  if (operation === 'commit' && !paths.length) throw new Error('commit requires --paths');
  if (operation === 'commit' && !parsed.message) throw new Error('commit requires --message (or -m)');
  const commitArgs = [];
  if (operation === 'commit') {
    for (let index = 0; index < tail.length; index += 1) {
      if (tail[index] === '--paths') { index += 1; continue; }
      if (tail[index] === '-m' || tail[index] === '--message') { index += 1; continue; }
      commitArgs.push(tail[index]);
    }
  }
  return {
    path: '/git',
    // Git and gh own their flags.  Only commit's local --paths/-m controls are consumed here.
    body: { operation, ...(repo === undefined ? {} : { repo }), args: operation === 'commit' ? commitArgs : tail, paths, message: parsed.message },
  };
}

function sessionRequest(operation, tail) {
  if (operation === 'recovery') {
    const [verb, name, ...args] = tail;
    if (verb === 'read' && name && !args.length) return { path: '/session', body: { action: 'recovery-read', name } };
    const parsed = flags(args);
    const fields = ['item', 'revision', 'disposition', 'reason'];
    if (parsed.disposition === 'escalation') fields.push('decision');
    if (parsed.disposition === 'handoff') fields.push('replacement', 'attempt', 'context');
    if (verb !== 'settle' || !name || parsed._.length || fields.some(field => !parsed[field] || parsed[field].startsWith('--'))
      || Object.keys(parsed).some(key => key !== '_' && !fields.includes(key))
      || !['stale', 'handled', 'escalation', 'handoff'].includes(parsed.disposition)) {
      throw new Error('usage: session recovery read <helper> | session recovery settle <helper> --item ID --revision REV --disposition stale|handled|escalation|handoff --reason TEXT [--decision ID | --replacement NAME --attempt ID --context TEXT]');
    }
    return { path: '/session', body: { action: 'recovery-settle', name, ...Object.fromEntries(fields.map(field => [field, parsed[field]])) } };
  }
  if (operation === 'switch-base' || operation === 'create-branch') return baseRequest(operation, tail);
  if (!['start', 'stop', 'list', 'leads', 'history', 'planning-result', 'planning-close', 'planning-supersede', 'verification-open', 'verification-omit', 'verification-reconcile', 'verification-report', 'verification-settle'].includes(operation)) {
    throw new Error('unsupported session operation');
  }
  if (operation === 'leads') return { path: '/session', body: { action: 'leads', all_projects: tail.includes('--all-projects') } };
  const parsed = flags(tail);
  if (operation === 'verification-open') {
    if (!parsed.attempt || !/^[1-9][0-9]*$/.test(parsed.pass || '') || !/^[1-2]$/.test(parsed.slots || '') || !Number.isSafeInteger(Number(parsed.pass))) throw new Error('verification-open requires --attempt, positive --pass and --slots 1 or 2');
    return { path: '/session', body: { action: operation, attempt: parsed.attempt, pass: Number(parsed.pass), slots: Number(parsed.slots) } };
  }
  if (['verification-reconcile', 'verification-report', 'verification-settle'].includes(operation)) {
    const allowed = new Set(['_', 'verification-round', 'verification-slot', 'attempt', ...(operation === 'verification-report' ? ['result'] : [])]);
    if (Object.keys(parsed).some(key => !allowed.has(key)) || parsed._.length || !parsed['verification-round'] || !/^[1-2]$/.test(parsed['verification-slot'] || '') || !parsed.attempt || (operation === 'verification-report' && !parsed.result)) throw new Error(`${operation} requires --verification-round, --verification-slot 1 or 2, --attempt${operation === 'verification-report' ? ' and --result' : ''}`);
    return { path: '/session', body: { action: operation, verification_round: parsed['verification-round'], verification_slot: Number(parsed['verification-slot']), attempt: parsed.attempt, ...(operation === 'verification-report' ? { result: parsed.result } : {}) } };
  }
  if (operation === 'verification-omit') {
    if (!parsed['verification-round'] || parsed['verification-slot'] !== '2' || parsed._.length) throw new Error('verification-omit requires --verification-round and --verification-slot 2');
    return { path: '/session', body: { action: operation, verification_round: parsed['verification-round'], verification_slot: 2 } };
  }
  if (operation === 'history') return { path: '/session', body: { action: 'history', before: parsed.before, limit: parsed.limit } };
  if (['planning-result', 'planning-close', 'planning-supersede'].includes(operation)) {
    if (!parsed._[0] || (operation === 'planning-close' && !parsed.as)) throw new Error('usage: session planning-result <id> | planning-close <id> --as adopted|set-aside | planning-supersede <name>');
    return { path: '/session', body: { action: operation, id: parsed._[0], ...(operation === 'planning-close' ? { as: parsed.as } : {}) } };
  }
  if (operation !== 'start') return { path: '/session', body: { action: operation, name: parsed._[0] } };
  if (!parsed.role || !parsed.attempt || !parsed['brief-file']) {
    throw new Error('start requires --role --brief-file --attempt');
  }
  if (parsed['verification-slot'] !== undefined && !/^[1-2]$/.test(parsed['verification-slot'])) throw new Error('verification-slot must be 1 or 2');
  const cli = parsed.cli === PHYSICAL_CLI || parsed['quota-pool'] !== undefined ? parsed.cli : undefined;
  if (parsed.cli && cli === undefined) process.stderr.write('--cli is ignored: the hub picks the provider\n');
  return {
    path: '/session',
    body: {
      action: operation,
      role: parsed.role,
      ...(parsed.purpose !== undefined ? { purpose: parsed.purpose } : {}),
      ...(parsed['input-commit'] !== undefined ? { input_commit: parsed['input-commit'] } : {}),
      ...(parsed['post-verify'] !== undefined ? { post_verify: parsed['post-verify'] } : {}),
      provider: parsed.provider,
      not_provider: parsed['not-provider'],
      ...(parsed['quota-pool'] !== undefined ? { quota_pool: parsed['quota-pool'] } : {}),
      ...(cli === undefined ? {} : { cli }),
      tier: parsed.tier || 'top',
      ...(parsed.effort !== undefined ? { effort: parsed.effort } : {}),
      attempt_id: parsed.attempt,
      ...(parsed.round !== undefined ? { round: parsed.round } : {}),
      ...(parsed['verification-round'] !== undefined ? { verification_round: parsed['verification-round'] } : {}),
      ...(parsed['verification-slot'] !== undefined ? { verification_slot: Number(parsed['verification-slot']) } : {}),
      ...(parsed['verification-replaces'] !== undefined ? { verification_replaces: parsed['verification-replaces'] } : {}),
      ...(parsed.task !== undefined ? { task: parsed.task } : {}),
      ...(parsed.title !== undefined ? { title: parsed.title } : {}),
      brief: fs.readFileSync(parsed['brief-file'], 'utf8'),
      replaces: parsed.replaces,
    },
  };
}

function baseRequest(operation, tail) {
  const { repo, rest } = takeRepo(tail, 'invalid --repo');
  const usage = operation === 'create-branch' ? 'usage: wc.js session create-branch <name> [--from <branch>] [--repo <alias>]'
    : 'usage: wc.js session switch-base <branch>|--continue|--abort|--finish <commit> [--repo <alias>]';
  const word = value => typeof value === 'string' && value && !value.startsWith('-');
  const body = { action: operation, ...(repo === undefined ? {} : { repo }) };
  const [first, second, third] = rest;
  if (operation === 'create-branch' && word(first) && (rest.length === 1 || (rest.length === 3 && second === '--from' && word(third)))) {
    return { path: '/session', body: { ...body, name: first, ...(third ? { from: third } : {}) } };
  }
  if (operation === 'switch-base') {
    if (rest.length === 1 && word(first)) return { path: '/session', body: { ...body, branch: first } };
    if (rest.length === 1 && ['--continue', '--abort'].includes(first)) return { path: '/session', body: { ...body, step: first.slice(2) } };
    if (rest.length === 2 && first === '--finish' && word(second)) return { path: '/session', body: { ...body, step: 'finish', commit: second } };
  }
  throw new Error(usage);
}

function linearCommentRequest(operation, tail) {
  const usage = 'usage: wc.js linear-comment <read|decline|handoff|reply> --ref <ref> [--body-file <path>]';
  if (!['read', 'decline', 'handoff', 'reply'].includes(operation)) throw new Error(usage);
  const body = { action: operation };
  for (let i = 0; i < tail.length; i++) {
    const flag = tail[i];
    if (flag === '--ref') {
      const value = tail[++i];
      if (!value || value.startsWith('--') || body.ref !== undefined) throw new Error(usage);
      body.ref = value;
    } else if (flag === '--body-file' && operation === 'reply') {
      const file = tail[++i];
      if (!file || file.startsWith('--') || body.body !== undefined) throw new Error(usage);
      body.body = fs.readFileSync(file, 'utf8');
    } else {
      throw new Error(usage);
    }
  }
  if (!body.ref || (operation === 'reply' && body.body === undefined)) throw new Error(usage);
  return { path: '/linear-comment', body };
}

function linearRequest(operation, tail) {
  const allowed = { 'linear-setup': {}, 'linear-items': { after: 'after', 'missing-only': 'missing_only' },
    'linear-issues': { after: 'after', query: 'query', identifier: 'identifiers', 'include-finished': 'include_finished' },
    'linear-lists': { after: 'after', kind: 'kind' }, 'linear-setup-save': { file: 'file' }, 'linear-create-ask': { file: 'file' } };
  const body = { action: operation }, options = allowed[operation];
  for (let i = 0; i < tail.length; i++) {
    const flag = tail[i].startsWith('--') ? tail[i].slice(2) : '';
    if (!Object.hasOwn(options, flag)) throw new Error(`invalid ${operation} arguments`);
    const key = options[flag];
    if (flag === 'missing-only' || flag === 'include-finished') { if (body[key]) throw new Error(`duplicate --${flag}`); body[key] = true; continue; }
    const value = tail[++i];
    if (!value || value.startsWith('--') || key !== 'identifiers' && body[key] !== undefined) throw new Error(`invalid --${flag}`);
    if (key === 'identifiers') (body.identifiers ||= []).push(value); else body[key] = value;
  }
  if (['linear-setup-save', 'linear-create-ask'].includes(operation)) {
    if (!body.file) throw new Error(`${operation} requires --file`);
    const payload = JSON.parse(fs.readFileSync(body.file, 'utf8'));
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || Object.hasOwn(payload, 'action')) throw new Error('file must contain a JSON object');
    delete body.file; Object.assign(body, payload);
  }
  return { path: '/project-lead', body };
}

function assistantRequest(operation, tail, projectLead = false) {
  if (projectLead && ['linear-setup', 'linear-items', 'linear-issues', 'linear-lists', 'linear-setup-save', 'linear-create-ask'].includes(operation)) return linearRequest(operation, tail);
  if (!(projectLead ? ['threads', 'thread', 'start', 'message', 'attachments', 'handoffs', 'press', 'restart', 'archive', 'refresh', 'board', 'board-group', 'board-move', 'save-idea', 'consult-reply', 'follow', 'unfollow', 'follows', 'follow-history', 'delegate', 'stop-delegation', 'delegations', 'memory', 'memory-save', 'memory-correct', 'dismiss', 'open-stub', 'edit-stub', 'verification', 'live-restart', 'retry-delivery', 'schedules', 'schedule-create', 'schedule-change', 'schedule-cancel', 'schedule-quiet'] : ['projects', 'threads', 'thread', 'start', 'message', 'press', 'restart', 'archive', 'settings', 'setting', 'consult']).includes(operation)) throw new Error('unsupported assistant action');
  if (projectLead && ['schedules', 'schedule-create', 'schedule-change', 'schedule-cancel', 'schedule-quiet'].includes(operation)) {
    const usage = `invalid ${operation} arguments`;
    if (['schedules', 'schedule-quiet'].includes(operation)) {
      if (tail.length) throw new Error(usage);
      return { path: '/project-lead', body: { action: operation } };
    }
    if (operation === 'schedule-cancel') {
      if (!tail[0] || tail[0].startsWith('--') || (tail.length !== 1 && (tail.length !== 3 || tail[1] !== '--handoffs' || !tail[2] || tail[2].startsWith('--')))) throw new Error(usage);
      const handoffs = tail.length === 1 ? [] : tail[2].split(',');
      if (handoffs.some(id => !id.trim())) throw new Error(usage);
      return { path: '/project-lead', body: { action: operation, schedule_id: tail[0], handoffs } };
    }
    const change = operation === 'schedule-change';
    if (tail.length !== (change ? 2 : 1) || tail.some(arg => !arg || arg.startsWith('--'))) throw new Error(usage);
    let schedule;
    try { schedule = JSON.parse(fs.readFileSync(tail[change ? 1 : 0], 'utf8')); }
    catch (error) { throw new Error(`${operation} requires a readable JSON object file: ${error.message}`); }
    if (!schedule || typeof schedule !== 'object' || Array.isArray(schedule)) throw new Error(`${operation} file must contain a JSON object`);
    return { path: '/project-lead', body: { action: operation, ...(change ? { schedule_id: tail[0] } : {}), schedule } };
  }
  if (projectLead && ['attachments', 'handoffs'].includes(operation)) {
    if (tail.length && (tail.length !== 2 || tail[0] !== '--cursor' || !tail[1] || tail[1].startsWith('--'))) throw new Error(`${operation} accepts only --cursor <cursor>`);
    return { path: '/project-lead', body: { action: operation, ...(tail.length ? { cursor: tail[1] } : {}) } };
  }
  let handoff;
  if (projectLead && operation === 'message' && tail.some(arg => arg === '--operation-key' || arg === '--attachment-ref' || arg.startsWith('--operation-key=') || arg.startsWith('--attachment-ref='))) {
    const values = { refs: [] }; const positional = [];
    for (let i = 0; i < tail.length; i++) {
      const arg = tail[i];
      if (!arg.startsWith('--')) { positional.push(arg); continue; }
      if (!['--text-file', '--operation-key', '--attachment-ref'].includes(arg) || !tail[i + 1] || tail[i + 1].startsWith('--')) throw new Error('invalid message flags');
      const value = tail[++i];
      if (arg === '--attachment-ref') values.refs.push(value);
      else if (values[arg] !== undefined) throw new Error(`duplicate ${arg}`);
      else values[arg] = value;
    }
    if (positional.length !== 1 || !values['--text-file'] || !values['--operation-key'] || !values.refs.length) throw new Error('handoff requires a thread, --text-file, --operation-key and --attachment-ref');
    handoff = values;
    tail = [positional[0], '--text-file', values['--text-file']];
  }
  let ifAuto = false;
  const args = [];
  for (let i = 0; i < tail.length;) {
    if (operation === 'board-move' && ['--group', '--lane', '--file'].includes(tail[i])) {
      args.push(tail[i++]); if (i < tail.length) args.push(tail[i++]);
    } else if (operation === 'board-move' && tail[i] === '--if-auto') { ifAuto = true; i++; }
    else { if (tail[i] !== '--archived' && tail[i] !== '--include-history') args.push(tail[i]); i++; }
  }
  const parsed = flags(args);
  const body = { action: operation };
  if (operation === 'settings' && tail.includes('--include-history')) body.include_history = true;
  if (operation === 'setting') {
    if (!parsed._[0] || !parsed.file) throw new Error('setting requires <target> and --file');
    const text = fs.readFileSync(parsed.file, 'utf8');
    let payload;
    try { payload = JSON.parse(text); } catch { throw new Error('setting --file must contain a JSON object'); }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('setting --file must contain a JSON object');
    Object.assign(body, { target: parsed._[0], payload });
  }
  if (operation === 'consult' || operation === 'consult-reply') {
    if (!parsed['text-file']) throw new Error('consultation requires --text-file');
    if (operation === 'consult-reply') { if (parsed._.length !== 1) throw new Error('consult-reply requires a request id'); body.request_id = parsed._[0]; }
    else if (parsed._.length === 1 && !parsed.machine && !parsed.project) body.thread = parsed._[0];
    else if (!parsed._.length && parsed.machine && parsed.project) Object.assign(body, { machine: parsed.machine, project: parsed.project });
    else throw new Error('consult requires a thread or --machine and --project');
    body.text = fs.readFileSync(parsed['text-file'], 'utf8');
  }
  if (operation === 'memory') {
    for (let i = 0; i < tail.length; i += 2) {
      const flag = tail[i];
      if (!['--query', '--cursor'].includes(flag) || !tail[i + 1] || tail[i + 1].startsWith('--') || Object.hasOwn(body, flag.slice(2))) {
        throw new Error('memory takes only --query <text> and --cursor <cursor>');
      }
      body[flag.slice(2)] = tail[i + 1];
    }
  }
  if (operation === 'memory-save' || operation === 'memory-correct') {
    if (tail.length !== 1 || parsed._.length !== 1) throw new Error(`${operation} requires a JSON file`);
    const payload = JSON.parse(fs.readFileSync(parsed._[0], 'utf8'));
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('memory input must be a JSON object');
    body.payload = payload;
  }
  if (operation === 'threads') body.archived = tail.includes('--archived');
  if (['thread', 'message', 'press', 'restart', 'archive', 'follow', 'unfollow', 'delegate', 'stop-delegation', 'dismiss', 'open-stub', 'edit-stub', 'verification', 'live-restart', 'retry-delivery'].includes(operation)) { if (!parsed._[0]) throw new Error('thread is required'); body.thread = parsed._[0]; }
  if (operation === 'delegate') {
    if (parsed.finish !== undefined) body.target_finish = parsed.finish;
    if (parsed['finish-label'] !== undefined) body.target_finish_label = parsed['finish-label'];
    if (parsed.boundary !== undefined) body.boundary_note = parsed.boundary;
  }
  if (operation === 'stop-delegation') {
    if (parsed.summary !== undefined && parsed['summary-file'] !== undefined) {
      throw new Error('stop-delegation takes --summary or --summary-file, not both');
    }
    if (parsed.reason !== undefined) body.reason = parsed.reason;
    if (parsed.summary !== undefined) body.summary = parsed.summary;
    if (parsed['summary-file'] !== undefined) body.summary = fs.readFileSync(parsed['summary-file'], 'utf8');
  }
  if (['follow', 'unfollow'].includes(operation)) {
    if (parsed.generation !== undefined) {
      const generation = Number(parsed.generation);
      if (!Number.isInteger(generation) || generation < 0) throw new Error('generation must be a non-negative integer');
      body.expected_generation = generation;
    }
    if (parsed.operation !== undefined) {
      if (!parsed.operation) throw new Error('operation must be non-empty');
      body.operation_id = parsed.operation;
    } else {
      body.operation_id = crypto.randomUUID();
    }
  }
  if (operation === 'follow-history' && parsed._[0]) body.thread = parsed._[0];
  if (operation === 'start') {
    if ((!projectLead && (!parsed.project || !parsed.machine)) || !parsed['message-file']) throw new Error('start requires --project --machine --message-file');
    Object.assign(body, { project: parsed.project, machine: parsed.machine, message: fs.readFileSync(parsed['message-file'], 'utf8') });
    if (parsed.title !== undefined) body.title = parsed.title;
    if (projectLead && parsed.verification !== undefined) body.verification = parsed.verification;
    if (projectLead && parsed.group !== undefined) body.group = parsed.group;
  }
  if (['start', 'save-idea'].includes(operation)) {
    const base = [];
    for (let index = 0; index < tail.length; index += 1) {
      if (tail[index] !== '--base') continue;
      if (tail[index + 1] === undefined || tail[index + 1].startsWith('--')) throw new Error('--base requires a value');
      base.push(tail[index += 1]);
    }
    if (base.length) body.base = base;
  }
  if (operation === 'board-group') {
    const [op, group] = parsed._;
    if (!['create', 'rename', 'delete'].includes(op) || (op !== 'create' && !group) || (op !== 'delete' && !parsed.name)) throw new Error('board-group requires create --name, rename <group> --name, or delete <group>');
    Object.assign(body, { op }, ...(op !== 'create' ? [{ group }] : []), ...(op !== 'delete' ? [{ name: parsed.name }] : []));
  }
  if (operation === 'board-move') {
    if (parsed.file !== undefined && ifAuto) throw new Error('board-move --if-auto cannot be used with --file');
    if (parsed.file) {
      const payload = JSON.parse(fs.readFileSync(parsed.file, 'utf8'));
      if (!payload || !Array.isArray(payload.moves)) throw new Error('board-move --file must contain a moves array');
      body.moves = payload.moves;
    } else {
      if (!parsed._[0]) throw new Error('board-move requires a thread');
      if (ifAuto && (parsed.group === undefined || parsed.lane !== undefined || parsed.group === 'none' || parsed.group.toLowerCase() === 'ungrouped')) throw new Error('board-move --if-auto requires --group with a group name and cannot be used with --lane');
      if (parsed.lane === undefined && parsed.group === undefined) throw new Error('board-move requires --lane or --group');
      body.moves = [{ thread: parsed._[0], ...(parsed.lane !== undefined ? { lane: parsed.lane } : {}), ...(parsed.group !== undefined ? { group: parsed.group === 'none' ? null : parsed.group } : {}), ...(ifAuto ? { if_auto: true } : {}) }];
    }
  }
  if (operation === 'save-idea') {
    if (!parsed['message-file']) throw new Error('save-idea requires --message-file');
    Object.assign(body, { message: fs.readFileSync(parsed['message-file'], 'utf8') }, ...['title', 'lane', 'group', 'verification'].filter(key => parsed[key] !== undefined).map(key => ({ [key]: parsed[key] })));
  }
  if (operation === 'dismiss') {
    if (!parsed._[1]) throw new Error('dismiss requires a card');
    body.card = parsed._[1];
  }
  if (operation === 'open-stub' && parsed['start-now']) body.start_now = true;
  if (operation === 'edit-stub') {
    if (parsed.title === undefined || !parsed['text-file']) throw new Error('edit-stub requires --title and --text-file');
    body.title = parsed.title;
    body.context = fs.readFileSync(parsed['text-file'], 'utf8');
    if (parsed['expected-title'] !== undefined) body.expected_title = parsed['expected-title'];
    if (parsed['expected-text-file'] !== undefined) body.expected_text = fs.readFileSync(parsed['expected-text-file'], 'utf8');
  }
  if (operation === 'verification') {
    if (!parsed.level) throw new Error('verification requires --level');
    body.level = parsed.level;
  }
  if (operation === 'live-restart') {
    if (parsed['expected-lead'] !== undefined) body.expected_lead = parsed['expected-lead'];
    if (parsed.attempt !== undefined) body.attempt_id = parsed.attempt;
  }
  if (operation === 'retry-delivery' && parsed.token !== undefined) body.token = parsed.token;
  if (operation === 'message') { if (!parsed['text-file']) throw new Error('message requires --text-file'); body.text = fs.readFileSync(parsed['text-file'], 'utf8'); if (handoff) Object.assign(body, { operation_key: handoff['--operation-key'], attachment_refs: handoff.refs }); }
  if (operation === 'press') { if (!parsed._[1] || !parsed.action) throw new Error('press requires a card and --action'); Object.assign(body, { card: parsed._[1], press_action: parsed.action, value: parsed.value }); }
  return { path: projectLead ? '/project-lead' : '/assistant', body };
}

function packageRequest(operation, tail) {
  if (['thread', 'press', 'restart', 'archive'].includes(operation)) { const request = assistantRequest(operation, tail, true); request.path = '/package'; return request; }
  const parsed = flags(tail), body = { action: operation };
  if (operation === 'roadmap') { if (!parsed.file) throw new Error('roadmap requires --file'); Object.assign(body, JSON.parse(fs.readFileSync(parsed.file, 'utf8'))); }
  else if (operation === 'open') { if (!parsed._[0]) throw new Error('open requires an item id'); body.item = parsed._[0]; }
  else if (!['stop', 'status'].includes(operation)) throw new Error('unsupported package action');
  return { path: '/package', body };
}

function screenRequest(operation, tail) {
  if (!['start', 'run', 'shot', 'windows', 'move', 'click', 'drag', 'type', 'key', 'focus', 'stop', 'status'].includes(operation)) {
    throw new Error('unsupported screen operation');
  }
  return { path: '/screen', body: { op: operation, args: tail } };
}

function winRequest(operation, tail) {
  if (!['info', 'sync', 'run', 'start', 'status', 'windows', 'shot', 'stop', 'path', 'editor'].includes(operation)) {
    throw new Error('unsupported win operation');
  }
  return { path: '/win', body: { op: operation, args: tail } };
}

const compactFields = ['name', 'role', 'purpose', 'assignment', 'provider', 'model', 'status', 'live', 'ready', 'started_by', 'attempt_id', 'round', 'title', 'branch', 'worktree', 'project_tools'];
function compact(session) {
  return Object.fromEntries(compactFields.filter(key => Object.hasOwn(session, key)).map(key => [key, session[key]]));
}

function diffSize(operation, args) {
  const { repo: selected, rest: input } = takeRepo(args, '--repo requires an alias');
  const tricky = input.includes('--tricky');
  if (tricky) input.splice(input.indexOf('--tricky'), 1);
  if (operation !== 'size' || input.length !== 2 || input.some(x => x.startsWith('-'))) throw new Error('usage: wc.js diff size <feature-branch> <worker-branch> [--tricky] [--repo <alias>]');
  const git = (...argv) => execFileSync('git', argv, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 256 * 1024 * 1024 });
  const primaryEnv = process.env.WHEELCHAIR_PRIMARY_WORKTREE;
  let top, inRepo = false;
  try { top = primaryEnv || git('rev-parse', '--show-toplevel').trimEnd(); inRepo = !primaryEnv; } catch { top = process.cwd(); }
  const root = primaryEnv ? path.dirname(primaryEnv) : inRepo ? path.dirname(top) : process.cwd();
  let members = [];
  try { members = fs.readdirSync(root, { withFileTypes: true }).filter(e => e.isDirectory() && fs.existsSync(path.join(root, e.name, '.git'))).map(e => ({ alias: e.name, dir: path.resolve(root, e.name) })); } catch {}
  if (process.env.WHEELCHAIR_REPOS !== undefined) { const aliases = process.env.WHEELCHAIR_REPOS.split(','); members = members.filter(m => aliases.includes(m.alias)); }
  const multi = Boolean(primaryEnv || (members.length >= 2 && (!inRepo || path.basename(path.dirname(root)) === 'workspaces')));
  if (!multi) members = [{ alias: null, dir: top }];
  if (multi && primaryEnv && process.env.WHEELCHAIR_REPOS === undefined && !members.some(m => m.dir === path.resolve(primaryEnv))) members.push({ alias: path.basename(primaryEnv), dir: path.resolve(primaryEnv) });
  if (selected) { members = members.filter(m => m.alias === selected); if (!members.length) throw new Error('unknown repo alias'); }
  if (multi && process.env.WHEELCHAIR_REPOS === undefined) members = members.filter(m => { try { for (const rev of input) git('-C', m.dir, 'rev-parse', '--verify', `${rev}^{commit}`); return true; } catch { return false; } });
  const primary = primaryEnv ? path.resolve(primaryEnv) : multi && !members.some(m => m.dir === path.resolve(top)) ? members[0]?.dir || top : path.resolve(top);
  const range = `${input[0]}...${input[1]}`; let lines = 0; const excluded_paths = [];
  try {
    for (const member of members) {
      const exclude = !multi || path.resolve(member.dir) === primary;
      const numstat = git('-C', member.dir, 'diff', '--numstat', range, '--', '.', ...(exclude ? [':(exclude)docs/plans'] : []));
      lines += numstat.split('\n').reduce((sum, line) => { const [a, b] = line.split('\t'); return sum + (Number(a) || 0) + (Number(b) || 0); }, 0);
      if (!exclude) continue;
      const tokens = git('-C', member.dir, '-c', 'diff.renames=false', 'diff', '--name-status', '-z', '--find-renames', range).split('\0');
      const excluded = p => p === 'docs/plans' || p.startsWith('docs/plans/');
      for (let i = 0; i < tokens.length - 1;) { const status = tokens[i++], first = tokens[i++], renamed = /^[RC]/.test(status), old = renamed ? first : null, next = renamed ? tokens[i++] : first; if (excluded(next) || (old !== null && excluded(old))) { const qualify = p => p && multi ? `${member.alias}/${p}` : p; excluded_paths.push({ status, old: qualify(old), new: qualify(next) }); } }
    }
  } catch (error) { throw new Error(`git failed: ${String(error.stderr || error.message).trim()}`); }
  const quote = v => `'${v.replace(/'/g, "'\\''")}'`;
  const branch = v => /^[A-Za-z0-9._/@-]+$/.test(v) ? v : quote(v);
  const diff = `diff ${branch(input[0])}...${branch(input[1])}`;
  const commands = members.map(m => `git -C ${quote(m.dir)} ${diff} -- .${!multi || path.resolve(m.dir) === primary ? " ':(exclude)docs/plans'" : ''}`);
  const scout_diff = multi && !selected ? `for d in ${members.map(m => quote(m.dir)).join(' ')}; do if [ "$d" = ${quote(primary)} ]; then git -C "$d" ${diff} -- . ':(exclude)docs/plans'; else git -C "$d" ${diff} -- .; fi; done` : commands[0];
  return { lines, band: tricky || lines > 800 ? 'self' : lines < 200 ? 'scout' : 'bigger-scout', excluded_paths, scout_diff };
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function postSessionWithRetry(url, token, body, launch = false) {
  const deadline = Date.now() + RETRY_MS;
  while (true) {
    if (launch && Date.now() >= deadline) throw new Error('hub unavailable');
    try {
      const result = await request(url, token, body, launch ? deadline : undefined);
      if (result.status !== 503) return result;
    } catch {
      // The specified error is shared by a stopped local service and an unavailable hub.
    }
    if (Date.now() >= deadline) throw new Error('hub unavailable');
    await wait(Math.min(RETRY_DELAY_MS, deadline - Date.now()));
  }
}

function roundRequest(operation, args) {
  const usage = 'usage: wc.js round start --record <id> --proof <proof> --title <title> --work fix|plan [--list <card id>] [--base <branch>|<alias>:<branch>]...';
  if (operation !== 'start') throw new Error(usage);
  const body = { action: 'start' };
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i], value = args[i + 1];
    const repeats = flag === '--base';
    if (!['--record', '--proof', '--title', '--work', '--list', '--base'].includes(flag) || !value || value.startsWith('--') || (!repeats && Object.hasOwn(body, flag.slice(2)))) throw new Error(usage);
    if (repeats) (body.base ||= []).push(value);
    else body[flag.slice(2)] = value;
  }
  if (!body.record || !body.proof || !body.title || !['fix', 'plan'].includes(body.work)) throw new Error(usage);
  return { path: '/round', body };
}

async function main(argv) {
  const [group, operation, ...tail] = argv;
  if (group === 'tool') return require('./tool-cli').main([operation, ...tail].filter(x => x !== undefined), { request });
  if (group === 'diff') { process.stdout.write(`${JSON.stringify(diffSize(operation, tail))}\n`); return; }
  const full = group === 'session' && ['start', 'list'].includes(operation) && tail.includes('--full');
  const requestTail = full ? tail.filter(arg => arg !== '--full') : tail;
  const token = process.env.WHEELCHAIR_SESSION_TOKEN;
  if (!token) throw new Error('WHEELCHAIR_SESSION_TOKEN is required');
  // The service listens on its tailnet address only, and names it in each session's environment.
  const origin = process.env.WHEELCHAIR_MACHINE_ORIGIN || 'http://127.0.0.1:7374';
  const base = process.env.WHEELCHAIR_MACHINE_URL || `${origin}/v1/agent`;
  const input = group === 'git'
    ? gitRequest(operation, tail)
    : group === 'round' ? roundRequest(operation, tail)
    : group === 'board' ? (operation === 'groups' ? { path: '/board', body: { action: 'groups' } } : operation === 'place' && tail[0]?.trim() ? { path: '/board', body: { action: 'place', group: tail[0] } } : (() => { throw new Error('usage: wc.js board groups|place <group>'); })())
    : group === 'linear-comment' ? linearCommentRequest(operation, tail)
    : group === 'package' ? packageRequest(operation, tail)
    : (group === 'assistant' || group === 'project-lead')
      ? assistantRequest(operation, tail, group === 'project-lead')
    : group === 'session'
      ? sessionRequest(operation, requestTail)
      : group === 'screen'
        ? screenRequest(operation, tail)
        : group === 'win'
          ? winRequest(operation, tail)
      : null;
  if (!input) throw new Error('usage: wc.js tool|git|linear-comment|assistant|project-lead <threads|thread|start|message|press|restart|archive|refresh|board|board-group|board-move|save-idea|consult-reply|follow|unfollow|follows|follow-history|schedules|schedule-create|schedule-change|schedule-cancel|schedule-quiet|linear-setup|linear-items|linear-issues|linear-lists|linear-setup-save|linear-create-ask|delegate|stop-delegation|delegations|dismiss|open-stub|edit-stub|verification|live-restart|retry-delivery|memory|memory-save|memory-correct>|package|session <start|stop|list|recovery|switch-base|create-branch|leads [--all-projects]>|screen|win <info|sync|editor [--status|--close|--prepare-merge|--for-worker <session>]|…> …');
  const memory = group === 'project-lead' && ['memory', 'memory-save', 'memory-correct'].includes(operation);
  const consultation = (group === 'assistant' && operation === 'consult') || (group === 'project-lead' && operation === 'consult-reply');
  const result = (group === 'round' || group === 'session' || (group === 'board' && operation === 'groups') || (group === 'linear-comment' && operation === 'read') || (['assistant', 'project-lead', 'package'].includes(group) && ['projects', 'threads', 'thread', 'refresh', 'settings', ...(group === 'project-lead' ? ['board', 'attachments', 'handoffs', 'follows', 'follow-history', 'delegations', 'memory', 'schedules', 'linear-setup', 'linear-items', 'linear-issues', 'linear-lists'] : [])].includes(operation)))
    ? await postSessionWithRetry(`${base}${input.path}`, token, input.body, (group === 'session' && operation === 'start') || group === 'round')
    : await request(`${base}${input.path}`, token, input.body);
  if (['assistant', 'project-lead', 'package'].includes(group) && (result.status < 200 || result.status >= 300)) {
    let failure; try { failure = JSON.parse(result.output); } catch { failure = {}; }
    process.stdout.write(`${JSON.stringify(Object.assign({ ok: false, ...(memory ? { memory_result: true } : {}), ...failure, ...(consultation ? { consultation_result: true } : {}), error: result.status === 503 ? 'hub unavailable' : (failure.error || 'request failed') }, { ok: false }))}\n`); return;
  }
  if (result.status < 200 || result.status >= 300) {
    let message = result.output;
    if (group === 'round') { try { message = JSON.parse(result.output).error || message; } catch {} }
    throw new Error(result.status === 503 ? 'hub unavailable' : message);
  }
  if (['assistant', 'project-lead', 'package'].includes(group)) { process.stdout.write(`${JSON.stringify({ ...(memory ? { memory_result: true } : {}), ...JSON.parse(result.output), ...(consultation ? { consultation_result: true } : {}) })}\n`); return; }
  if (group === 'round') {
    const response = JSON.parse(result.output);
    process.stdout.write(`Round ${response.n}: ${response.title}\nBranch: ${response.branch}\n`);
    for (const member of response.members) process.stdout.write(`${member.alias}: ${member.base}\n`);
    for (const note of response.notes || []) process.stdout.write(`${note}\n`);
    return;
  }
  if (group === 'win' && operation === 'info') {
    const response = JSON.parse(result.output);
    for (const warning of response.disk?.warnings || []) process.stderr.write(`${warning}\n`);
  }
  if (group === 'session' && operation === 'start') {
    const response = JSON.parse(result.output);
    if (response.note) process.stderr.write(`${response.note}\n`);
    if (response.session?.status === 'waiting') {
      if (response.session.waiting_kind === 'start_problem') process.stdout.write(`${response.session.waiting_reason}\n`);
      else if (!response.session.waiting_reason?.endsWith('in Settings → Models')) process.stdout.write(`waiting for room until ${response.session.waiting_until}\n`);
      if (response.session.waiting_kind !== 'start_problem' && (response.session.waiting_reason?.endsWith(' is left out in Settings') || response.session.waiting_reason?.endsWith('in Settings → Models'))) process.stdout.write(`waiting: ${response.session.waiting_reason}\n`);
    }
  }
  if (group === 'session' && !full && ['start', 'list'].includes(operation)) {
    const response = JSON.parse(result.output);
    const output = operation === 'list'
      ? { sessions: response.sessions.map(compact), review_families: response.review_families, verification: response.verification, pr_ci_wait: response.pr_ci_wait, comparison_mode: response.comparison_mode, base_branch: response.base_branch, base_switch: response.base_switch, ...(response.linear !== undefined ? { linear: response.linear } : {}) }
      : { session: compact(response.session), ...(Object.hasOwn(response, 'note') ? { note: response.note } : {}) };
    process.stdout.write(`${JSON.stringify(output)}\n`);
  } else process.stdout.write(`${result.output}\n`);
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((error) => {
    if (['assistant', 'project-lead', 'package'].includes(process.argv[2])) process.stdout.write(`${JSON.stringify({ ok: false, ...(process.argv[2] === 'project-lead' && ['memory', 'memory-save', 'memory-correct'].includes(process.argv[3]) ? { memory_result: true } : {}), ...((process.argv[2] === 'assistant' && process.argv[3] === 'consult') || (process.argv[2] === 'project-lead' && process.argv[3] === 'consult-reply') ? { consultation_result: true } : {}), error: ['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND'].includes(error.code) ? 'hub unavailable' : error.message })}\n`);
    else { process.stderr.write(`wc: ${error.message}\n`); process.exitCode = Number.isInteger(error.exitCode) && error.exitCode > 0 ? error.exitCode : 1; }
  });
}

module.exports = { flags, gitRequest, sessionRequest, screenRequest, winRequest, assistantRequest, linearCommentRequest };

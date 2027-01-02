'use strict';

// Fixed agent endpoints with a closed schema per operation. The machine and
// hub still authenticate the session and enforce follow and project scope.
const { refusal } = require('./owners');
const string = { type: 'string' };
const bool = { type: 'boolean' };
const nonNegInt = { type: 'integer', minimum: 0 };
const ids = { type: 'array', items: string };
const obj = { type: 'object' };

const shared = {
  threads: ['List current threads.', { archived: bool }, []],
  thread: ['Read recent messages and cards from a thread.', { thread: string }, ['thread']],
  press: ['Choose a pending card action.', { thread: string, card: string, press_action: string, value: string }, ['thread', 'card', 'press_action']],
  restart: ['Request a thread restart.', { thread: string }, ['thread']],
  archive: ['Archive a thread.', { thread: string }, ['thread']],
};

const schedule = {
  title: string, instruction: string, time: { type: 'string', description: 'HH:MM in the schedule zone' },
  date: { type: 'string', description: 'YYYY-MM-DD' }, zone: { type: 'string', description: 'IANA time zone' },
  days: { anyOf: [{ type: 'null' }, { type: 'array', items: { type: 'integer', minimum: 0, maximum: 6 } }],
    description: 'null for once, or weekday numbers from Sunday (0) to Saturday (6)' },
  threads: { type: 'array', maxItems: 5, items: { type: 'object', additionalProperties: false,
    properties: { thread_id: string, target_finish: string, target_finish_label: string, boundary_note: string },
    required: ['thread_id', 'target_finish'] } },
};

const boardMoveItem = {
  type: 'object',
  additionalProperties: false,
  properties: {
    thread: string,
    lane: string,
    group: { anyOf: [{ type: 'null' }, string] },
    if_auto: bool,
  },
  required: ['thread'],
};

const profiles = {
  assistant: {
    ...shared,
    message: ['Send a message to the lead of a thread.', { thread: string, text: string }, ['thread', 'text']],
    projects: ['List registered projects and machines.', {}, []],
    start: ['Start a thread in a registered project.',
      { machine: string, project: string, message: string, title: string, base: ids }, ['machine', 'project', 'message']],
    consult: ['Send a consultation to a project lead (by thread ID, or by machine and project).',
      { thread: string, machine: string, project: string, text: string }, ['text']],
    settings: ['Read current Wheelchair settings.', { include_history: bool }, []],
    setting: ['Change a Wheelchair setting target with a JSON payload.', { target: string, payload: obj }, ['target', 'payload']],
  },
  'project-lead': {
    ...shared,
    thread: ['Read a bounded overview of a thread in this project: status, waiting cards, lead state, and recent messages when already available. Use `wc.js project-lead thread <id>` for full detail; its url opens the thread page, which shows the history available there.',
      { thread: string }, ['thread']],
    message: ['Send a message to the lead of a thread. For file handoffs supply both operation_key and attachment_refs.',
      { thread: string, text: string, operation_key: string, attachment_refs: ids }, ['thread', 'text']],
    start: ['Start a thread in this project.',
      { message: string, title: string, verification: string, group: string, base: ids }, ['message']],
    board: ['Read this project board.', {}, []],
    'board-group': ['Create, rename or delete a project board group.',
      { op: { type: 'string', enum: ['create', 'rename', 'delete'] }, group: string, name: string }, ['op']],
    'board-move': ['Move one or more threads between board lanes or groups. Use group: null to ungroup; set if_auto only for auto-placing an ungrouped stub.',
      { moves: { type: 'array', minItems: 1, items: boardMoveItem } }, ['moves']],
    'save-idea': ['Save a new idea/stub in this project without starting a lead.',
      { message: string, title: string, lane: string, group: string, verification: string, base: ids }, ['message']],
    attachments: ['List current project lead attachments.', { cursor: string }, []],
    handoffs: ['List project lead handoffs.', { cursor: string }, []],
    memory: ['Read or search project memory.', { query: string, cursor: string }, []],
    'memory-save': ['Save a new project memory entry using a unique request_id.', { payload: obj }, ['payload']],
    'memory-correct': ['Correct an existing project memory entry during the user turn that corrected it.', { payload: obj }, ['payload']],
    follows: ['List thread follows.', {}, []],
    'follow-history': ['Read the follow history of a thread (or all threads if thread is omitted).', { thread: string }, []],
    follow: ['Follow a thread.', { thread: string, expected_generation: nonNegInt, operation_id: string }, ['thread']],
    unfollow: ['Unfollow a thread.', { thread: string, expected_generation: nonNegInt, operation_id: string }, ['thread']],
    'consult-reply': ['Respond to a consultation.', { request_id: string, text: string }, ['request_id', 'text']],
    delegations: ['Read current delegations.', {}, []],
    delegate: ['Delegate work with its finish condition. During a scheduled run omit target_finish to use the named handoff.',
      { thread: string, target_finish: string, target_finish_label: string, boundary_note: string }, ['thread']],
    'stop-delegation': ['Stop delegating on a thread.', { thread: string, reason: string, summary: string }, ['thread', 'reason']],
    dismiss: ['Dismiss an open needs card on a thread.', { thread: string, card: string }, ['thread', 'card']],
    'open-stub': ['Open a saved idea in this project.', { thread: string, start_now: bool }, ['thread']],
    'edit-stub': ['Edit an unopened stub title and context while preserving uploaded attachments.',
      { thread: string, title: string, context: string, expected_title: string, expected_text: string }, ['thread', 'title', 'context']],
    verification: ['Change the verification level of a thread.', { thread: string, level: string }, ['thread', 'level']],
    'live-restart': ['Request a live restart of a running thread lead.',
      { thread: string, expected_lead: string, attempt_id: string }, ['thread']],
    'retry-delivery': ['Retry stalled message delivery on a thread.', { thread: string, token: string }, ['thread']],
    'linear-setup': ['Read the Linear setup state, counts, rev, labels and reason.', {}, []],
    'linear-items': ['Read setup items and merge targets (25 a page). Pass next back as after (row:<item> or target:<item>; target: starts merge targets).', { after: string, missing_only: bool }, []],
    'linear-issues': ['Read issues in the followed Linear scope (50 a page). proposed_for marks an issue already suggested for another row.', { query: string, identifiers: ids, include_finished: bool, after: string }, []],
    'linear-lists': ['List Linear teams, projects, labels or workflow states (names, team keys, types). Pass next back as after.', { kind: { type: 'string', enum: ['teams', 'projects', 'labels', 'states'] }, after: string }, ['kind']],
    'linear-setup-save': ['Save 1-50 setup proposals for the user to review (comparing or ready only; user-edited rows are refused). create needs team (a team key), title (1-200) and description (1-4000); link needs issue (an identifier, not an internal id); merge needs into (another item id).', { rows: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'object', additionalProperties: false, properties: { item: string, action: string, reason: string, issue: string, team: string, title: string, description: string, into: string }, required: ['item', 'action', 'reason'] } } }, ['rows']],
    'linear-create-ask': ['Ask the user to approve creating 1-20 Linear resources (label, team, state or project). state needs team and type (backlog, unstarted, started, completed, canceled); project needs team; label may have team; key is for team only; color is #rrggbb and optional for labels and states (default #6b7280). Extra fields are refused. An item team is a team key or #n counting from 1 (#1 is the first item on the card), naming an earlier team on the same card; anything else is refused with 422, and a team item cannot name a team.', { why: string, items: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'object', additionalProperties: false, properties: { resource: string, name: string, team: string, type: string, key: string, color: string }, required: ['resource', 'name'] } } }, ['why', 'items']],
    schedules: ['List active schedules, revisions, handoffs and hub time zone.', {}, []],
    'schedule-create': ['Create a schedule agreed with the user.', {
      schedule: { type: 'object', additionalProperties: false, properties: schedule, required: ['title', 'instruction', 'time'] },
    }, ['schedule']],
    'schedule-change': ['Update a schedule using its current revision and only the changed fields.', {
      schedule_id: string, schedule: { type: 'object', additionalProperties: false,
        properties: { ...schedule, revision: string, resume: ids }, required: ['revision'] },
    }, ['schedule_id', 'schedule']],
    'schedule-cancel': ['Cancel a schedule and its active handoffs. Supply the agreed delegation IDs, or [] for none.',
      { schedule_id: string, handoffs: ids }, ['schedule_id', 'handoffs']],
    'schedule-quiet': ['Mark a scheduled run with nothing to report. Call last, before ending the turn.', {}, []],
    refresh: ['Refresh the project checkout.', {}, []],
  },
};

const reads = new Set(['threads', 'thread', 'projects', 'settings', 'board', 'attachments', 'handoffs', 'memory',
  'follows', 'follow-history', 'delegations', 'schedules', 'linear-setup', 'linear-items', 'linear-issues', 'linear-lists']);

function entries(mode) {
  if (!Object.hasOwn(profiles, mode)) return [];
  return Object.entries(profiles[mode]).map(([action, [description, fields, required]]) => ({
    action, name: mode.replace(/-/g, '_') + '_' + action.replace(/-/g, '_'), description, fields, required,
  }));
}

function request(mode, name, args, key) {
  const entry = entries(mode).find(item => 'wheelchair_' + item.name === name);
  if (!entry) return null;
  const { action } = entry;
  if (key !== undefined) {
    if (mode === 'assistant' && action === 'consult') {
      const hasThread = typeof args.thread === 'string';
      const hasTarget = typeof args.machine === 'string' && typeof args.project === 'string';
      const partialTarget = (args.machine !== undefined) !== (args.project !== undefined);
      if (partialTarget || hasThread === hasTarget) throw refusal(400, 'consult requires thread or machine and project');
    }
    if (mode === 'project-lead' && action === 'message') {
      const hasKey = args.operation_key !== undefined;
      const hasRefs = args.attachment_refs !== undefined;
      if (hasKey !== hasRefs || (hasRefs && (!Array.isArray(args.attachment_refs) || !args.attachment_refs.length))) {
        throw refusal(400, 'handoff requires both operation_key and non-empty attachment_refs');
      }
    }
    if (mode === 'project-lead' && action === 'board-group') {
      if (args.op !== 'create' && !args.group) throw refusal(400, 'board-group requires group');
      if (args.op !== 'delete' && !args.name) throw refusal(400, 'board-group requires name');
    }
    if (mode === 'project-lead' && action === 'board-move') {
      if (!Array.isArray(args.moves) || !args.moves.length || args.moves.some(m => !m || typeof m !== 'object' || Array.isArray(m) || typeof m.thread !== 'string' || !m.thread.trim())) {
        throw refusal(400, 'board-move requires non-empty moves array');
      }
    }
  }
  // The project lead's native read is the bounded overview, never the full thread read.
  const body = mode === 'project-lead' && action === 'thread'
    ? { action: 'thread-overview', thread: args.thread } : { ...args, action };
  if (['follow', 'unfollow'].includes(action) && !body.operation_id) body.operation_id = key;
  return { route: mode, body, read: reads.has(action) };
}

function linearCommentRequest(name, args) {
  if (name !== 'wheelchair_linear_comment') return null;
  const allowed = ['action', 'ref', 'body'];
  if (!args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).some(k => !allowed.includes(k))) {
    throw refusal(400, 'invalid linear-comment arguments');
  }
  if (!['read', 'decline', 'handoff', 'reply'].includes(args.action)) throw refusal(400, 'invalid linear-comment action');
  if (typeof args.ref !== 'string' || !args.ref.trim()) throw refusal(400, 'linear-comment requires ref');
  if (args.action === 'reply' && (typeof args.body !== 'string' || !args.body.trim())) throw refusal(400, 'linear-comment reply requires body');
  if (args.action !== 'reply' && args.body !== undefined) throw refusal(400, 'only linear-comment reply accepts body');
  return { route: 'linear-comment', read: args.action === 'read', body: { action: args.action, ref: args.ref, ...(args.body !== undefined ? { body: args.body } : {}) } };
}

module.exports = { entries, request, linearCommentRequest };

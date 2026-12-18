'use strict';

// Fixed agent endpoints with a closed schema per operation. The machine and
// hub still authenticate the session and enforce follow and project scope.
const shared = {
  threads: ['List current threads.', []],
  thread: ['Read recent messages and cards from a thread.', ['thread']],
  message: ['Send a message to the lead of a thread.', ['thread', 'text']],
  press: ['Choose a pending card action.', ['thread', 'card', 'press_action']],
  restart: ['Request a thread restart.', ['thread']],
  archive: ['Archive a thread.', ['thread']],
};
const string = { type: 'string' };
const ids = { type: 'array', items: string };
const schedule = {
  title: string, instruction: string, time: { type: 'string', description: 'HH:MM in the schedule zone' },
  date: { type: 'string', description: 'YYYY-MM-DD' }, zone: { type: 'string', description: 'IANA time zone' },
  days: { anyOf: [{ type: 'null' }, { type: 'array', items: { type: 'integer', minimum: 0, maximum: 6 } }],
    description: 'null for once, or weekday numbers from Sunday (0) to Saturday (6)' },
  threads: { type: 'array', maxItems: 5, items: { type: 'object', additionalProperties: false,
    properties: { thread_id: string, target_finish: string, target_finish_label: string, boundary_note: string },
    required: ['thread_id', 'target_finish'] } },
};
const profiles = {
  assistant: {
    ...shared,
    projects: ['List registered projects and machines.', []],
    start: ['Start a thread in a registered project.', ['machine', 'project', 'message']],
    consult: ['Send a consultation to a project lead.', ['thread', 'text']],
  },
  'project-lead': {
    ...shared,
    start: ['Start a thread in this project.', ['message']],
    board: ['Read this project board.', []],
    attachments: ['List current project lead attachments.', []],
    handoffs: ['List project lead handoffs.', []],
    memory: ['Read project memory.', []],
    follows: ['List thread follows.', []],
    'follow-history': ['Read the follow history of a thread.', ['thread']],
    follow: ['Follow a thread.', ['thread']],
    unfollow: ['Unfollow a thread.', ['thread']],
    'consult-reply': ['Respond to a consultation.', ['request_id', 'text']],
    delegations: ['Read current delegations.', []],
    delegate: ['Delegate work with its finish condition. During a scheduled run omit target_finish to use the named handoff.', ['thread', 'target_finish'], ['thread']],
    'open-stub': ['Open a saved idea in this project.', ['thread']],
    schedules: ['List active schedules, revisions, handoffs and hub time zone.', []],
    'schedule-create': ['Create a schedule agreed with the user.', {
      schedule: { type: 'object', additionalProperties: false, properties: schedule, required: ['title', 'instruction', 'time'] },
    }],
    'schedule-change': ['Update a schedule using its current revision and only the changed fields.', {
      schedule_id: string, schedule: { type: 'object', additionalProperties: false,
        properties: { ...schedule, revision: string, resume: ids }, required: ['revision'] },
    }],
    'schedule-cancel': ['Cancel a schedule and its active handoffs. Supply the agreed delegation IDs, or [] for none.',
      { schedule_id: string, handoffs: ids }],
    'schedule-quiet': ['Mark a scheduled run with nothing to report. Call last, before ending the turn.', []],
    'stop-delegation': ['Stop delegating on a thread.', ['thread', 'reason']],
    refresh: ['Refresh the project checkout.', []],
  },
};
const reads = new Set(['threads', 'thread', 'projects', 'board', 'attachments', 'handoffs', 'memory',
  'follows', 'follow-history', 'delegations', 'schedules']);

function entries(mode) {
  if (!Object.hasOwn(profiles, mode)) return [];
  return Object.entries(profiles[mode]).map(([action, [description, fields, required]]) => ({
    action, name: mode.replace('-', '_') + '_' + action.replace('-', '_'), description, fields, required,
  }));
}

function request(mode, name, args, key) {
  const entry = entries(mode).find(item => 'wheelchair_' + item.name === name);
  if (!entry) return null;
  const { action } = entry;
  const body = { ...args, action };
  if (['follow', 'unfollow'].includes(action)) body.operation_id = key;
  return { route: mode, body, read: reads.has(action) };
}

module.exports = { entries, request };

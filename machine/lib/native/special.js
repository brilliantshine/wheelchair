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
    delegate: ['Delegate work on a thread with its finish condition.', ['thread', 'target_finish']],
    'stop-delegation': ['Stop delegating on a thread.', ['thread', 'reason']],
    refresh: ['Refresh the project checkout.', []],
  },
};
const reads = new Set(['threads', 'thread', 'projects', 'board', 'attachments', 'handoffs', 'memory',
  'follows', 'follow-history', 'delegations']);

function entries(mode) {
  if (!Object.hasOwn(profiles, mode)) return [];
  return Object.entries(profiles[mode]).map(([action, [description, fields]]) => ({
    action, name: mode.replace('-', '_') + '_' + action.replace('-', '_'), description, fields,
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

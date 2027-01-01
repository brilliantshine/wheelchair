'use strict';

const boards = require('../boards');
const threads = require('../threads');
const match = require('../linear-board/match');
const { unstartedPart } = require('../linear-board/store');
const { allPages } = require('../linear-board');

function kindOf(hub, boardItem, thread) {
  return {
    kind: threads.isUnopenedStub(hub, thread) ? 'idea' : 'thread',
    attachments: threads.stubParts(thread).attachments.length,
    package_part: Boolean(boardItem.package_of || boardItem.saving_files)
  };
}

function allowedActions(row) {
  if (row.kind !== 'idea' || row.package_part) return ['create', 'link', 'leave'];
  return row.attachments ? ['create', 'link', 'drop', 'leave'] : ['create', 'link', 'merge', 'drop', 'leave'];
}

async function list(owner, input, entry) {
  const item = await owner.hub.linearBoard.project(input);
  entry ??= await owner.hub.linearBoard.store.get(item.key);
  const board = await boards.getLocalBoard(owner.hub, input);
  const rows = [], linked = [];
  for (const boardItem of board.items) {
    if (entry?.links[boardItem.id] && !owner.hub.linearBoard.sendingCreate(entry, boardItem.id)) { linked.push(boardItem); continue; }
    const thread = await owner.hub.thread(boardItem.id);
    const kind = kindOf(owner.hub, boardItem, thread);
    rows.push({ item: boardItem.id, title: boardItem.title, ...kind, category: boardItem.group, action: null,
      original_action: null, reason: null, issue: null, team_id: null, title_new: null, description: null,
      into: null, rev: 1, user_edited: false, issue_id: null, attempt: 0, step: null, result: null });
  }
  return { board, rows, linked, already_linked: linked.length };
}

function locked(row) {
  return Boolean(!row.result && ((row.issue_id || row.id) && row.attempt || row.step));
}

async function mergeTarget(owner, board, entry, job, sourceId, targetId) {
  const item = board.items.find(candidate => candidate.id === targetId);
  const row = job?.rows.find(candidate => candidate.item === targetId);
  const title = item?.title || row?.title || 'This item';
  if (!item || item.id === sourceId) return { title, allowed: false };
  const kind = kindOf(owner.hub, item, await owner.hub.thread(item.id));
  const kept = row ? ['create', 'link', 'leave'].includes(row.action) :
    entry?.links[item.id] && !owner.hub.linearBoard.sendingCreate(entry, item.id);
  return { title, allowed: Boolean(kept && kind.kind === 'idea' && !kind.package_part) };
}

function issueUse(board, entry, job, issueId, except) {
  const item = board.items.find(candidate => candidate.id !== except && entry.links[candidate.id]?.issue_id === issueId);
  if (item) return { item: item.id, title: item.title };
  const part = unstartedPart(entry, issueId);
  if (part) return { item: null, title: entry.updates.parts[part.coordinator][part.item].text.title };
  const row = job?.rows.find(candidate => candidate.item !== except && candidate.action === 'link' && candidate.issue?.id === issueId);
  return row ? { item: row.item, title: row.title } : null;
}

async function issueIsOpen(linear, entry, issue, teamStates = new Map()) {
  if (!issue || !match.isInScope(issue, entry.follow)) return false;
  if (!teamStates.has(issue.team_id)) {
    teamStates.set(issue.team_id, allPages(after => linear.workflowStates({ teamId: issue.team_id, after })));
  }
  const states = await teamStates.get(issue.team_id);
  const state = states.find(value => value.id === issue.state_id);
  return Boolean(state && match.issueStatus(issue, state) === 'open');
}

function counts(job) {
  const result = { create: 0, link: 0, merge: 0, drop: 0, leave: 0, missing: 0 };
  for (const row of job.rows) result[row.action || 'missing']++;
  return result;
}

async function checkRow(owner, key, job, row) {
  const [machine, project] = JSON.parse(key);
  const entry = await owner.hub.linearBoard.store.get(key);
  const board = await boards.getLocalBoard(owner.hub, { machine, project });
  const link = entry?.links[row.item];
  if (link && owner.hub.linearBoard.sendingCreate(entry, row.item)) return { wait: true };
  if (link) {
    const item = await owner.hub.linearBoard.project({ machine, project });
    const linear = await owner.hub.linearBoard.handle(item);
    const issue = entry.issues[link.issue_id]?.record || await linear.issue(link.issue_id);
    return { status: 'done', text: `Already has ${issue.identifier}.` };
  }
  const item = board.items.find(candidate => candidate.id === row.item);
  if (!item) return { status: 'skipped', text: 'This item is no longer on the board.' };
  if (['merge', 'drop'].includes(row.action)) {
    const thread = await owner.hub.thread(row.item);
    const current = kindOf(owner.hub, item, thread);
    if (!allowedActions(current).includes(row.action)) return { status: 'skipped', text: current.kind === 'thread' ? 'This idea was opened, so it was kept.' : 'This idea changed, so it was kept.' };
  }
  if (row.action === 'merge') {
    const target = await mergeTarget(owner, board, entry, job, row.item, row.into);
    if (!target.allowed) return { status: 'skipped', text: `${target.title} can no longer take this idea's text.` };
  }
  if (row.action === 'link') {
    const other = issueUse(board, entry, job, row.issue.id, row.item);
    if (other) return { status: 'skipped', text: `${row.issue.identifier} is already linked to ${other.title}.` };
    const linear = await owner.hub.linearBoard.handle(await owner.hub.linearBoard.project({ machine, project }));
    let issue;
    try { issue = await linear.issue(row.issue.id); }
    catch (error) { if (error.kind !== 'not-found') throw error; }
    if (!await issueIsOpen(linear, entry, issue)) {
      return { status: 'skipped', text: `${row.issue.identifier} is no longer open in ${entry.follow.name}.` };
    }
  }
  return null;
}

function validateRow(row, entry) {
  if (!allowedActions(row).includes(row.action)) return false;
  if (row.action === 'create') return entry.teams.some(team => team.id === row.team_id) && typeof row.title_new === 'string' && row.title_new.trim().length > 0 && row.title_new.length <= 200 && typeof row.description === 'string' && row.description.trim().length > 0 && row.description.length <= 4000;
  if (row.action === 'link') return Boolean(row.issue?.id);
  if (row.action === 'merge') return Boolean(row.into && row.into !== row.item);
  return true;
}

module.exports = { kindOf, allowedActions, locked, mergeTarget, issueUse, issueIsOpen, list, counts, checkRow, validateRow };

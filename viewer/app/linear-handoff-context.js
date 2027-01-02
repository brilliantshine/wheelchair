'use strict';

const { appError } = require('./state');
const { issueStatus } = require('./linear-board/match');

const contextUnavailable = error => ['not-connected', 'workspace-changed', 'signed-out', 'ended'].includes(error.kind);
const temporary = error => ['offline', 'busy', 'linear-error'].includes(error.kind);
const stale = () => appError(409, 'The Linear assignment or the handoff changed. Review the current handoff.');
const inputOf = thread => ({ machine: thread.machine, project: thread.project });
const bindingOf = ({ workspace_id, issue_id, assignee_id }) => ({ workspace_id, issue_id, assignee_id });
const bound = (a, b) => Boolean(a && b && ['thread_id', 'workspace_id', 'issue_id', 'sender_id', 'assignee_id'].every(key => a[key] === b[key]));
const sameOffer = (a, b) => bound(a, b) && a.observed_at === b.observed_at;

function exactSource(thread, attempt) {
  const published = thread.handed_off && thread._handed_off_export;
  return Boolean(published && published.id === attempt.export_id && published.sha256 === attempt.sha256);
}

async function selected(hub, input) {
  const linear = await hub.linear.forProject(input);
  const identity = linear.identity();
  if (!identity || !['connected', 'trouble'].includes(linear.status().state)) throw stale();
  return { linear, identity };
}

function matches(identity, record) {
  return identity.workspace.id === record.workspace_id && identity.person.id === record.sender_id;
}

function displayIssue({ identifier, title, url }) { return { identifier, title, url }; }

async function boardContext(hub, input, id) {
  const item = await hub.linearBoard.project(input);
  const entry = await hub.linearBoard.store.get(item.key);
  const issue_id = entry?.links[id]?.issue_id;
  const saved = issue_id && entry?.issues[issue_id]?.record;
  const observed = issue_id && entry?.handoff_assignments?.[issue_id];
  return { item, entry, issue_id, saved, observed };
}

async function obsolete(hub, attempt, liveIssue) {
  const { item, entry, issue_id, saved, observed } = await boardContext(hub, attempt.input, attempt.thread_id);
  if (entry?.read_workspace !== attempt.workspace_id || entry.read_person !== attempt.sender_id) return false;
  if (hub.linearBoard.sync.fresh.has(item.key)) return false;
  if (issue_id !== attempt.issue_id) return true;
  const issue = liveIssue || saved;
  const state = entry.states.find(state => state.id === issue?.state_id);
  if (issue && issueStatus(issue, state) !== 'open') return true;
  // A reset or baseline may clear the offer timestamp while the assignment is
  // still current. Any assignment mismatch without a transition is checked live.
  if (observed?.observed_at) return !sameOffer({ ...observed, issue_id }, attempt);
  return Boolean(!liveIssue && issue && (issue.assignee_id ?? null) !== attempt.assignee_id);
}

async function offerContext(hub, thread) {
  if (thread.stub || thread.archived || !thread.project) return null;
  const input = inputOf(thread);
  const board = hub.linearBoard;
  try {
    const { item, entry, issue_id, saved, observed } = await boardContext(hub, input, thread.id);
    if (!saved || !observed?.observed_at || board.sync.fresh.has(item.key)) return null;
    const { identity } = await selected(hub, input);
    if (observed.thread_id !== thread.id || !matches(identity, observed) ||
        entry.read_workspace !== observed.workspace_id || entry.read_person !== observed.sender_id ||
        !observed.assignee_id || observed.assignee_id === observed.sender_id) return null;
    const offer = { ...bindingOf({ ...observed, issue_id }), thread_id: thread.id, sender_id: observed.sender_id, observed_at: observed.observed_at };
    const person = entry.people.find(person => person.id === offer.assignee_id);
    const display = { issue: displayIssue(saved), workspace: { name: identity.workspace.name }, assignee: { name: person?.name || 'Teammate' } };
    return { offer, display, input, projectKey: item.key };
  } catch (error) {
    if (contextUnavailable(error) || [404, 409].includes(error.status)) return null;
    throw error;
  }
}

// Keep the selected project, account and issue fenced across the live read. Removal
// uses this same context with the current assignee, including nobody.
async function liveContext(hub, attempt) {
  const { linear, identity } = await selected(hub, attempt.input);
  if (!matches(identity, attempt)) throw stale();
  const issue = await linear.issue(attempt.issue_id);
  const current = await selected(hub, attempt.input);
  if (!matches(current.identity, attempt) || issue.id !== attempt.issue_id) throw stale();
  return { ...current, issue, assigneeId: issue.assignee_id ?? null };
}

module.exports = { bindingOf, bound, contextUnavailable, exactSource, liveContext, obsolete, offerContext, sameOffer, stale, temporary };

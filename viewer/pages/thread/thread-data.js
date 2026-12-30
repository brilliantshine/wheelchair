// What the loaded thread says
import { base } from './page.js';
import { pendingText } from './messages.js';

export let data = null;
export function setData(value) { return data = value; }

export let sigs = {};

export function sync(key, value, fn) {
  const sig = JSON.stringify(value);
  if (sigs[key] === sig) return false;
  sigs[key] = sig;
  fn();
  return true;
}

// ---- derived thread facts ----
export function thread() { return data.thread; }
// The assistant and the project leads: a conversation with no branch, plan, PR, asides, export or attachments.
export function special(t) { return !!(t.assistant || t.project_lead); }
// A multi-repo thread carries its own copy of the group: { name, primary, repos }.
export const isMulti = (t) => !!(t.multi_repo && t.multi_repo.repos && t.multi_repo.repos.length >= 2);
export const projectName = (t) => (isMulti(t) ? t.multi_repo.name : base(t.project));
// The checkout plan files, diagrams and mockups are read from.
export const planRoot = (t) => t.primary_worktree || t.worktree;
export function titleOf(t) { return t.assistant ? 'Personal assistant' : t.title || slug() || projectName(t); }
export const isArtifact = (c) => c.kind === 'artifact' || c.kind === 'diagram'; // `diagram` is the legacy kind
export function slug() {
  const t = thread();
  if (data.slug || t.slug) return data.slug || t.slug;
  const d = data.cards.find(isArtifact);
  return d ? d.plan : '';
}
export function leads() { return thread().sessions.filter((s) => s.role === 'lead'); }
function isAgentCardQueueEntry(entry) {
  return entry.source === 'card' && pendingText(String(entry.text || '')).card;
}
export function waitingEntries(includePresses = false) {
  const sessions = leads();
  return [...sessions.filter((s) => s.live), ...sessions.filter((s) => !s.live)]
    .flatMap((s) => (s.queue || []).filter((q) => q.source === 'user' || (includePresses && isAgentCardQueueEntry(q))).map((q) => ({ ...q, fromLiveLead: Boolean(s.live) })));
}
export function frozen() { return !!(thread().handed_off || thread().handoff_op); }
export function liveLead() { return leads().some((s) => s.live); }
// The composer's own test for whether a message can go: the Send button and the spot-comment buttons share it.
// A project lead can accept a message while its session is stopped or recovering.
const heldQueueOpen = () => Boolean(thread().restart_can_queue || thread().first_start_waiting);
const leadReachable = () => liveLead() || !!thread().project_lead || heldQueueOpen() || !!thread().base_problem;
export function canSendNow() { return leadReachable() && !thread().project_lead_retired && !thread().archived && !frozen(); }
export function cantSendWhy() {
  const t = thread();
  return t.project_lead_retired ? 'the project was removed' : t.archived ? 'the thread is archived' : frozen() ? 'the thread is being handed off' : t.restart_pending && !liveLead() ? 'the lead is restarting' : !leadReachable() ? "the lead isn't running" : '';
}
// The lead turn Stop can end, for leads that support it.
export function activeTurn() { return leads().find((s) => s.live && s.native_turn)?.native_turn || null; }
// Mid-turn: a delivered message the lead has not finished answering.
export function leadWorking() { return leads().some((s) => s.live && s.ready && s.turn_ended === false); }

export function leadSession() {
  const all = leads();
  return all.find((x) => x.live) || all[all.length - 1] || null;
}

export function followUpdateOf() {
  return (data && data.delivery_status && data.delivery_status.follow_update)
    || (data && data.thread && data.thread.delivery_status && data.thread.delivery_status.follow_update)
    || null;
}

export function sinceImport(time) {
  if (!thread().imported) return true;
  const when = Date.parse(time); const cutoff = Date.parse(thread().imported.at);
  return !Number.isFinite(when) || !Number.isFinite(cutoff) || when >= cutoff;
}

export function agentName(by) {
  return by === 'project-lead' ? 'project lead' : by === 'assistant' ? 'assistant' : null;
}

// A kept card's node outlives the card object it was drawn from, so a press reads the current one.
export const live = (c) => data.cards.find((x) => x.id === c.id) || c;

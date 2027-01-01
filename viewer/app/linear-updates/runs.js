'use strict';

const { emptyRun, updatesOf, runOf } = require('../linear-board/store');
const rounds = require('../rounds');
const { special } = require('../assistant');
const { followsSuffix } = require('./steps');

function scope(entry, thread) {
  if (!entry?.on || !entry.updates?.since) return 'off';
  if (special(thread) || thread.handed_off) return 'out-of-scope';
  const round = rounds.number(thread);
  const start = round === 1 ? (thread.sessions || []).find(session => session.role === 'lead')?.created_at : thread.round?.started_at;
  if (!start) return 'out-of-scope';
  if (!runOf(entry, thread.id, round) && !(Date.parse(start) >= Date.parse(entry.updates.since))) return 'out-of-scope';
  return 'saved';
}

function ensureRun(entry, thread) {
  const updates = updatesOf(entry), round = rounds.number(thread);
  const records = updates.runs[thread.id] ||= {};
  let run = records[round];
  const link = entry.links[thread.id];
  if (!run) {
    run = records[round] = emptyRun();
    const earlier = link && (link.round || 1) < round ? link.issue_id : records[round - 1]?.issue_id;
    if (earlier) run.suffix = followsSuffix(entry.issues[earlier]?.record?.url);
    if (link && (link.round || 1) < round) delete entry.links[thread.id];
  }
  const current = entry.links[thread.id];
  if (current && (current.round || 1) === round && current.issue_id !== run.issue_id) {
    const old = run.issue_id;
    const { text, summary, blocked, told, reminded } = run;
    Object.assign(run, emptyRun(), { text, summary, blocked, told, reminded, issue_id: current.issue_id });
    delete run.finish_refused;
    if (old) updates.outbox = updates.outbox.filter(row => !(row.issue_id === old && row.owner?.thread === thread.id && row.owner?.round === round));
  }
  return run;
}

async function entryKey(hub, thread) {
  if (!thread.project || !thread.machine) return null;
  const data = await hub.linearBoard.store.load();
  if (!Object.keys(data.projects).length) return null;
  const settings = require('../settings');
  const machine = await settings.canonicalMachine(hub, thread.machine);
  const key = settings.projectKey(machine, thread.project);
  return data.projects[key] ? key : null;
}

module.exports = { scope, ensureRun, entryKey };

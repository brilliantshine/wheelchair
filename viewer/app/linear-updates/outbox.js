'use strict';

const { randomUUID } = require('node:crypto');
const { Store, runOf, partOf } = require('../linear-board/store');

function recordOf(entry, owner) {
  return owner.thread ? runOf(entry, owner.thread, owner.round) : partOf(entry, owner.coordinator, owner.item);
}

function reserve(entry, owner, slot, issueId, request, moment, prs = []) {
  if (!entry.issues[issueId] || entry.changes[issueId]?.sending?.request.op === 'createIssue') return null;
  const rows = entry.updates.outbox;
  const existing = rows.find(row => row.issue_id === issueId && row.slot === slot &&
    (!['status', 'moment'].includes(slot) || (row.owner.thread === owner.thread && row.owner.round === owner.round &&
      row.owner.coordinator === owner.coordinator && row.owner.item === owner.item)));
  if (existing) {
    if (!['status', 'moment'].includes(slot) || existing.handed !== false) return null;
    existing.request = request;
    if (slot === 'moment') { existing.moment = moment; existing.prs = prs; }
    return existing;
  }
  const row = { key: `updates:${randomUUID()}`, owner, slot, issue_id: issueId, request, handed: false };
  if (slot === 'moment') { row.moment = moment; row.prs = prs; }
  rows.push(row);
  return row;
}

function discardUnsent(entry, owner, issueId, slot, moment) {
  entry.updates.outbox = entry.updates.outbox.filter(row => !(row.slot === slot && (!moment || row.moment === moment) && row.issue_id === issueId &&
    row.owner.thread === owner.thread && row.owner.round === owner.round && row.handed === false));
}

async function handOver(updates, item, row) {
  const board = updates.hub.linearBoard, entry = await board.store.get(item.key);
  if (!entry?.updates?.since || !await board.on(item, entry) || !entry.updates.outbox.some(value => value.key === row.key)) return;
  if (row.handed === false) {
    const thread = await updates.hub.threadSnapshot(row.owner.thread || row.owner.coordinator)
      .catch(error => { if (error.status === 404) return null; throw error; });
    if (!thread || thread.handed_off) {
      await board.store.change(item.key, draft => {
        const index = draft.updates.outbox.findIndex(value => value.key === row.key && value.handed === false);
        if (index < 0) return Store.NO_CHANGE;
        draft.updates.outbox.splice(index, 1);
      });
      return;
    }
  }
  const linear = await board.handle(item);
  if (!linear) return;
  let request, newlyHanded = false;
  await board.store.change(item.key, (draft, exists) => {
    const current = exists && draft.updates?.outbox.find(value => value.key === row.key);
    if (!current) return Store.NO_CHANGE;
    request = structuredClone(current);
    if (current.handed === true) return Store.NO_CHANGE;
    newlyHanded = current.handed === false;
    current.handed = true;
    const record = recordOf(draft, current.owner);
    if (newlyHanded && record?.issue_id === current.issue_id && current.slot === 'moment') {
      if (current.moment === 'ready') record.told.ready.push(...(current.prs || []).filter(url => !record.told.ready.includes(url)));
      else if (['blocked', 'merged'].includes(current.moment)) record.told[current.moment] = true;
    }
  });
  if (!request) return;
  try {
    await linear.writes.add({ key: request.key, issueId: request.issue_id, ...request.request,
      owner: { workspace_id: entry.read_workspace, person_id: entry.read_person } });
  } catch (error) {
    if (error.kind === 'workspace-changed') await board.store.change(item.key, draft => {
      const index = draft.updates.outbox.findIndex(value => value.key === row.key);
      if (index < 0) return Store.NO_CHANGE;
      draft.updates.outbox.splice(index, 1);
    });
    else if (['signed-out', 'ended'].includes(error.kind) && newlyHanded) await board.store.change(item.key, draft => {
      const current = draft.updates.outbox.find(value => value.key === row.key);
      if (!current) return Store.NO_CHANGE;
      current.handed = false;
      const record = recordOf(draft, current.owner);
      if (record?.issue_id === current.issue_id && current.slot === 'moment') {
        if (current.moment === 'ready') record.told.ready = record.told.ready.filter(url => !(current.prs || []).includes(url));
        else if (['blocked', 'merged'].includes(current.moment)) record.told[current.moment] = false;
      }
    });
    else if (!['signed-out', 'ended', 'linear-error'].includes(error.kind)) throw error;
  }
}

async function settle(updates, result) {
  const board = updates.hub.linearBoard;
  let item;
  try { item = await board.project({ machine: result.machine, project: result.project }); }
  catch (error) { if (error.status === 404) return; throw error; }
  const entry = await board.store.get(item.key);
  if (!entry?.updates?.outbox.some(row => row.key === result.key)) return;
  let thread;
  await board.store.change(item.key, (draft, exists) => {
    if (!exists) return Store.NO_CHANGE;
    const index = draft.updates?.outbox.findIndex(row => row.key === result.key) ?? -1;
    if (index < 0) return Store.NO_CHANGE;
    const [row] = draft.updates.outbox.splice(index, 1);
    const record = recordOf(draft, row.owner);
    if (record?.issue_id === row.issue_id) updates.recordResult(record, row, result);
    thread = row.owner.thread || row.owner.coordinator;
  });
  if (thread) updates.soon(thread);
}

module.exports = { reserve, discardUnsent, handOver, settle };

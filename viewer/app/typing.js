'use strict';

// Browser input has a separate, bounded admission path. The machine remains authoritative
// for ownership, sequence numbers and the last identity check at the pane.
const { appError } = require('./state.js');
const archive = require('./archive-confirmed.js');
const handoff = require('./handoff.js');
const succession = require('./succession.js');
const active = new WeakMap();
const id = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value);
const key = value => typeof value === 'string' && /^(?:Enter|KP_Enter|Escape|Tab|BTab|BSpace|DC|IC|Left|Right|Up|Down|Home|End|PageUp|PageDown|PPage|NPage|Space|C-[a-zA-Z@\[\\\]^_?]|M-[a-zA-Z0-9]|F(?:[1-9]|1[0-2]))$/.test(value);

function validate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)
      || !['acquire', 'batch', 'action', 'rotate', 'release', 'status'].includes(body.op)
      || !id(body.session_instance) || !Number.isSafeInteger(body.pane_generation) || body.pane_generation < 0
      || !id(body.epoch) || !id(body.view) || !id(body.generation)
      || !Number.isSafeInteger(body.revision) || body.revision < 0) throw appError(400, 'invalid typing identity');
  if (body.cancel !== undefined && (body.op !== 'release' || body.cancel !== true)) throw appError(400, 'invalid typing cancellation');
  if (body.op === 'rotate' && !id(body.next_generation)) throw appError(400, 'invalid typing generation');
  if (['batch', 'action'].includes(body.op) && (!Number.isSafeInteger(body.seq) || body.seq < 1)) throw appError(400, 'invalid typing sequence');
  if (body.op === 'batch') {
    if (!Array.isArray(body.entries) || !body.entries.length || body.entries.length > 64) throw appError(400, 'invalid typing batch');
    let bytes = 0;
    for (const entry of body.entries) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry) || Object.keys(entry).length !== 1) throw appError(400, 'invalid typing entry');
      if (typeof entry.text === 'string' && entry.text.length && !/[\x00-\x1f\x7f]/.test(entry.text)) bytes += Buffer.byteLength(entry.text);
      else if (!key(entry.key)) throw appError(400, 'invalid typing entry');
    }
    if (bytes > 4096) throw appError(400, 'typing batch is too large');
  }
  if (body.op === 'action' && (!(key(body.keys) || (typeof body.keys === 'string' && /^[A-Za-z0-9]$/.test(body.keys))) || (!body.permission_prompt && !body.interrupt))) throw appError(400, 'invalid typing action');
}

function allowed(hub, thread, name, body, machine) {
  const target = thread?.sessions?.find(s => s.name === name);
  return Boolean(thread && !(hub.runningExports?.get(thread.id) > 0) && thread.machine === machine && !thread.archived && !thread._archive_input_hold
    && !archive.closed(thread) && !handoff.frozen(hub, thread) && target?.live
    // A startup screen can need a person before the agent is ready.
    && (target.ready || ['starting', 'stuck'].includes(target.status))
    && target.session_instance === body.session_instance && target.pane_generation === body.pane_generation
    && !target.restart_hold && !succession.gateClosed(target)
    && !(target.role === 'lead' && succession.blocksDelivery(thread, target)));
}

async function dispatch(hub, name, body) {
  validate(body);
  if (!name.startsWith('wc-')) throw appError(403, 'session is read-only');
  let thread;
  try { thread = await hub.threadBySession(name); } catch (error) {
    if (error.status === 404) throw appError(403, 'session is read-only');
    throw error;
  }
  if (thread.project_lead) await require('./project-lead.js').checkCurrent(hub, thread);
  if (!allowed(hub, thread, name, body, thread.machine)) throw appError(409, 'session is unavailable or has changed');
  const count = active.get(hub) || 0;
  if (count >= 128) throw appError(503, 'typing admission is busy');
  active.set(hub, count + 1);
  let deferred = false;
  const releaseSlot = () => active.set(hub, (active.get(hub) || 1) - 1);
  try {
    const machine = thread.machine;
    const route = `/v1/sessions/${encodeURIComponent(name)}/typing`;
    // Prepare credentials before entering Archive's short admission lock.
    const send = await hub.client.preparePassThrough(machine, route, 'POST', body);
    const transfers = require('./typing-transfers.js');
    const mutation = body.op === 'batch' || body.op === 'action';
    let attempts = [], finishTransfer;
    const admit = () => archive.dispatchPrepared(hub, thread.id, () => {
      if (mutation) finishTransfer = transfers.begin(hub, thread.id, name);
      return send();
    }, {
      beforeDispatch: async fresh => {
        if (fresh.project_lead) { try { await require('./project-lead.js').checkCurrent(hub, fresh); } catch { return false; } }
        if (!allowed(hub, fresh, name, body, machine)) return false;
        if (mutation) {
          attempts = transfers.attemptsFor(fresh, name, body);
          if (await transfers.markAdmission(hub, fresh, attempts)) fresh = await hub.threadSnapshot(thread.id);
        }
        return allowed(hub, fresh, name, body, machine);
      },
    });
    const started = thread.project_lead ? await require('./settings.js').withProjectDispatch(hub, machine, thread.project, admit) : await admit();
    if (!started.promise) throw appError(409, 'session is unavailable or has changed');
    try {
      return await started.promise;
    } finally {
      if (finishTransfer) {
        deferred = true;
        transfers.reconcile(hub, thread.id, name, attempts).catch(() => {}).finally(() => {
          finishTransfer?.();
          releaseSlot();
          require('./sessions.js').wakeOrdinary(hub, thread.id, name).catch(() => {});
        });
      } else if (body.op === 'release') {
        require('./sessions.js').wakeOrdinary(hub, thread.id, name).catch(() => {});
      }
    }
  } finally { if (!deferred) releaseSlot(); }
}
module.exports = { dispatch, validate };

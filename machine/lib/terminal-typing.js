'use strict';

const { randomUUID } = require('node:crypto');

const LEASE_MS = 120000;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
// Keep the normal key vocabulary in sync with viewer/app/typing.js.
const KEY = /^(?:Enter|KP_Enter|Escape|Tab|BTab|BSpace|DC|IC|Left|Right|Up|Down|Home|End|PageUp|PageDown|PPage|NPage|Space|C-[a-zA-Z@\[\\\]^_?]|M-[a-zA-Z0-9]|F(?:[1-9]|1[0-2]))$/;
const validId = value => typeof value === 'string' && ID.test(value);
const validKey = value => typeof value === 'string' && KEY.test(value);

function literalArgs(target, text) {
  const literal = text.endsWith(';') ? text.slice(0, -1) + '\\;' : text;
  const args = ['send-keys', '-t', target, '-l', '--', literal];
  // Keep the shared idle-backstop's last-argument check reserved for key writes.
  if (literal === 'Enter' || literal === 'C-m') args.push('');
  return args;
}

function invalid(message) { throw Object.assign(new Error(message), { status: 400 }); }
function createTerminalTyping(service, options = {}) {
  const epoch = (options.randomUUID || randomUUID)();
  const now = options.now || Date.now;
  const panes = new Map();
  const pendingAcquires = new Map();
  const keyFor = s => JSON.stringify([s.name, s.session_instance, s.pane_generation || 1]);
  function record(s) {
    const key = keyFor(s);
    if (!panes.has(key)) panes.set(key, { revision: 0, owner: null, expired: null, retired: new Set() });
    return panes.get(key);
  }
  function expire(r) {
    if (r.owner && now() >= r.owner.until) {
      r.expired = { view: r.owner.view, generation: r.owner.generation };
      r.retired.add(`${r.owner.view}\0${r.owner.generation}`);
      r.owner = null; r.revision++;
    }
  }
  function metadata(s, view, generation) {
    const r = record(s); expire(r);
    const exact = o => o && o.view === view && o.generation === generation;
    return { session_instance: s.session_instance, pane_generation: s.pane_generation || 1, epoch, revision: r.revision,
      state: exact(r.owner) ? 'owned' : r.owner ? 'busy' : exact(r.expired) ? 'expired' : 'idle' };
  }
  function conflict(s, input, code, message) {
    throw Object.assign(new Error(message), { status: 409, code, typing: metadata(s, input.view, input.generation) });
  }
  function identity(s, name, input) {
    if (service.sessions[name] !== s || s.name !== name || input.session_instance !== s.session_instance || input.pane_generation !== (s.pane_generation || 1)) conflict(s, input, 'typing_stale', 'session or pane changed');
    // A startup screen is where a person may need to step in, before the session is ready.
    if (!s.session_instance || !['ready', 'starting', 'stuck'].includes(s.status) || s.end_reason || s.archived_pending || s.active_switch || service.archiveInputClosed(s.thread_id)) conflict(s, input, 'typing_stale', 'session is not writable');
    try { service.assertSuccessionInput(s); }
    catch (error) {
      if (error.status !== 409 && error.status !== 403) throw error;
      conflict(s, input, 'typing_stale', error.message);
    }
  }
  function lookupPane(s) {
    const result = service.tmux(['display-message', '-p', '-t', `=${s.name}:`,
      '#{session_name}\t#{pid}\t#{window_id}\t#{pane_id}\t#{pane_dead}']);
    const [name, server, window, pane, dead] = result.stdout?.trim().split('\t') || [];
    if (!result.ok || name !== s.name || !/^\d+$/.test(server || '') || !/^@\d+$/.test(window || '') || !/^%\d+$/.test(pane || '') || dead !== '0') {
      return null;
    }
    // The session-qualified window and pane IDs preserve the managed write
    // boundary in service.tmux and never select the currently active split.
    return { server, target: `=${name}:${window}.${pane}` };
  }
  function physicalPane(s, input) {
    const pane = lookupPane(s);
    if (!pane) conflict(s, input, 'typing_stale', 'session pane is not live');
    return pane;
  }
  function retire(r) {
    r.retired.add(`${r.owner.view}\0${r.owner.generation}`);
    r.owner = null;
    r.revision++;
  }
  function matchesPane(r, pane) {
    return pane?.server === r.owner.physical.server && pane.target === r.owner.physical.target;
  }
  function owner(s, r, input) {
    expire(r);
    if (input.epoch !== epoch) conflict(s, input, 'typing_stale', 'typing epoch changed');
    if (!r.owner || r.owner.view !== input.view || r.owner.generation !== input.generation) {
      const expired = r.expired && r.expired.view === input.view && r.expired.generation === input.generation;
      conflict(s, input, expired ? 'typing_expired' : 'typing_not_owner', expired ? 'typing expired' : 'typing ownership changed');
    }
    if (input.revision !== r.revision) conflict(s, input, 'typing_stale', 'typing revision changed');
  }
  function validate(input) {
    if (!input || typeof input !== 'object' || !['acquire', 'batch', 'action', 'rotate', 'release', 'status'].includes(input.op)) invalid('invalid typing operation');
    if (!validId(input.view) || !validId(input.generation) || !validId(input.epoch) || !Number.isSafeInteger(input.revision) || input.revision < 0 || !validId(input.session_instance) || !Number.isSafeInteger(input.pane_generation) || input.pane_generation < 0) invalid('invalid typing identity');
  }
  function entries(input) {
    if (!Array.isArray(input.entries) || !input.entries.length || input.entries.length > 64) invalid('invalid typing batch');
    let bytes = 0;
    const out = [];
    for (const entry of input.entries) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry) || Object.keys(entry).length !== 1) invalid('invalid typing entry');
      if (typeof entry.text === 'string' && entry.text && !/[\x00-\x1f\x7f]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(entry.text)) {
        bytes += Buffer.byteLength(entry.text);
        if (out.at(-1)?.text !== undefined) out.at(-1).text += entry.text; else out.push({ text: entry.text });
      } else if (validKey(entry.key)) out.push({ key: entry.key });
      else invalid('invalid typing entry');
    }
    if (bytes > 4096) invalid('typing batch too large');
    return out;
  }
  async function execute(name, input) {
    validate(input);
    const batch = input.op === 'batch' ? entries(input) : null;
    if (input.cancel !== undefined && (input.op !== 'release' || input.cancel !== true)) invalid('invalid typing cancellation');
    if (input.op === 'rotate' && (!validId(input.next_generation) || input.next_generation === input.generation)) invalid('invalid next generation');
    if (input.op === 'action' && (!(validKey(input.keys) || input.keys === 'y' || input.keys === 'n') || Boolean(input.permission_prompt) === Boolean(input.interrupt))) invalid('scoped action required');
    if (['batch', 'action'].includes(input.op) && (!Number.isSafeInteger(input.seq) || input.seq < 1)) invalid('invalid batch sequence');
    let pendingAcquireMarked = false;
    if (input.op === 'acquire' && input.epoch === epoch) {
      const s0 = service.sessions?.[name];
      if (s0 && s0.session_instance === input.session_instance && (s0.pane_generation || 1) === input.pane_generation) {
        const r0 = record(s0);
        if (input.revision === r0.revision && !r0.retired.has(`${input.view}\0${input.generation}`)) {
          pendingAcquires.set(name, (pendingAcquires.get(name) || 0) + 1);
          pendingAcquireMarked = true;
        }
      }
    }
    try {
      return await service.withSessionLock(name, () => service.withHookLock(name, async () => {
      const s = service.managed(name); identity(s, name, input);
      const r = record(s); expire(r);
      if (input.op === 'release' && input.cancel === true) {
        if (input.epoch !== epoch) conflict(s, input, 'typing_stale', 'typing epoch changed');
        // Cancel the exact candidate even if its acquire is still in transit.
        // A view can only release that same pair, never a newer owner.
        if (r.owner?.view === input.view && r.owner.generation === input.generation) retire(r);
        else r.retired.add(`${input.view}\0${input.generation}`);
        return { ok: true, typing: metadata(s, input.view, input.generation) };
      }
      if (input.op === 'status') {
        if (input.epoch !== epoch) conflict(s, input, 'typing_stale', 'typing epoch changed');
        const pane = physicalPane(s, input);
        if (r.owner?.view === input.view && r.owner.generation === input.generation && !matchesPane(r, pane)) retire(r);
        return { ok: true, typing: metadata(s, input.view, input.generation) };
      }
      if (input.op === 'acquire') {
        if (input.epoch !== epoch || input.revision !== r.revision) conflict(s, input, 'typing_stale', 'typing revision changed');
        if (r.retired.has(`${input.view}\0${input.generation}`) || (r.owner && r.owner.view === input.view && r.owner.generation === input.generation)) conflict(s, input, 'typing_stale', 'typing generation retired');
        const physical = physicalPane(s, input);
        if (r.owner) r.retired.add(`${r.owner.view}\0${r.owner.generation}`);
        r.owner = { view: input.view, generation: input.generation, until: now() + LEASE_MS, seq: 0, transferred: false, physical };
        r.expired = null; r.revision++;
        return { ok: true, typing: metadata(s, input.view, input.generation) };
      }
      owner(s, r, input);
      const pane = lookupPane(s);
      if (!matchesPane(r, pane)) {
        retire(r);
        conflict(s, input, 'typing_stale', 'physical pane changed');
      }
      const { target } = pane;
      if (input.op === 'release') { retire(r); return { ok: true, typing: metadata(s, input.view, input.generation) }; }
      if (input.op === 'rotate') {
        if (r.retired.has(`${input.view}\0${input.next_generation}`)) conflict(s, input, 'typing_stale', 'typing generation retired');
        r.retired.add(`${input.view}\0${input.generation}`);
        r.owner = { ...r.owner, generation: input.next_generation, seq: 0, rotationRequired: false }; r.revision++;
        return { ok: true, typing: metadata(s, input.view, input.next_generation) };
      }
      if (r.owner.rotationRequired) throw Object.assign(new Error('rotate typing generation after an incomplete write'), { status: 409 });
      if (input.seq !== r.owner.seq + 1) conflict(s, input, 'typing_stale', 'typing sequence changed');
      const writer = r.owner;
      writer.seq = input.seq;
      writer.until = now() + LEASE_MS;
      writer.rotationRequired = true;
      const beforeWrite = () => { identity(s, name, input); owner(s, r, input); };
      if (!writer.transferred) {
        if (typeof options.transferForManualLocked !== 'function') throw Object.assign(new Error('manual receipt transfer unavailable'), { status: 503 });
        await options.transferForManualLocked(s);
        beforeWrite();
        await service.transferLegacyForTypingLocked?.(s);
        beforeWrite();
        s.typing_takeover = { session_instance: s.session_instance, pane_generation: s.pane_generation || 1, stamp: randomUUID() };
        await service.persistSessions();
        beforeWrite();
        writer.transferred = true;
      }
      let actionResult = {};
      if (batch) {
        for (const entry of batch) {
          beforeWrite();
          const args = entry.text !== undefined
            ? literalArgs(target, entry.text)
            : ['send-keys', '-t', target, '--', entry.key];
          if (!service.tmux(args, { person: true }).ok) throw Object.assign(new Error('tmux keys failed'), { status: 409 });
        }
      } else {
        const relay = { needed: false };
        try {
          actionResult = (await service.leadTerminal.handleKeyLocked(s, input, relay, {
            beforeWrite, target, capture: () => options.capturePane(s, target),
          })).result;
        }
        catch (error) {
          if (error.no_effect) writer.rotationRequired = false;
          throw error;
        }
        finally { if (relay.needed) service.leadTerminal.scheduleRelay(name); }
      }
      writer.rotationRequired = false;
      return { ...actionResult, ok: true, typing: metadata(s, input.view, input.generation) };
    }));
    } finally {
      if (pendingAcquireMarked) {
        const next = (pendingAcquires.get(name) || 1) - 1;
        if (next <= 0) pendingAcquires.delete(name);
        else pendingAcquires.set(name, next);
      }
    }
  }
  return {
    execute, metadata,
    paneMetadata(s, view, generation) {
      const r = record(s);
      expire(r);
      if (r.owner && r.owner.view === view && r.owner.generation === generation && !matchesPane(r, lookupPane(s))) retire(r);
      return metadata(s, view, generation);
    },
    isActive(s) { if (!s) return false; const r = record(s); expire(r); return Boolean(r.owner); },
    hasPendingAcquire(s) { return Boolean(s && (pendingAcquires.get(s.name) || 0) > 0); },
    hasTakenOver(s) { return Boolean(s?.typing_takeover && s.typing_takeover.session_instance === s.session_instance && s.typing_takeover.pane_generation === (s.pane_generation || 1)); },
    assertUnattended(s) { if (this.isActive(s)) throw Object.assign(new Error('terminal typing is active'), { status: 409, code: 'typing_paused' }); },
  };
}
module.exports = { createTerminalTyping, LEASE_MS };

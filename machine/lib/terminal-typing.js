'use strict';

const { randomUUID } = require('node:crypto');

const LEASE_MS = 120000;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const KEYS = new Set(['Enter', 'KP_Enter', 'Tab', 'BTab', 'Escape', 'BSpace', 'Backspace', 'DC', 'Delete', 'IC', 'Insert', 'Up', 'Down', 'Left', 'Right', 'Home', 'End', 'PageUp', 'PageDown', 'PPage', 'NPage', 'BLeft', 'BRight', 'Space', ...'abcdefghijklmnopqrstuvwxyz'.split('').map(c => `C-${c}`), 'C-\\', 'C-]', 'C-^', 'C-_', 'C-@']);

function invalid(message) { throw Object.assign(new Error(message), { status: 400 }); }
function createTerminalTyping(service, options = {}) {
  const epoch = (options.randomUUID || randomUUID)();
  const now = options.now || Date.now;
  const panes = new Map();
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
    const current = service.managed(name);
    if (current !== s || current.name !== name || input.session_instance !== current.session_instance || input.pane_generation !== (current.pane_generation || 1)) conflict(s, input, 'typing_stale', 'session or pane changed');
    if (!current.session_instance || current.status !== 'ready' || current.end_reason || current.archived_pending || current.active_switch || service.archiveInputClosed(current.thread_id)) conflict(s, input, 'typing_stale', 'session is not writable');
    service.assertSuccessionInput(current);
    const live = service.liveTmux();
    if (!live || !live.has(name)) conflict(s, input, 'typing_stale', 'session is not live');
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
    if (!ID.test(input.view || '') || !ID.test(input.generation || '') || typeof input.epoch !== 'string' || !Number.isSafeInteger(input.revision) || input.revision < 0 || typeof input.session_instance !== 'string' || !Number.isInteger(input.pane_generation)) invalid('invalid typing identity');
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
      } else if (typeof entry.key === 'string' && KEYS.has(entry.key)) out.push({ key: entry.key });
      else invalid('invalid typing entry');
    }
    if (bytes > 4096) invalid('typing batch too large');
    return out;
  }
  async function execute(name, input) {
    validate(input);
    const batch = input.op === 'batch' ? entries(input) : null;
    if (input.op === 'rotate' && (!ID.test(input.next_generation || '') || input.next_generation === input.generation)) invalid('invalid next generation');
    if (input.op === 'action' && (!(KEYS.has(input.keys) || input.keys === 'y' || input.keys === 'n') || Boolean(input.permission_prompt) === Boolean(input.interrupt))) invalid('scoped action required');
    if (['batch', 'action'].includes(input.op) && (!Number.isSafeInteger(input.seq) || input.seq < 1)) invalid('invalid batch sequence');
    return service.withSessionLock(name, () => service.withHookLock(name, async () => {
      const s = service.managed(name); identity(s, name, input);
      const r = record(s); expire(r);
      if (input.op === 'status') {
        if (input.epoch !== epoch) conflict(s, input, 'typing_stale', 'typing epoch changed');
        return { ok: true, typing: metadata(s, input.view, input.generation) };
      }
      if (input.op === 'acquire') {
        if (input.epoch !== epoch || input.revision !== r.revision) conflict(s, input, 'typing_stale', 'typing revision changed');
        if (r.retired.has(`${input.view}\0${input.generation}`) || (r.owner && r.owner.view === input.view && r.owner.generation === input.generation)) conflict(s, input, 'typing_stale', 'typing generation retired');
        if (r.owner) r.retired.add(`${r.owner.view}\0${r.owner.generation}`);
        r.owner = { view: input.view, generation: input.generation, until: now() + LEASE_MS, seq: 0, transferred: false };
        r.expired = null; r.revision++;
        return { ok: true, typing: metadata(s, input.view, input.generation) };
      }
      owner(s, r, input);
      if (input.op === 'release') { r.retired.add(`${input.view}\0${input.generation}`); r.owner = null; r.revision++; return { ok: true, typing: metadata(s, input.view, input.generation) }; }
      if (input.op === 'rotate') {
        if (r.retired.has(`${input.view}\0${input.next_generation}`)) conflict(s, input, 'typing_stale', 'typing generation retired');
        r.retired.add(`${input.view}\0${input.generation}`);
        r.owner = { ...r.owner, generation: input.next_generation, seq: 0 }; r.revision++;
        return { ok: true, typing: metadata(s, input.view, input.next_generation) };
      }
      if (input.seq !== r.owner.seq + 1) conflict(s, input, 'typing_stale', 'typing sequence changed');
      r.owner.seq = input.seq;
      r.owner.until = now() + LEASE_MS;
      if (!r.owner.transferred) {
        if (typeof options.transferForManualLocked !== 'function') throw Object.assign(new Error('manual receipt transfer unavailable'), { status: 503 });
        await options.transferForManualLocked(s);
        await service.transferLegacyForTypingLocked?.(s);
        s.typing_takeover = { session_instance: s.session_instance, pane_generation: s.pane_generation || 1 };
        await service.persistSessions();
        identity(s, name, input); owner(s, r, input);
        r.owner.transferred = true;
      }
      const beforeWrite = () => { identity(s, name, input); owner(s, r, input); };
      let actionResult = {};
      if (batch) {
        for (const entry of batch) {
          beforeWrite();
          const args = entry.text !== undefined
            ? ['send-keys', '-t', `=${name}:`, '-l', '--', entry.text.endsWith(';') ? `${entry.text}\\` : entry.text]
            : ['send-keys', '-t', `=${name}:`, '--', entry.key];
          if (!service.tmux(args).ok) throw Object.assign(new Error('tmux keys failed'), { status: 409 });
        }
      } else {
        const relay = { needed: false };
        try { actionResult = (await service.leadTerminal.handleKeyLocked(s, input, relay, beforeWrite, `=${name}:`)).result; }
        finally { if (relay.needed) service.leadTerminal.scheduleRelay(name); }
      }
      return { ...actionResult, ok: true, typing: metadata(s, input.view, input.generation) };
    }));
  }
  return {
    execute, metadata,
    isActive(s) { if (!s) return false; const r = record(s); expire(r); return Boolean(r.owner); },
    hasTakenOver(s) { return Boolean(s?.typing_takeover && s.typing_takeover.session_instance === s.session_instance && s.typing_takeover.pane_generation === (s.pane_generation || 1)); },
    assertUnattended(s) { if (this.isActive(s)) throw Object.assign(new Error('terminal typing is active'), { status: 409, code: 'typing_paused' }); },
  };
}
module.exports = { createTerminalTyping, LEASE_MS };

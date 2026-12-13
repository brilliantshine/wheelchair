'use strict';

const { performance } = require('node:perf_hooks');
const { setTimeout: delay } = require('node:timers/promises');

function terminalMachine({ firstResponseDelay = 0, beforeAcquire, afterAcquire, beforeCancel } = {}) {
  const calls = [], writes = [], acquireResults = [];
  const retired = new Set();
  let owner = null, revision = 0, echo = 'fixture ready\n', firstReplyAt;
  const pair = ({ view, generation }) => `${view}/${generation}`;
  const metadata = (session, scope) => ({
    session_instance: session.session_instance, pane_generation: session.pane_generation,
    epoch: 'fixture-boot', revision,
    state: owner === null ? 'idle' : owner === pair(scope) ? 'owned' : 'busy',
  });
  const terminal = async ({ operation, session, input, query }) => {
    if (!session?.session_instance) return { status: 404, body: { error: 'fixture session not found' } };
    if (operation === 'pane') return {
      body: { pane: echo, typing: metadata(session, { view: query.get('typing_view'), generation: query.get('typing_generation') }) },
    };
    if (operation === 'typing') {
      calls.push(input);
      const reply = () => ({ body: { ok: true, typing: metadata(session, input) } });
      const conflict = (code) => ({ status: 409, body: { error: code, code, typing: metadata(session, input) } });
      const id = pair(input);
      if (input.session_instance !== session.session_instance || input.pane_generation !== session.pane_generation || input.epoch !== 'fixture-boot') {
        return conflict('typing_stale');
      }
      if (input.op === 'acquire') {
        await beforeAcquire?.(input);
        if (input.revision !== revision || retired.has(id)) {
          acquireResults.push('typing_stale');
          return conflict('typing_stale');
        }
        acquireResults.push('owned');
        if (owner) retired.add(owner);
        owner = id;
        revision++;
        const accepted = reply();
        return await afterAcquire?.(input) || accepted;
      }
      if (input.op === 'release' && input.cancel) {
        const scripted = await beforeCancel?.(input);
        if (scripted) return scripted;
        retired.add(id);
        if (owner === id) { owner = null; revision++; }
        return reply();
      }
      if (input.op === 'status') return reply();
      if (owner !== id || revision !== input.revision) return conflict('typing_not_owner');
      if (input.op === 'release') {
        retired.add(id);
        owner = null;
        revision++;
        return reply();
      }
      if (input.op !== 'batch') return { status: 400, body: { error: 'unexpected fixture typing operation' } };
    }
    const entries = operation === 'keys'
      ? [input.keys === 'Enter' ? { key: 'Enter' } : { text: input.keys }]
      : input.entries;
    writes.push({ at: performance.now(), entries });
    for (const entry of entries) echo += entry.text ?? (entry.key === 'Enter' ? '\n' : '');
    if (writes.length === 1) {
      if (firstResponseDelay) await delay(firstResponseDelay);
      firstReplyAt = performance.now();
    }
    return { body: { ok: true, ...(operation === 'typing' && { typing: metadata(session, input) }) } };
  };
  return { terminal, calls, writes, acquireResults, get owner() { return owner; }, get firstReplyAt() { return firstReplyAt; } };
}

module.exports = { terminalMachine };

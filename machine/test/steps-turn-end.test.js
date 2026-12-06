'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const connectors = require('../../connectors');
const machine = connectors.machine;
connectors.machine = cli => {
  const adapter = { ...machine(cli) };
  if (cli === 'codex') delete adapter.onTurnEnded;
  return adapter;
};
const { MachineService } = require('../service');
connectors.machine = machine;

test('steps flush at turn end without onTurnEnded', async () => {
    const svc = Object.create(MachineService.prototype);
    const session = { cli: 'codex', thread_id: 't', steps_state: { open: { a: 1 } } };
    svc.managed = () => session;
    const calls = [];
    const spooled = [];
    const drains = [];
    let inLock = false;
    const origWithHookLock = svc.withHookLock.bind(svc);
    svc.withHookLock = (name, fn) => origWithHookLock(name, async () => {
      inLock = true;
      try { return await fn(); } finally { inLock = false; }
    });
    svc.readSteps = async (current, options) => calls.push({ current, options, inLock });
    svc.persistSessions = async () => {};
    svc.spool = async (kind, item) => spooled.push({ kind, item, inLock });
    svc.drainSpool = async (kind) => drains.push({ kind, inLock });
    await svc.hook('wc-test', { type: 'turn-ended' });
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].options, { spoolOnly: true, flush: true });
    assert.equal(calls[0].inLock, true);
    assert.equal(spooled.length, 1);
    assert.equal(spooled[0].kind, 'events');
    assert.equal(spooled[0].item.type, 'turn-ended');
    assert.equal(spooled[0].inLock, true);
    assert.deepEqual(drains, [{ kind: 'events', inLock: false }]);
    assert.deepEqual(session.steps_state, { open: {}, yielded: null });
});

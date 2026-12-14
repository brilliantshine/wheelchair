'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createMessageStart } = require('../lib/message-start');

function fixture() {
  const store = {}, events = [], keys = [];
  let time = 0, evidence = { disposition: 'no_match' }, boundary = { offset: 1 }, serial = 0;
  const screen = { session_instance: 's', pane_generation: 1, eligible: true, working: false, focused: true, readable: true, draft: '' };
  const deps = {
    load: async s => structuredClone(store[s] || null), save: async (s, v) => { store[s] = structuredClone(v); },
    now: () => time, cadenceMs: 10, id: () => `event-${++serial}`,
    observe: async () => ({ ...screen }), boundary: async () => boundary,
    evidence: async (_s, a) => typeof evidence === 'function' ? evidence(a) : evidence,
    paste: async (_s, _p, text) => { keys.push('paste'); screen.draft = text; },
    enter: async () => { keys.push('enter'); screen.draft = ''; }, pasteDelay: async () => {},
    spool: async (_s, v) => { events.push(v); }
  };
  return { deps, store, events, keys, screen, clock: n => { time = n; }, evidence: v => { evidence = v; }, boundary: v => { boundary = v; } };
}
const req = (id = 'a', kind = 'initial', pane = 1) => ({ version: 1, session_instance: 's', pane_generation: pane, chain_id: 'a', attempt_id: id, kind, window_ms: 20, text: 'hello' });

test('same ID replay survives restart and ack retires identities', async () => {
  const f = fixture(), c = createMessageStart(f.deps);
  assert.equal((await c.submit(req())).state, 'watching');
  assert.equal((await createMessageStart(f.deps).submit(req())).state, 'watching');
  assert.deepEqual(f.keys, ['paste', 'enter']);
  await assert.rejects(c.submit({ ...req(), text: 'other' }), /conflict/);
  assert.equal(await c.hasId('s', 'a'), true);
  await c.ack({ session_instance: 's', chain_id: 'a' });
  assert.equal((await c.submit(req())).state, 'retired');
  assert.equal(await c.hasId('s', 'a'), true);
  assert.equal(JSON.stringify(f.store).includes('hello'), false);
});

test('clock counts only consecutive fresh non-working samples and scans before expiry', async () => {
  const f = fixture(), c = createMessageStart(f.deps); await c.submit(req());
  await c.sample('s'); f.clock(10); f.screen.working = true; await c.sample('s');
  f.clock(20); f.screen.working = false; await c.sample('s');
  f.clock(30); await c.sample('s');
  assert.equal((await c.status({ session_instance:'s', chain_id:'a', attempt_id:'a' })).state, 'watching');
  f.clock(40); f.evidence({ disposition: 'started', turn_end_seq: 4 }); await c.sample('s');
  const status = await c.status({ session_instance:'s', chain_id:'a', attempt_id:'a' });
  assert.equal(status.state, 'started'); assert.equal(status.verdicts[0].turn_end_seq, 4);
  assert.equal(JSON.stringify(status).includes('hello'), false);
});

test('expiry, stable verdict recovery and prior proof beat unsafe boundary', async () => {
  const f = fixture(), c = createMessageStart(f.deps); await c.submit(req());
  await c.sample('s'); f.clock(10); await c.sample('s'); f.clock(20); await c.sample('s');
  assert.equal((await c.status({session_instance:'s',chain_id:'a',attempt_id:'a'})).state, 'unstarted');
  const event = f.events[0]; await c.recover('s'); assert.deepEqual(f.events.at(-1), event);
  f.evidence({disposition:'started'}); f.screen.pane_generation = 2; f.boundary(null);
  assert.equal((await c.submit(req('b', 'automatic', 2))).state, 'started');
  assert.deepEqual(f.keys, ['paste','enter']);
});

test('unsafe screens, exact drafts, collapsed paste and ambiguous Enter are fenced', async () => {
  const f = fixture(), c = createMessageStart(f.deps); f.screen.draft = 'stray';
  assert.equal((await c.submit(req())).state, 'blocked'); assert.deepEqual(f.keys, []);
  await c.ack({ session_instance:'s', chain_id:'a' });
  const h = fixture(), d = createMessageStart(h.deps);
  h.screen.draft = ''; h.deps.paste = async () => { h.keys.push('paste'); h.screen.collapsed = true; h.screen.draft = null; };
  await d.submit(req()); assert.deepEqual(h.keys, ['paste','enter']);
  h.evidence({disposition:'no_match'}); await d.sample('s'); h.clock(10); await d.sample('s'); h.clock(20); await d.sample('s');
  h.screen.collapsed = false; h.screen.draft = 'hello  ';
  await d.submit(req('b','automatic')); assert.deepEqual(h.keys, ['paste','enter','enter']);
});

test('unavailable, provider queue, stop and unverified never permit unsafe retry', async () => {
  const f = fixture(), c = createMessageStart(f.deps); await c.submit(req());
  f.evidence({ disposition: 'provider_queued' });
  assert.equal((await c.submit(req('b','automatic'))).reason, 'provider_queued');
  f.evidence({ disposition: 'unavailable' }); await c.sample('s');
  assert.equal((await c.status({session_instance:'s',chain_id:'a',attempt_id:'a'})).state, 'unavailable');
  await c.stop('s'); assert.equal((await c.submit(req('c','user'))).state, 'stopped');
  const g = fixture(); g.boundary(null); const d = createMessageStart(g.deps);
  assert.equal((await d.submit(req())).state, 'unverified');
  assert.equal((await d.submit(req('b','user'))).state, 'unavailable');
});

test('a blocked Codex draft keeps the screen and transcript guards on retry and after stop', async () => {
  const f = fixture();
  f.deps.scope = async () => ({ cli: 'codex' });
  f.deps.canRecoverDraft = () => true;
  f.deps.paste = async () => { f.keys.push('paste'); f.screen.draft = 'unrelated'; };
  const c = createMessageStart(f.deps);
  assert.equal((await c.submit(req())).reason, 'draft_mismatch');

  assert.equal((await c.submit(req('b', 'user'))).reason, 'draft_mismatch');
  f.screen.draft = '';
  f.evidence({ disposition: 'unavailable' });
  assert.equal((await c.submit(req('c', 'user'))).reason, 'evidence_unavailable');

  await c.stop('s');
  f.evidence({ disposition: 'started' });
  const lookup = await c.status({ session_instance: 's', chain_id: 'a', attempt_id: 'a', scan: true });
  assert.equal(lookup.state, 'blocked');
  assert.ok(lookup.verdicts.every(v => v.state !== 'started'));
  assert.equal((await c.submit(req('d', 'user'))).state, 'stopped');
  assert.deepEqual(f.keys, ['paste']);
});

test('crash around intent is reconciled without repeating keys', async () => {
  const f = fixture(); f.deps.enter = async () => { f.keys.push('enter'); throw Error('lost'); };
  const c = createMessageStart(f.deps); assert.equal((await c.submit(req())).state, 'unavailable');
  await c.recover('s'); f.evidence({disposition:'started'});
  assert.equal((await c.status({session_instance:'s',chain_id:'a',attempt_id:'a',scan:true})).state, 'started');
  assert.deepEqual(f.keys, ['paste','enter']);
});


test('refused IDs persist and post-intent guard never sends Enter', async () => {
  const f = fixture(), c = createMessageStart(f.deps);
  f.screen.focused = false;
  const refused = await c.submit(req());
  assert.equal(refused.no_keys, true);
  f.screen.focused = true;
  assert.equal((await c.submit(req())).state, 'blocked');
  assert.deepEqual(f.keys, []);
  await c.ack({session_instance:'s', chain_id:'a'});
  await c.ack({session_instance:'s', chain_id:'a'});
  assert.equal((await c.submit(req())).state, 'retired');
  const g = fixture(); let observations = 0;
  const observe = g.deps.observe;
  g.deps.observe = async (...args) => { const value = await observe(...args); if (++observations === 4) value.focused = false; return value; };
  const d = createMessageStart(g.deps), result = await d.submit(req());
  assert.equal(result.state, 'blocked'); assert.equal(result.no_keys, undefined);
  assert.deepEqual(g.keys, ['paste']);
  assert.equal(g.store.s.chains.a.attempts.a.may_enter, false);
});

test('evidence binds absent transcript and saved positive proof wins later unavailable scan', async () => {
  const f = fixture(), c = createMessageStart(f.deps);
  f.boundary({ path: 'expected', absent: true });
  await c.submit(req());
  f.evidence({ disposition:'started', boundary:{path:'expected', ino:17}, turn_id:'run-1', turn_state:'ended' });
  const first = await c.status({session_instance:'s', chain_id:'a', attempt_id:'a', scan:true});
  assert.equal(first.state, 'started');
  assert.equal(first.verdicts.at(-1).turn_id, 'run-1');
  assert.equal(first.verdicts.at(-1).turn_state, 'ended');
  assert.deepEqual(f.store.s.chains.a.attempts.a.boundary, {path:'expected', ino:17});
  f.evidence({disposition:'unavailable'});
  assert.equal((await c.submit(req('b', 'automatic'))).state, 'started');
  assert.deepEqual(f.keys, ['paste','enter']);
});

test('the original connector scope is retained for evidence after pane replacement', async () => {
  const f = fixture(); let scope = { name:'original', pane_generation:1 };
  f.deps.scope = async () => scope;
  const c = createMessageStart(f.deps); await c.submit(req());
  scope = { name:'successor', pane_generation:2 }; f.screen.pane_generation = 2;
  let scanned;
  f.evidence(a => { scanned = a.scope; return {disposition:'unavailable'}; });
  await c.status({session_instance:'s', chain_id:'a', attempt_id:'a', scan:true});
  assert.deepEqual(scanned, {name:'original', pane_generation:1});
});

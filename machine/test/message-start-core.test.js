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
    settleMs: 0, settlePollMs: 0, pasteLandTimeoutMs: 50, pasteLandStableMs: 0, pasteLandPollMs: 0,
    observe: async () => ({ ...screen, continuityNow: { session_instance: 's', pane_generation: screen.pane_generation, physical: { server: null, target: null }, typing_stamp: null, client_activity: screen.client_activity ?? 0 } }), boundary: async () => boundary,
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
  assert.equal((await c.status({session_instance:'s',chain_id:'a',attempt_id:'a'})).state, 'watching');
  f.clock(20); await c.sample('s');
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
  f.deps.paste = async () => { f.keys.push('paste'); f.screen.draft = 'unrelated'; f.screen.client_activity = 1; };
  const c = createMessageStart(f.deps);
  assert.equal((await c.submit(req())).reason, 'foreign_text');

  assert.equal((await c.submit(req('b', 'user'))).reason, 'foreign_text');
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
  g.deps.observe = async (...args) => { const value = await observe(...args); if (++observations === 6) value.focused = false; return value; };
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

test('S3: manual Enter after foreign_text settles started once with zero retry keys', async () => {
  const f = fixture();
  f.deps.scope = async () => ({ cli: 'codex' });
  f.deps.canRecoverDraft = () => true;
  f.deps.paste = async () => { f.keys.push('paste'); f.screen.draft = 'unrelated'; f.screen.client_activity = 1; };
  const c = createMessageStart(f.deps);
  assert.equal((await c.submit(req())).reason, 'foreign_text');

  f.screen.draft = '';
  f.evidence({ disposition: 'started', turn_id: 'turn-dm' });
  await c.sample('s');
  const afterSample = await c.status({ session_instance: 's', chain_id: 'a', attempt_id: 'a' });
  assert.equal(afterSample.state, 'started');
  assert.equal(f.events.filter(e => e.state === 'started').length, 1);

  const retry = await c.submit(req('b', 'user'));
  assert.equal(retry.state, 'started');
  assert.equal(retry.reason, 'earlier_attempt_started');
  assert.equal(f.events.filter(e => e.state === 'started').length, 1);
  assert.deepEqual(f.keys, ['paste']);
});

test('S3: manual Enter after not_ready with no_keys false settles started once with zero retry keys', async () => {
  const f = fixture();
  f.deps.scope = async () => ({ cli: 'codex' });
  f.deps.canRecoverDraft = () => true;
  f.deps.paste = async () => { f.keys.push('paste'); f.screen.draft = 'hello'; f.screen.working = true; };
  const c = createMessageStart(f.deps);
  const blocked = await c.submit(req());
  assert.equal(blocked.state, 'blocked');
  assert.equal(blocked.reason, 'paste_pending');
  assert.equal(blocked.no_keys, undefined);
  assert.equal(f.store.s.chains.a.attempts.a.no_keys, false);
  assert.equal(f.store.s.chains.a.attempts.a.may_enter, false);

  f.screen.working = false;
  f.evidence({ disposition: 'started', turn_id: 'turn-su' });
  const scanned = await c.status({ session_instance: 's', chain_id: 'a', attempt_id: 'a', scan: true });
  assert.equal(scanned.state, 'started');
  assert.equal(f.events.filter(e => e.state === 'started').length, 1);

  const retry = await c.submit(req('b', 'automatic'));
  assert.equal(retry.state, 'started');
  assert.equal(f.events.filter(e => e.state === 'started').length, 1);
  assert.deepEqual(f.keys, ['paste']);
});

test('S3: manual Enter after interrupted_before_enter across recover() and paste_uncertain settles started once', async () => {
  const f = fixture();
  f.deps.scope = async () => ({ cli: 'codex' });
  f.deps.canRecoverDraft = () => true;
  f.deps.pasteDelay = async () => { throw new Error('simulated crash'); };
  const c = createMessageStart(f.deps);
  await assert.rejects(c.submit(req()), /simulated crash/);

  await c.recover('s');
  const recovered = f.store.s.chains.a.attempts.a;
  assert.equal(recovered.state, 'blocked');
  assert.equal(recovered.reason, 'paste_pending');
  assert.equal(recovered.no_keys, false);
  assert.equal(recovered.may_enter, false);

  f.screen.draft = '';
  f.evidence({ disposition: 'started', turn_id: 'turn-ibe' });
  await c.sample('s');
  assert.equal((await c.status({ session_instance: 's', chain_id: 'a', attempt_id: 'a' })).state, 'started');
  assert.equal(f.events.filter(e => e.state === 'started').length, 1);
  assert.equal((await c.submit(req('b', 'user'))).state, 'started');
  assert.deepEqual(f.keys, ['paste']);

  const g = fixture();
  g.deps.scope = async () => ({ cli: 'codex' });
  g.deps.canRecoverDraft = () => true;
  g.deps.paste = async () => { g.keys.push('paste'); throw new Error('paste lost'); };
  const d = createMessageStart(g.deps);
  const uncertain = await d.submit(req());
  assert.equal(uncertain.state, 'blocked');
  assert.equal(uncertain.reason, 'paste_uncertain');
  assert.equal(g.store.s.chains.a.attempts.a.no_keys, false);
  g.evidence({ disposition: 'started' });
  await d.sample('s');
  assert.equal((await d.status({ session_instance: 's', chain_id: 'a', attempt_id: 'a' })).state, 'started');
  assert.deepEqual(g.keys, ['paste']);
});

test('S3: authorized user retry scans previous possible pastes and settles once with zero retry keys', async () => {
  const f = fixture();
  f.deps.scope = async () => ({ cli: 'codex' });
  f.deps.canRecoverDraft = () => true;
  f.deps.paste = async () => { f.keys.push('paste'); f.screen.draft = 'unrelated'; f.screen.client_activity = 1; };
  const c = createMessageStart(f.deps);
  assert.equal((await c.submit(req())).reason, 'foreign_text');

  f.screen.draft = '';
  f.evidence({ disposition: 'started', turn_id: 'turn-retry' });
  const retry = await c.submit(req('b', 'user'));
  assert.equal(retry.state, 'started');
  assert.equal(retry.reason, 'earlier_attempt_started');
  assert.equal(f.events.filter(e => e.state === 'started').length, 1);
  assert.deepEqual(f.keys, ['paste']);
});

test('S3: untouched attempt (no_keys true) never acquires proof through pre-Enter recovery', async () => {
  const f = fixture();
  f.deps.scope = async () => ({ cli: 'codex' });
  f.deps.canRecoverDraft = () => true;
  f.screen.draft = 'stray';
  const c = createMessageStart(f.deps);
  const draftBlocked = await c.submit(req('a', 'initial'));
  assert.equal(draftBlocked.state, 'blocked');
  assert.equal(draftBlocked.reason, 'draft_not_empty');
  assert.equal(draftBlocked.no_keys, true);

  f.screen.draft = '';
  f.screen.focused = false;
  const unsafeBlocked = await c.submit({ ...req('u', 'initial'), chain_id: 'u', attempt_id: 'u' });
  assert.equal(unsafeBlocked.state, 'blocked');
  assert.equal(unsafeBlocked.reason, 'not_ready');
  assert.equal(unsafeBlocked.no_keys, true);

  f.evidence({ disposition: 'started' });
  assert.equal((await c.status({ session_instance: 's', chain_id: 'a', attempt_id: 'a', scan: true })).state, 'blocked');
  assert.equal((await c.status({ session_instance: 's', chain_id: 'u', attempt_id: 'u', scan: true })).state, 'blocked');
  await c.sample('s');
  assert.equal((await c.status({ session_instance: 's', chain_id: 'a', attempt_id: 'a' })).state, 'blocked');
  assert.equal((await c.status({ session_instance: 's', chain_id: 'u', attempt_id: 'u' })).state, 'blocked');
  assert.deepEqual(f.keys, []);
});

test('S3: replaced pane does not acquire pre-Enter proof from old pane or settle another queue entry', async () => {
  const f = fixture();
  let currentPane = 1;
  f.deps.scope = async () => ({ cli: 'codex', pane_generation: currentPane });
  f.deps.canRecoverDraft = (_s, a) => a.pane_generation === currentPane;
  f.deps.paste = async (_s, _p, text) => { f.keys.push('paste'); f.screen.draft = text === 'hello' ? 'unrelated' : text; if (text === 'hello') f.screen.client_activity = 1; };
  const c = createMessageStart(f.deps);
  assert.equal((await c.submit(req('a', 'initial', 1))).reason, 'foreign_text');

  currentPane = 2;
  f.screen.pane_generation = 2;
  f.screen.draft = '';
  f.evidence(a => a.payload.text === 'hello' ? { disposition: 'started' } : { disposition: 'no_match' });

  const oldStatus = await c.status({ session_instance: 's', chain_id: 'a', attempt_id: 'a', scan: true });
  assert.equal(oldStatus.state, 'blocked');

  const other = await c.submit({ ...req('other', 'initial', 2), chain_id: 'other', attempt_id: 'other', text: 'second message' });
  assert.equal(other.state, 'watching');
  assert.equal((await c.status({ session_instance: 's', chain_id: 'a', attempt_id: 'a' })).state, 'blocked');
});

test('S3: unavailable transcript or missing boundary on recoverable pre-Enter attempt withholds retry', async () => {
  const f = fixture();
  f.deps.scope = async () => ({ cli: 'codex' });
  f.deps.canRecoverDraft = () => true;
  f.deps.paste = async () => { f.keys.push('paste'); f.screen.draft = 'unrelated'; f.screen.client_activity = 1; };
  const c = createMessageStart(f.deps);
  assert.equal((await c.submit(req())).reason, 'foreign_text');
  f.screen.draft = '';
  f.evidence({ disposition: 'unavailable' });
  const unavailableRetry = await c.submit(req('b', 'user'));
  assert.equal(unavailableRetry.state, 'unavailable');
  assert.equal(unavailableRetry.reason, 'evidence_unavailable');
  assert.deepEqual(f.keys, ['paste']);

  const g = fixture();
  g.boundary(null);
  g.deps.scope = async () => ({ cli: 'codex' });
  g.deps.canRecoverDraft = () => true;
  g.deps.paste = async () => { g.keys.push('paste'); g.screen.draft = 'unrelated'; g.screen.client_activity = 1; };
  const d = createMessageStart(g.deps);
  assert.equal((await d.submit(req())).reason, 'foreign_text');
  g.screen.draft = '';
  const missingBoundaryRetry = await d.submit(req('b', 'user'));
  assert.equal(missingBoundaryRetry.state, 'unavailable');
  assert.equal(missingBoundaryRetry.reason, 'evidence_unavailable');
  assert.deepEqual(g.keys, ['paste']);
});

test('S3: provider_queued on previous potentially pasted attempt retains message and withholds retry', async () => {
  const f = fixture();
  f.deps.scope = async () => ({ cli: 'codex' });
  f.deps.canRecoverDraft = () => true;
  f.deps.paste = async () => { f.keys.push('paste'); f.screen.draft = 'unrelated'; f.screen.client_activity = 1; };
  const c = createMessageStart(f.deps);
  assert.equal((await c.submit(req())).reason, 'foreign_text');

  f.screen.draft = '';
  f.evidence({ disposition: 'provider_queued' });
  const retry = await c.submit(req('b', 'user'));
  assert.equal(retry.state, 'unavailable');
  assert.equal(retry.reason, 'provider_queued');
  assert.deepEqual(f.keys, ['paste']);
});

test('S3: complete bound scan with no_match permits authorized retry within composer checks', async () => {
  const f = fixture();
  f.deps.scope = async () => ({ cli: 'codex' });
  f.deps.canRecoverDraft = () => true;
  let first = true;
  f.deps.paste = async (_s, _p, text) => {
    f.keys.push('paste');
    f.screen.draft = first ? 'unrelated' : text;
    if (first) f.screen.client_activity = 1;
    first = false;
  };
  const c = createMessageStart(f.deps);
  assert.equal((await c.submit(req())).reason, 'foreign_text');

  f.screen.draft = '';
  f.evidence({ disposition: 'no_match' });
  const retry = await c.submit(req('b', 'user'));
  assert.equal(retry.state, 'watching');
  assert.deepEqual(f.keys, ['paste', 'paste', 'enter']);
});

test('S3: non-opt-in connector (canRecoverDraft false) does not acquire pre-Enter proof', async () => {
  const f = fixture();
  f.deps.scope = async () => ({ cli: 'claude' });
  f.deps.canRecoverDraft = () => false;
  let first = true;
  f.deps.paste = async (_s, _p, text) => {
    f.keys.push('paste');
    f.screen.draft = first ? 'unrelated' : text;
    if (first) f.screen.client_activity = 1;
    first = false;
  };
  const c = createMessageStart(f.deps);
  assert.equal((await c.submit(req())).reason, 'foreign_text');

  f.screen.draft = '';
  f.evidence({ disposition: 'started' });
  assert.equal((await c.status({ session_instance: 's', chain_id: 'a', attempt_id: 'a', scan: true })).state, 'blocked');
  const retry = await c.submit(req('b', 'user'));
  assert.equal(retry.state, 'started');
  assert.equal((await c.status({ session_instance: 's', chain_id: 'a', attempt_id: 'a' })).state, 'blocked');
  assert.deepEqual(f.keys, ['paste', 'paste', 'enter']);
});

test('S3 regression 1: replacement pane with inaccessible possible paste withholds retry', async () => {
  const f = fixture();
  f.deps.draftRecoveryEligible = () => true;
  f.deps.canRecoverDraft = (_s, a) => a.pane_generation === f.screen.pane_generation;
  f.deps.paste = async () => { f.keys.push('paste'); f.screen.draft = 'unrelated'; f.screen.client_activity = 1; };
  const c = createMessageStart(f.deps);
  assert.equal((await c.submit(req())).reason, 'foreign_text');
  f.screen.pane_generation = 2; f.screen.draft = ''; f.keys.length = 0;
  const retry = await c.submit(req('b', 'user', 2));
  assert.equal(retry.state, 'unavailable');
  assert.equal(retry.reason, 'evidence_unavailable');
  assert.deepEqual(f.keys, []);
});

test('S3 regression 2: untouched original attempt permits retry on replacement pane', async () => {
  const f = fixture();
  f.deps.draftRecoveryEligible = () => true;
  f.deps.canRecoverDraft = (_s, a) => a.pane_generation === f.screen.pane_generation;
  f.screen.focused = false;
  const c = createMessageStart(f.deps);
  assert.equal((await c.submit(req())).no_keys, true);
  f.screen.pane_generation = 2; f.screen.focused = true;
  assert.equal((await c.submit(req('b', 'user', 2))).state, 'watching');
  assert.deepEqual(f.keys, ['paste', 'enter']);
});

test('S3 regression 3: non-opt-in connector permits retry after possible paste', async () => {
  const f = fixture();
  f.deps.draftRecoveryEligible = () => false;
  f.deps.canRecoverDraft = () => false;
  let first = true;
  f.deps.paste = async (_s, _p, text) => { f.keys.push('paste'); f.screen.draft = first ? 'unrelated' : text; if (first) f.screen.client_activity = 1; first = false; };
  const c = createMessageStart(f.deps);
  assert.equal((await c.submit(req())).reason, 'foreign_text');
  f.screen.pane_generation = 2; f.screen.draft = ''; f.keys.length = 0;
  assert.equal((await c.submit(req('b', 'user', 2))).state, 'watching');
  assert.deepEqual(f.keys, ['paste', 'enter']);
});

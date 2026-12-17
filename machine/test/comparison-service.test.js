'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeTemp } = require('../../test-support/run-dir');
const { createComparisonService } = require('../lib/comparison-service');
const { createComparisonJournal } = require('../lib/comparison-custody');

// Faithful journal seam: durable intake, replay conflict, preparation and checkpoint.
function fixture() {
  const build = { run_id: 'run', approval_id: 'approval', mode: 'comparison' };
  const agent = { role: 'sub-lead', active: true, thread_id: 'thread', local_run_id: 'run', session: 'sub', attempt: 'start', build };
  const scope = { thread_id: 'thread', local_run_id: 'run', reporter: 'worker', attempt: 'worker-start', build, revision: 'a'.repeat(40), task: 'T1', acceptance_id: 'accepted', report_path: 'reports/T1.md' };
  const member = { kind: 'worker', result_id: 'result', scope };
  const cohort = { id: 'cohort', kind: 'worker', sealed: true, thread_id: 'thread', local_run_id: 'run', build, members: [member] };
  const entries = [{ entry: { id: 'screen', screenshot: { path: '/private/source.png' } }, state: 'pending', secret: '/private/path' }];
  const state = { reports: [{ ...structuredClone(member), entries, disposition: 'evidence', checkpoint_id: null }], private: '/secret' };
  const calls = [];
  const receipts = new Map();
  let workerPayload, workerBinding;
  const journal = {
    status: async () => structuredClone(state),
    checkpoint: async input => {
      calls.push(structuredClone(input));
      const encoded = JSON.stringify(input), old = receipts.get(input.checkpoint_id);
      if (old && old !== encoded) throw new Error('checkpoint conflict');
      receipts.set(input.checkpoint_id, encoded);
      for (const r of input.reports) state.reports.find(x => x.result_id === r.result_id).checkpoint_id = input.checkpoint_id;
      return { checkpoint_id: input.checkpoint_id, report_ids: input.roster.map(m => m.result_id) };
    },
    disposeLegacy: async input => { calls.push({ legacy: input }); return { result_id: input.result_id }; },
    prepare: async input => { calls.push({ prepare: input }); state.reports.find(r => r.result_id === input.result_id).preparation = { entries: structuredClone(input.entries) }; return { result_id: input.result_id }; },
    intakeWorker: async input => { const value = JSON.stringify(input); if (workerPayload && workerPayload !== value) throw new Error('intake conflict'); workerPayload = value; calls.push({ worker: input }); return { worker_key: 'key', delivery_id: 'delivery' }; },
    intakeVerifier: async input => { calls.push({ verifier: input }); return { result_id: input.hiddenResultId }; },
    bindResult: async input => { if (workerBinding && workerBinding !== input.hiddenResultId) throw new Error('binding conflict'); workerBinding = input.hiddenResultId; calls.push({ binding: input }); return input; },
    abandonAttempt: async input => { for (const r of state.reports) if (!r.checkpoint_id && r.scope.reporter === input.scope.reporter && r.scope.attempt === input.scope.attempt) r.abandoned = true; calls.push({ abandon: input }); return input; }
  };
  let selected = { ...member, attachment: { version: 1, entries: [] }, payload: { task: 'T1' } };
  const authority = {
    agent: async token => token === 'valid' ? agent : null,
    currentAgent: async () => true,
    cohort: async () => cohort,
    reportMatches: async m => m.scope.reporter !== 'foreign',
    report: async (_a, id) => cohort.members.find(m => m.result_id === id),
    selectedReport: async () => selected,
    workerAcceptance: async (_receipt, a) => a === 'accepted' ? { worker_key: 'key', result_id: 'result' } : null,
    abandonScope: async () => scope,
    sourceScope: async () => null
  };
  const adapter = createComparisonService({ journal, authority, service: {} });
  return { agent, scope, cohort, member, state, calls, journal, authority, adapter, setSelected: r => { selected = r; } };
}
const req = { checkpoint_id: 'checkpoint', cohort_id: 'cohort', reports: [{ result_id: 'result' }] };

test('authenticated live build and authoritative exact ordered roster', async () => {
  for (const patch of [{ role: 'worker' }, { purpose: 'planning' }, { planning: true }, { ended: true }, { active: false }, { local_run_id: 'other' }, { build: { run_id: 'run', approval_id: 'approval', mode: 'standalone' } }]) {
    const f = fixture(); Object.assign(f.agent, patch); await assert.rejects(f.adapter.publish('valid', req));
  }
  const f = fixture();
  await assert.rejects(f.adapter.publish('invalid', req));
  await assert.rejects(f.adapter.publish('valid', { ...req, reports: [] }));
  await assert.rejects(f.adapter.publish('valid', { ...req, thread_id: 'other' }));
  f.cohort.members[0].scope.acceptance_id = '';
  await assert.rejects(f.adapter.publish('valid', req));
  f.cohort.members[0].scope.acceptance_id = 'accepted';
  f.authority.currentAgent = async () => false;
  await assert.rejects(f.adapter.publish('valid', req));
});

test('verifier roster binds ordered results, round, slot, pass, revision and replacement', async () => {
  const f = fixture();
  const s = { ...f.scope, round_id: 'round', slot: 1, pass: 2, replaces: 'prior' };
  const s2 = { ...s, reporter: 'second', attempt: 'attempt2', slot: 2 };
  f.cohort.kind = 'verifier'; Object.assign(f.cohort, { round_id: 'round', pass: 2, revision: s.revision });
  f.cohort.members = [{ result_id: 'one', scope: s }, { result_id: 'two', scope: s2 }];
  f.state.reports = f.cohort.members.map(m => ({ ...m, entries: [], disposition: 'no_evidence' }));
  const request = { ...req, reports: [{ result_id: 'one' }, { result_id: 'two' }] };
  await assert.rejects(f.adapter.publish('valid', { ...request, reports: [...request.reports].reverse() }));
  await assert.rejects(f.adapter.publish('valid', { ...request, reports: request.reports.slice(0, 1) }));
  s2.pass = 3; await assert.rejects(f.adapter.publish('valid', request)); s2.pass = 2;
  s2.slot = 1; await assert.rejects(f.adapter.publish('valid', request)); s2.slot = 2;
  s2.revision = 'a'.repeat(41); await assert.rejects(f.adapter.publish('valid', request)); s2.revision = s.revision;
  await f.adapter.publish('valid', request);
  assert.deepEqual(f.calls[0].roster, f.cohort.members);
});

test('local checkpoint retains choices, captures and exact retry without relay or copy', async () => {
  const f = fixture();
  await f.adapter.intake('valid', { result_id: 'result', entries: [{ id: 'screen', note: 'First note', mockup: { member_id: 'exact' } }] });
  const input = { ...req, reports: [{ result_id: 'result', summary: 'Review', entries: [{ id: 'screen', mockup: null }] }] };
  const first = await f.adapter.publish('valid', input);
  assert.deepEqual(await f.adapter.publish('valid', input), first);
  const cp = f.calls[1];
  assert.deepEqual(cp.scope, { thread_id: 'thread', local_run_id: 'run', sharing_session: 'sub', cohort_id: 'cohort' });
  assert.deepEqual(cp.reports, [{ result_id: 'result', disposition: 'publish', summary: 'Review', notes: { screen: 'First note' }, mockups: { screen: null } }]);
  await assert.rejects(f.adapter.publish('valid', { ...input, reports: [{ result_id: 'result', summary: 'Changed' }] }), /conflict/);
  const empty = fixture(); empty.state.reports[0].entries = []; empty.state.reports[0].disposition = 'no_evidence';
  await empty.adapter.publish('valid', req); assert.equal(empty.calls[0].reports[0].disposition, 'no_evidence');
  const missing = fixture(); missing.state.reports[0].entries[0].state = 'unavailable';
  await missing.adapter.publish('valid', req); assert.equal(missing.calls[0].reports[0].disposition, 'publish');
});

test('intake distinguishes explicit legacy list and same-entry correction', async () => {
  const f = fixture();
  f.state.reports[0].disposition = 'undetermined'; f.state.reports[0].entries = [];
  const legacy = [{ id: 'old', screen: 'Screen', screenshot: { unavailable: 'missing' } }];
  await f.adapter.intake('valid', { result_id: 'result', entries: legacy });
  assert.deepEqual(f.calls[0].legacy.entries, legacy);
  const g = fixture();
  g.state.reports[0].legacy_canonical = 'saved';
  await g.adapter.intake('valid', { result_id: 'result', entries: [{ id: 'screen', mockup: null, note: 'Withdraw pair' }] });
  assert.equal(g.calls[0].prepare.entries[0].mockup, null);
  await assert.rejects(g.adapter.intake('valid', { result_id: 'result', entries: [{ id: 'other', mockup: null }] }));
  await assert.rejects(g.adapter.intake('valid', { result_id: 'other', entries: [] }));
  await assert.rejects(g.adapter.intake('valid', { result_id: 'result', entries: [{ id: 'screen', mockup: { artifact: '../private', width: 800, height: 600 } }] }));
  await assert.rejects(g.adapter.intake('valid', { result_id: 'result', entries: [{ id: 'screen', note: '/private/path' }] }));
});

test('report preparation survives restart and seals a withdrawn mockup in the real journal', async () => {
  const f = fixture();
  const root = await makeTemp('comparison-preparation-');
  let sealed;
  const options = {
    journalPath: path.join(root, 'journal.json'), uploadsDir: path.join(root, 'uploads'),
    relay: async body => {
      sealed = JSON.parse(body);
      return { ok: true, receipt: { id: 'receipt', group_id: 'group', entries: sealed.entries.map(entry => ({
        id: entry.id, screenshot_card_id: null, built_status: 'unavailable', mockup_status: 'unavailable'
      })) } };
    }
  };
  let journal = createComparisonJournal(options);
  const worker = await journal.intakeWorker({ scope: f.scope, attachment: { version: 1, entries: [{
    id: 'screen', screen: 'Screen', screenshot: { unavailable: 'missing' }, mockup: { member_id: 'original' }
  }] } });
  await journal.bindResult({ worker_key: worker.worker_key, hiddenResultId: 'result' });
  let adapter = createComparisonService({ journal, authority: f.authority, service: {} });
  await adapter.intake('valid', { result_id: 'result', entries: [{ id: 'screen', note: 'Retain note' }] });
  await adapter.intake('valid', { result_id: 'result', entries: [{ id: 'screen', mockup: null }] });
  journal = createComparisonJournal(options);
  adapter = createComparisonService({ journal, authority: f.authority, service: {} });
  const checkpoint = await adapter.publish('valid', req);
  assert.equal(sealed, undefined);
  assert.deepEqual(await adapter.publish('valid', req), checkpoint);
  await journal.reconcile();
  assert.equal(sealed.entries[0].note, 'Retain note');
  assert.deepEqual(sealed.entries[0].mockup, { unavailable: 'mockup unavailable' });
});

test('status empty request filters authorized reports and only returns allowlisted fields', async () => {
  const f = fixture();
  f.state.reports.push({ result_id: 'foreign', scope: { ...f.scope, reporter: 'foreign' }, entries: [], terminal: { token: 'secret' } });
  const out = await f.adapter.status('valid', {});
  assert.deepEqual(out, { reports: [{ result_id: 'result', disposition: 'evidence', checkpointed: false, entries: [{ id: 'screen', state: 'pending' }], published: false }] });
  assert.ok(!JSON.stringify(out).includes('/private'));
  await assert.rejects(f.adapter.status('valid', { result_id: 'foreign' }));
  await assert.rejects(f.adapter.status('valid', { result_id: 'result', cohort_id: 'cohort' }));
});

test('selection uses authority, exact full revisions, worker reservation and accepted binding', async () => {
  const f = fixture();
  const receipt = await f.adapter.selectedReport({ untrusted: true });
  assert.equal(receipt.delivery_id, 'delivery');
  assert.equal(f.calls[0].worker.scope.task, 'T1');
  assert.deepEqual(await f.adapter.selectedReport({}), receipt);
  await assert.rejects(f.adapter.bindWorkerResult(receipt, 'wrong'));
  await f.adapter.bindWorkerResult(receipt, 'accepted');
  assert.deepEqual(f.calls[2].binding, { worker_key: 'key', hiddenResultId: 'result' });
  for (const rev of ['abc', 'a'.repeat(41), 'A'.repeat(40), {}, { repo: 'a'.repeat(39) }]) {
    f.setSelected({ kind: 'worker', scope: { ...f.scope, revision: rev } }); await assert.rejects(f.adapter.selectedReport({}));
  }
  const multi = fixture();
  multi.setSelected({ kind: 'worker', scope: { ...multi.scope, revision: { app: 'a'.repeat(40), api: 'b'.repeat(64) } } });
  await multi.adapter.selectedReport({});
  const reportText = '<!-- wheelchair:comparison start -->\n{"version":1,"entries":[]}\n<!-- wheelchair:comparison end -->';
  const scope = { ...f.scope, round_id: 'round', slot: 1, pass: 1 };
  f.setSelected({ kind: 'verifier', scope, result_id: 'verifier-result', reportText });
  await f.adapter.selectedReport({ reportText: 'caller cannot replace selected text' });
  assert.equal(f.calls.at(-1).verifier.reportText, reportText);
  assert.equal(f.calls.at(-1).verifier.hiddenResultId, 'verifier-result');
  await f.adapter.abandonAttempt({}); assert.deepEqual(f.calls.at(-1).abandon.scope, f.scope); assert.equal(f.state.reports[0].abandoned, true);
  const enrolled = fixture(); await enrolled.adapter.publish('valid', req); await enrolled.adapter.abandonAttempt({}); assert.equal(enrolled.state.reports[0].abandoned, undefined);
});

test('opened descriptor must match durable capture identity and not protected source', async () => {
  const root = await makeTemp('comparison-source-');
  const file = path.join(root, 'screen.png'); await fs.writeFile(file, 'capture');
  const stat = await fs.stat(file, { bigint: true });
  const f = fixture();
  let policy = { capturePaths: [file], captureRecords: [{ path: file, dev: String(stat.dev), ino: String(stat.ino) }], protectedSources: [], sessionRoots: [], allowedRoots: [root], allowedPaths: [] };
  const passed = [];
  const openSource = async options => { passed.push(options); const handle = await fs.open(file, 'r'); return { handle, stat: await handle.stat({ bigint: true }), realPath: file }; };
  f.authority.sourceScope = async () => policy;
  const adapter = createComparisonService({ journal: f.journal, authority: f.authority, service: { config: {} }, openSource });
  const handle = await adapter.open(f.scope, file); assert.equal(await handle.readFile('utf8'), 'capture'); await handle.close();
  assert.deepEqual(passed[0].captureRecords, policy.captureRecords);
  policy = { ...policy, protectedSources: [{ dev: String(stat.dev), ino: String(stat.ino) }] };
  await assert.rejects(adapter.open(f.scope, file));
  policy = { ...policy, protectedSources: [], captureRecords: [{ path: file, dev: String(stat.dev), ino: '1' }] };
  await assert.rejects(adapter.open(f.scope, file));
});

test('native publication holds missing evidence for repair, persists approved pairing and replays after restart', async () => {
  const { authority, scope, cohort, member } = fixture();
  Object.assign(scope, { round_id: 'round', slot: 1, pass: 1, started_by: 'sub' });
  Object.assign(cohort, { kind: 'verifier', round_id: 'round', pass: 1, revision: scope.revision });
  member.kind = 'verifier';
  const root = await makeTemp('comparison-repair-');
  const image = path.join(root, 'built.png');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
  await fs.writeFile(image, png);
  const { BEGIN, END } = require('../lib/comparison-report');
  const { openUploadSource } = require('../lib/upload-source');
  const config = { journalPath: path.join(root, 'journal.json'), uploadsDir: path.join(root, 'uploads'),
    openSource: async () => { throw Object.assign(Error('outside scope'), { status: 422 }); } };
  let journal = createComparisonJournal(config);
  const reportText = BEGIN + JSON.stringify({ version: 1, entries: [{ id: 'phone', screen: 'Phone',
    screenshot: { path: '/shared/built.png' }, mockup: { path: '/shared/header.png' },
    observations: [{ kind: 'gap', gap_id: 'order' }, { kind: 'gap', gap_id: 'missing' }] }] }) + END + '\nGAP: [order] Wrong order';
  await journal.intakeVerifier({ scope, hiddenResultId: 'result', reportText });
  await journal.reconcile();
  let service = createComparisonService({ journal, authority, service: {} });
  const check = async (_, entries) => {
    assert.equal(entries[0].hint, 'header');
    return [{ id: 'phone', member_id: 'approved', state: 'available' }];
  };
  await assert.rejects(service.publish('valid', req, check), /missing screenshot/);
  const repair = { result_id: 'result', entries: [{ id: 'phone', screenshot: { path: image } }] };
  const open = async sourcePath => (await openUploadSource({ sourcePath, stateDir: root, allowedRoots: [root], sessionRoots: [root], image: true })).handle;
  await assert.rejects(service.intake('valid', repair));
  await assert.rejects(service.intake('valid', repair, () => open('/shared/unknown.png')), /valid missing screenshot/);
  await service.intake('valid', repair, open);
  await service.intake('valid', repair, open);
  await fs.unlink(image);
  journal = createComparisonJournal(config);
  service = createComparisonService({ journal, authority, service: {} });
  await journal.reconcile();
  await assert.rejects(service.publish('valid', req, async () => [{ id: 'phone', state: 'refused' }]), /mockup refused/);
  assert.equal((await journal.status()).checkpoints.length, 0);
  const receipt = await service.publish('valid', req, check);
  await journal.reconcile();
  assert.deepEqual(await service.publish('valid', req, () => assert.fail()), receipt);
  await assert.rejects(service.intake('valid', repair, open));
  const sealed = JSON.parse((await journal.status()).reports[0].sealed);
  assert.equal(JSON.stringify(sealed).includes('/shared'), false);
  assert.deepEqual(sealed.entries[0].mockup, { member_id: 'approved' });
  assert.deepEqual(sealed.entries[0].observations, [{ type: 'gap', id: 'order' }]);
  assert.deepEqual(await fs.readFile(path.join(config.uploadsDir, 'thread', sealed.entries[0].screenshot.file)), png);
});

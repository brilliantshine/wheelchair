'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { makeTempSync } = require('../../test-support/run-dir');
const { openUploadSource } = require('../lib/upload-source');
const { createComparisonJournal } = require('../lib/comparison-custody');
const { parseAttachment, parseReport, BEGIN, END } = require('../lib/comparison-report');

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
const scope = (name = 'one') => ({ thread_id: 'thread1', local_run_id: 'run1', reporter: name, attempt: 'attempt1', task: name, report_path: 'report.md', revision: 'a'.repeat(40) });
const shot = (file, extra = {}) => ({ version: 1, entries: [{ id: 'screen1', screen: 'Overview', screenshot: { path: file }, ...extra }] });
function accepted(bytes) {
  const batch = JSON.parse(bytes);
  return { ok: true, receipt: { id: 'receipt-' + batch.result_id, group_id: 'group-' + batch.result_id, entries: batch.entries.map(entry => ({
    id: entry.id,
    screenshot_card_id: entry.screenshot.file ? 'card-' + entry.id : null,
    built_status: entry.screenshot.file ? 'available' : 'unavailable',
    mockup_status: entry.mockup?.unavailable ? 'unavailable' : entry.mockup ? 'available' : 'absent'
  })) } };
}
async function admit(journal, input, legacy = false) {
  const reserved = legacy ? await journal.intakeLegacy({ kind: 'worker', ...input }) : await journal.intakeWorker(input);
  return journal.bindResult({ worker_key: reserved.worker_key, hiddenResultId: 'accepted-' + reserved.delivery_id });
}
async function fixture(options = {}) {
  const dir = makeTempSync('comparison-');
  const source = path.join(dir, 'source'); await fs.mkdir(source);
  const file = path.join(source, 'ready.png'); await fs.writeFile(file, png);
  const config = { journalPath: path.join(dir, 'private', 'journal.json'), uploadsDir: path.join(dir, 'uploads'), openSource: async (_scope, filename) => fs.open(filename, 'r'), relay: accepted, ...options };
  return { dir, file, config, journal: createComparisonJournal(config) };
}
function cp(id, scopes, ids, choices = ids.map(result_id => ({ result_id, disposition: 'publish' }))) {
  return { checkpoint_id: id, scope: { thread_id: 'thread1', local_run_id: 'run1', sharing_session: 'lead', cohort_id: id }, roster: scopes.map((s, i) => ({ result_id: ids[i], scope: s })), reports: choices, shared_at: 123, sequence: 1 };
}

test('stable worker identity, payload conflicts, selections and snapshot isolation', async () => {
  const { file, config, journal } = await fixture(); const s = scope();
  const input = { scope: s, payload: { outcome: 'done' }, attachment: shot(file) };
  const a = await journal.intakeWorker(input); assert.deepEqual(await journal.intakeWorker(input), a);
  await assert.rejects(journal.intakeWorker({ ...input, payload: { outcome: 'blocked' } }), /conflict/);
  const other = await journal.intakeWorker({ ...input, scope: { ...s, revision: 'b'.repeat(40) } });
  assert.notEqual(other.worker_key, a.worker_key);
  assert.notEqual(other.delivery_id, a.delivery_id);
  assert.equal(a.result_id, null);
  assert.deepEqual(a.payload, input.payload);
  await assert.rejects(journal.checkpoint(cp('before-bind', [s], [a.worker_key])), /unknown comparison result/);
  const bound = await journal.bindResult({ worker_key: a.worker_key, hiddenResultId: 'hidden-result' });
  assert.deepEqual(bound, { ...a, result_id: 'hidden-result' });
  await assert.rejects(journal.bindResult({ worker_key: a.worker_key, hiddenResultId: 'other' }), /conflict/);
  await assert.rejects(journal.bindResult({ worker_key: other.worker_key, hiddenResultId: bound.result_id }), /conflict/);
  const snap = await journal.status(); snap.reports[0].entries.length = 0; assert.equal((await journal.status()).reports[0].entries.length, 1);
  const restarted = createComparisonJournal(config);
  assert.deepEqual(await restarted.intakeWorker(input), bound);
  const anotherAttempt = await restarted.intakeWorker({ ...input, scope: { ...s, attempt: 'new-attempt' } });
  assert.notEqual(anotherAttempt.worker_key, a.worker_key);
  const multi = { ...input, scope: { ...s, revision: { app: s.revision, docs: s.revision }, report_alias: 'app' } };
  const member = await restarted.intakeWorker(multi);
  assert.notEqual((await restarted.intakeWorker({ ...multi, scope: { ...multi.scope, report_alias: 'docs' } })).worker_key, member.worker_key);
  await restarted.checkpoint(cp('c1', [s], [bound.result_id], [{ result_id: bound.result_id, disposition: 'publish', summary: 'Summary', notes: { screen1: 'Visible note' } }]));
  await assert.rejects(restarted.checkpoint(cp('c1', [s], [bound.result_id])), /conflict/);
});

test('verifier selected report, legacy hold disposition, expiry and no evidence', async () => {
  let clock = 1000; const { file, journal } = await fixture({ now: () => clock });
  const s = scope('verifier'); const reportText = `VERDICT: PASS\n${BEGIN}\n${JSON.stringify(shot(file))}\n${END}`;
  const v = await journal.intakeVerifier({ scope: s, hiddenResultId: 'authoritative', reportText }); assert.equal(v.result_id, 'authoritative');
  await assert.rejects(journal.intakeVerifier({ scope: s, hiddenResultId: 'authoritative', reportText: reportText + ' changed' }), /conflict/);
  const oldVerifier = await journal.intakeVerifier({ scope: scope('old-verifier'), hiddenResultId: 'old-verifier', reportText: 'VERDICT: PASS\n\nScreenshot: `' + file + '`' });
  assert.equal(oldVerifier.disposition, 'evidence');
  assert.equal((await journal.status()).reports.find(r => r.result_id === oldVerifier.result_id).entries[0].entry.screenshot.path, file);
  const old = await admit(journal, { scope: scope('old') }, true);
  await journal.disposeLegacy({ result_id: old.result_id, entries: [{ path: file }, { unavailable: 'capture lost' }] });
  assert.equal((await journal.status()).reports.find(r => r.result_id === old.result_id).entries.length, 2);
  const empty = await admit(journal, { scope: scope('empty') }, true);
  clock += 86400001; await journal.reconcile();
  assert.equal((await journal.status()).reports.find(r => r.result_id === empty.result_id).disposition, 'no_evidence');
  await assert.rejects(journal.disposeLegacy({ result_id: empty.result_id, entries: [] }), /hold ended/);
  const malformed = await journal.intakeVerifier({ scope: scope('invalid-report'), hiddenResultId: 'invalid-report', reportText: BEGIN });
  assert.equal(malformed.disposition, 'undetermined');
  assert.equal((await journal.status()).reports.find(r => r.result_id === malformed.result_id).malformed, true);
});

test('one checkpoint records whole roster while copy remains pending and excludes late results', async () => {
  const { file, journal } = await fixture({ openSource: async () => { throw new Error('temporary'); } });
  const scopes = [scope('one'), scope('two'), scope('none')];
  const ids = [];
  for (const s of scopes.slice(0, 2)) ids.push((await admit(journal, { scope: s, attachment: shot(file) })).result_id);
  ids.push((await admit(journal, { scope: scopes[2], attachment: { version: 1, entries: [] } })).result_id);
  const input = cp('checkpoint', scopes, ids, ids.map((result_id, i) => ({ result_id, disposition: i === 2 ? 'no_evidence' : 'publish' })));
  await assert.rejects(journal.checkpoint({ ...input, reports: input.reports.slice(0, 2) }), /incomplete/);
  await assert.rejects(journal.checkpoint({ ...input, scope: { ...input.scope, local_run_id: 'wrong' } }), /roster mismatch/);
  await assert.rejects(journal.checkpoint({ ...input, roster: input.roster.map(m => ({ ...m, scope: { ...m.scope, attempt: 'wrong' } })) }), /roster mismatch/);
  assert.deepEqual((await journal.status()).checkpoints, []);
  await assert.rejects(journal.checkpoint({ ...input, shared_at: 'later' }), /invalid checkpoint order/);
  const saved = await journal.checkpoint(input); assert.deepEqual(await journal.checkpoint(input), saved);
  const state = await journal.status(); assert.equal(state.checkpoints.length, 1); assert.ok(state.reports.every(r => r.checkpoint_id === 'checkpoint'));
  await journal.reconcile(); assert.equal((await journal.status()).reports[0].entries[0].state, 'pending');
  const lateScope = scope('late'); const late = await admit(journal, { scope: lateScope, attachment: shot(file) });
  const lateInput = cp('different-id', [lateScope], [late.result_id]); lateInput.scope.cohort_id = 'checkpoint';
  await assert.rejects(journal.checkpoint(lateInput), /cohort already/);
});

test('copy reconciles interrupted staging and rename with stable basename after restart', async () => {
  for (const point of ['after_stage', 'before_rename', 'after_rename']) {
    const f = await fixture({ relay: () => assert.fail('expected child transport') });
    const s = scope(); const r = await admit(f.journal, { scope: s, attachment: shot(f.file) });
    await f.journal.checkpoint(cp('copy', [s], [r.result_id]));
    const relayLog = path.join(f.dir, 'relay.json');
    const child = `const fs = require('node:fs/promises');
      const { createComparisonJournal } = require(process.argv[1]);
      const journal = createComparisonJournal({ journalPath: process.argv[2], uploadsDir: process.argv[3],
        openSource: async (_scope, file) => fs.open(file, 'r'),
        fault: phase => { if (phase === process.argv[5]) process.kill(process.pid, 'SIGKILL'); },
        relay: async bytes => { await fs.writeFile(process.argv[4], bytes); return (${accepted.toString()})(bytes); } });
      journal.reconcile().catch(error => { console.error(error); process.exitCode = 1; });`;
    const run = (phase) => spawnSync(process.execPath, ['-e', child, require.resolve('../lib/comparison-custody'), f.config.journalPath, f.config.uploadsDir, relayLog, phase], { encoding: 'utf8', timeout: 5000 });
    const killed = run(point);
    assert.equal(killed.signal, 'SIGKILL', killed.stderr);
    await assert.rejects(fs.access(relayLog), { code: 'ENOENT' });
    const interrupted = createComparisonJournal(f.config);
    const entry = (await interrupted.status()).reports[0].entries[0];
    assert.equal(entry.state, 'pending');
    assert.match(entry.basename, /^0-wc-comparison-[a-f0-9]{32}\.png$/);
    const uploadDir = path.join(f.config.uploadsDir, 'thread1');
    const final = path.join(uploadDir, entry.basename);
    if (point === 'after_rename') await fs.access(final);
    else await assert.rejects(fs.access(final), { code: 'ENOENT' });
    if (point === 'before_rename') {
      const privateDir = path.join(uploadDir, '.comparison-staging');
      assert.deepEqual(await fs.readdir(uploadDir), ['.comparison-staging']);
      assert.equal((await fs.stat(privateDir)).mode & 0o777, 0o700);
      assert.equal((await fs.stat(path.join(privateDir, entry.reservation))).mode & 0o777, 0o600);
    }
    await fs.unlink(f.file);
    const finished = run('');
    assert.equal(finished.status, 0, finished.stderr);
    const restarted = createComparisonJournal(f.config);
    const recovered = (await restarted.status()).reports[0].entries[0];
    assert.equal(recovered.state, 'ready');
    assert.equal(recovered.basename, entry.basename);
    assert.deepEqual(await fs.readFile(final), png);
    assert.deepEqual(JSON.parse(await fs.readFile(relayLog, 'utf8')).entries[0].screenshot, { file: recovered.basename, width: 1, height: 1 });
  }
});

test('ready sibling relays independently and exact sealed bytes retry with durable terminal receipts', async () => {
  const seen = []; let pending = true;
  const f = await fixture({ relay: async bytes => { seen.push(bytes); if (JSON.parse(bytes).order === 0 && pending) throw new Error('offline'); return accepted(bytes); } });
  const scopes = [scope('a'), scope('b')]; const ids = [];
  for (const s of scopes) ids.push((await admit(f.journal, { scope: s, attachment: shot(f.file) })).result_id);
  await f.journal.checkpoint(cp('batch', scopes, ids)); await f.journal.reconcile();
  assert.equal((await f.journal.status()).reports[1].terminal.ok, true); assert.equal(seen.length, 2);
  pending = false; const restarted = createComparisonJournal(f.config); await restarted.reconcile();
  assert.equal(seen.length, 3);
  assert.equal(seen.slice(0, 2).find(bytes => JSON.parse(bytes).order === 0), seen[2]);
  assert.ok((await restarted.status()).reports.every(r => r.terminal.ok === true)); await restarted.reconcile(); assert.equal(seen.length, 3);
  assert.ok(!seen.join('').includes(f.file));
});

test('cleanup survives restart and partial removal, rechecking exact target', async () => {
  const removed = []; let secondBlocked = true;
  const cleanup = { check: async (_job, target) => ({ target, state: target.name === 'b' && secondBlocked ? 'blocked' : 'ready' }), remove: async (_job, target) => { removed.push(target.name); } };
  const f = await fixture({ cleanup }); const s = scope();
  const r = await admit(f.journal, { scope: s, attachment: shot(f.file) });
  await f.journal.deferCleanup({ id: 'cleanup', scope: s, targets: [{ name: 'a' }, { name: 'b' }] });
  await f.journal.reconcile(); assert.deepEqual(removed, ['a']);
  secondBlocked = false; const restarted = createComparisonJournal(f.config); await restarted.reconcile(); assert.deepEqual(removed, ['a', 'b']);
  assert.equal((await restarted.status()).cleanups[0].done, true);
  await assert.rejects(restarted.deferCleanup({ id: 'cleanup', scope: s, targets: [{ name: 'other' }] }), /conflict/);
  assert.ok(r.result_id);
});

test('parser retains screenshot when optional data are malformed and filters observations', () => {
  const value = shot('/source.png', { device: 42, state: {}, mockup: 'bad', observations: [{ type: 'match' }, { type: 'gap', id: 'g1' }, { type: 'gap' }, { type: 'invented' }] });
  const parsed = parseAttachment(value); assert.equal(parsed.entries[0].screenshot.path, '/source.png');
  assert.equal(parsed.entries[0].device, undefined); assert.deepEqual(parsed.entries[0].mockup, { unavailable: 'invalid mockup reference' });
  assert.deepEqual(parsed.entries[0].observations, [{ type: 'match' }, { type: 'gap', id: 'g1' }]);
  assert.deepEqual(parseReport(`GAP: [g1] — issue — evidence\n${BEGIN}${JSON.stringify(value)}${END}`), parsed);
  assert.deepEqual(parseReport(`${BEGIN}${JSON.stringify(value)}${END}`).entries[0].observations, [{ type: 'match' }]);
  assert.throws(() => parseReport(`${BEGIN}{}${END}${END}`), /section/);
  assert.throws(() => parseAttachment({ version: 1, entries: [...value.entries, ...value.entries] }), /entry/);
});

test('blocked copy does not delay a ready sibling and abandonment releases its hold', async () => {
  const relayed = [];
  const f = await fixture({ openSource: async (s, file) => { if (s.reporter === 'blocked') throw new Error('offline'); return fs.open(file, 'r'); }, relay: async bytes => { relayed.push(JSON.parse(bytes)); return accepted(bytes); } });
  const scopes = [scope('blocked'), scope('ready')]; const ids = [];
  for (const s of scopes) ids.push((await admit(f.journal, { scope: s, attachment: shot(f.file) })).result_id);
  await f.journal.checkpoint(cp('siblings', scopes, ids)); await f.journal.reconcile();
  assert.equal(relayed.length, 1); assert.equal(relayed[0].order, 1);
  const abandoned = await admit(f.journal, { scope: scope('abandoned') }, true);
  await f.journal.abandon({ result_id: abandoned.result_id });
  assert.equal((await f.journal.status()).reports.find(r => r.result_id === abandoned.result_id).legacy_hold_until, null);
  await assert.rejects(f.journal.checkpoint(cp('late', [scope('abandoned')], [abandoned.result_id], [{ result_id: abandoned.result_id, disposition: 'no_evidence' }])), /roster mismatch/);
});

test('cleanup cannot accept a removed receipt for a different target', async () => {
  let checks = 0;
  const f = await fixture({ cleanup: { check: async () => { checks++; return { state: 'removed', target: { name: 'wrong' } }; }, remove: async () => assert.fail('must not remove') } });
  const s = scope(); await f.journal.deferCleanup({ id: 'targeted', scope: s, targets: [{ name: 'expected' }] });
  await f.journal.reconcile(); assert.equal(checks, 1); assert.equal((await f.journal.status()).cleanups[0].done, false);
});

test('a stalled source does not stop another report from reaching transport', async () => {
  let release; const stalled = new Promise(resolve => { release = resolve; });
  let notify; const received = new Promise(resolve => { notify = resolve; });
  const f = await fixture({ openSource: async (s, file) => { if (s.reporter === 'stalled') await stalled; return fs.open(file, 'r'); }, relay: async bytes => { if (JSON.parse(bytes).order === 1) notify(); return accepted(bytes); } });
  const scopes = [scope('stalled'), scope('ready')]; const ids = [];
  for (const s of scopes) ids.push((await admit(f.journal, { scope: s, attachment: shot(f.file) })).result_id);
  await f.journal.checkpoint(cp('concurrent', scopes, ids));
  const running = f.journal.reconcile(); let timer;
  try {
    await Promise.race([received, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('ready report stalled')), 2000); })]);
    const newReceipt = await Promise.race([f.journal.intakeLegacy({ kind: 'worker', scope: scope('new') }), new Promise((_, reject) => { const deadline = setTimeout(() => reject(new Error('intake stalled')), 2000); deadline.unref(); })]);
    assert.ok(newReceipt.worker_key);
  }
  finally { clearTimeout(timer); release(); await running; }
});

test('seal contains exact public fields and stores the hub receipt after a lost acknowledgement', async () => {
  const seen = [];
  let first = true;
  const { journal, config, file } = await fixture({ relay: async bytes => {
    seen.push(bytes);
    if (first) {
      first = false;
      assert.equal((await journal.status()).reports[0].sealed, bytes);
      const wrong = accepted(bytes);
      wrong.receipt.entries[0].id = 'unrelated';
      return wrong;
    }
    return accepted(bytes);
  } });
  const s = scope('verifier');
  const entries = [
    { id: 'one', screen: 'Overview', device: 'Phone', state: 'Expanded', screenshot: { path: file },
      mockup: { member_id: 'member-1', width: 320 }, note: 'private entry note', observations: [
        { type: 'gap', id: 'g1', message: 'private GAP evidence' }, { type: 'gap', id: 'g1' },
        { type: 'gap', id: 'unreported' }, { type: 'difference', text: 'private difference' }, { type: 'match' }
      ] },
    { id: 'two', screen: 'List', screenshot: { unavailable: '/private/capture' }, mockup: { graph: 'old-mobile', width: 360, height: 830 } },
    { id: 'three', screen: 'Settings', screenshot: { path: file }, mockup: { artifact: 'settings', width: 800, height: 600 } },
    { id: 'four', screen: 'Details', screenshot: { path: file }, mockup: { member_id: 'withdrawn-id' } },
    { id: 'five', screen: 'Other', screenshot: { path: file } },
    { id: 'constructor', screen: 'Inherited', screenshot: { path: file } },
    { id: 'toString', screen: 'Own note', screenshot: { path: file } }
  ];
  const reportText = `GAP: [g1] — private finding
${BEGIN}
${JSON.stringify({ version: 1, entries })}
${END}`;
  const result = await journal.intakeVerifier({ scope: s, hiddenResultId: 'accepted-verifier', reportText });
  const resultId = result.result_id;
  await journal.checkpoint(cp('explicit', [s], [resultId], [{
    result_id: resultId, disposition: 'publish', summary: 'Shared summary', notes: { one: 'Published note', toString: ' Own note ' }, mockups: { four: null }
  }]));
  await journal.reconcile();
  const report = (await journal.status()).reports[0];
  assert.equal(report.terminal, undefined);
  const envelope = JSON.parse(seen[0]);
  const [one, two, three, four, five, inherited, ownNote] = report.entries.map(e => e.public_id);
  const built = index => ({ file: report.entries[index].basename, width: 1, height: 1 });
  assert.deepEqual(envelope, {
    version: 1, thread_id: 'thread1', local_run_id: 'run1', sharing_session: 'lead', checkpoint_id: 'explicit',
    result_id: 'accepted-verifier', shared_at: 123, sequence: 1, order: 0, summary: 'Shared summary',
    entries: [
      { id: one, screen: 'Overview', device: 'Phone', state: 'Expanded', screenshot: built(0), mockup: { unavailable: 'invalid mockup reference' },
        observations: [{ type: 'gap', id: 'g1' }, { type: 'difference' }, { type: 'match' }], note: 'Published note' },
      { id: two, screen: 'List', screenshot: { unavailable: 'capture unavailable' }, mockup: { graph: 'old-mobile', width: 360, height: 830 } },
      { id: three, screen: 'Settings', screenshot: built(2), mockup: { artifact: 'settings', width: 800, height: 600 } },
      { id: four, screen: 'Details', screenshot: built(3), mockup: { unavailable: 'mockup unavailable' } },
      { id: five, screen: 'Other', screenshot: built(4) },
      { id: inherited, screen: 'Inherited', screenshot: built(5) },
      { id: ownNote, screen: 'Own note', screenshot: built(6), note: 'Own note' }
    ]
  });
  const restarted = createComparisonJournal(config);
  await restarted.reconcile();
  assert.deepEqual(seen, [seen[0], seen[0]]);
  assert.deepEqual((await restarted.status()).reports[0].terminal, accepted(seen[0]));
});

test('custody reads through the authorized descriptor and refuses a sibling alias', async () => {
  const f = await fixture();
  const privateRoot = path.dirname(f.config.journalPath);
  const allowedRoot = path.dirname(f.file);
  const sibling = path.join(f.dir, 'sibling.png');
  await fs.mkdir(privateRoot);
  await fs.writeFile(sibling, png);
  const alias = path.join(allowedRoot, 'alias.png');
  await fs.symlink(sibling, alias);
  const journal = createComparisonJournal({ ...f.config, openSource: async (s, sourcePath) => {
    assert.equal(s.reporter, 'authorized');
    return (await openUploadSource({ sourcePath, stateDir: privateRoot, allowedRoots: [allowedRoot], image: true, homeDir: f.dir })).handle;
  } });
  const s = scope('authorized');
  const { result_id } = await admit(journal, { scope: s, attachment: { version: 1, entries: [
    ...shot(f.file).entries, ...shot(alias, { id: 'sibling' }).entries
  ] } });
  await journal.checkpoint(cp('scope', [s], [result_id]));
  await journal.reconcile();
  const report = (await journal.status()).reports[0];
  assert.deepEqual(report.entries.map(e => e.state), ['ready', 'unavailable']);
  assert.equal(report.terminal.receipt.entries[1].screenshot_card_id, null);
  assert.ok(!report.sealed.includes(alias));
  assert.ok(!report.sealed.includes(f.file));
});

test('unused holds end at sharing and abandoned attempts keep late evidence private after restart', async () => {
  const { journal, config, file } = await fixture({ relay: () => assert.fail('unexpected publication') });
  const unused = scope('unused');
  const { result_id } = await admit(journal, { scope: unused }, true);
  assert.ok((await journal.status()).reports[0].legacy_hold_until);
  await journal.checkpoint(cp('unused', [unused], [result_id], [{ result_id, disposition: 'no_evidence' }]));
  await assert.rejects(journal.disposeLegacy({ result_id, entries: [{ path: file }] }), /already checkpointed/);
  const closed = scope('verifier');
  await journal.abandonAttempt({ scope: closed });
  const restarted = createComparisonJournal(config);
  const late = await restarted.intakeVerifier({ scope: closed, hiddenResultId: 'late', reportText: `${BEGIN}${JSON.stringify(shot(file))}${END}` });
  await restarted.reconcile();
  const [used, abandoned] = (await restarted.status()).reports;
  assert.equal(used.legacy_hold_until, null);
  assert.equal(used.disposition, 'no_evidence');
  assert.equal(late.disposition, 'abandoned');
  assert.equal(abandoned.legacy_hold_until, null);
  assert.deepEqual(abandoned.entries, []);
  await assert.rejects(restarted.checkpoint(cp('late-verifier', [closed], [late.result_id], [{ result_id: late.result_id, disposition: 'no_evidence' }])), /roster mismatch/);
});

test('historical late registration keeps its receipt and cannot enter a checkpoint', async () => {
  const { journal, config, file } = await fixture();
  const s = scope('historical');
  await journal.abandonAttempt({ scope: s });
  const input = { scope: s, hiddenResultId: 'original-result', reportText: `${BEGIN}${JSON.stringify(shot(file))}${END}`, historyOnly: true };
  const first = await journal.intakeVerifier(input);
  assert.equal(first.disposition, 'evidence');
  const restarted = createComparisonJournal(config);
  assert.deepEqual(await restarted.intakeVerifier(input), first);
  assert.deepEqual(await restarted.intakeVerifier({ ...input, historyOnly: false }), first);
  assert.equal((await restarted.status()).reports.length, 1);
  await assert.rejects(restarted.checkpoint(cp('historical', [s], [first.result_id])), /roster mismatch/);
});

test('historical duplicate of an abandoned receipt remains accepted and private', async () => {
  const { journal, config, file } = await fixture(); const s = scope('abandoned-duplicate');
  const input = { scope: s, hiddenResultId: 'original', reportText: `${BEGIN}${JSON.stringify(shot(file))}${END}` };
  await journal.intakeVerifier(input); await journal.abandonAttempt({ scope: s });
  const restarted = createComparisonJournal(config);
  const historical = await restarted.intakeVerifier({ ...input, historyOnly: true });
  assert.deepEqual(await restarted.intakeVerifier(input), historical);
  assert.equal(historical.result_id, 'original');
  assert.equal((await restarted.status()).reports[0].history_only, true);
  await assert.rejects(restarted.checkpoint(cp('abandoned', [s], ['original'])), /roster mismatch/);
});

test('deferred cleanup holds all worker revisions while one capture remains pending', async () => {
  let unavailable = false;
  const removed = [];
  const cleanup = { check: async (_job, target) => ({ target, state: 'ready' }), remove: async (_job, target) => { removed.push(target); } };
  const f = await fixture({ cleanup, openSource: async () => { throw Object.assign(new Error('capture missing'), { permanent: unavailable }); } });
  const s = scope();
  await admit(f.journal, { scope: s, attachment: shot(f.file) });
  const target = { name: 'exact member', worktree: '/machine-owned/worktree' };
  await f.journal.deferCleanup({ id: 'deferred', scope: { ...s, revision: 'b'.repeat(40) }, targets: [target] });
  assert.equal(await f.journal.holdsAttempt(s), true);
  assert.equal(await f.journal.holdsAttempt({ ...s, attempt: 'replacement' }), false);
  await f.journal.reconcile();
  assert.deepEqual(removed, []);
  unavailable = true;
  const restarted = createComparisonJournal(f.config);
  await restarted.reconcile();
  assert.deepEqual(removed, [target]);
  assert.equal(await restarted.holdsAttempt(s), false);
});


test('direct capture keeps bounded labels, exact mockups and a safe refused half', async () => {
  let sent;
  const f = await fixture({ relay: bytes => { sent = JSON.parse(bytes); return accepted(bytes); } });
  const label = 'x'.repeat(201);
  const entries = [
    {id:'one', screen:label, device:label, state:label, screenshot:{path:f.file}, mockup:{artifact:'artifacts/mockup-compare-phone-v3.html', width:390, height:844}},
    {id:'two', screen:'Short', screenshot:{path:f.file}, mockup:{artifact:'header.html', width:390, height:844}},
    {id:'three', screen:'Other', screenshot:{path:f.file}, mockup:{artifact:'../private.html', width:390, height:844}}
  ];
  const s = scope(); const result = await admit(f.journal, {scope:s, attachment:{version:1, entries}});
  await f.journal.checkpoint(cp('labels', [s], [result.result_id]));
  await f.journal.reconcile();
  assert.deepEqual(sent.entries.map(e => e.screen), [label, 'Short', 'Other']);
  assert.equal(sent.entries[0].device, label); assert.equal(sent.entries[0].state, label);
  assert.deepEqual(sent.entries.map(e => e.mockup), [entries[0].mockup, entries[1].mockup, {unavailable:'invalid mockup reference'}]);
  assert.ok(sent.entries.every(e => e.screenshot.file));
  assert.doesNotMatch(JSON.stringify(sent), /private\.html/);
});


test('mockup assertions refuse extra or malformed identity without leaking it and survive parsing twice', () => {
  const invalid = [
    { artifact: 'header.html', width: 1200, height: 800, plan: 'foreign' },
    { member_id: 'member', width: 1200 },
    { artifact: '../private.html', width: 1200, height: 800 },
    { artifact: 'header.html', graph: 'header', width: 1200, height: 800 },
  ];
  const entries = invalid.map((mockup, i) => ({ id: String(i), screen: 'Screen', screenshot: { path: '/capture.png' }, mockup }));
  entries.push({ id: 'ok', screen: 'Screen', screenshot: { path: '/capture.png' }, mockup: { unavailable: 'capture failed' } });
  const parsed = parseAttachment({ version: 1, entries });
  assert.deepEqual(parsed.entries.map(e => e.mockup), [...invalid.map(() => ({ unavailable: 'invalid mockup reference' })), { unavailable: 'mockup unavailable' }]);
  assert.deepEqual(parseAttachment(parsed), parsed);
  assert.ok(parsed.entries.every(e => e.screenshot.path === '/capture.png'));
  assert.doesNotMatch(JSON.stringify(parsed), /foreign|private|member/);
});

test('normalizes optional public text for unsealed persisted choices without changing checkpoint identity', async () => {
  const seen = [];
  const f = await fixture({ relay: bytes => { seen.push(bytes); throw new Error('retry'); } });
  const s = scope();
  const result = await admit(f.journal, { scope: s, attachment: shot(f.file) });
  await f.journal.prepare({ result_id: result.result_id, entries: [{ id: 'screen1', note: ' Prepared note. ' }] });
  const input = cp('padded', [s], [result.result_id], [{ result_id: result.result_id, disposition: 'publish', summary: ' Summary. ', notes: { screen1: ' Note. ' } }]);
  await assert.rejects(f.journal.checkpoint({ ...input, reports: [{ ...input.reports[0], summary: ' secret ' }] }), /invalid public text/);
  await assert.rejects(f.journal.checkpoint({ ...input, reports: [{ ...input.reports[0], notes: { screen1: 'note\n' } }] }), /invalid public text/);
  const receipt = await f.journal.checkpoint(input);
  assert.deepEqual(await f.journal.checkpoint(input), receipt);
  await assert.rejects(f.journal.checkpoint({ ...input, reports: [{ ...input.reports[0], summary: 'Summary.' }] }), /conflict/);
  // Simulate a journal written before normalization, after checkpoint but before sealing.
  const state = JSON.parse(await fs.readFile(f.config.journalPath, 'utf8'));
  state.reports[0].choice.summary = ' Summary. ';
  state.reports[0].choice.notes.screen1 = ' Note. ';
  await fs.writeFile(f.config.journalPath, JSON.stringify(state));
  const restarted = createComparisonJournal(f.config);
  await restarted.reconcile();
  assert.equal(JSON.parse(seen[0]).summary, 'Summary.');
  assert.equal(JSON.parse(seen[0]).entries[0].note, 'Note.');
  await createComparisonJournal(f.config).reconcile();
  assert.deepEqual(seen, [seen[0], seen[0]]);

  const empty = await fixture();
  const other = await admit(empty.journal, { scope: s, attachment: shot(empty.file) });
  await empty.journal.checkpoint(cp('empty', [s], [other.result_id], [{ result_id: other.result_id, disposition: 'publish', summary: '   ', notes: { screen1: '   ' } }]));
  await empty.journal.reconcile();
  const batch = JSON.parse((await empty.journal.status()).reports[0].sealed);
  assert.equal(Object.hasOwn(batch, 'summary'), false);
  assert.equal(Object.hasOwn(batch.entries[0], 'note'), false);
});

test('recovery custody holds Archive across restart until exact registered sources are copied or missing', async () => {
  const { registerCapture } = require('../lib/upload-scope');
  const { createComparisonRuntime } = require('../lib/comparison-runtime');
  const { ArchiveConfirmed } = require('../lib/archive-confirmed');
  const dir = makeTempSync('verifier-recovery-');
  const stateDir = path.join(dir, 'state'); await fs.mkdir(stateDir);
  const uploads = path.join(stateDir, 'uploads', 'thread'); const screens = path.join(stateDir, 'screens', 'thread');
  await fs.mkdir(uploads, { recursive: true }); await fs.mkdir(screens, { recursive: true });
  const upload = path.join(uploads, 'upload.png'), screen = path.join(screens, 'screen.png'), missing = path.join(screens, 'missing.png');
  for (const file of [upload, screen, missing]) await fs.writeFile(file, png);
  const build = { mode: 'comparison', run_id: 'run', approval_id: 'approval' };
  const starter = { name: 'wc-thread-sub', thread_id: 'thread', session_instance: 'starter-instance', comparison_build: build };
  const verifier = { name: 'wc-thread-verifier', thread_id: 'thread', role: 'verifier', attempt_id: 'attempt', session_instance: 'instance', started_by: starter.name, started_by_instance: starter.session_instance, comparison_build: build, comparison_launch: 'started', comparison_report: { revision: 'a'.repeat(40), round_id: 'round', slot: 1, slot_count: 1, pass: 1 }, status: 'stopped' };
  for (const file of [upload, screen, missing]) registerCapture(stateDir, verifier, file);
  await fs.unlink(missing);
  const original = `${screen}.original`; await fs.rename(screen, original); await fs.symlink(original, screen);
  const service = { stateDir, config: {}, sessions: { [starter.name]: starter, [verifier.name]: verifier }, startingNames: new Map(), liveTmux: () => new Set(), uploadCredentialPaths: () => [], withThreadLock: async (_thread, fn) => fn(), uploadRequests: new Map(), toolRuns: new Map(), commands: { entries: {} }, asideTurns: { forThread: () => [] }, win: { archiveCheck: () => ({ pending: [] }) }, archivedThreads: new Set(), persistArchiveMarkers: async () => {}, screens: { removeThreadDir: async () => fs.rm(screens, { recursive: true, force: true }) } };
  const runtime = () => createComparisonRuntime(service, { requestJson: async () => {}, commandAsync: async () => {}, hubHeader: 'secret' });
  service.comparison = runtime();
  const binding = { run_id: 'run', approval_id: 'approval', role: 'verifier', reporter: verifier.name, attempt_id: 'attempt', started_by: starter.name, revision: 'a'.repeat(40), round_id: 'round', slot: 1, pass: 1 };
  const request = { action: 'preserve', thread_id: 'thread', binding };
  await assert.rejects(service.comparison.recovery({ ...request, binding: { ...binding, started_by: 'other' } }), /refused/);
  assert.equal((await service.comparison.recovery(request)).state, 'pending');
  service.comparison = runtime();
  const archive = new ArchiveConfirmed(service, { atomicWrite: async () => {} });
  const record = { thread_id: 'thread', keep: [], kept_files: [], manifest: { uploads: {} } };
  assert.ok(archive.blockers(record).some(x => x.code === 'verifier_recovery_custody'));
  const before = []; await archive.preserveStep(record, before, []);
  assert.ok(before.some(x => x.code === 'verifier_recovery_custody'));
  const pending = []; await archive.preserveUploads(record, uploads, pending, []);
  assert.ok(pending.some(x => x.code === 'verifier_recovery_custody'));
  assert.deepEqual(await fs.readFile(upload), png); assert.equal((await fs.lstat(screen)).isSymbolicLink(), true);
  await fs.unlink(screen); await fs.rename(original, screen);
  verifier.status = 'ready';
  service.liveTmux = () => new Set([verifier.name]);
  const reordered = Object.fromEntries(Object.entries(binding).reverse());
  assert.deepEqual(await service.comparison.recovery({ ...request, binding: reordered }), { state: 'preserved', stop_required: true, missing_sources: 1 });
  verifier.status = 'stopped';
  service.liveTmux = () => new Set();
  assert.deepEqual(await service.comparison.recovery(request), { state: 'preserved', stop_required: false, missing_sources: 1 });
  assert.equal(archive.blockers(record).some(x => x.code === 'verifier_recovery_custody'), false);
  const custodyRoot = path.join(stateDir, 'verifier-recovery-custody');
  const threadDir = path.join(custodyRoot, (await fs.readdir(custodyRoot))[0]);
  const manifest = JSON.parse(await fs.readFile(path.join(threadDir, (await fs.readdir(threadDir)).find(n => n.endsWith('.json')))));
  assert.deepEqual(manifest.sources.map(s => s.state), ['copied', 'copied', 'missing']);
  for (const source of manifest.sources.filter(s => s.state === 'copied')) assert.deepEqual(await fs.readFile(source.copy), png);
  await archive.preserveUploads(record, uploads, [], []);
  await assert.rejects(fs.stat(upload), { code: 'ENOENT' }); await assert.rejects(fs.stat(screen), { code: 'ENOENT' });
});

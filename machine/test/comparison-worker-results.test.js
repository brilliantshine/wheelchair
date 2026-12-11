'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { makeTempSync } = require('../../test-support/run-dir');
const { createComparisonJournal } = require('../lib/comparison-custody');
const { prepareWorkerResult: prepare, bindWorkerResult, checkpointProof } = require('../lib/comparison-worker-results');
const prepareWorkerResult = (journal, session, body) => prepare(journal, session, body, { isLive: async () => true });

function git(repo, ...args) { return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); }
async function fixture(report = '# Report\n\n## Screenshots\n\n- `/capture/one.png`\n- `/capture/two.png`\n\n## Choices\nnone\n') {
  const dir = makeTempSync('worker-results-'), repo = path.join(dir, 'repo');
  await fs.mkdir(repo); git(repo, 'init', '-q'); git(repo, 'config', 'user.email', 'test@example.invalid'); git(repo, 'config', 'user.name', 'Test');
  await fs.writeFile(path.join(repo, 'report.md'), report); git(repo, 'add', 'report.md'); git(repo, 'commit', '-qm', 'report');
  const rev = git(repo, 'rev-parse', 'HEAD');
  const config = { journalPath: path.join(dir, 'private', 'journal.json'), uploadsDir: path.join(dir, 'uploads'), openSource: async () => { throw new Error('offline'); }, relay: async () => { throw new Error('offline'); } };
  const journal = createComparisonJournal(config);
  const session = { name: 'wc-worker', thread_id: 'thread', role: 'worker', status: 'ready', attempt_id: 'attempt', started_by: 'lead', worktree: repo, comparison_launch: 'started', comparison_build: { mode: 'comparison', run_id: 'run', approval_id: 'approval' }, comparison_report: { task: 'T1', acceptance_id: 'accept' } };
  const body = { kind: 'result', task: 'T1', outcome: 'done', summary: 'Done', report: 'report.md', commit: rev };
  return { dir, repo, rev, config, journal, session, body };
}
const response = p => ({ status: 200, body: { id: p.receipt.delivery_id } });
const unavailable = { version: 1, entries: [{ id: 'one', screen: 'One', screenshot: { unavailable: 'lost' } }] };

test('real journal reserves stable delivery before relay and binds only the exact accepted response', async () => {
  const f = await fixture(); const input = { ...f.body, comparison: unavailable };
  const p = await prepareWorkerResult(f.journal, f.session, input);
  assert.equal(p.receipt.result_id, null); assert.equal(p.relay.delivery_id, p.relay.comparison_result.id);
  assert.equal(JSON.stringify(p.relay).includes('unavailable'), false);
  await assert.rejects(bindWorkerResult(f.journal, p, { status: 200, body: { id: 'other' } }), /mismatch/);
  await assert.rejects(bindWorkerResult(f.journal, p, { status: 202, body: { id: p.receipt.delivery_id, spooled: true } }), /mismatch/);
  const bound = await bindWorkerResult(f.journal, p, response(p));
  assert.equal(bound.result_id, p.receipt.delivery_id);
  await fs.writeFile(path.join(f.repo, 'new'), 'new'); git(f.repo, 'add', 'new'); git(f.repo, 'commit', '-qm', 'later');
  const retry = await prepareWorkerResult(createComparisonJournal(f.config), f.session, input);
  assert.equal(retry.receipt.result_id, p.receipt.delivery_id); assert.deepEqual(retry.relay, p.relay);
  assert.equal((await f.journal.status()).reports.length, 1);
  await assert.rejects(prepareWorkerResult(f.journal, f.session, { ...input, summary: 'different' }), /conflict/);
});

test('only checked commits and explicitly aliased recorded worktrees are accepted', async () => {
  const f = await fixture();
  const multi = { ...f.session, repos: { app: { worktree: f.repo }, docs: { worktree: f.repo } } };
  const body = { ...f.body, report: 'app:report.md', commits: { app: f.rev, docs: f.rev } }; delete body.commit;
  const p = await prepareWorkerResult(f.journal, multi, body);
  assert.deepEqual(p.relay.comparison_result.report, { alias: 'app', path: 'report.md' });
  await assert.rejects(prepareWorkerResult(f.journal, multi, { ...body, report: 'report.md' }), /alias/);
  await assert.rejects(prepareWorkerResult(f.journal, multi, { ...body, report: 'docs:../report.md' }), /path/);
  await assert.rejects(prepareWorkerResult(f.journal, multi, { ...body, commits: { app: f.rev, foreign: f.rev } }), /alias/);
  await assert.rejects(prepareWorkerResult(f.journal, f.session, { ...f.body, commit: f.rev.slice(0, 8) }), /revision/);
  git(f.repo, 'checkout', '-q', '--orphan', 'other'); await fs.writeFile(path.join(f.repo, 'other'), 'other'); git(f.repo, 'add', 'other'); git(f.repo, 'commit', '-qm', 'unrelated');
  await assert.rejects(prepareWorkerResult(f.journal, f.session, f.body), /committed/);
});

test('legacy committed lists preserve order and ambiguous reports remain held', async () => {
  const f = await fixture(); await fs.writeFile(path.join(f.repo, 'report.md'), 'changed working file');
  const p = await prepareWorkerResult(f.journal, f.session, f.body);
  const state = await f.journal.status();
  assert.deepEqual(state.reports[0].entries.map(e => e.entry.screenshot.path), ['/capture/one.png', '/capture/two.png']);
  assert.equal(p.relay.comparison, undefined);
  const other = await fixture('## Screenshots\n- `/capture/a.png` — maybe\n');
  await prepareWorkerResult(other.journal, other.session, other.body);
  assert.equal((await other.journal.status()).reports[0].disposition, 'undetermined');
  const empty = await fixture('## Screenshots\nnone\n');
  await prepareWorkerResult(empty.journal, empty.session, empty.body);
  assert.equal((await empty.journal.status()).reports[0].disposition, 'no_evidence');
  const inline = await fixture('Screenshot: `/capture/one.png`\n');
  await prepareWorkerResult(inline.journal, inline.session, inline.body);
  assert.equal((await inline.journal.status()).reports[0].entries[0].entry.screenshot.path, '/capture/one.png');
});

test('worker session and task authority cannot be supplied by result body', async () => {
  const f = await fixture();
  for (const patch of [{ role: 'verifier' }, { status: 'stopped' }, { comparison_launch: 'starting' }, { comparison_report: { task: 'T1' } }]) await assert.rejects(prepareWorkerResult(f.journal, { ...f.session, ...patch }, f.body), /worker/);
  await assert.rejects(prepareWorkerResult(f.journal, f.session, { ...f.body, task: 'T2' }), /result/);
  await assert.rejects(prepareWorkerResult(f.journal, f.session, { ...f.body, local_run_id: 'forged' }), /fields/);
  await assert.rejects(prepare(f.journal, f.session, f.body, { isLive: async () => false }), /not live/);
  await assert.rejects(prepare(f.journal, f.session, f.body), /not live/);
  assert.equal(await prepareWorkerResult(f.journal, { ...f.session, comparison_build: { mode: 'standalone' } }, f.body), null);
  assert.equal((await f.journal.status()).reports.length, 0);
});

test('checkpoint proof requires bound roster and immutable sealed wire without source paths', async () => {
  const f = await fixture(); const p = await prepareWorkerResult(f.journal, f.session, { ...f.body, comparison: unavailable });
  const req = { thread_id: 'thread', local_run_id: 'run', checkpoint_id: 'checkpoint', result_id: p.receipt.delivery_id };
  await assert.rejects(checkpointProof(f.journal, req), /unavailable/);
  await bindWorkerResult(f.journal, p, response(p));
  const state = await f.journal.status(), scope = state.reports[0].scope;
  await f.journal.checkpoint({ checkpoint_id: 'checkpoint', scope: { thread_id: 'thread', local_run_id: 'run', sharing_session: 'lead', cohort_id: 'cohort' }, roster: [{ result_id: req.result_id, scope }], reports: [{ result_id: req.result_id, disposition: 'publish' }], shared_at: 123, sequence: 1 });
  await assert.rejects(checkpointProof(f.journal, req), /unavailable/);
  await f.journal.reconcile();
  const proof = await checkpointProof(f.journal, req);
  assert.equal(proof.sharing_session, 'lead'); assert.equal(proof.cohort_id, 'cohort'); assert.deepEqual(proof.report_ids, [req.result_id]);
  assert.equal(JSON.parse(proof.sealed).result_id, req.result_id); assert.equal(JSON.stringify(proof).includes(f.repo), false); assert.equal(Object.hasOwn(proof.scope, 'report_path'), false);
  for (const field of ['thread_id', 'local_run_id', 'checkpoint_id', 'result_id']) await assert.rejects(checkpointProof(f.journal, { ...req, [field]: 'wrong' }), /unavailable/);
});

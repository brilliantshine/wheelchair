'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeTemp } = require('../../test-support/run-dir');
const { readSource, cap } = require('../lib/report-logs');

test('journal decodes strings and bytes and uses fixed arguments', async () => {
  let call;
  const execFile = (cmd, args, options, cb) => { call = { cmd, args, options }; cb(null, [JSON.stringify({ __REALTIME_TIMESTAMP: '1000000', MESSAGE: 'one\ntwo' }), JSON.stringify({ __REALTIME_TIMESTAMP: '2000000', MESSAGE: [104, 105] })].join('\n')); };
  const result = await readSource('viewer', { platform: 'linux', now: () => 86401000, execFile });
  assert.deepEqual(result.lines, ['1970-01-01T00:00:01.000Z one', '1970-01-01T00:00:01.000Z two', '1970-01-01T00:00:02.000Z hi']);
  assert.deepEqual(call.args, ['--user', '-u', 'wheelchair-viewer.service', '-o', 'json', '-n', '1000', '--since', '1970-01-01T00:00:01.000Z', '--no-pager']);
  assert.equal(call.cmd, 'journalctl'); assert.equal(call.options.killSignal, 'SIGKILL'); assert.equal(call.options.timeout, 5000);
});

test('journal failure is unavailable', async () => {
  assert.equal((await readSource('machine', { platform: 'linux', execFile: (cmd, args, opts, cb) => cb(new Error('missing')) })).status, 'unavailable');
});

test('file tails omit partial first lines and missing files are unavailable', async () => {
  const home = await makeTemp('report-logs-');
  const dir = path.join(home, 'Library', 'Logs', 'wheelchair'); await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'viewer.log'), 'partial\nwhole\n');
  const options = { platform: 'darwin', home, stateDir: home, limits: { journalBytes: 9, updateBytes: 9 } };
  assert.deepEqual((await readSource('viewer', options)).lines, ['whole']);
  assert.equal((await readSource('viewer', options)).timed, false);
  assert.equal((await readSource('machine', options)).status, 'unavailable');
  await fs.writeFile(path.join(home, 'auto-update.log'), 'partial\nwhole\n');
  assert.deepEqual((await readSource('update', options)).lines, ['whole']);
});

test('caps discard oversized and oldest lines with exact count', async () => {
  assert.deepEqual(await cap(['one', 'too long', 'two', 'three'], { maxLine: 5, maxLines: 2, maxBytes: 7 }), { status: 'ok', lines: ['three'], dropped: 3 });
});

test('a hanging journal process is killed at the deadline', async () => {
  const { execFile } = require('node:child_process');
  let child;
  const run = (command, args, options, callback) => { child = execFile(process.execPath, ['-e', 'setInterval(() => {}, 100)'], options, callback); };
  const result = await readSource('viewer', { platform: 'linux', execFile: run, limits: { timeout: 150 } });
  assert.equal(result.status, 'unavailable'); assert.equal(child.signalCode, 'SIGKILL');
});

test('production caps keep newest whole lines and count all omissions', async () => {
  const limits = { maxLine: 16 * 1024, maxLines: 1000, maxBytes: 256 * 1024 };
  let result = await cap(Array.from({ length: 1002 }, (_, i) => String(i)), limits);
  assert.equal(result.dropped, 2); assert.equal(result.lines[0], '2'); assert.equal(result.lines.length, 1000);
  result = await cap(['x'.repeat(16 * 1024 + 1), ...Array(20).fill('x'.repeat(16 * 1024))], limits);
  assert.equal(result.dropped, 5); assert.equal(result.lines.length, 16);
});

test('update tail respects 64 KiB and reports omitted lines', async () => {
  const home = await makeTemp('update-tail-');
  await fs.writeFile(path.join(home, 'auto-update.log'), `${'a'.repeat(65536)}\nlast\n`);
  const result = await readSource('update', { stateDir: home });
  assert.deepEqual(result.lines, ['last']); assert.equal(result.dropped, 1); assert.equal(result.timed, false);
});

test('report filters saved project and shared keys before caps and returns byte ranges', async () => {
  const { reportLogs } = require('../lib/report-logs');
  const { writeKeyStore } = require('../lib/project-keys');
  const { writeSharedKeys } = require('../lib/shared-keys');
  const dir = await makeTemp('report-keys-');
  await writeKeyStore(dir, '/fictional/retired', { set: { A: 'abcdefgh', B: 'cdefgh' } });
  await writeSharedKeys(dir, { set: { C: 'shared-value' } });
  await fs.writeFile(path.join(dir, 'auto-update.log'), 'abc%64efgh\nshared-value\n');
  const result = await reportLogs({ sources: ['update'], texts: ['é abcdefgh abc%64efgh shared-value'] }, { stateDir: dir, limits: { maxLine: 60 }, root: '/fictional/install' });
  assert.deepEqual(result.matches, [[[3, 11], [12, 22], [23, 35]]]);
  assert.deepEqual(result.sources.update.lines, Array(2).fill('[filtered line: it may hold a saved key]'));
  assert.equal(result.known.root, '/fictional/install');
});

test('budget exhaustion marks text and log lines, including lines otherwise over the cap', async () => {
  const { reportLogs } = require('../lib/report-logs');
  const { writeSharedKeys } = require('../lib/shared-keys');
  const dir = await makeTemp('report-budget-');
  await writeSharedKeys(dir, { set: { K: 'abcdefgh' } });
  await fs.writeFile(path.join(dir, 'auto-update.log'), 'abc%64efgh\n');
  const result = await reportLogs({ sources: ['update'], texts: ['abc%64efgh'] }, { stateDir: dir, searchOptions: { workBudget: 0 }, limits: { maxLine: 50 } });
  assert.deepEqual(result.matches, [[[0, 10]]]);
  assert.deepEqual(result.sources.update.lines, ['[filtered line: it may hold a saved key]']);
});

test('invalid key store fails closed without a report', async () => {
  const { reportLogs } = require('../lib/report-logs');
  const dir = await makeTemp('report-invalid-');
  await fs.mkdir(path.join(dir, 'project-keys')); await fs.writeFile(path.join(dir, 'project-keys', 'bad.json'), '{}');
  await assert.rejects(reportLogs({ sources: ['machine'], texts: ['ordinary'] }, { stateDir: dir }), error => error.status === 503 && !error.message.includes(dir));
});

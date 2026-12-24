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
  assert.deepEqual(call.args, ['--user', '-u', 'wheelchair-viewer.service', '-o', 'json', '--all', '-n', '1001', '--since', '@1', '--no-pager']);
  assert.equal(call.cmd, 'journalctl'); assert.equal(call.options.shell, undefined); assert.equal(call.options.killSignal, 'SIGKILL'); assert.equal(call.options.timeout, 5000);
});

test('journal keeps long messages and counts invalid MESSAGE fields as dropped', async () => {
  const long = 'z'.repeat(5000);
  const output = [
    JSON.stringify({ __REALTIME_TIMESTAMP: '1000000', MESSAGE: long }),
    JSON.stringify({ __REALTIME_TIMESTAMP: '1000000', MESSAGE: null })
  ].join('\n');
  const result = await readSource('viewer', { platform: 'linux', execFile: (cmd, args, options, cb) => cb(null, output) });
  assert.deepEqual(result.lines, [`1970-01-01T00:00:01.000Z ${long}`]);
  assert.equal(result.dropped, 1);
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
  const retry = await readSource('viewer', { platform: 'linux', execFile: (cmd, args, opts, cb) => cb(null, JSON.stringify({ __REALTIME_TIMESTAMP: '1000000', MESSAGE: 'retry' })) });
  assert.deepEqual(retry.lines, ['1970-01-01T00:00:01.000Z retry']);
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
  await fs.writeFile(path.join(dir, 'auto-update.log'), `abc%64efgh\nshared-value\n${'x'.repeat(80)}abcdefgh\n`);
  const result = await reportLogs({ sources: ['update'], texts: ['é abcdefgh abc%64efgh shared-value'] }, { stateDir: dir, limits: { maxLine: 60 }, root: '/fictional/install' });
  assert.deepEqual(result.matches, [[[3, 11], [12, 22], [23, 35]]]);
  assert.deepEqual(result.sources.update.lines, Array(3).fill('[filtered line: it may hold a saved key]'));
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
  await fs.unlink(path.join(dir, 'project-keys', 'bad.json'));
  await fs.mkdir(path.join(dir, 'project-keys', 'unreadable.json'));
  await assert.rejects(reportLogs({ sources: ['machine'], texts: ['ordinary'] }, { stateDir: dir }), error => error.status === 503 && !error.message.includes(dir));
});

test('real service authenticates and validates report requests', async () => {
  const { MachineService } = require('../service');
  const root = await makeTemp('report-service-'), state = path.join(root, 'state'), secret = path.join(root, 'secret');
  await fs.mkdir(state); await fs.writeFile(secret, 'invented-hub-secret\n');
  await fs.writeFile(path.join(state, 'machine.json'), JSON.stringify({ secret_file: secret, host: '127.0.0.1', port: 0 }));
  const service = new MachineService({ stateDir: state, host: '127.0.0.1', port: 0, win: { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname } });
  const bin = path.join(root, 'bin'); await fs.mkdir(bin);
  await fs.writeFile(path.join(bin, 'journalctl'), `#!/bin/sh\nprintf '%s\n' '{"__REALTIME_TIMESTAMP":"1000000","MESSAGE":"invented log"}'\n`, { mode: 0o755 });
  const oldPath = process.env.PATH; process.env.PATH = `${bin}:${oldPath}`;
  await service.listen();
  try {
    const url = `http://127.0.0.1:${service.server.address().port}/v1/report-logs`;
    const send = (body, headers = { 'x-wheelchair-machine-secret': 'invented-hub-secret' }) => fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) });
    assert.equal((await send({}, {})).status, 401);
    assert.equal((await send({}, { 'x-wheelchair-machine-secret': 'wrong' })).status, 401);
    assert.equal((await send({}, { 'x-wheelchair-session-token': 'invented-agent' })).status, 401);
    for (const body of [{ sources: ['/invented/path'] }, { sources: 'viewer' }, { texts: [1] }, { texts: null }, { unit: 'other' }]) assert.equal((await send(body)).status, 400);
    assert.equal((await send({ texts: ['x'.repeat(2 * 1024 * 1024 + 1)] })).status, 413);
    assert.equal((await send({ texts: ['x'.repeat(16 * 1024 * 1024)] })).status, 413);
    if (process.platform === 'linux') { const journalReply = await send({ sources: ['viewer'] }); assert.deepEqual((await journalReply.json()).sources.viewer.lines, ['1970-01-01T00:00:01.000Z invented log']); }
    const http = require('node:http');
    const pending = ['a', 'b'].map(letter => {
      const payload = JSON.stringify({ texts: [letter.repeat(140000)] });
      let request;
      const result = new Promise((resolve, reject) => {
        request = http.request(url, { method: 'POST', headers: { 'x-wheelchair-machine-secret': 'invented-hub-secret', 'content-length': Buffer.byteLength(payload) }, timeout: 5000 }, response => {
          const chunks = []; response.on('data', chunk => chunks.push(chunk)); response.on('end', () => resolve({ status: response.statusCode, body: JSON.parse(Buffer.concat(chunks)) }));
        });
        request.on('timeout', () => request.destroy(new Error('deadline'))); request.on('error', reject);
        request.write(payload.slice(0, 70000));
      });
      return { request, payload, result };
    });
    await new Promise(resolve => setImmediate(resolve));
    for (const item of pending) item.request.end(item.payload.slice(70000));
    const pressured = await Promise.all(pending.map(item => item.result));
    for (const reply of pressured) { assert.equal(reply.status, 200); assert.deepEqual(reply.body.matches, [[]]); }
    const replies = await Promise.all([send({ texts: ['a'.repeat(70000)] }), send({ texts: ['b'.repeat(70000)] })]);
    for (const response of replies) { assert.equal(response.status, 200); const body = await response.json(); assert.deepEqual(body.matches, [[]]); assert.ok(body.known.home); assert.ok(body.known.username); assert.ok(body.known.hostname); assert.equal(body.known.root, path.resolve(__dirname, '../..')); }
    await fs.mkdir(path.join(state, 'project-keys')); await fs.writeFile(path.join(state, 'project-keys', 'bad.json'), '{}');
    const failed = await send({ sources: ['viewer'], texts: ['ordinary'] }); assert.equal(failed.status, 503); assert.deepEqual(Object.keys(await failed.json()), ['error']);
  } finally { process.env.PATH = oldPath; service.server.closeAllConnections(); await new Promise(resolve => service.server.close(resolve)); }
});

test('empty journal distinguishes a missing unit using systemctl', async () => {
  const calls = [];
  const execFile = (command, args, options, callback) => {
    calls.push({ command, args, options });
    callback(null, command === 'journalctl' ? '' : 'not-found\n');
  };
  const result = await readSource('machine', { platform: 'linux', execFile, monotonic: () => calls.length ? 200 : 100, limits: { timeout: 500 } });
  assert.equal(result.status, 'unavailable');
  assert.deepEqual(calls[1].args, ['--user', 'show', '-p', 'LoadState', '--value', 'wheelchair-machine.service']);
  assert.equal(calls[1].command, 'systemctl'); assert.equal(calls[1].options.timeout, 400); assert.equal(calls[1].options.killSignal, 'SIGKILL');
});

test('empty journal accepts a quiet existing unit and rejects a failed unit check', async () => {
  const command = (state, error) => (name, args, options, callback) => callback(name === 'systemctl' ? error : null, name === 'journalctl' ? '' : state);
  assert.deepEqual(await readSource('viewer', { platform: 'linux', execFile: command('loaded\n') }), { status: 'ok', lines: [], dropped: 0, timed: true });
  assert.equal((await readSource('viewer', { platform: 'linux', execFile: command('', new Error('missing')) })).status, 'unavailable');
  assert.equal((await readSource('viewer', { platform: 'linux', execFile: command('', new Error('failed')) })).status, 'unavailable');
});


test('journal returns newest thousand lines and counts the extra entry', async () => {
  const entries = Array.from({ length: 1001 }, (_, i) => JSON.stringify({ __REALTIME_TIMESTAMP: '1000000', MESSAGE: `entry ${i}` })).join('\n');
  const result = await readSource('viewer', { platform: 'linux', execFile: (cmd, args, options, cb) => cb(null, entries) });
  assert.equal(result.status, 'ok'); assert.equal(result.lines.length, 1000);
  assert.equal(result.lines[0], '1970-01-01T00:00:01.000Z entry 1');
  assert.equal(result.lines[999], '1970-01-01T00:00:01.000Z entry 1000');
  assert.equal(result.dropped, 1);
});


test('caps check newest lines first and stop at the first line that will not fit', async () => {
  const checked = [];
  const result = await cap(['old', 'older', 'exceeds', 'oversized-line', 'new'], { maxLines: 10, maxBytes: 7, maxLine: 8 }, async line => { checked.push(line); return line; });
  assert.deepEqual(result, { status: 'ok', lines: ['new'], dropped: 4 });
  assert.deepEqual(checked, ['new', 'oversized-line', 'exceeds']);
  const atLimit = [];
  const limited = await cap(['old', 'a', 'b'], { maxLines: 2, maxBytes: 100, maxLine: 20 }, async line => { atLimit.push(line); return line; });
  assert.deepEqual(limited, { status: 'ok', lines: ['a', 'b'], dropped: 1 });
  assert.deepEqual(atLimit, ['b', 'a']);
});

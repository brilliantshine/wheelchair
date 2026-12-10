'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { makeTemp } = require('../../test-support/run-dir');

const cli = path.resolve(__dirname, '../app/card.js');
test('private comparison commands and legacy result use authenticated separate routes', async () => {
  const dir = await makeTemp('card-comparisons-');
  const file = path.join(dir, 'input.json');
  const seen = [];
  let fail = false;
  const server = http.createServer((req, res) => {
    let body = ''; req.on('data', b => { body += b; }); req.on('end', () => {
      seen.push({ url: req.url, token: req.headers['x-wheelchair-session-token'], body: JSON.parse(body) });
      if (fail) { res.writeHead(503); res.end('{}'); return; }
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(req.url.endsWith('/publish') ? { checkpoint_id: 'cp', accepted: true } : req.url.endsWith('/status') ? { reports: [{ result_id: 'r', publication: { group_id: 'g' } }] } : { id: 'old' }));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const run = (kind, extra = []) => new Promise(resolve => {
    const child = spawn(process.execPath, [cli, kind, file, ...extra], { env: { ...process.env, WHEELCHAIR_SESSION_TOKEN: 'token', WHEELCHAIR_MACHINE_URL: `http://127.0.0.1:${server.address().port}/v1/agent/cards` } });
    let out = '', err = ''; child.stdout.on('data', b => { out += b; }); child.stderr.on('data', b => { err += b; }); child.on('close', code => resolve({ code, out, err }));
  });
  const write = value => fs.writeFile(file, JSON.stringify(value));
  try {
    const publish = { checkpoint_id: 'cp', cohort_id: 'co', reports: [{ result_id: 'r', entries: [{ id: 'e', note: 'note', mockup: null }] }] };
    await write(publish); fail = true;
    const uncertain = await run('publish-comparisons'); assert.equal(uncertain.code, 1); assert.match(uncertain.err, /same command again with the same file/);
    fail = false; const accepted = await run('publish-comparisons'); assert.equal(accepted.code, 0, accepted.err); assert.deepEqual(JSON.parse(accepted.out), { checkpoint_id: 'cp', accepted: true });
    assert.deepEqual(seen[0], seen[1]); assert.deepEqual(seen[1], { url: '/v1/agent/comparisons/publish', token: 'token', body: publish });
    await write({ cohort_id: 'co' }); const status = await run('comparison-status'); assert.equal(status.code, 0, status.err); assert.deepEqual(JSON.parse(status.out), { reports: [{ result_id: 'r', publication: { group_id: 'g' } }] });
    await write({ result_id: 'r', entries: [{ id: 'e', screen: 'Screen', screenshot: { path: '/tmp/s.png' }, mockup: null }] }); assert.equal((await run('intake-comparisons')).code, 0); assert.equal(seen.at(-1).url, '/v1/agent/comparisons/intake');
    const attachment = { version: 1, entries: [{ id: 'e', screen: 'Screen', screenshot: { path: '/tmp/s.png' }, mockup: 42 }] };
    await write({ task: 'T1', outcome: 'done', summary: 'done', comparison: attachment }); const result = await run('result'); assert.equal(result.code, 0, result.err); assert.deepEqual(JSON.parse(result.out), { id: 'old', kind: 'result' }); assert.deepEqual(seen.at(-1).body.comparison, attachment);
    await write({ task: 'T1', outcome: 'done', summary: 'done' }); assert.deepEqual(JSON.parse((await run('result')).out), { id: 'old', kind: 'result' });
    const count = seen.length;
    for (const value of [{ cohort_id: 'co', thread: 'forged' }, { cohort_id: 4 }, { result_id: 'r', entries: Array(101).fill({}) }]) { await write(value); assert.equal((await run(value.entries ? 'intake-comparisons' : 'comparison-status')).code, 1); }
    await fs.writeFile(file, '{'); assert.equal((await run('comparison-status')).code, 1);
    await fs.writeFile(file, ' '.repeat(128 * 1024 + 1)); assert.equal((await run('comparison-status')).code, 1);
    await write({ task: 'T1', outcome: 'done', summary: 'done', comparison: { version: 1, entries: Array(101).fill({}) } }); assert.equal((await run('result')).code, 1);
    assert.equal(seen.length, count);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

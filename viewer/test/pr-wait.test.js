'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { makeTemp } = require('../../test-support/run-dir');

const url = 'https://github.com/owner/repo/pull/1';
const sha = '0123456789abcdef0123456789abcdef01234567';
const script = path.resolve(__dirname, '../app/pr-wait.py');

async function poll(pr) {
  const dir = await makeTemp('pr-wait-');
  const gh = path.join(dir, 'gh');
  await fs.writeFile(gh, `#!/bin/sh\nprintf '%s' '${JSON.stringify(pr)}'\n`, { mode: 0o755 });
  return spawnSync('python3', [script, url, sha, String(Math.floor(Date.now() / 1000))], {
    encoding: 'utf8', timeout: 4000, env: { ...process.env, WC_GH: gh },
  });
}

const base = (overrides = {}) => ({
  state: 'OPEN', mergeStateStatus: 'CLEAN', headRefOid: sha,
  statusCheckRollup: [{ __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'SUCCESS' }],
  ...overrides,
});

for (const [name, pr, expected] of [
  ['clean with a passed check', base(), 'ready'],
  ['dirty', base({ mergeStateStatus: 'DIRTY' }), 'conflicts'],
  ['changed head', base({ headRefOid: 'abcdef0123456789abcdef0123456789abcdef01' }), 'head changed'],
  ['merged', base({ state: 'MERGED' }), 'closed or merged'],
  ['failed check under unstable', base({ mergeStateStatus: 'UNSTABLE', statusCheckRollup: [{ __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'FAILURE' }] }), 'check failed'],
]) {
  test(`poll stops for ${name}`, async () => {
    const result = await poll(pr);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim().split('\n').at(-1), `STOP: ${expected}`);
  });
}

const url2 = 'https://github.com/owner/other/pull/2';
async function pollMany(first, second, age = 0) {
  const dir = await makeTemp('pr-wait-many-');
  const gh = path.join(dir, 'gh');
  await fs.writeFile(gh, `#!/bin/sh\ncase "$3" in\n  '${url}') printf '%s' '${JSON.stringify(first)}' ;;\n  *) printf '%s' '${JSON.stringify(second)}' ;;\nesac\n`, { mode: 0o755 });
  return spawnSync('python3', [script, String(Math.floor(Date.now() / 1000) - age), `${url}@${sha}`, `${url2}@${sha}`], {
    encoding: 'utf8', timeout: 4000, env: { ...process.env, WC_GH: gh },
  });
}

for (const [name, pr, expected] of [
  ['dirty', base({ mergeStateStatus: 'DIRTY' }), 'conflicts'],
  ['behind', base({ mergeStateStatus: 'BEHIND' }), 'behind'],
  ['failed', base({ statusCheckRollup: [{ __typename: 'StatusContext', state: 'FAILURE' }] }), 'check failed'],
  ['closed', base({ state: 'CLOSED' }), 'closed'],
  ['open head changed', base({ headRefOid: 'other' }), 'head changed'],
  ['merged at another commit', base({ state: 'MERGED', headRefOid: 'other' }), 'merged at another commit'],
]) {
  test(`multi-PR stops for ${name} and names the affected URL`, async () => {
    const result = await pollMany(base(), pr);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim().split('\n').at(-1), `STOP: ${url2}: ${expected}`);
  });
}
test('multi-PR waits for all ready or merged', async () => {
  const result = await pollMany(base(), base({ state: 'MERGED' }));
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim().split('\n').at(-1), 'STOP: ready or merged');
  assert.equal(result.stdout.trim().split('\n').length, 3);
});
test('multi-PR respects the shared window even before polling', async () => {
  const result = await pollMany(base(), base(), 1801);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'STOP: time limit');
});

test('a stalled first lookup does not starve a closed second PR', async () => {
  const dir = await makeTemp('pr-wait-timeout-'), gh = path.join(dir, 'gh');
  await fs.writeFile(gh, `#!/bin/sh\ncase "$3" in */1) exec sleep 2;; *) printf '%s' '${JSON.stringify(base({ state: 'CLOSED' }))}';; esac\n`, { mode: 0o755 });
  const result = spawnSync('python3', [script, String(Math.floor(Date.now() / 1000)), `${url}@${sha}`, `${url2}@${sha}`], { encoding: 'utf8', timeout: 4000, env: { ...process.env, WC_GH: gh, WC_PR_WAIT_CALL_TIMEOUT: '0.1' } });
  assert.equal(result.status, 0, result.stderr); assert.match(result.stdout, new RegExp(`STOP: ${url2}: closed`));
});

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

const empty = base({ statusCheckRollup: [] });
const pendingCheck = [{ __typename: 'CheckRun', status: 'IN_PROGRESS' }];
const failedCheck = [{ __typename: 'StatusContext', state: 'FAILURE' }];

async function runCase(flags, prs = [empty], targets = null, setup = null) {
  const dir = await makeTemp('pr-wait-options-');
  if (setup) await setup(dir);
  const gh = path.join(dir, 'gh');
  await fs.writeFile(gh, `#!/bin/sh\ncase "$3" in\n  '${url}') printf '%s' '${JSON.stringify(prs[0])}' ;;\n  *) printf '%s' '${JSON.stringify(prs[1] || prs[0])}' ;;\nesac\n`, { mode: 0o755 });
  const now = String(Math.floor(Date.now() / 1000));
  const args = targets ? [now, ...targets] : [url, sha, now];
  return spawnSync('python3', [script, ...flags(dir), ...args], {
    encoding: 'utf8', timeout: 350, env: { ...process.env, WC_GH: gh },
  });
}
function waits(result) {
  assert.equal(result.error?.code, 'ETIMEDOUT', result.stderr || result.stdout);
  assert.doesNotMatch(result.stdout, /STOP: ready/);
}
function ready(result, multi = false) {
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, multi ? /STOP: ready or merged/ : /STOP: ready/);
}
async function workflow(dir, name = 'ci.yml') {
  const folder = path.join(dir, '.github', 'workflows');
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(path.join(folder, name), 'name: CI');
}

test('default and explicit wait hold empty checks', async () => {
  waits(await runCase(() => []));
  waits(await runCase(d => ['--no-checks-wait', 'wait', '--repo-dir', d]));
});
test('no-wait overrides workflow files and previously seen CI', async () => {
  ready(await runCase(d => ['--no-checks-wait', 'no-wait', '--repo-dir', d, '--ci-seen'], [empty], null, workflow));
});
test('invalid and missing options are rejected', async () => {
  for (const flags of [['--no-checks-wait', 'invalid'], ['--no-checks-wait'], ['--unknown']]) {
    const result = spawnSync('python3', [script, ...flags], { encoding: 'utf8' });
    assert.notEqual(result.status, 0); assert.ok(result.stderr);
  }
});
test('auto waits for yaml workflow files or previously seen CI', async () => {
  for (const name of ['ci.yml', 'build.YAML']) {
    waits(await runCase(d => ['--no-checks-wait', 'auto', '--repo-dir', d], [empty], null, d => workflow(d, name)));
  }
  waits(await runCase(d => ['--no-checks-wait', 'auto', '--repo-dir', d, '--ci-seen']));
});
test('auto skips missing, empty, unrelated, hidden and directory entries', async () => {
  for (const entry of ['missing', 'empty', 'README.md', '.ci.yml', 'sub.yml']) {
    ready(await runCase(d => ['--no-checks-wait', 'auto', '--repo-dir', d], [empty], null, async d => {
      if (entry === 'missing') return;
      const folder = path.join(d, '.github', 'workflows');
      await fs.mkdir(folder, { recursive: true });
      if (entry === 'sub.yml') await fs.mkdir(path.join(folder, entry));
      else if (entry !== 'empty') await fs.writeFile(path.join(folder, entry), 'x');
    }));
  }
});
test('multi auto decides independently for workflow and seen CI repos', async () => {
  const targets = [`${url}@${sha}@ci`, `${url2}@${sha}@plain`];
  for (const seen of [false, true]) {
    const flags = d => ['--no-checks-wait', 'auto', '--repo-dir', d, ...(seen ? ['--ci-seen-repos', ',ci,,'] : [])];
    const setup = seen ? null : d => workflow(path.join(d, 'ci'));
    waits(await runCase(flags, [empty, empty], targets, setup));
    ready(await runCase(flags, [base(), empty], targets, setup), true);
    ready(await runCase(d => ['--no-checks-wait', 'no-wait', '--repo-dir', d, '--ci-seen-repos', 'ci'], [empty, empty], targets, setup), true);
  }
});
test('multi auto without alias waits and malformed targets fail', async () => {
  waits(await runCase(() => ['--no-checks-wait', 'auto'], [empty, empty], [`${url}@${sha}`, `${url2}@${sha}@plain`]));
  for (const target of [`@${sha}`, `${url}@`, `${url}@${sha}@`, `${url}@${sha}@a@b`]) {
    const result = spawnSync('python3', [script, '0', target], { encoding: 'utf8' });
    assert.notEqual(result.status, 0, target); assert.ok(result.stderr);
  }
});
test('open CLEAN and HAS_HOOKS do not become ready with pending or failed checks', async () => {
  for (const mergeStateStatus of ['CLEAN', 'HAS_HOOKS']) {
    for (const checks of [pendingCheck, failedCheck]) {
      const pr = base({ mergeStateStatus, statusCheckRollup: checks });
      for (const targets of [null, [`${url}@${sha}@a`, `${url2}@${sha}@b`]]) {
        const result = await runCase(() => ['--no-checks-wait', 'no-wait'], [pr, base()], targets);
        assert.doesNotMatch(result.stdout, /STOP: ready/);
        if (checks === pendingCheck) waits(result);
        else assert.match(result.stdout, /STOP: .*check failed/);
      }
    }
  }
});
test('merged PRs remain exempt from pending and failed checks', async () => {
  for (const checks of [pendingCheck, failedCheck]) {
    const pr = base({ state: 'MERGED', statusCheckRollup: checks });
    const single = await runCase(() => [], [pr]);
    assert.equal(single.status, 0); assert.match(single.stdout, /STOP: closed or merged/);
    ready(await runCase(() => [], [pr, base()], [`${url}@${sha}@a`, `${url2}@${sha}@b`]), true);
  }
});

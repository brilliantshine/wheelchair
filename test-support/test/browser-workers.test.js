'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makeTempSync } = require('../run-dir');
const { chooseWorkers, liveOthers, register, unregister, workersDir, decide } = require('../browser-workers');

test('worker count depends on full runs and CPUs', () => {
  for (const [cpus, expected] of [[16, 6], [32, 6], [8, 4], [4, 2], [2, 2], [1, 2]])
    assert.equal(chooseWorkers({ full: true, others: 0, cpus }), expected);
  for (const [others, expected] of [[1, 3], [2, 2], [3, 2], [8, 2]])
    assert.equal(chooseWorkers({ full: true, others, cpus: 16 }), expected);
  for (const others of [0, 1, 2])
    assert.equal(chooseWorkers({ full: false, others, cpus: 16 }), 2);
});

test('stale entries are ignored and removed', () => {
  const dir = makeTempSync('browser-workers-');
  const stale = path.join(dir, '2147483647');
  fs.writeFileSync(stale, '');
  assert.equal(liveOthers(dir, process.pid), 0);
  assert.equal(fs.existsSync(stale), false);
});

test('live entries count except for own pid', () => {
  const dir = makeTempSync('browser-workers-');
  register(dir, process.pid);
  assert.equal(liveOthers(dir, process.pid), 0);
  assert.equal(liveOthers(dir, 0), 1);
});

test('register and unregister create and remove the pid file', () => {
  const dir = makeTempSync('browser-workers-');
  const file = path.join(dir, String(process.pid));
  register(dir, process.pid);
  assert.equal(fs.existsSync(file), true);
  unregister(dir, process.pid);
  assert.equal(fs.existsSync(file), false);
});


test('default workers directory is stable across TMPDIR on POSIX', { skip: process.platform === 'win32' }, () => {
  const oldTmp = process.env.TMPDIR;
  const oldDir = process.env.WHEELCHAIR_BROWSER_WORKERS_DIR;
  try {
    delete process.env.WHEELCHAIR_BROWSER_WORKERS_DIR;
    const expected = path.join('/tmp', typeof process.getuid === 'function'
      ? 'wheelchair-browser-tests-' + process.getuid() : 'wheelchair-browser-tests');
    process.env.TMPDIR = '/tmp/first';
    assert.equal(workersDir(), expected);
    process.env.TMPDIR = '/tmp/second';
    assert.equal(workersDir(), expected);
  } finally {
    restoreEnv('TMPDIR', oldTmp);
    restoreEnv('WHEELCHAIR_BROWSER_WORKERS_DIR', oldDir);
  }
});

function restoreEnv(key, value) {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

test('decide coordinates in a safe directory and falls back for unsafe directories', () => {
  const root = makeTempSync('browser-workers-decide-');
  const oldFull = process.env.WHEELCHAIR_FULL_RUN;
  const oldWorkers = process.env.WHEELCHAIR_BROWSER_WORKERS;
  const oldDir = process.env.WHEELCHAIR_BROWSER_WORKERS_DIR;
  const run = dir => {
    process.env.WHEELCHAIR_FULL_RUN = '1';
    delete process.env.WHEELCHAIR_BROWSER_WORKERS;
    process.env.WHEELCHAIR_BROWSER_WORKERS_DIR = dir;
    return decide();
  };
  try {
    const safe = path.join(root, 'safe');
    run(safe);
    assert.equal(fs.existsSync(path.join(safe, String(process.pid))), true);
    assert.equal(fs.statSync(safe).mode & 0o777, 0o700);
    const link = path.join(root, 'link');
    fs.symlinkSync(safe, link, 'dir');
    assert.equal(run(link), 2);
    assert.equal(process.env.WHEELCHAIR_BROWSER_WORKERS, '2');
  } finally {
    restoreEnv('WHEELCHAIR_FULL_RUN', oldFull);
    restoreEnv('WHEELCHAIR_BROWSER_WORKERS', oldWorkers);
    restoreEnv('WHEELCHAIR_BROWSER_WORKERS_DIR', oldDir);
  }
});

test('decide falls back when an owned directory cannot be read', {
  skip: process.platform === 'win32' || (typeof process.getuid === 'function' && process.getuid() === 0),
}, () => {
  const dir = makeTempSync('browser-workers-unreadable-');
  const oldFull = process.env.WHEELCHAIR_FULL_RUN;
  const oldWorkers = process.env.WHEELCHAIR_BROWSER_WORKERS;
  const oldDir = process.env.WHEELCHAIR_BROWSER_WORKERS_DIR;
  try {
    fs.chmodSync(dir, 0o000);
    process.env.WHEELCHAIR_FULL_RUN = '1';
    delete process.env.WHEELCHAIR_BROWSER_WORKERS;
    process.env.WHEELCHAIR_BROWSER_WORKERS_DIR = dir;
    assert.equal(decide(), 2);
  } finally {
    fs.chmodSync(dir, 0o700);
    restoreEnv('WHEELCHAIR_FULL_RUN', oldFull);
    restoreEnv('WHEELCHAIR_BROWSER_WORKERS', oldWorkers);
    restoreEnv('WHEELCHAIR_BROWSER_WORKERS_DIR', oldDir);
  }
});

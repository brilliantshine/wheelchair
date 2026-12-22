'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const helper = require('../run-dir');
const ownership = require('../process-ownership');

function waitForFile(file, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const poll = () => {
      if (fs.existsSync(file)) return resolve();
      if (Date.now() >= deadline) return reject(new Error(`timed out waiting for ${file}`));
      setTimeout(poll, 5);
    };
    poll();
  });
}

test('anchor gate keeps payload stopped until the supervisor releases it', async () => {
  const root = helper.makeTempSync('gate-poll-');
  const gateFile = path.join(root, 'gate');
  const anchorFile = path.join(root, 'anchor');
  const markerFile = path.join(root, 'payload');
  const spec = ownership.buildAnchoredSpawn('/bin/sh', ['-c', `echo ran > ${JSON.stringify(markerFile)}`], {
    gateFile,
    anchorFile,
    anchorSecs: 30,
  });
  const child = spawn(spec.command, spec.args, { detached: true, stdio: 'ignore' });
  const close = new Promise(resolve => child.once('close', resolve));
  try {
    await waitForFile(anchorFile);
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(fs.existsSync(markerFile), false, 'payload must remain behind the gate');
    ownership.releaseGate(gateFile);
    await waitForFile(markerFile);
    const code = await close;
    assert.equal(code, 0);
  } finally {
    try { process.kill(-child.pid, 'SIGKILL'); } catch {}
  }
});

test('anchor gate keeps the five-second timeout and skips payload when unreleased', async () => {
  const root = helper.makeTempSync('gate-timeout-');
  const gateFile = path.join(root, 'gate');
  const anchorFile = path.join(root, 'anchor');
  const markerFile = path.join(root, 'payload');
  const spec = ownership.buildAnchoredSpawn('/bin/sh', ['-c', `echo ran > ${JSON.stringify(markerFile)}`], {
    gateFile,
    anchorFile,
    anchorSecs: 30,
  });
  const started = Date.now();
  const child = spawn(spec.command, spec.args, { detached: true, stdio: 'ignore' });
  const close = new Promise(resolve => child.once('close', resolve));
  try {
    await waitForFile(anchorFile);
    const anchorPid = Number(fs.readFileSync(anchorFile, 'utf8').trim());
    const code = await close;
    const elapsed = Date.now() - started;
    assert.equal(code, 1);
    assert.ok(elapsed >= 4500 && elapsed < 10000, `expected ~5s timeout, got ${elapsed}ms`);
    assert.equal(fs.existsSync(markerFile), false, 'timed-out gate must skip payload');
    assert.equal(ownership.isStopped(anchorPid), true, 'timed-out gate must kill its anchor');
  } finally {
    try { process.kill(-child.pid, 'SIGKILL'); } catch {}
  }
});

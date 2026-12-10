'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeTemp } = require('../../test-support/run-dir');
const { openUploadSource } = require('../lib/upload-source');

test('authorizes the opened descriptor within the authenticated scope', async () => {
  const root = await makeTemp('upload-source-');
  const state = path.join(root, 'state'), project = path.join(state, 'worktrees', 'mine');
  const home = path.join(root, 'home');
  await fs.mkdir(project, { recursive: true });
  await fs.mkdir(home, { recursive: true });
  const source = path.join(project, 'report.png');
  await fs.writeFile(source, 'original');
  const options = { stateDir: state, homeDir: home, environment: {}, sessionRoots: [project], allowedRoots: [project], image: true, sourcePath: source };
  const opened = await openUploadSource(options);
  await fs.rename(source, `${source}.old`);
  await fs.writeFile(source, 'replacement');
  assert.equal(await opened.handle.readFile('utf8'), 'original');
  await opened.handle.close();
  await assert.rejects(openUploadSource({ ...options, allowedRoots: [home] }), /source refused/);
  await assert.rejects(openUploadSource({ ...options, image: true, sourcePath: path.join(project, 'report.txt') }), /source refused/);
});

test('denies state, credentials, symlink and hardlink aliases; permits exact capture', async () => {
  const root = await makeTemp('upload-source-');
  const state = path.join(root, 'state'), home = path.join(root, 'home'), project = path.join(root, 'project');
  await Promise.all([fs.mkdir(path.join(state, 'screens'), { recursive: true }), fs.mkdir(path.join(home, '.codex'), { recursive: true }), fs.mkdir(project, { recursive: true })]);
  const capture = path.join(state, 'screens', 'capture.png'), secret = path.join(home, '.codex', 'auth.json');
  await fs.writeFile(capture, 'image'); await fs.writeFile(secret, 'dummy');
  const captureStat = await fs.stat(capture, { bigint: true });
  const record = { path: await fs.realpath(capture), dev: String(captureStat.dev), ino: String(captureStat.ino) };
  const opts = { stateDir: state, homeDir: home, environment: {}, sessionRoots: [], sourcePath: capture, captureRecords: [record] };
  const opened = await openUploadSource(opts); await opened.handle.close();
  await assert.rejects(openUploadSource({ ...opts, captureRecords: [] }), /source refused/);
  await assert.rejects(openUploadSource({ ...opts, captureRecords: [{ ...record, ino: '0' }] }), /source refused/);
  await assert.rejects(openUploadSource({ ...opts, sourcePath: secret }), /source refused/);
  const sym = path.join(project, 'link'); await fs.symlink(secret, sym);
  await assert.rejects(openUploadSource({ ...opts, sourcePath: sym }), /source refused/);
  const hard = path.join(project, 'hard'); await fs.link(secret, hard);
  await assert.rejects(openUploadSource({ ...opts, sourcePath: hard }), /source refused/);
  await assert.rejects(openUploadSource({ ...opts, sourcePath: project }), /source refused/);
});

test('protects every default and named account and configured credential across callers', async () => {
  const root = await makeTemp('upload-source-');
  const state = path.join(root, 'state'), home = path.join(root, 'home'), project = path.join(root, 'project');
  await Promise.all([fs.mkdir(state), fs.mkdir(home), fs.mkdir(project)]);
  const containers = ['.codex', '.claude', '.kimi-code', '.pi/agent', '.gemini', '.wheelchair/accounts/other'];
  const opts = { stateDir: state, homeDir: home, environment: {}, sessionRoots: [project] };
  for (const name of containers) {
    const dir = path.join(home, name); await fs.mkdir(dir, { recursive: true });
    const sourcePath = path.join(dir, 'dummy'); await fs.writeFile(sourcePath, 'dummy');
    await assert.rejects(openUploadSource({ ...opts, sourcePath }), { message: 'source refused', status: 422 });
  }
  const configured = path.join(root, 'configured'); await fs.writeFile(configured, 'dummy');
  await assert.rejects(openUploadSource({ ...opts, sourcePath: configured, credentialPaths: [configured] }), /source refused/);
  const custom = path.join(root, 'custom'); await fs.mkdir(custom); const customFile = path.join(custom, 'auth'); await fs.writeFile(customFile, 'dummy');
  await assert.rejects(openUploadSource({ ...opts, sourcePath: customFile, environment: { CODEX_HOME: custom } }), /source refused/);
  const report = path.join(project, 'report.txt'); await fs.writeFile(report, 'report');
  const opened = await openUploadSource({ ...opts, sourcePath: report, allowedRoots: [project] }); await opened.handle.close();
  await assert.rejects(openUploadSource({ ...opts, sourcePath: report, maxBytes: 2 }), /source refused/);
  const outside = path.join(root, 'outside'); await fs.writeFile(outside, 'outside');
  const link = path.join(project, 'outside-link'); await fs.symlink(outside, link);
  await assert.rejects(openUploadSource({ ...opts, sourcePath: link, allowedRoots: [project] }), /source refused/);
});

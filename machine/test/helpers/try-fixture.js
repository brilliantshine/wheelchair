'use strict';
// Shared test fixture helpers for machine/test/try*.test.js.
// Keep service instances independent of the host's WSL and interop setup.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { TryService } = require('../../lib/try');
const { makeTemp } = require('../../../test-support/run-dir');

const noWsl = { procRoot: path.resolve(__dirname, '..'), etcRoot: path.resolve(__dirname, '..'), runRoot: path.resolve(__dirname, '..') };
const service = new TryService({ stateDir: '/tmp/state', root: '/tmp/root', projects: async () => ({ checked: { ok: true } }) });

let templateRepoPromise = null;
function getTemplateRepo() {
  if (!templateRepoPromise) {
    templateRepoPromise = (async () => {
      const root = await makeTemp('try-template-');
      const repo = path.join(root, 'repo');
      await fs.mkdir(repo);
      const git = (...args) => {
        const r = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8' });
        assert.equal(r.status, 0, r.stderr);
        return r.stdout.trim();
      };
      git('init', '-b', 'main');
      git('config', 'user.email', 'test@example.com');
      git('config', 'user.name', 'Test');
      await fs.writeFile(path.join(repo, 'file'), 'base\n');
      git('add', 'file');
      git('commit', '-m', 'base');
      git('switch', '-c', 'wc/0123456789ab');
      await fs.writeFile(path.join(repo, 'file'), 'thread\n');
      git('commit', '-am', 'thread');
      git('switch', 'main');
      return repo;
    })();
  }
  return templateRepoPromise;
}

async function copyTemplateRepo(dest) {
  const src = await getTemplateRepo();
  await fs.cp(src, dest, { recursive: true });
}

async function tryFixture({ withAgent = false } = {}) {
  const root = await makeTemp('try-fixture-');
  const repo = path.join(root, 'repo');
  await copyTemplateRepo(repo);
  const git = (...args) => {
    const r = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  let agent = null;
  let agentGit = () => { throw new Error('tryFixture({ withAgent: true }) is required to use agentGit'); };
  if (withAgent) {
    agent = path.join(root, 'agent');
    git('worktree', 'add', agent, 'wc/0123456789ab');
    agentGit = (...args) => {
      const r = spawnSync('git', ['-C', agent, ...args], { encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trim();
    };
  }
  const instance = new TryService({ stateDir: path.join(root, 'state'), root: path.join(root, 'wheelchair'), projects: async () => ({ checked: { ok: true } }) });
  const request = { action: 'try', project: repo, thread_id: '0123456789ab' };
  const done = async () => {
    const real = instance.folder(repo);
    for (let i = 0; i < 1000 && instance.lockState(real).held; i++) await new Promise(resolve => setTimeout(resolve, 10));
    if (instance.lockState(real).held) throw new Error('switch did not finish');
    const first = await instance.handle({ ...request, action: 'status' });
    if (first.state !== 'busy') return first;
    for (let i = 0; i < 200; i++) {
      await new Promise(resolve => setTimeout(resolve, 10));
      const status = await instance.handle({ ...request, action: 'status' });
      if (status.state !== 'busy') return status;
    }
    throw new Error('switch did not finish');
  };
  return { root, repo, agent, git, agentGit, instance, request, done };
}

module.exports = { noWsl, service, copyTemplateRepo, tryFixture };

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const settings = require('../app/settings.js');
const views = require('../app/views.js');
const sessions = require('../app/sessions.js');
const Module = require('node:module');
const servicePath = require.resolve('../../machine/service.js');
const serviceModule = new Module(servicePath, module);
serviceModule.filename = servicePath;
serviceModule.paths = Module._nodeModulePaths(path.dirname(servicePath));
serviceModule._compile(require('node:fs').readFileSync(servicePath, 'utf8') + '\nmodule.exports.composeRolePrompt = composeRolePrompt;', servicePath);
const { composeRolePrompt } = serviceModule.exports;
const { api, setup, close, thread, machinePost } = require('./helpers/app.js');

const put = (c, url, body) => api(c, url, { method: 'PUT', body });
test('verification settings normalize and resolve overrides', () => {
  assert.deepEqual(settings.VERIFICATION_LEVELS, ['full', 'quick', 'skip']);
  const value = settings.normalize({ project_verification: { a: 'quick', b: 'skip', c: 'full', d: 'bad', '': 'skip' } });
  assert.deepEqual(value.project_verification, { a: 'quick', b: 'skip' });
  assert.equal(settings.projectVerificationFor(value, 'c'), 'full');
  assert.equal(settings.effectiveVerification({ project: 'a', verification: 'full' }, value), 'full');
  assert.equal(settings.effectiveVerification({ project: 'a', verification: 'invalid' }, value), 'quick');
  assert.equal(settings.effectiveVerification(null, null), 'full');
});

test('role layers reach rendered lead and sub-lead prompts only for lighter levels', () => {
  const config = settings.defaults();
  for (const role of ['lead', 'sub-lead', 'verifier']) for (const verification of ['full', 'quick', 'skip', undefined]) {
    const layers = settings.roleLayers(config, role, '/p', null, null, false, { verification }).text;
    const prompt = composeRolePrompt({ role, role_layers: layers });
    const line = `Verification level for this thread: ${verification}.`;
    assert.equal(layers.includes(line), role !== 'verifier' && ['quick', 'skip'].includes(verification));
    assert.equal(prompt.includes(line), layers.includes(line));
  }
});

test('settings, creation, overrides and chat expose verification state', async () => {
  const c = await setup();
  try {
    for (const body of [{ project: '', verification: 'quick' }, { project: '/p', verification: 'bad' }, { project: 2, verification: 'skip' }]) assert.equal((await put(c, '/settings/project-verification', body)).status, 400);
    await put(c, '/settings/project-verification', { project: '/p', verification: 'quick' });
    await put(c, '/settings/project-verification', { project: '/tmp/project', verification: 'skip' });
    assert.deepEqual((await api(c, '/settings')).body.project_verification, { '/p': 'quick', '/tmp/project': 'skip' });
    assert.deepEqual((await api(c, '/new-thread')).body.project_verification, { '/p': 'quick', '/tmp/project': 'skip' });
    assert.deepEqual((await put(c, '/settings/project-verification', { project: '/p', verification: 'full' })).body.project_verification, { '/tmp/project': 'skip' });
    for (const verification of ['full', 'quick', 'skip', '', null]) {
      const made = await api(c, '/threads', { method: 'POST', body: { project: '/tmp/project', stub: true, message: 'saved', verification } });
      assert.equal(made.status, 201); assert.equal(made.body.verification, verification || null);
    }
    assert.equal((await api(c, '/threads', { method: 'POST', body: { project: '/tmp/project', stub: true, message: 'saved', verification: 'bad' } })).status, 400);
    const made = await thread(c, { verification: 'quick' });
    assert.equal(made.verification, 'quick');
    const url = `/threads/${made.id}/verification`;
    assert.equal((await put(c, url, { verification: 'bad' })).status, 400);
    assert.equal((await put(c, '/threads/missing/verification', { verification: 'full' })).status, 404);
    assert.deepEqual((await put(c, url, { verification: '' })).body, { verification: null, project_verification: 'skip', effective_verification: 'skip', verification_locked: false });
    const chat = (await api(c, `/threads/${made.id}/chat`)).body.thread;
    assert.equal(chat.verification, null); assert.equal(chat.project_verification, 'skip'); assert.equal(chat.effective_verification, 'skip'); assert.equal(chat.verification_locked, false);
    assert.equal(await views.readStatus({ worktree: '/tmp', last_status: 'implementing' }), 'implementing');
    assert.equal((await put(c, url, { verification: 'full' })).body.effective_verification, 'full');
  } finally { await close(c); }
});

test('thread guards and notices use live sessions and status', async () => {
  const c = await setup();
  try {
    const made = await thread(c);
    const file = path.join(c.state, 'threads', `${made.id}.json`);
    const original = JSON.parse(await fs.readFile(file));
    original.sessions = [{ name: 'lead-test', role: 'lead', live: true, ready: false }, { name: 'sub-test', role: 'sub-lead', live: true, ready: false }];
    original.last_status = 'implementing';
    const write = value => fs.writeFile(file, JSON.stringify(value));
    const url = `/threads/${made.id}/verification`;
    await write(original);
    assert.equal((await put(c, url, { verification: 'quick' })).status, 200);
    let saved = JSON.parse(await fs.readFile(file));
    for (const name of ['lead-test', 'sub-test']) {
      assert.equal(saved.queues[name][0].text, '[wc:from app] Verification level changed to quick (override).');
      assert.equal(saved.queues[name][0].source, 'app');
    }
    assert.equal((await api(c, `/threads/${made.id}/chat`)).body.queued, 0);
    await put(c, url, { verification: 'quick' });
    saved = JSON.parse(await fs.readFile(file)); assert.equal(saved.queues['lead-test'].length, 1);
    for (const patch of [{ archived: true }, { handed_off: { at: 'x' } }, { last_status: 'verifying' }, { sessions: [...original.sessions, { name: 'v', role: 'verifier', live: true }] }]) {
      await write({ ...original, ...patch });
      assert.equal((await put(c, url, { verification: 'skip' })).status, 422);
      assert.equal((await api(c, `/threads/${made.id}/chat`)).body.thread.verification_locked, true);
    }
  } finally { await close(c); }
});

test('session list returns effective verification', async () => {
  const c = await setup();
  try {
    await put(c, '/settings/project-verification', { project: '/tmp/project', verification: 'quick' });
    const made = await thread(c);
    const result = await machinePost(c, '/machine/session', { action: 'list', calling_session: made.sessions[0].name });
    assert.equal(result.status, 200);
    assert.equal(result.body.verification, 'quick');
  } finally { await close(c); }
});

test('wc session list retains the verification field in compact output', async () => {
  const http = require('node:http');
  const { spawn } = require('node:child_process');
  const server = http.createServer(async (req, res) => { for await (const _ of req); res.end(JSON.stringify({ sessions: [], review_families: 'both', verification: 'skip' })); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const output = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [path.resolve(__dirname, '../app/wc.js'), 'session', 'list'], { env: { ...process.env, WHEELCHAIR_MACHINE_URL: `http://127.0.0.1:${server.address().port}`, WHEELCHAIR_SESSION_TOKEN: 'test' } });
      let text = ''; child.stdout.on('data', chunk => { text += chunk; }); child.on('error', reject);
      child.on('close', code => code ? reject(new Error(`exit ${code}`)) : resolve(JSON.parse(text)));
    });
    assert.equal(output.verification, 'skip');
  } finally { await new Promise(resolve => server.close(resolve)); }
});

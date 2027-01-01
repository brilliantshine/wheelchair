'use strict';
const board = require('./linear-board');

async function setup(t, options) {
  const ctx = await board.linkedSetup(t, options);
  clearInterval(ctx.hub.linearTimer);
  if (ctx.hub.linearPromise) await ctx.hub.linearPromise;
  return ctx;
}
async function idea(ctx, id, extra = {}) {
  return board.thread(ctx, id, { stub: true, title: id, context: 'Idea text', stub_attachments: [], ...extra });
}
async function key(ctx) { return (await ctx.hub.linearBoard.project(board.project)).key; }
async function job(ctx) { return ctx.hub.linearSetup.store.get(await key(ctx)); }
async function edit(ctx, fn) { return ctx.hub.linearSetup.store.change(await key(ctx), fn); }
async function start(ctx) { return ctx.hub.linearSetup.start(board.project); }
async function signIn(ctx) {
  const startAuth = await ctx.signin('sign-in', { project: { machine: 'hub', path: '/project' }, client_id: 'invented-client', from: null, waiting: 0 });
  const response = await fetch(startAuth.url, { redirect: 'manual' });
  const redirect = new URL(response.headers.get('location'));
  return ctx.signin('return', { state: redirect.searchParams.get('state'), code: redirect.searchParams.get('code') });
}

module.exports = { ...board, setup, idea, key, job, edit, start, signIn };

async function checkAppend(hub, id, addCard) {
  const assert = require('node:assert/strict');
  const append = require('../../app/stub-append').append;
  const note = { title: 'Source idea', date: '2026-01-02', text: 'A distinct note', label: 'Added from', source: 'source-idea' };
  await append(hub, id, note); await append(hub, id, note);
  const appended = await hub.thread(id);
  assert.equal(appended.context.split('A distinct note').length - 1, 1);
  assert.deepEqual(appended.merged_from, ['source-idea']);
  await assert.rejects(append(hub, id, { ...note, source: 'other', text: 'sk-' + 'ABcde12345'.repeat(3) }), error => error.credential === true);
  assert.equal((await hub.thread(id)).context, appended.context);
  appended.context += '\n\n[attached: /invented/file.txt]';
  appended.stub_attachments = ['/invented/file.txt']; await hub.save(appended);
  await append(hub, id, { ...note, source: 'another-source', text: 'Extra note\n[attached: /not-a-file]'  });
  const current = await hub.thread(id);
  const parsed = require('../../app/threads').stubParts(current);
  assert.deepEqual(parsed.attachments, ['/invented/file.txt']);
  assert.match(parsed.text, /Extra note/);
  assert(current.context.indexOf('Extra note') < current.context.indexOf('[attached:'));
  for (const [change, message] of [
    [{ _proposal: { parent: 'missing', proposal: 'pending' } }, 'this follow-up is not yet available'],
    [{ handed_off: true }, 'handed off'],
    [{ package_of: 'package' }, 'package parts are managed by the coordinator'],
    [{ sessions: [{ role: 'lead' }] }, 'this thread is not an unopened stub']
  ]) {
    const before = await hub.thread(id);
    await hub.save({ ...before, ...change });
    await assert.rejects(append(hub, id, { ...note, source: 'guard-test' }), { status: 409, message });
    await hub.save(before);
  }
  const credential = 'sk-' + 'ABcde12345'.repeat(3);
  const addition = await addCard(credential);
  assert.equal(addition.status, 202);
  assert((await hub.thread(id)).context.includes(credential));
  await append(hub, id, { ...note, source: 'safe-after-credential', text: 'Safe addition' });
  assert.match((await hub.thread(id)).context, /Safe addition/);
}
module.exports.checkAppend = checkAppend;

async function browserServer(t, ctx) {
  const stateDir = ctx.hub.stateDir;
  await ctx.hub.close();
  const server = await require('./server').startServer({ stateDir, env: { WHEELCHAIR_LINEAR_TEST_URL: ctx.fake.url, WHEELCHAIR_LINEAR_TICK_MS: '600000' } });
  t.after(() => server.stop());
  const signIn = await fetch(`${server.url}/?token=${encodeURIComponent(server.token)}`, { redirect: 'manual' });
  const cookie = signIn.headers.get('set-cookie').split(';')[0];
  async function route(path, { method = 'GET', body } = {}) {
    const headers = { cookie, origin: new URL(server.url).origin };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await fetch(`${server.url}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  }
  return { server, route };
}
module.exports.browserServer = browserServer;

function holdBoardRead() {
  const boards = require('../../app/boards');
  const original = boards.getLocalBoard;
  let captured, resume;
  const read = new Promise(resolve => { captured = resolve; });
  const held = new Promise(resolve => { resume = resolve; });
  const release = () => { boards.getLocalBoard = original; resume(); };
  boards.getLocalBoard = async (...args) => {
    boards.getLocalBoard = original;
    try { const snapshot = await original(...args); captured(); await held; return snapshot; }
    catch (error) { captured(); throw error; }
  };
  return { read: board.deadline(read), release };
}
module.exports.holdBoardRead = holdBoardRead;

async function propose(ctx, proposals) {
  const saved = await start(ctx);
  const result = await ctx.hub.linearSetup.saveProposals({ ...board.project, id: saved.id,
    rows: proposals.map(row => ({ reason: 'Reviewed', ...row })) });
  if (result.rows.some(row => !row.saved)) throw new Error(JSON.stringify(result.rows));
  const current = await job(ctx);
  await ctx.hub.linearSetup.approve({ ...board.project, id: saved.id, rev: current.rev });
  return saved;
}
async function drive(ctx, condition) {
  const end = Date.now() + 5000;
  while (Date.now() < end) {
    ctx.hub.linear.tick();
    await ctx.hub.linearBoard.sync.tick();
    await ctx.hub.linearSetup.tick();
    const current = await job(ctx);
    if (await condition(current)) return current;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('setup condition not reached');
}
module.exports.propose = propose;
module.exports.drive = drive;

async function restart(t, ctx, held, beforeInit) {
  const old = ctx.hub, dir = old.stateDir, now = old.now;
  const closing = old.close();
  if (held) held.release();
  await closing;
  const { Hub } = require('../../app/hub');
  const hub = new Hub({ stateDir: dir, origins: { loopback: board.ORIGIN }, codeVersion: old.codeVersion, now, linearTickInterval: 600000 });
  hub.linear.baseUrl = ctx.fake.url;
  hub.linear.attempts.client.baseUrl = ctx.fake.url;
  ctx.hub = hub;
  if (beforeInit) beforeInit(hub);
  t.after(() => hub.close());
  await hub.init();
  clearInterval(hub.linearTimer);
  if (hub.linearPromise) await hub.linearPromise;
}
module.exports.restart = restart;

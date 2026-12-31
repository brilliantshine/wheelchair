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
module.exports = { ...board, setup, idea, key, job, edit, start };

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
}
module.exports.checkAppend = checkAppend;

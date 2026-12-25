'use strict';
const fs = require('node:fs');
const path = require('node:path');

const saveTitle = 'Scene(s) Have Been Modified';
function hasSave(windows) {
  return windows.some(w => w.class === '#32770' && w.title === saveTitle);
}
async function cancelSave(deps, identity) {
  const { windows } = await deps.prompt(identity);
  if (!hasSave(windows) || await deps.drive('ping', '', 2000)) return false;
  const after = await deps.prompt(identity, true);
  check(!hasSave(after.windows), 'save prompt dismissed', after);
  return true;
}
class NotCovered extends Error {}
function check(condition, message, detail) {
  if (!condition) throw new Error(`${message}: ${JSON.stringify(detail)}`);
}
function context(deps) {
  const { clock, timeoutMs = 540000 } = deps;
  const started = clock.now(), deadline = started + timeoutMs;
  const log = message => console.log(`[${new Date(clock.now()).toISOString()}] ${message}`);
  const remaining = description => {
    const ms = deadline - clock.now();
    if (ms <= 0) throw new Error(`timed out waiting for ${description} after ${(clock.now() - started) / 1000}s`);
    return ms;
  };
  const sleep = async (ms, description) => { await clock.sleep(Math.min(ms, remaining(description))); remaining(description); };
  return { log, remaining, sleep };
}
async function oneEditor(deps, pid, created) {
  const found = await deps.discover();
  check(!found.ambiguous && found.editor && found.editor.pid === pid && (!created || found.editor.created === created) && !found.batch.length, 'exactly one matching main editor', found);
  return found.editor;
}
async function openEditor(deps, ctx) {
  const started = deps.clock.now();
  let result = await deps.win('editor');
  check(['starting', 'open'].includes(result.state) && result.owned && result.pid, 'editor starts owned', result);
  const pid = result.pid;
  let original;
  ctx.log(`editor ${result.state}, owned, pid ${pid}`);
  while (true) {
    if (deps.clock.now() >= started + deps.timeoutMs) {
      throw new NotCovered(`editor startup limit; windows: ${JSON.stringify((await deps.prompt(original)).windows)}`);
    }
    const identity = await oneEditor(deps, pid, original?.created);
    original ||= identity;
    if (result.state === 'open') {
      const answer = await deps.drive('ping', '', Math.min(5000, ctx.remaining('driver ping')));
      if (answer) {
        check(answer.pid === pid, 'driver answers from owned editor', answer);
        ctx.log(`editor open and driver answered after ${(deps.clock.now() - started) / 1000}s`);
        return identity;
      }
      const windows = await deps.prompt(identity);
      if (hasSave(windows.windows)) throw new Error('save prompt during startup');
      if (deps.clock.now() + 1000 >= started + deps.timeoutMs) throw new NotCovered(`driver silent; windows: ${JSON.stringify(windows.windows)}`);
      await ctx.sleep(1000, 'driver ping');
      continue;
    }
    check(result.state === 'starting' && result.owned && result.pid === pid, 'editor remains starting with same pid', result);
    ctx.log(`editor starting after ${(deps.clock.now() - started) / 1000}s, pid ${pid}`);
    if (deps.clock.now() + 5000 >= started + deps.timeoutMs) {
      await deps.clock.sleep(Math.max(0, started + deps.timeoutMs - deps.clock.now()));
      await deps.prompt(identity);
      throw new Error('editor still starting at the limit');
    }
    await ctx.sleep(5000, 'editor open');
    result = await deps.win('editor');
    check(result.owned && result.pid === pid && ['starting', 'open'].includes(result.state), 'same editor on repeat', result);
  }
}
async function closeEditor(deps, ctx, identity) {
  const pid = identity.pid;
  const started = deps.clock.now();
  let close = await deps.win('editor', '--close');
  let retry = deps.clock.now() + 3000;
  check(['starting', 'open', 'absent', 'blocked'].includes(close.state), 'close requested', close);
  ctx.log(`close requested: ${JSON.stringify(close)}`);
  const end = Math.min(started + 90000, started + ctx.remaining('editor exit'));
  while (deps.clock.now() < end) {
    const status = await deps.win('editor', '--status');
    const found = await deps.discover();
    check(!found.ambiguous && !found.batch.length && (!found.editor || (found.editor.pid === pid && found.editor.created === identity.created)), 'no duplicate editor while closing', found);
    if (status.state === 'absent' && !found.editor) {
      ctx.log(`editor exited after ${(deps.clock.now() - started) / 1000}s`);
      return;
    }
    check(['starting', 'open', 'blocked', 'absent'].includes(status.state), 'editor close status', status);
    if (found.editor && close.state === 'blocked' && deps.clock.now() >= retry) {
      close = await deps.win('editor', '--close');
      ctx.log(`close retry: ${JSON.stringify(close)}`);
      retry = deps.clock.now() + 3000;
    }
    await deps.clock.sleep(Math.max(0, Math.min(1000, end - deps.clock.now())));
  }
  if ((await deps.discover()).editor) await deps.prompt(identity);
  throw new Error(`timed out waiting for editor exit after ${(deps.clock.now() - started) / 1000}s`);
}
async function slowStartup(deps, ctx) {
  ctx.log('slow-startup: open cold editor');
  const identity = await openEditor(deps, ctx);
  await closeEditor(deps, ctx, identity);
  deps.seedLibrary();
  ctx.log('slow-startup: Library seed handled');
}
async function cleanQuit(deps, ctx) {
  ctx.log('clean-quit: open editor');
  const identity = await openEditor(deps, ctx);
  const name = `WheelchairLive-${identity.pid}`;
  for (const [op, value] of [['open', ''], ['edit', name], ['save', '']]) {
    const answer = await deps.drive(op, value, Math.min(30000, ctx.remaining(`driver ${op}`)));
    if (!answer) await deps.prompt(identity);
    check(answer && answer.pid === identity.pid, `driver ${op}`, answer);
    check(answer.scene === 'Assets/Live.unity', `driver ${op} scene`, answer);
    if (op === 'edit') check(answer.dirty, 'edited scene is dirty', answer);
    if (op === 'save') check(!answer.dirty, 'saved scene is clean', answer);
    ctx.log(`${op} succeeded`);
  }
  await closeEditor(deps, ctx, identity);
  const sync = await deps.win('sync');
  check(!sync.conflicts.length && !sync.unresolved.length, 'sync completed without conflicts', sync);
  ctx.log('sync succeeded');
  const scene = fs.readFileSync(path.join(deps.repo, 'Assets', 'Live.unity'), 'utf8');
  check(scene.includes(name), 'saved object reaches checkout', name);
  ctx.log(`saved object ${name} found in checkout`);
}
async function reuse(deps, ctx, identity, win) {
  const result = await win('editor');
  check(result.state === 'open' && result.pid === identity.pid && result.owned, 'reuse owned editor', result);
  await oneEditor(deps, identity.pid, identity.created);
  const ping = await deps.drive('ping', '', Math.min(30000, ctx.remaining('reuse ping')));
  if (!ping) await deps.prompt(identity);
  check(ping?.pid === identity.pid, 'reused editor responds', ping);
  ctx.log(`reused pid ${identity.pid} created ${identity.created}`);
}
async function shared(deps, ctx) {
  await deps.secondSession();
  const identity = await openEditor(deps, ctx);
  await reuse(deps, ctx, identity, deps.otherWin);
  await deps.stopSession(deps.lead);
  ctx.log('lead stopped');
  await oneEditor(deps, identity.pid, identity.created);
  await reuse(deps, ctx, identity, deps.otherWin);
  await closeEditor({ ...deps, win: deps.otherWin }, ctx, identity);
}
async function restart(deps, ctx) {
  const identity = await openEditor(deps, ctx);
  ctx.log('restarting isolated unit');
  await deps.restart();
  await oneEditor(deps, identity.pid, identity.created);
  await reuse(deps, ctx, identity, deps.win);
  await closeEditor(deps, ctx, identity);
}
async function sceneCommand(deps, ctx, identity, op, value = '') {
  const answer = await deps.drive(op, value, Math.min(30000, ctx.remaining(op)));
  if (!answer) await deps.prompt(identity);
  check(answer?.pid === identity.pid && answer.scene === 'Assets/Live.unity', op, answer);
  ctx.log(`${op} dirty=${answer.dirty}`);
  return answer;
}
async function modified(deps, ctx) {
  const identity = await openEditor(deps, ctx);
  await sceneCommand(deps, ctx, identity, 'open');
  check((await sceneCommand(deps, ctx, identity, 'edit', 'LiveDirty')).dirty, 'dirty before quit');
  const close = await deps.win('editor', '--close');
  ctx.log(JSON.stringify(close));
  check(close.state === 'open' && close.pid === identity.pid && /save prompt|wait for the editor/i.test(close.reason), 'quit explains prompt', close);
  const end = deps.clock.now() + Math.min(90000, ctx.remaining('save prompt'));
  let windows;
  while (deps.clock.now() < end) {
    await oneEditor(deps, identity.pid, identity.created);
    const status = await deps.win('editor', '--status');
    check(status.state === 'open' && status.pid === identity.pid, 'dirty editor stays open', status);
    if (!await deps.drive('ping', '', Math.min(2000, ctx.remaining('prompt ping')))) {
      ({ windows } = await deps.prompt(identity));
      if (hasSave(windows)) return identity;
      if (windows.some(w => w.class === '#32770')) break;
    }
    await deps.clock.sleep(500);
  }
  throw new NotCovered(`save prompt missing: ${JSON.stringify(windows || (await deps.prompt(identity)).windows)}`);
}
async function resumeDirty(deps, ctx, identity) {
  check(await cancelSave(deps, identity), 'cancel save prompt');
  check((await sceneCommand(deps, ctx, identity, 'ping')).dirty, 'cancel preserves dirty scene');
}
async function dirtyQuit(deps, ctx) {
  const identity = await modified(deps, ctx);
  const before = deps.requests(identity.pid);
  check(before === 1, 'one explicit quit request', before);
  let result;
  do {
    result = await deps.archive();
    ctx.log(JSON.stringify(result));
    if (result.pending) await ctx.sleep(500, 'archive');
  } while (result.pending);
  check(result.kept?.some(item => item.worktree === deps.repo && item.reason?.trim()) &&
    fs.existsSync(deps.repo) && fs.existsSync(deps.copy), 'archive retains both directories with reason', result);
  await oneEditor(deps, identity.pid, identity.created);
  check(hasSave((await deps.prompt(identity)).windows), 'original prompt remains');
  check(deps.requests(identity.pid) === before, 'archive adds no quit request');
  await resumeDirty(deps, ctx, identity);
  check(!(await sceneCommand(deps, ctx, identity, 'save')).dirty, 'saved after archive');
  // Archive stopped the caller. Ask the same verified process to close normally.
  await oneEditor(deps, identity.pid, identity.created);
  const start = deps.clock.now();
  await deps.prompt(identity, false, true);
  while (true) {
    const found = await deps.discover();
    if (!found.editor && !found.ambiguous && !found.batch.length) break;
    check(found.editor?.pid === identity.pid && found.editor.created === identity.created && !found.ambiguous, 'same retained editor', found);
    if (deps.clock.now() - start >= 90000) {
      await deps.prompt(identity);
      throw new Error('retained editor did not exit');
    }
    await ctx.sleep(1000, 'retained editor exit');
  }
  ctx.log(`retained editor exited after ${(deps.clock.now() - start) / 1000}s`);
}
async function cancel(deps, ctx) {
  const identity = await modified(deps, ctx);
  await resumeDirty(deps, ctx, identity);
  await reuse(deps, ctx, identity, deps.win);
  check(!(await sceneCommand(deps, ctx, identity, 'save')).dirty, 'scene saved after cancel');
  await closeEditor(deps, ctx, identity);
}
async function prepare(deps, ctx, identity) {
  const start = deps.clock.now();
  let result;
  do {
    result = await deps.win('editor', '--prepare-merge');
    ctx.log(`prepare: ${JSON.stringify(result)}`);
    if (result.state !== 'blocked') break;
    if (deps.clock.now() - start >= 90000) {
      if ((await deps.discover()).editor) await deps.prompt(identity);
      throw new Error(result.reason);
    }
    await ctx.sleep(2000, 'worker exit');
  } while (true);
  const found = await deps.discover();
  check(!found.editor && !found.ambiguous && !found.batch.length, 'worker editor exited', found);
  ctx.log(`worker absent after ${(deps.clock.now() - start) / 1000}s`);
  return result;
}
async function workerMerge(deps, ctx) {
  const { worker, parentGit, workerGit } = deps;
  fs.writeFileSync(path.join(worker.worktree, 'worker.txt'), 'live worker fixture\n');
  const base = await workerGit('commit', '--paths', 'worker.txt', '--message', 'Identify live worker');
  check(base.ok, 'worker has a separate commit', base);
  ctx.log(`worker branch ${worker.branch} starts at ${deps.head()}`);
  const identity = await openEditor(deps, ctx);
  const marker = `WorkerLive-${identity.pid}`;
  await sceneCommand(deps, ctx, identity, 'open');
  check((await sceneCommand(deps, ctx, identity, 'edit', marker)).dirty, 'worker edit');
  check(!(await sceneCommand(deps, ctx, identity, 'save')).dirty, 'worker save');
  const dirty = await prepare(deps, ctx, identity);
  check(dirty.state === 'dirty' && dirty.paths.includes('Assets/Live.unity'), 'scene requires commit', dirty);
  let refusal;
  try { await parentGit('merge', worker.branch); } catch (error) { refusal = error.message; }
  check(/send this back to the worker/i.test(refusal), 'merge refused until prepared', refusal);
  ctx.log(refusal);
  const paths = deps.changedPaths(worker.worktree);
  const commit = await workerGit('commit', '--paths', paths.join(','), '--message', 'Save live worker scene');
  check(commit.ok, 'worker commit', commit);
  const ready = await prepare(deps, ctx, identity);
  check(ready.state === 'ready' && ready.branch === worker.branch && ready.head === deps.head(), 'receipt matches worker HEAD', ready);
  check((await parentGit('merge', '--no-edit', ready.branch)).ok, 'worker merged');
  check(fs.readFileSync(path.join(deps.repo, 'Assets/Live.unity'), 'utf8').includes(marker), 'target contains saved worker object');
  ctx.log(`merged ${ready.head} with ${marker}`);
  await deps.stopSession(worker.name);
  const removal = await parentGit('worktree-remove', worker.name);
  check(removal.ok && !fs.existsSync(worker.worktree) && !fs.existsSync(deps.copy), 'worker checkout and copy removed', removal);
  ctx.log('worker checkout and copy gone');
}
async function run(name, deps) {
  const ctx = context(deps);
  try {
    if (name === 'slow-startup') await slowStartup(deps, ctx);
    else if (name === 'clean-quit') await cleanQuit(deps, ctx);
    else if (name === 'shared') await shared(deps, ctx);
    else if (name === 'restart') await restart(deps, ctx);
    else if (name === 'dirty-quit') await dirtyQuit(deps, ctx);
    else if (name === 'cancel') await cancel(deps, ctx);
    else if (name === 'worker-merge') await workerMerge(deps, ctx);
    else throw new Error(`unknown scenario ${name}`);
    return 0;
  } catch (error) {
    if (error instanceof NotCovered) { ctx.log(`not covered - ${name}: ${error.message}`); return 77; }
    throw error;
  }
}
module.exports = { hasSave, saveTitle, cancelSave, run, slowStartup, cleanQuit, openEditor, closeEditor, NotCovered };

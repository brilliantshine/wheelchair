'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makeTempSync } = require('../../test-support/run-dir');
const { run, cancelSave } = require('./windows-live-scenarios');

function fake(options = {}) {
  const repo = makeTempSync('unity-live-');
  fs.mkdirSync(path.join(repo, 'Assets'));
  const closeTimes = [];
  let modal = false, closes = 0, time = 0, calls = 0, open = false, dirty = false, name = '', saved = '', seeded = false;
  const identity = { pid: 42, created: '123' };
  const deps = {
    repo, timeoutMs: 30000,
    clock: { now: () => time, sleep: async ms => { time += ms; } },
    win: async (...args) => {
      if (args[1] === '--prepare-merge') {
        if (open) { open = false; return { state: 'blocked', reason: 'editor exiting' }; }
        return options.committed ? { state: 'ready', head: deps.head(), branch: deps.worker.branch } : { state: 'dirty', paths: deps.changedPaths() };
      }
      if (args[0] === 'sync') { fs.writeFileSync(path.join(repo, 'Assets', 'Live.unity'), saved); return { to_windows: [], to_linux: [], conflicts: [], unresolved: [], skipped: [] }; }
      if (args[1] === '--close') {
        closeTimes.push(time);
        if (++closes <= options.blocked) return { state: 'blocked', reason: 'Unity refused the quit request; close the editor or resolve its window and retry.' };
        modal = dirty;
        open = dirty; return { reason: 'Quit requested; finish any save prompt and wait for the editor to exit.', state: 'open', owned: true, pid: 42 }; }
      if (args[1] === '--status') return { state: open ? 'open' : 'absent', owned: true, pid: open ? 42 : undefined };
      open = true; calls++; return { state: calls === 1 && !options.initialOpen ? 'starting' : 'open', owned: true, pid: 42 };
    },
    worker: { name: 'worker', worktree: path.join(repo, 'worker'), branch: 'fixture-worker' },
    head: () => 'a'.repeat(40),
    changedPaths: () => ['Assets/Live.unity', 'Assets/Live.unity.meta'],
    workerGit: async (...args) => {
      assert.equal(args[0], 'commit');
      if (args[2] === 'worker.txt') {
        options.ahead = true;
        return { ok: true };
      }
      assert.match(args[2], /Live.unity/);
      options.committed = true;
      return { ok: true };
    },
    parentGit: async (op, arg) => {
      if (op === 'merge') {
        assert.equal(options.ahead, true);
        if (!options.committed) throw new Error('Send this back to the worker');
        fs.writeFileSync(path.join(repo, 'Assets', 'Live.unity'), saved);
      } else {
        assert.equal(op, 'worktree-remove');
        assert.equal(arg, 'worker');
        fs.rmSync(deps.worker.worktree, { recursive: true });
        fs.rmdirSync(deps.copy);
      }
      return { ok: true };
    },
    secondSession: async () => ({ name: 'worker' }),
    restart: async () => { assert.ok(open); },
    lead: 'lead',
    stopSession: async name => { assert.ok(['lead', 'worker'].includes(name)); },
    otherWin: (...args) => deps.win(...args),
    copy: path.join(repo, 'copy'), thread: 'fixture',
    requests: () => closes,
    archive: async () => {
      assert.equal(modal, true);
      return { kept: [{ worktree: repo, reason: 'save prompt' }] };
    },
    discover: async () => ({ editor: open && !options.duplicate ? identity : null, ambiguous: !!options.duplicate, batch: [] }),
    drive: async (op, value) => {
      if (modal || options.silent || time < options.loadedAt) return null;
      if (op === 'edit') { name = value; dirty = true; }
      if (op === 'save') { saved = name; dirty = false; }
      return { ok: true, pid: 42, dirty, scene: 'Assets/Live.unity' };
    },
    prompt: async (_, cancel, closeSaved) => {
      if (closeSaved) { assert.equal(dirty, false); open = false; }
      if (cancel) modal = false;
      const windows = [{ handle: '9', class: 'UnityWndClass', title: 'Unity', enabled: !modal }];
      if (modal && !options.missing) windows.push({ class: '#32770', title: 'Scene(s) Have Been Modified', handle: '10', enabled: true });
      return { windows };
    },
    seedLibrary: () => { seeded = true; },
  };
  fs.mkdirSync(deps.worker.worktree);
  fs.mkdirSync(deps.copy);
  return { deps, closeTimes, seeded: () => seeded, calls: () => calls };
}
test('slow startup uses one editor and seeds after exit', async () => {
  const f = fake(); assert.equal(await run('slow-startup', f.deps), 0); assert.equal(f.calls(), 2); assert.equal(f.seeded(), true);
});
test('clean quit saves and syncs the object', async () => {
  const f = fake(); assert.equal(await run('clean-quit', f.deps), 0);
  assert.match(fs.readFileSync(path.join(f.deps.repo, 'Assets', 'Live.unity'), 'utf8'), /WheelchairLive-42/);
});
test('a duplicate editor fails', async () => {
  const f = fake({ duplicate: true }); await assert.rejects(run('slow-startup', f.deps), /exactly one matching main editor/);
});
test('silent driver without a dialog is not covered', async () => {
  const f = fake({ silent: true }); assert.equal(await run('clean-quit', f.deps), 77);
});

test('cancel targets only the silent modified-scene dialog', async () => {
  const { deps } = fake({ silent: true });
  let cancelled = false;
  const windows = [{ class: 'UnityContainerWndClass' }, { class: '#32770', title: 'Other' }];
  deps.prompt = async (_, cancel) => {
    if (cancel) { cancelled = true; windows.pop(); }
    return { windows };
  };
  assert.equal(await cancelSave(deps, {}), false);
  assert.equal(cancelled, false);
  windows.push({ class: '#32770', title: 'Scene(s) Have Been Modified' });
  assert.equal(await cancelSave(deps, {}), true);
  assert.equal(cancelled, true);
});

test('driver loads after the main window', async () => {
  const f = fake({ initialOpen: true, loadedAt: 19000 });
  assert.equal(await run('slow-startup', f.deps), 0);
  assert.ok(f.deps.clock.now() >= 19000);
});

test('blocked quit is retried after three seconds', async () => {
  const f = fake({ blocked: 1 });
  assert.equal(await run('slow-startup', f.deps), 0);
  assert.deepEqual(f.closeTimes, [5000, 8000]);
});

test('second session reuses the same process across lead stop', async () => {
  const f = fake();
  assert.equal(await run('shared', f.deps), 0);
  assert.equal(f.calls(), 4);
});

test('restart preserves ownership and process creation time', async () => {
  const f = fake();
  assert.equal(await run('restart', f.deps), 0);
  assert.equal(f.calls(), 3);
});

test('archive retains both folders without asking again', async () => {
  assert.equal(await run('dirty-quit', fake().deps), 0);
});
test('silent editor with no recognizable save prompt lacks coverage', async () => {
  assert.equal(await run('dirty-quit', fake({ missing: true }).deps), 77);
});

test('cancel keeps the modified scene in the same editor', async () => {
  const f = fake();
  assert.equal(await run('cancel', f.deps), 0);
  assert.equal(f.calls(), 3);
});

test('worker exit, dirty refusal, commit, preparation, merge and removal', async () => {
  assert.equal(await run('worker-merge', fake().deps), 0);
});

const godotLive = require('./windows-live-godot');
test('Godot scenario selection parses one, list and all, and rejects unknown', () => {
  assert.deepEqual(godotLive.parseScenarios('clean-quit'), ['clean-quit']);
  assert.deepEqual(godotLive.parseScenarios('clean-quit,open-reuse'), ['clean-quit', 'open-reuse']);
  assert.equal(godotLive.parseScenarios('all').length, 7);
  assert.throws(() => godotLive.parseScenarios('unknown'), /Unknown scenario/);
  assert.throws(() => godotLive.parseScenarios('all,guard'), /stand alone/);
});
test('Godot preflight refuses a running Godot process', () => {
  for (const name of ['Godot_v4.exe', 'Unity.exe']) {
    assert.equal(godotLive.blockedProcesses([{ Name: name }]).length, 1);
  }
  assert.deepEqual(godotLive.blockedProcesses([{ Name: 'other.exe' }]), []);
});

test('Godot process scan requires an explicit JSON list', () => {
  assert.deepEqual(godotLive.parseProcessScan('[]'), []);
  assert.throws(() => godotLive.parseProcessScan(''), /no output/);
  assert.throws(() => godotLive.parseProcessScan('{}'), /list/);
});
test('Godot driver answer waits for complete JSON', () => {
  const dir = makeTempSync('godot-driver-');
  const file = path.join(dir, 'answer.json');
  assert.equal(godotLive.readDriverAnswer(file), false);
  fs.writeFileSync(file, '{"id":');
  assert.equal(godotLive.readDriverAnswer(file), false);
  fs.writeFileSync(file, '{"id":"ok"}');
  assert.deepEqual(godotLive.readDriverAnswer(file), { id: 'ok' });
});

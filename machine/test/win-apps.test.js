'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makeTempSync } = require('../../test-support/run-dir');
const { createWinEnv } = require('../lib/win-env');
const { AppTracker } = require('../lib/win-apps');

function setup(onAppClosed = () => {}) {
  const root = makeTempSync('win-apps-');
  const mount = path.join(root, 'mnt');
  const exe = path.join(mount, 'c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe');
  fs.mkdirSync(path.dirname(exe), { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'fixtures/win/powershell.exe'), exe);
  const stateDir = path.join(mount, 'c/state');
  const fakeDir = path.join(root, 'fake');
  const winEnv = createWinEnv({ mount, env: { ...process.env, WC_FAKE_MOUNT: mount, WC_FAKE_APP_DIR: fakeDir, WHEELCHAIR_SESSION_TOKEN: 'secret' } });
  return { tracker: new AppTracker({ winEnv, stateDir, onAppClosed }), stateDir, fakeDir, winEnv };
}
const session = { name: 'wc-one' };
const opts = settings => ({ program: 'fake.exe', argv: [JSON.stringify(settings)], env: [], cwd: 'C:\\copy', copyKey: 'copy', timeout: 2 });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

test('run reads the done code, caps output, and does not leak the token', async () => {
  const { tracker } = setup();
  const result = await tracker.run(session, { ...opts({ exitCode: 256, outputBytes: 70000, echoEnv: true }), env: [['WHEELCHAIR_SESSION_TOKEN', 'explicit-secret']] });
  assert.equal(result.exit_code, 256);
  assert.equal(Buffer.byteLength(result.output), 65536);
  const log = fs.readFileSync(result.log, 'utf8');
  assert.equal(log.length > 70000, true);
  assert.match(log, /"wrapper":null,"program":null/);
});
test('wrapper exit without done has null code, and closure is reported', async () => {
  const closed = [];
  const { tracker } = setup(a => closed.push(a));
  const result = await tracker.run(session, opts({ noDone: true }));
  assert.equal(result.exit_code, null);
  assert.equal(closed.length, 1);
  assert.equal(closed[0].copyKey, 'copy');
});
test('job remains running until the wrapper closes; timeout terminates it', async () => {
  const { tracker, fakeDir } = setup();
  const app = await tracker.start(session, opts({ duration: 400, launcherDuration: 20 }));
  await wait(100);
  assert.equal(fs.existsSync(path.join(fakeDir, app.id + '.launcher-exited')), true);
  assert.equal(tracker.status(session, app.id).apps[0].running, true);
  await wait(450);
  const status = tracker.status(session, app.id);
  assert.equal(status.apps[0].running, false);
  assert.deepEqual(status.exited, [app.id]);
  assert.deepEqual(tracker.status(session, app.id).exited, []);
  const result = await tracker.run(session, { ...opts({ duration: 10000 }), timeout: 0.1 });
  assert.equal(result.timed_out, true);
  assert.equal(result.exit_code, null);
});
test('four started jobs are allowed and stop returns their copy keys', async () => {
  const { tracker } = setup();
  const apps = [];
  for (let i = 0; i < 4; i++) apps.push(await tracker.start(session, opts({ duration: 10000 })));
  await assert.rejects(tracker.start(session, opts({})), e => e.status === 422);
  const stopped = await tracker.stop(session, null);
  assert.equal(stopped.wasRunning, true);
  assert.equal(stopped.stopped.length, 4);
  assert.deepEqual(stopped.copyKeys, ['copy']);
});

test('windows and shots are restricted to the session and reject minimized windows', async () => {
  const { tracker } = setup();
  const one = await tracker.start(session, opts({ duration: 10000, windows: [{ handle: '101', title: 'one', minimized: false }, { handle: '102', title: 'min', minimized: true }] }));
  await tracker.start({ name: 'wc-two' }, opts({ duration: 10000, windows: [{ handle: '201', title: 'two', minimized: false }] }));
  assert.deepEqual((await tracker.windows(session)).windows.map(w => w.handle), ['101', '102']);
  assert.equal((await tracker.windows(session)).windows[0].app_id, one.id);
  await assert.rejects(tracker.shot(session, '201'), e => e.status === 400);
  await assert.rejects(tracker.shot(session, '999'), e => e.status === 400);
  await assert.rejects(tracker.shot(session, '102'), e => e.status === 422 && e.message === 'window is minimized');
  const shot = await tracker.shot(session, '101');
  assert.equal(fs.readFileSync(shot.path, 'utf8'), 'fake png');
  await tracker.killSession(session.name);
  await tracker.killSession('wc-two');
});
test('shots retain only the newest 50', async () => {
  const { tracker, stateDir } = setup();
  await tracker.start(session, opts({ duration: 10000, windows: [{ handle: '101', title: 'one', minimized: false }] }));
  const dir = path.join(stateDir, 'win', session.name, 'shots');
  fs.mkdirSync(dir, { recursive: true });
  for (let n = 1; n <= 50; n++) fs.writeFileSync(path.join(dir, `${n}.png`), 'old');
  const shot = await tracker.shot(session, '101');
  const files = fs.readdirSync(dir);
  assert.equal(files.length, 50);
  assert.equal(files.includes('1.png'), false);
  assert.equal(files.includes(path.basename(shot.path)), true);
  await tracker.killSession(session.name);
});

test('startup kills a matching wrapper first and never kills reused PIDs', async () => {
  const { tracker, stateDir, fakeDir, winEnv } = setup();
  const started = await tracker.start(session, opts({ duration: 10000 }));
  const data = JSON.parse(fs.readFileSync(path.join(stateDir, 'win/apps.json'), 'utf8'));
  const app = data[0];
  fs.writeFileSync(path.join(fakeDir, 'processes.json'), JSON.stringify({ [app.wrapper_pid]: '133000000000000002', [app.pid]: '133000000000000099' }));
  const recovered = new AppTracker({ winEnv, stateDir });
  await recovered.startup();
  const calls = fs.readFileSync(path.join(fakeDir, 'cleanup.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(calls, [{ pid: app.wrapper_pid, matched: true }, { pid: app.pid, matched: false }]);
  assert.equal(recovered.status(session, started.id).apps[0].running, false);
  assert.equal(recovered.status(session, started.id).apps[0].exit_code, null);
});
test('sweep terminates dead sessions and returns their copy keys', async () => {
  const { tracker } = setup();
  const dead = await tracker.start(session, { ...opts({ duration: 10000 }), copyKey: 'dead-copy' });
  const live = await tracker.start({ name: 'wc-live' }, { ...opts({ duration: 10000 }), copyKey: 'live-copy' });
  assert.deepEqual(await tracker.sweep(new Set(['wc-live'])), { copyKeys: ['dead-copy'] });
  await wait(100);
  assert.equal(tracker.status(session, dead.id).apps[0].running, false);
  assert.equal(tracker.status({ name: 'wc-live' }, live.id).apps[0].running, true);
  await tracker.killSession('wc-live');
});

const unity = require('../lib/win-unity');
test('Unity discovery matches exact parsed paths, excludes helpers and distinguishes batch and ambiguity', async () => {
  const { winEnv, fakeDir } = setup();
  fs.mkdirSync(fakeDir, { recursive: true });
  const proc = (pid, parent, commandLine, title = '') => ({ pid, parent, created: `13300000000000000${pid}`, commandLine, title, handle: title ? '10' : '0' });
  const editor = proc(1, 0, '"C:\\Program Files\\Unity.exe" -PROJECTPATH "C:\\My Project\\\\"', 'My Project - Unity 2022.3');
  const helper = proc(2, 1, 'Unity.exe -batchMode -name AssetImportWorker0 -projectPath "c:/my project"');
  const batch = proc(3, 0, 'Unity.exe -batchmode -projectPath "C:\\MY PROJECT"');
  const sibling = proc(4, 0, 'Unity.exe -projectPath "C:\\My Project2"');
  const scan = rows => fs.writeFileSync(path.join(fakeDir, 'unity.json'), JSON.stringify({ processes: rows }));
  scan([editor, helper, batch, sibling]);
  const found = await unity.discover(winEnv, 'c:/my project/');
  assert.equal(found.editor.pid, 1); assert.equal(found.editor.state, 'open');
  assert.deepEqual(found.batch.map(p => p.pid), [3]); assert.equal(found.ambiguous, false);
  scan([editor, { ...editor, pid: 5 }]); assert.equal((await unity.discover(winEnv, 'C:\\My Project')).ambiguous, true);
  scan([{ ...editor, created: null }]); await assert.rejects(unity.discover(winEnv, 'C:\\My Project'), /identity/);
  fs.writeFileSync(path.join(fakeDir, 'unity.json'), JSON.stringify({ fail: true })); await assert.rejects(unity.discover(winEnv, 'C:\\My Project'), /scan failed/);
  fs.writeFileSync(path.join(fakeDir, 'unity.json'), JSON.stringify({ raw: 'bad' })); await assert.rejects(unity.discover(winEnv, 'C:\\My Project'), /invalid output/);
  assert.deepEqual(unity.commandLineArgs('a "b c" d\\\\\\"e'), ['a', 'b c', 'd\\"e']);
});

test('editor intents reconcile, survive cleanup and quit only matching identities', async () => {
  const { tracker, winEnv, stateDir, fakeDir } = setup();
  fs.mkdirSync(fakeDir, { recursive: true });
  const proc = { pid: 900, parent: 1, created: '133000000000000001', commandLine: 'Unity.exe -projectPath C:\\copy', handle: '1', title: 'Unity 2022.3' };
  const scan = (processes, quit) => fs.writeFileSync(path.join(fakeDir, 'unity.json'), JSON.stringify({ processes, quit }));
  scan([]);
  const app = await tracker.launchEditor(session, { copyKey: 'copy', projectPath: 'C:\\copy', cwd: 'C:\\copy', program: 'Unity.exe', reason: 'test' });
  app.pid = null; app.created = null; tracker.save(); scan([proc]);
  const recovered = new AppTracker({ winEnv, stateDir }); await recovered.startup();
  const editor = recovered.apps[0]; assert.equal(editor.pid, 900);
  assert.equal(editor.created, proc.created);
  assert.deepEqual((await recovered.windows({ name: 'wc-two' }, 'copy')).windows.map(w => w.handle), ['1']);
  assert.deepEqual((await recovered.windows({ name: 'wc-two' }, 'other')).windows, []);
  await recovered.killSession(session.name); assert.equal(editor.running, true);
  assert.deepEqual(await recovered.sweep(new Set()), { copyKeys: [] });
  assert.equal((await recovered.stop({ name: 'wc-two' }, editor.id, 'copy')).editors[0].result, 'requested');
  assert.equal(await recovered.quitEditor(editor, 'merge'), 'requested');
  scan([{ ...proc, handle: '0' }]); assert.equal(await recovered.quitEditor(editor, 'merge'), 'missing-window');
  scan([proc], 'refused'); assert.equal(await recovered.quitEditor(editor, 'merge'), 'refused');
  scan([{ ...proc, created: '133000000000000009' }]);
  assert.equal(await recovered.waitForExit(editor, { timeout: 0 }), true);
  assert.equal(editor.running, false);
  assert.ok(editor.events.some(e => e.type === 'exit'));
});


test('interrupted intent never claims an external editor and clears only after launcher and editor are absent', async () => {
  const { tracker, fakeDir } = setup();
  fs.mkdirSync(fakeDir, { recursive: true });
  const editor = { pid: 700, parent: 1, created: '133000000000000007', commandLine: 'Unity.exe -projectPath C:\\copy', handle: '1', title: 'Unity 2022.3' };
  const scan = processes => fs.writeFileSync(path.join(fakeDir, 'unity.json'), JSON.stringify({ processes }));
  const app = { id: require('node:crypto').randomUUID(), kind: 'editor', copyKey: 'copy', session: session.name, projectPath: 'C:\\copy', pid: null, created: null, running: true, events: [] };
  tracker.apps.push(app); tracker.save();
  const files = tracker.editorFiles(app);
  fs.writeFileSync(files.claimed, '');
  fs.writeFileSync(files.launcher, JSON.stringify({ pid: 999, created: '133000000000000002' }));
  scan([{ ...editor, pid: 999, created: '133000000000000002', commandLine: 'Unity.exe -projectPath C:\\other' }]);
  assert.equal((await tracker.reconcileEditor(app)).state, 'intent');
  scan([editor]);
  const state = await tracker.reconcileEditor(app);
  assert.equal(state.state, 'intent'); assert.equal(state.discovered.pid, 700); assert.equal(app.pid, null);
  await assert.rejects(tracker.quitEditor(app, 'test'), /unresolved/);
  await assert.rejects(tracker.launchEditor(session, { copyKey: 'copy' }), /reconcile/);
  scan([]); assert.equal((await tracker.reconcileEditor(app)).state, 'gone');
  assert.equal(app.running, false);
});


test('version resolution and starting state use project and mounted editor', () => {
  const { winEnv, stateDir } = setup();
  const project = path.join(stateDir, 'project');
  fs.mkdirSync(path.join(project, 'ProjectSettings'), { recursive: true });
  fs.writeFileSync(path.join(project, 'ProjectSettings/ProjectVersion.txt'), 'm_EditorVersion: 2022.3.1f1\n');
  const exe = winEnv.toLinux('C:\\Program Files\\Unity\\Hub\\Editor\\2022.3.1f1\\Editor\\Unity.exe');
  fs.mkdirSync(path.dirname(exe), { recursive: true }); fs.writeFileSync(exe, '');
  assert.equal(unity.readVersion(project), '2022.3.1f1');
  assert.equal(unity.resolveEditor(winEnv, '2022.3.1f1'), 'C:\\Program Files\\Unity\\Hub\\Editor\\2022.3.1f1\\Editor\\Unity.exe');
  assert.equal(unity.isOpen({ handle: '0', title: 'Unity 2022.3' }), false);
  assert.equal(unity.isOpen({ handle: '5', title: 'Importing assets' }), false);
});

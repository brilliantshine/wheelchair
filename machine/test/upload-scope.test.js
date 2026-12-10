'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makeTempSync } = require('../../test-support/run-dir');
const { registerCapture, readCaptures, matchesCapture } = require('../lib/upload-scope');
const { ScreenManager } = require('../lib/screen');
const { AppTracker } = require('../lib/win-apps');

function matches(records, file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    return matchesCapture(records, fs.realpathSync(file), fs.fstatSync(fd, { bigint: true }));
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  } finally { if (fd !== undefined) fs.closeSync(fd); }
}

test('registered descriptor identity persists across stop and rejects other sessions and replaced files', async () => {
  const root = makeTempSync('capture-registry-');
  const source = { name: 'wc-reporter', thread_id: 'thread', session_instance: 'attempt' };
  const manager = new ScreenManager({ stateDir: root, log() {} });
  const screen = manager.load(source);
  fs.mkdirSync(screen.dir, { recursive: true });
  const image = path.join(screen.dir, 'shot-1.png');
  const shaped = path.join(screen.dir, 'shot-2.png');
  const auth = path.join(screen.dir, 'xauth');
  fs.writeFileSync(image, 'image'); fs.writeFileSync(shaped, 'unregistered'); fs.writeFileSync(auth, 'dummy auth');
  registerCapture(root, source, image);
  const entries = readCaptures(root, source);
  const stat = fs.statSync(image, { bigint: true });
  assert.deepEqual(entries, [{ path: image, dev: String(stat.dev), ino: String(stat.ino) }]);
  assert.equal(matches(entries, image), true);
  assert.equal(matches(entries, shaped), false);
  assert.equal(matches(entries, auth), false);
  assert.deepEqual(readCaptures(root, { ...source, thread_id: 'other' }), []);
  assert.deepEqual(readCaptures(root, { ...source, name: 'sibling' }), []);
  assert.deepEqual(readCaptures(root, { ...source, session_instance: 'replacement' }), []);
  assert.throws(() => readCaptures(root, { ...source, session_instance: null }), /invalid capture session/);
  manager.reset(screen);
  assert.equal(matches(readCaptures(root, source), image), true);
  fs.renameSync(image, `${image}.old`);
  fs.writeFileSync(image, 'replacement');
  assert.equal(matches(readCaptures(root, source), image), false);
  fs.unlinkSync(image);
  assert.equal(matches(readCaptures(root, source), image), false);
  const archiveImage = path.join(screen.dir, 'shot-3.png');
  fs.writeFileSync(archiveImage, 'archive image');
  registerCapture(root, source, archiveImage);
  assert.equal(matches(readCaptures(root, source), archiveImage), true);
  await manager.removeThreadDir(source.thread_id);
  assert.equal(matches(readCaptures(root, source), archiveImage), false);
});

test('Windows captures register their exact output and remain available after stop', async () => {
  const root = makeTempSync('capture-win-');
  const session = { name: 'wc-reporter', thread_id: 'thread', session_instance: 'attempt' };
  const tracker = new AppTracker({ stateDir: root, winEnv: {
    toWindows: target => target,
    async ps() { return { code: 0, stdout: '', stderr: '' }; },
  } });
  tracker.windows = async () => ({ windows: [{ handle: 1, minimized: false }] });
  // The fake PowerShell writes the destination selected by the real shot method.
  tracker.winEnv.toWindows = target => { fs.writeFileSync(target, 'synthetic image'); return target; };
  const shot = await tracker.shot(session, 1);
  assert.equal(matches(readCaptures(root, session), shot.path), true);
  await tracker.stop(session, null);
  assert.equal(matches(readCaptures(root, session), shot.path), true);
  fs.unlinkSync(shot.path);
  assert.equal(matches(readCaptures(root, session), shot.path), false);
});

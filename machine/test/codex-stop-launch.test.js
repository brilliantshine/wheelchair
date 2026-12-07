'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const adapter = require('../../connectors/codex/machine');

test('only the hook review overlay is dismissed before readiness', () => {
  const review = `Ask Codex to do anything\nHooks need review\n1 hook is new or changed.\nReview hooks\nTrust all and continue\nContinue without trusting (hooks won't run)\nenter confirm · esc skip`;
  assert.equal(adapter.readyText({}, review), false);
  assert.deepEqual(adapter.answerPrompts({}, review), { keys: ['Escape'] });
  const unrelated = 'Ask Codex to do anything\nHooks need review\nReview hooks';
  assert.equal(adapter.answerPrompts({}, unrelated), null);
  assert.equal(adapter.readyText({}, unrelated), true);
});

test('a structured start waits for the loaded composer even if the splash shows the prompt', t => {
  let now = 10_000;
  t.mock.method(Date, 'now', () => now);
  const session = { status: 'starting', hook_transport: 'structured-stop' };
  const splash = '>_ OpenAI Codex (v0.172.0)\n› Ask Codex to do anything\n  ? for shortcuts';
  const composer = splash + '\n  gpt-5.4 default · /tmp/work';
  assert.equal(adapter.readyText(session, splash), false);
  now += 500;
  assert.equal(adapter.readyText(session, splash), false);
  assert.equal(adapter.readyText(session, composer), false);
  now += 500;
  assert.equal(adapter.readyText(session, composer), true);
});

const fs = require('node:fs');
const path = require('node:path');
const { makeTempSync } = require('../../test-support/run-dir');
const { prepareStop } = require('../../connectors/codex/stop-launch');

test('effective policy gates structured and older legacy launches, and unreadable policy fails closed', async () => {
  const dir = makeTempSync('codex-stop-policy-');
  const bin = path.join(dir, 'bin'); fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'codex'), `#!/usr/bin/env node
const readline = require('node:readline');
if (process.argv[2] === '--version') { console.log('codex-cli ' + (process.env.FAKE_VERSION || '0.172.0')); process.exit(); }
const registration = process.argv.find(x => x.startsWith('hooks.Stop='));
const command = registration && JSON.parse(registration.match(/command=("(?:[^"\\\\]|\\\\.)*")/)[1]);
readline.createInterface({input:process.stdin}).on('line', line => {
 const m = JSON.parse(line); let result;
 if (m.id === 1) result = {};
 if (m.id === 2) result = process.env.FAKE_POLICY === 'unreadable' ? undefined : {requirements: process.env.FAKE_POLICY === 'managed' ? {allowManagedHooksOnly:true} : process.env.FAKE_POLICY === 'incomplete' ? {} : null};
 if (m.id === 3) result = {config:{features:process.env.FAKE_POLICY === 'disabled' ? {hooks:false} : {}}};
 if (m.id === 4) result = {data:[{hooks:[{source:'sessionFlags',command,key:'/<session-flags>/config.toml:stop:0:0',enabled:true,currentHash:'sha256:'+'a'.repeat(64)}]}]};
 if (m.id) console.log(JSON.stringify(result ? {id:m.id,result} : {id:m.id,error:{code:-1}}));
});
`, { mode: 0o755 });
  const env = { ...process.env, PATH: bin + path.delimiter + process.env.PATH };
  const call = (session, extra = {}) => prepareStop({ root: dir, cwd: dir, session, env: { ...env, ...extra } });
  const [a, b] = await Promise.all([call('wc-a'), call('wc-b')]);
  assert.equal(a.mode, 'structured-stop'); assert.equal(b.mode, 'structured-stop');
  assert.match(a.args[1], /wc-a/); assert.doesNotMatch(a.args[1], /wc-b/);
  assert.match(b.args[1], /wc-b/); assert.doesNotMatch(b.args[1], /wc-a/);
  assert.equal(a.args.some(arg => arg.includes('features.hooks')), false);
  assert.match(a.args[3], /^hooks\.state=\{/);
  for (const FAKE_POLICY of ['managed', 'disabled', 'unreadable', 'incomplete']) {
    assert.equal((await call('wc-a', { FAKE_POLICY })).mode, 'none', FAKE_POLICY);
    assert.equal((await call('wc-a', { FAKE_POLICY, FAKE_VERSION: '0.171.0' })).mode, 'none', FAKE_POLICY + ' older');
  }
  const session = {name:'wc-a', worktree:dir, codex_mode:'sandboxed'};
  const build = stopLaunch => adapter.command({role:'worker'}, session, dir, {stopLaunch, tools:false}).argv;
  for (const FAKE_POLICY of ['managed', 'disabled', 'unreadable', 'incomplete']) {
    assert.equal(build(await call('wc-a', {FAKE_POLICY, FAKE_VERSION:'0.171.0'})).some(x => x.startsWith('notify=')), false);
  }
  const legacy = await call('wc-a', { FAKE_VERSION: '0.171.0' });
  assert.equal(legacy.mode, 'legacy');
  assert.equal(build(legacy).filter(x => x.startsWith('notify=')).length, 1);
  assert.equal(build(undefined).some(x => x.startsWith('notify=')), false);
});

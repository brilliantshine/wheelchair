'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { promptLines } = require('../lib/win-prompt');
const { toolEngine } = require('../lib/win-engines');

const base = { wsl: true, loaded: [], copy: 'C:\\copy', cli: 'claude', root: '/root', health: { ok: null } };
const prompt = options => promptLines({ ...base, ...options, loaded: (options.loaded || base.loaded).map(entry => ({ ...entry, engine: entry.engine || toolEngine(options.mcp?.servers?.[entry.name]?.args) })) }).join('\n');

test('Unity project and loaded tool independently enable guidance', () => {
  const project = prompt({ unityProject: true });
  assert.match(project, /editor --status/);
  assert.doesNotMatch(project, /list connected Unity instances/);
  const tool = prompt({ loaded: [{ name: 'unity', unity: true }] });
  assert.match(tool, /list connected Unity instances.*exact copy/);
  assert.match(prompt({ loaded: [{ name: 'unity', windows: true }], mcp: { servers: { unity: { args: ['mcp-for-unity'] } } } }), /list connected/);
  assert.equal(prompt({ wsl: false, unityProject: true }), '');
  assert.match(prompt({ health: { ok: false, reason: 'broken' } }), /broken.*wc.js win/);
});

test('startup timeout and sandbox instructions follow role', () => {
  assert.match(prompt({ unityProject: true, role: 'worker' }), /ten minutes, ask your starter.*pause/);
  assert.match(prompt({ unityProject: true, role: 'verifier' }), /ten minutes, return COULD NOT TRY.*observed state/);
  assert.match(prompt({ unityProject: true, role: 'lead' }), /ten minutes, report the delay.*stop polling/);
  const worker = prompt({ unityProject: true, role: 'worker', cli: 'codex', codexMode: 'sandboxed' });
  const verifier = prompt({ unityProject: true, role: 'verifier', cli: 'codex', codexMode: 'sandboxed' });
  assert.match(worker, /ask your starter to launch Unity, naming your session and the reason/);
  assert.match(verifier, /COULD NOT TRY with the reason if launch is needed/);
  assert.doesNotMatch(verifier, /ask your starter/);
  assert.match(worker, /batch-only test is blocked by the sandbox: report the blocked test and leave Unity open/);
  assert.match(verifier, /batch-only test is blocked by the sandbox: report COULD NOT TRY and leave Unity open/);
  for (const text of [worker, verifier]) assert.doesNotMatch(text, /quit|editor --close/);
  assert.match(worker, /Never relaunch on timeout/);
});

test('permitted batch guidance uses the installed version or a placeholder', () => {
  const installed = prompt({ unityProject: true, version: '2022.3', unityExists: true });
  assert.match(installed, /confirm you are permitted to run it; if not, report the blocked test and leave Unity open/);
  assert.match(installed, /editor --close.*editor --status.*absent/);
  assert.ok(installed.includes('"C:\\Program Files\\Unity\\Hub\\Editor\\2022.3\\Editor\\Unity.exe" -batchmode -runTests -projectPath "C:\\copy" -testResults "C:\\copy\\Logs\\wheelchair-results.xml"'));
  assert.match(installed, /copy_linux.*win start.*win status/);
  assert.match(prompt({ unityProject: true }), /"<Unity.exe>" -batchmode/);
});

test('assembled worker and verifier guidance excepts Unity from ordinary app stop and launch rules', () => {
  for (const role of ['worker', 'verifier']) {
    const file = fs.readFileSync(path.join(__dirname, '../../protocol/app', `${role}.md`), 'utf8');
    const windows = file.split('\n').find(line => line.startsWith('On a WSL machine,'));
    const assembled = `${windows}\n${prompt({ unityProject: true, role })}`;
    assert.match(assembled, /except Unity editors follow the injected Unity instructions/);
    assert.doesNotMatch(windows, /For Unity tests|first Unity open|use `win start`/);
    assert.match(assembled, /Keep Unity open between tasks/);
  }
});

test('Godot guidance follows role and leaves other prompts unchanged', () => {
  const loaded = [{ name: 'godot', engine: 'godot' }];
  for (const role of ['worker', 'verifier', 'lead', 'sub-lead']) {
    const text = prompt({ loaded, role });
    assert.match(text, /trailing slash/);
    assert.match(text, /stop the game before closing/);
    assert.match(text, /session_id/);
  }
  assert.match(prompt({ loaded, role: 'researcher' }), /can't be opened/);
  assert.match(prompt({ loaded, role: 'worker', cli: 'codex', codexMode: 'sandboxed' }), /If absent, ask your starter to open Godot and pause\./);
  assert.match(prompt({ loaded, role: 'verifier', cli: 'codex', codexMode: 'sandboxed' }), /If absent, return COULD NOT TRY\./);
  assert.match(prompt({ loaded, wsl: false, worktree: process.cwd() }), /ask the user to open it/);
  assert.equal(prompt({ loaded: [] }), '');
});

test('Godot lines are complete and each role gets its own way out', () => {
  const loaded = [{ name: 'godot', engine: 'godot' }], cmd = 'node /root/viewer/app/wc.js win';
  const lines = action => [
    'Godot: your project copy on Windows is `C:\\copy`.',
    `Check \`${cmd} editor --status\` first. If absent, run \`${cmd} editor\`. If starting, wait. Never open Godot another way.`,
    `Then call \`session_manage\` with op \`list\` and find the session whose \`project_path\` is \`project_windows\` from \`${cmd} editor --status\` (ignore case, slash direction and a trailing slash). Pass its \`session_id\` on every Godot call; calls without it are refused. List again after any reopen.`,
    `Wheelchair blocks \`session_activate\`, \`client_manage\`, Godot AI's own quit, calls without \`session_id\` and \`godot://\` resources other than \`godot://sessions\`. Close only with \`${cmd} editor --close\`; it lets Godot ask about unsaved work.`,
    `A first open imports every asset and can take several minutes. If the editor is still not listed after ten minutes, run \`${cmd} editor --close\`, wait for absent, then \`${cmd} editor\` once. If the close is refused because the editor was opened outside Wheelchair, or it is still not listed ten minutes after reopening, ${action} with the status you saw.`,
    'Save your scenes and stop the game before closing or finishing. Leave Godot open between tasks. Close it before a headless import or export.',
  ].join('\n');
  assert.equal(prompt({ loaded, role: 'worker' }), lines('ask your starter and pause'));
  assert.equal(prompt({ loaded, role: 'verifier' }), lines('return COULD NOT TRY'));
  for (const role of ['lead', 'sub-lead']) assert.equal(prompt({ loaded, role }), lines('report it and stop'));
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const connectors = require('../../connectors');

const fixturesDir = path.join(__dirname, 'fixtures');
const readFixture = (...parts) => fs.readFileSync(path.join(fixturesDir, ...parts), 'utf8');

test('S4 observeTerminalState: permission prompt/overlay sets focus !== composer for all four connectors', () => {
  const panes = {
    claude: 'Allow Bash(ls)?\n❯ 1. Yes\n  2. No\nEsc to cancel',
    codex: 'Requesting permission to run ls\n› 1. Yes\n  2. No\nPress enter to confirm',
    agy: readFixture('agy', 'permission-prompt.txt'),
    kimi: '╭────────────────────────╮\n│ Run this command?      │\n│ ▶ 1. Approve once      │\n│   2. Reject            │\n╰────────────────────────╯',
  };
  for (const [cli, pane] of Object.entries(panes)) {
    const obs = connectors.machine(cli).observeTerminalState({}, pane);
    assert.notEqual(obs.focus, 'composer', `${cli} should not have composer focus on prompt overlay`);
  }
});

test('S4 observeTerminalState: working indicator sets run.active === true for all four connectors', () => {
  const panes = {
    claude: 'Working...\nesc to interrupt\n────────────────────\n❯ \n────────────────────\n  bypass permissions on',
    codex: '• Working (2s • esc to interrupt)\n\n› Ask Codex to do anything\n\n  GPT-5.4 · ~/work',
    agy: readFixture('agy', 'working.txt'),
    kimi: '• Working\n│ >\ncontext: 10% (1/256k)',
  };
  for (const [cli, pane] of Object.entries(panes)) {
    const obs = connectors.machine(cli).observeTerminalState({}, pane);
    assert.equal(obs.run?.active, true, `${cli} should report run.active === true`);
  }
});

test('S4 observeTerminalState: pasted multiline soft-wrapped draft reports empty === false and non-empty draft_text', () => {
  const panes = {
    claude: '────────────────────\n❯ first line\n  wrapped continuation\n\n  second paragraph\n────────────────────\n  auto mode on',
    codex: '› first line\n  wrapped continuation\n\n  second paragraph\n\n  GPT-5.4 · ~/work\n  ? for shortcuts',
    agy: '────────────────────\n> first line\n  wrapped continuation\n\n  second paragraph\n────────────────────\n  ? for shortcuts',
    kimi: '│ > first line\n│   wrapped continuation\n│ \n│   second paragraph\nAsk When Needed  K3.1\ncontext: 5% (13k/256k)',
  };
  for (const [cli, pane] of Object.entries(panes)) {
    const obs = connectors.machine(cli).observeTerminalState({}, pane);
    assert.equal(obs.composer.empty, false, `${cli} composer.empty`);
    assert.equal(typeof obs.composer.draft_text, 'string', `${cli} draft_text type`);
    assert.ok(obs.composer.draft_text.trim().length > 0, `${cli} draft_text non-empty`);
  }
});

test('S4 observeTerminalState: Codex and Kimi composer ending in ellipsis preserves visible draft_text', () => {
  const codexPane = `› ${'x'.repeat(30)}…\n\n  ? for shortcuts\n`;
  const codexObs = connectors.machine('codex').observeTerminalState({}, codexPane);
  assert.equal(codexObs.composer.empty, false);
  assert.equal(codexObs.composer.draft_text, `${'x'.repeat(30)}…`);
  assert.equal(codexObs.composer.truncated, true);

  const kimiPane = `│ > ${'y'.repeat(30)}…\nAsk When Needed  K3.1\ncontext: 5% (13k/256k)`;
  const kimiObs = connectors.machine('kimi').observeTerminalState({}, kimiPane);
  assert.equal(kimiObs.composer.empty, false);
  assert.equal(kimiObs.composer.draft_text, `${'y'.repeat(30)}…`);
  assert.equal(kimiObs.composer.truncated, true);
});

test('S4 observeTerminalState: Codex model picker sets focus !== composer', () => {
  const codex = connectors.machine('codex');
  const fullPicker = readFixture('codex-picker', 'selected-1.txt');
  const obsFull = codex.observeTerminalState({}, fullPicker);
  assert.equal(obsFull.overlay, 'model_picker');
  assert.notEqual(obsFull.focus, 'composer');

  const partialPicker = '1. Keep current model\nenter select · esc back';
  const obsPartial = codex.observeTerminalState({}, partialPicker);
  assert.equal(obsPartial.overlay, 'model_picker');
  assert.notEqual(obsPartial.focus, 'composer');
});

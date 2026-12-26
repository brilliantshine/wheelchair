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

test('S4 Decision 15: Antigravity feedback survey is an overlay and only the exact survey returns dismissOverlayKeys ["0"]', () => {
  const agy = connectors.machine('agy');
  const exactSurvey = [
    'Done with the task.',
    '',
    "How's the CLI experience so far?",
    'Help us improve: [1] Good [2] Fine [3] Bad [0] Skip',
  ].join('\n');
  const obsExact = agy.observeTerminalState({}, exactSurvey);
  assert.equal(obsExact.focus, 'modal');
  assert.equal(obsExact.composer.focused, false);
  assert.deepEqual(agy.dismissOverlayKeys({}, exactSurvey), ['0']);

  // Single-line variant
  const singleLine = "Finished.\nHow's the CLI experience so far? Help us improve: [1] Good [2] Fine [3] Bad [0] Skip\n";
  assert.equal(agy.observeTerminalState({}, singleLine).focus, 'modal');
  assert.deepEqual(agy.dismissOverlayKeys({}, singleLine), ['0']);

  // Partial survey (missing Skip option) stays an overlay, never auto-dismissed
  const partialSurvey = "Done.\nHow's the CLI experience so far?\n[1] Good [2] Fine";
  assert.equal(agy.observeTerminalState({}, partialSurvey).focus, 'modal');
  assert.equal(agy.dismissOverlayKeys({}, partialSurvey), null);

  // Survey combined with extra dialog text stays an overlay, never auto-dismissed
  const surveyPlusExtra = `${exactSurvey}\nConfirm deleting branch? [y/N]`;
  assert.equal(agy.observeTerminalState({}, surveyPlusExtra).focus, 'modal');
  assert.equal(agy.dismissOverlayKeys({}, surveyPlusExtra), null);

  // Survey combined with permission prompt stays a prompt, never auto-dismissed
  const surveyPlusPerm = `${exactSurvey}\nRequesting permission for: bash\nRun this command?\n> 1. Allow`;
  assert.equal(agy.observeTerminalState({}, surveyPlusPerm).focus, 'prompt');
  assert.equal(agy.dismissOverlayKeys({}, surveyPlusPerm), null);

  // Historical survey in scrollback above an active idle composer is not an overlay
  const inScrollback = [
    exactSurvey,
    '──────────────────────────',
    '> ',
    '──────────────────────────',
    'auto · ? for shortcuts',
  ].join('\n');
  const obsScrollback = agy.observeTerminalState({}, inScrollback);
  assert.equal(obsScrollback.focus, 'composer');
  assert.equal(obsScrollback.composer.empty, true);
  assert.equal(agy.dismissOverlayKeys({}, inScrollback), null);
});

test('S4 observeTerminalState: Codex scrolled narrow composer strips right-margin scroll arrows so own-paste does not contradict', () => {
  const codex = connectors.machine('codex');
  const ownPaste = require('../lib/own-paste');
  const payload = '[wc:from wc-lead] Line 1 DELIV-C-C0253BF5\nLine 2 xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\nLine 3\nReply with DELIV-C-C0253BF5.';
  const pane = [
    '› C0253BF5                   ↑',
    '  Line 2',
    '  xxxxxxxxxxxxxxxxxxxxxxxxxxx',
    '  xxxxxxxxxxxxxxxxxxxxxxxxxxx',
    '  xxxxxxxxxxxxxxxxxxxxxxxxxx',
    '  Line 3',
    '  Reply with DELIV-C-C0253BF5.',
    '',
    '  GPT-6.2-Sol medium · ~/repo',
  ].join('\n');
  const obs = codex.observeTerminalState({}, pane);
  assert.equal(obs.focus, 'composer');
  assert.equal(obs.composer.empty, false);
  assert.equal(obs.composer.truncated, true);
  assert.equal(obs.composer.draft_text.includes('↑'), false);
  assert.equal(ownPaste.contradicts(obs.composer.draft_text, payload), false);
});

test('S4 observeTerminalState: Antigravity scrolled narrow composer strips "↑ N more lines" so own-paste does not contradict', () => {
  const agy = connectors.machine('agy');
  const ownPaste = require('../lib/own-paste');
  const payload = '[wc:from wc-sub-lead] Line 1 DELIV-C-222F88F5\nLine 2 xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\nLine 3\nReply with DELIV-C-222F88F5.';
  const pane = [
    '──────────────────────────────',
    '> ↑ 3 more lines',
    '  Line 2',
    '  xxxxxxxxxxxxxxxxxxxxxxxxxxx',
    '  xxxxxxxxxxxxxxxxxxxxxxxxxxx',
    '  xxxxxxxxxxxxxxxxxxxxxxxxxx',
    '  Line 3',
    '  Reply with DELIV-C-222F88F5.',
    '──────────────────────────────',
    'auto · Gemini 4 Hydrogen · low',
  ].join('\n');
  const obs = agy.observeTerminalState({}, pane);
  assert.equal(obs.focus, 'composer');
  assert.equal(obs.composer.empty, false);
  assert.equal(obs.composer.draft_text.includes('more lines'), false);
  assert.equal(ownPaste.contradicts(obs.composer.draft_text, payload), false);
});

test('S4 observeTerminalState: Kimi [paste #1 +18 lines] chip reports paste_indicator and does not contradict', () => {
  const kimi = connectors.machine('kimi');
  const ownPaste = require('../lib/own-paste');
  const pane = [
    ' ╭────────────────────────────────────────────╮',
    ' │ > [paste #1 +18 lines]                     │',
    ' ╰────────────────────────────────────────────╯',
    ' Ask When Needed  K2.8 Preview',
  ].join('\n');
  const obs = kimi.observeTerminalState({}, pane);
  assert.equal(obs.focus, 'composer');
  assert.equal(obs.composer.empty, false);
  assert.equal(obs.composer.paste_indicator, true);
  assert.equal(obs.composer.paste_text, '[paste #1 +18 lines]');
  assert.equal(ownPaste.contradicts('[paste #1 +18 lines]', 'some long pasted text'), false);
  assert.equal(ownPaste.contradicts('[paste #1 +1…', 'some long pasted text'), false);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const voice = require('../pages/voice.js');

test('spoken form drops fenced code blocks', () => {
  const text = voice.spokenForm('Before.\n```js\nconst secret = 1;\n```\nAfter.');
  assert.equal(text, 'Before. After. More on screen.');
});

test('spoken form drops inline code', () => {
  const text = voice.spokenForm('Try `npm test` before you send.');
  assert.equal(text, 'Try before you send. More on screen.');
});

test('spoken form drops file paths and dotted file names', () => {
  const text = voice.spokenForm('Open viewer/pages/thread.js and notes.md now.');
  assert.equal(text, 'Open and now. More on screen.');
});

test('spoken form removes heading markup on every line', () => {
  assert.equal(voice.spokenForm('Intro.\n## Details\nBody.'), 'Intro. Details. More on screen.');
});

test('spoken form drops file names followed by sentence punctuation', () => {
  assert.equal(voice.spokenForm('Check notes.md. Also check settings.js.'), 'Check. Also check. More on screen.');
});

test('spoken form keeps decimal numbers', () => {
  assert.equal(voice.spokenForm('It costs 3.5 dollars.'), 'It costs 3.5 dollars.');
});

test('spoken form drops URLs', () => {
  const text = voice.spokenForm('Read https://example.test/guide for details.');
  assert.equal(text, 'Read for details. More on screen.');
});

test('spoken form drops list items', () => {
  const text = voice.spokenForm('Start here.\n- First item\n- Second item\nFinish here.');
  assert.equal(text, 'Start here. Finish here. More on screen.');
});

test('spoken form drops complete Markdown tables', () => {
  const text = voice.spokenForm('Before.\n| Name | Value |\n| --- | --- |\n| A | B |\nAfter.');
  assert.equal(text, 'Before. After. More on screen.');
});

test('spoken form keeps at most forty words at a word boundary', () => {
  const words = Array.from({ length: 42 }, makeWord).join(' ');
  const result = voice.spokenForm(words);
  assert.equal(result.split(' ').length, 43);
  assert.match(result, /w39 w40 More on screen\.$/);

  function makeWord(_value, index) {
    return 'w' + String(index + 1);
  }
});

test('spoken form keeps no more than two sentences', () => {
  assert.equal(
    voice.spokenForm('First sentence. Second sentence. Third sentence.'),
    'First sentence. Second sentence. More on screen.',
  );
});

test('spoken form adds More on screen only when prose was cut', () => {
  assert.equal(voice.spokenForm('A clear reply.'), 'A clear reply.');
  assert.equal(voice.spokenForm('**A clear reply.**'), 'A clear reply.');
});

test('spoken form uses the empty reply fallback', () => {
  assert.equal(voice.spokenForm('```txt\nonly code\n```'), 'New reply. More on screen.');
});

test('voice settings return documented defaults', () => {
  const storage = makeStorage({});
  assert.equal(voice.readSetting('voice-spoken', storage), false);
  assert.equal(voice.readSetting('voice-review', storage), true);
  assert.equal(voice.readSetting('voice-shortcut', storage), 'Ctrl+Shift+Space');
  assert.equal(voice.readSetting('voice-voice', storage), '');
  assert.equal(voice.readSetting('voice-rate', storage), 1);
});

test('invalid stored booleans use their defaults', () => {
  const storage = makeStorage({ 'voice-spoken': 'yes', 'voice-review': 'false' });
  assert.equal(voice.readSetting('voice-spoken', storage), false);
  assert.equal(voice.readSetting('voice-review', storage), true);
});

test('invalid stored rates use the default', () => {
  for (const value of ['NaN', '0.7', '1.6', 'Infinity', '']) {
    assert.equal(voice.readSetting('voice-rate', makeStorage({ 'voice-rate': value })), 1);
  }
});

test('stored reading speeds keep any finite value from 0.75 to 1.5', () => {
  assert.equal(voice.readSetting('voice-rate', makeStorage({ 'voice-rate': '1.1' })), 1.1);
  const storage = makeStorage({});
  assert.equal(voice.writeSetting('voice-rate', 1.1, storage), true);
  assert.equal(storage.getItem('voice-rate'), '1.1');
  assert.equal(voice.writeSetting('voice-rate', 1.6, storage), false);
});

test('invalid stored shortcuts use the default', () => {
  const storage = makeStorage({ 'voice-shortcut': 'Shift+Space' });
  assert.equal(voice.readSetting('voice-shortcut', storage), 'Ctrl+Shift+Space');
});

test('settings write booleans in the 0 and 1 format', () => {
  const storage = makeStorage({});
  assert.equal(voice.writeSetting('voice-spoken', true, storage), true);
  assert.equal(storage.getItem('voice-spoken'), '1');
  assert.equal(voice.writeSetting('voice-review', false, storage), true);
  assert.equal(storage.getItem('voice-review'), '0');
});

test('shortcut parsing recognizes modifiers and the event code key', () => {
  assert.deepEqual(voice.parseShortcut('Ctrl+Shift+Space'), {
    ctrl: true,
    alt: false,
    meta: false,
    shift: true,
    key: 'Space',
  });
  assert.equal(voice.shortcutFromEvent({
    code: 'Space', ctrlKey: true, altKey: false, metaKey: false, shiftKey: true,
  }), 'Ctrl+Shift+Space');
});

test('arrow and numpad shortcuts parse to their event codes', () => {
  assert.equal(voice.parseShortcut('Ctrl+ArrowUp').key, 'ArrowUp');
  assert.equal(voice.parseShortcut('Ctrl+Arrowup').key, 'ArrowUp');
  assert.equal(voice.parseShortcut('Ctrl+NumpadEnter').key, 'NumpadEnter');
  assert.equal(voice.parseShortcut('Ctrl+NumpadENTER').key, 'NumpadEnter');
  assert.equal(voice.parseShortcut('Ctrl+Numpad5').key, 'Numpad5');
  assert.equal(voice.shortcutFromEvent({ code: 'ArrowUp', key: 'ArrowUp', ctrlKey: true }), 'Ctrl+ArrowUp');
  assert.equal(voice.shortcutFromEvent({ code: 'NumpadEnter', key: 'Enter', ctrlKey: true }), 'Ctrl+NumpadEnter');
});

test('shortcut validity requires a system modifier and one key', () => {
  assert.equal(voice.validShortcut('Ctrl+Shift+Space'), true);
  assert.equal(voice.validShortcut('Meta+KeyV'), true);
  assert.equal(voice.validShortcut('Shift+Space'), false);
  assert.equal(voice.validShortcut('Ctrl+KeyV+KeyB'), false);
  assert.equal(voice.validShortcut('Ctrl+Ctrl+Space'), false);
});

test('card speech classification shares question and announcement rules', () => {
  assert.equal(voice.cardSpeechKind({ kind: 'question' }), 'question');
  assert.equal(voice.cardSpeechKind({ kind: 'needs', system: true }), '');
  assert.equal(voice.cardSpeechKind({ kind: 'needs' }), 'card');
  assert.equal(voice.cardSpeechKind({ kind: 'approval' }), 'card');
  assert.equal(voice.cardSpeechKind({ kind: 'reach' }), 'card');
  assert.equal(voice.cardSpeechKind({ kind: 'private_secret' }), 'card');
  assert.equal(voice.cardSpeechKind({ kind: 'sudo', state: 'waiting' }), 'card');
  assert.equal(voice.cardSpeechKind({ kind: 'sudo', state: 'running' }), '');
  assert.equal(voice.cardSpeechKind({ kind: 'command', state: 'starting' }), 'card');
  assert.equal(voice.cardSpeechKind({ kind: 'command', state: 'ran' }), '');
  assert.equal(voice.cardSpeechKind({ kind: 'check', steps: [{ agent: 'broken' }] }), 'card');
  assert.equal(voice.cardSpeechKind({ kind: 'check', steps: [{ agent: 'ready' }] }), '');
  assert.equal(voice.cardSpeechKind({ kind: 'question', retracted_at: 'now' }), '');
  assert.equal(voice.cardSpeechKind({ kind: 'needs', replaced: true }), '');
  assert.equal(voice.cardSpeechKind({ kind: 'approval', answered: true }), '');
  assert.equal(voice.cardSpeechKind({ kind: 'permit', replaced: true }), '');
});

function makeStorage(values) {
  return {
    getItem: function getItem(key) {
      return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : null;
    },
    setItem: function setItem(key, value) {
      values[key] = value;
    },
  };
}

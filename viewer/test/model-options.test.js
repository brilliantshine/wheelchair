'use strict';
require('./helpers/isolate-models.js');
const test = require('node:test');
const assert = require('node:assert/strict');
const connectors = require('../../connectors');
const { options } = require('../app/settings');
const models = { visible: ['a', 'b'], gpt: { light: { model: 'b' }, heavy: { model: 'c' } }, kimi_visible: [{ value: 'x', label: 'X' }, { value: 'bad' }], kimi: { light: { model: 'x' }, heavy: { model: 'y' }, lead: { model: 'y' } }, agy_visible: [{ value: 'gemini-a', label: 'Gemini A' }, { value: 'claude-a', label: 'Claude A' }], gemini: { light: { model: 'gemini-a' }, heavy: { model: 'gemini-b' } }, 'gemini-third-party': { heavy: { model: 'claude-a' }, lead: { model: 'gpt-b' } } };
test('model choices preserve the current lists and pins', () => {
  assert.deepEqual(options(models), {
    claude: [['haiku','Latest Haiku'],['sonnet','Latest Sonnet'],['opus','Latest Opus'],['fable','Latest Fable'],...['claude-haiku-5-5','claude-sonnet-5-5','claude-opus-5-5','claude-fable-5-2'].map(x => [x,x])].map(([value,label]) => ({ value,label })),
    gemini: [{ value: 'gemini-a', label: 'Gemini A' }, { value: 'gemini-b', label: 'gemini-b' }],
    'gemini-third-party': [{ value: 'claude-a', label: 'Claude A' }, { value: 'gpt-b', label: 'gpt-b' }],
    gpt: ['a','b','c'].map(value => ({ value, label: value })),
    kimi: [{ value: 'x', label: 'X' }, { value: 'y', label: 'y' }],
  });
});
test('model choices include a sixth manifest', () => {
  const original = connectors.list;
  const extra = structuredClone(original()[0]); extra.provider = 'extra'; extra.settings.modelOptions = { fixed: [['new','New']] };
  connectors.list = () => [...original(), extra];
  try { assert.deepEqual(options(models).extra, [{ value: 'new', label: 'New' }]); } finally { connectors.list = original; }
});
test('model choices pass listed levels through and leave appended pins unknown', () => {
  const listed = [{ value: 'gemini-a', label: 'A', efforts: ['low', 'high'] }, { value: 'gemini-s', label: 'S', efforts: [] }, { value: 'gemini-old', label: 'Old' }];
  assert.deepStrictEqual(options({ agy_visible: listed, gemini: { light: { model: 'gemini-a' }, heavy: { model: 'gemini-b' } } }).gemini, [...listed, { value: 'gemini-b', label: 'gemini-b' }]);
});
test('Antigravity choices partition, merge efforts, and drop Auto, unknown, or conflicting rows', () => {
  const value = options({
    agy_visible: [
      { value: 'gemini-a', label: 'Gemini A', efforts: ['low'] },
      { value: 'claude-a', label: 'Claude A', efforts: ['high'] },
      { value: 'custom', label: 'Unknown' },
      { value: 'auto', label: 'Auto' },
      { value: 'gpt-a', label: 'Gemini disagrees' },
      { value: 'custom-conflict', label: 'Gemini Local' },
    ],
    gemini: {},
    'gemini-third-party': {},
  }, [
    { value: 'gemini-a', label: 'Gemini A', efforts: ['high'] },
    { value: 'gpt-b', label: 'GPT B' },
    { value: 'custom-remote', label: 'Claude Remote', efforts: ['low', 'high'] },
    { value: 'custom-conflict', label: 'Claude Remote' },
  ]);
  assert.deepStrictEqual(value.gemini, [{ value: 'gemini-a', label: 'Gemini A', efforts: ['low', 'high'] }]);
  assert.deepStrictEqual(value['gemini-third-party'], [
    { value: 'claude-a', label: 'Claude A', efforts: ['high'] },
    { value: 'gpt-b', label: 'GPT B' },
    { value: 'custom-remote', label: 'Claude Remote', efforts: ['low', 'high'] },
  ]);
});

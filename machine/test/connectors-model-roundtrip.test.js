'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const connectors = require('../../connectors');
const { roundTrip } = require('./helpers/model-roundtrip');

function makeSixth(mutate) {
  const extra = structuredClone(connectors.list().find(t => t.provider === 'claude'));
  extra.provider = 'sixth';
  extra.cli = 'sixth';
  if (mutate) mutate(extra);
  return [...connectors.list(), extra];
}

test('real model pin round trip for every connector', { timeout: 120000 }, () => {
  roundTrip(connectors.list());
});

test('sixth connector round trip', { timeout: 120000 }, () => {
  roundTrip(makeSixth(), { only: ['sixth'] });
});

test('sixth connector with none defaults round trip', { timeout: 120000 }, () => {
  roundTrip(makeSixth(extra => {
    for (const slot of ['light', 'standard', 'heavy', 'critical', 'lead']) extra.models.pins[slot] = { model: 'none' };
  }), { only: ['sixth'] });
});

test('model round trip rejects invalid sixth connector: capital model', { timeout: 120000 }, () => {
  const tools = makeSixth(extra => { extra.models.pins.light.model = 'Capital'; });
  assert.throws(() => roundTrip(tools, { only: ['sixth'] }), /set sixth light Capital: exit 2/);
});

test('model round trip rejects invalid sixth connector: unlisted effort', { timeout: 120000 }, () => {
  const tools = makeSixth(extra => { extra.models.pins.light.effort = 'unlisted'; });
  assert.throws(() => roundTrip(tools, { only: ['sixth'] }), /set sixth light [^ ]+ unlisted: exit 2/);
});

test('model round trip rejects invalid sixth connector: extra effort', { timeout: 120000 }, () => {
  const tools = makeSixth(extra => { extra.models.efforts.push('very-high'); });
  assert.throws(() => roundTrip(tools, { only: ['sixth'] }), /sixth light .*very-high.*(?:malformed|exit)/i);
});

test('model round trip rejects invalid sixth connector: unanchored format', { timeout: 120000 }, () => {
  const tools = makeSixth(extra => { extra.models.format = '[A-Za-z0-9][A-Za-z0-9._-]*'; });
  assert.throws(() => roundTrip(tools, { only: ['sixth'] }), /sixth light invalid model with capitals.*exit/i);
});

test('model round trip rejects invalid sixth connector: missing light', { timeout: 120000 }, () => {
  const tools = makeSixth(extra => { delete extra.models.pins.light; });
  assert.throws(() => roundTrip(tools, { only: ['sixth'] }), /sixth light: missing default/);
});

test('model round trip rejects invalid sixth connector: sub-lead override', { timeout: 120000 }, () => {
  const tools = makeSixth(extra => { extra.models.pins['sub-lead'] = { model: 'sixth-sublead-model', effort: 'high' }; });
  assert.throws(() => roundTrip(tools, { only: ['sixth'] }), /init default sixth sub-lead .*sixth-sublead-model/i);
});

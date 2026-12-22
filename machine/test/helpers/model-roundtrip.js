'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { makeTempSync } = require('../../../test-support/run-dir');
const connectors = require('../../../connectors');
const slots = ['light', 'standard', 'heavy', 'critical', 'lead', 'sub-lead'];

function roundTrip(tools, { only = null } = {}) {
  const selected = only ? tools.filter(t => only.includes(t.provider)) : tools;
  const dir = makeTempSync('model-roundtrip-');
  const registry = path.join(dir, 'registry.json');
  fs.writeFileSync(registry, JSON.stringify({ tools }));
  const env = { ...process.env, HOME: dir, CODEX_HOME: dir, WHEELCHAIR_REGISTRY: registry,
    WHEELCHAIR_AGY: '', WHEELCHAIR_MODELS: path.join(dir, 'models'), WHEELCHAIR_MODELS_CACHE: path.join(dir, 'cache'), WHEELCHAIR_KIMI_CONFIG: path.join(dir, 'kimi.toml') };
  let context = 'init';
  function runExpected(expected, ...args) {
    const result = spawnSync(path.resolve(__dirname, '../../../codex/model.sh'), args, { env, encoding: 'utf8', timeout: 10000 });
    assert.equal(result.status, expected, `${context}: ${args.join(' ')}: exit ${result.status}: ${result.error || ''} ${result.stderr}`);
    assert.doesNotMatch(result.stdout + result.stderr, /Traceback|malformed pins file|is malformed/i, `${context}: ${args.join(' ')}: ${result.stderr}`);
    return result.stdout.trim();
  }
  function run(...args) { return runExpected(0, ...args); }
  function read(provider, slot, model, effort, shown = null) {
    assert.equal(runExpected(model === 'none' ? 3 : 0, provider, slot), model === 'none' ? '' : model, `${context}: model`);
    assert.equal(run('effort', provider, slot), effort || '', `${context}: effort`);
    const data = shown || JSON.parse(run('show', '--json'));
    assert.equal(data.malformed, false, `${context}: malformed`);
    assert.deepEqual(data[provider][slot], model === 'none' ? null : { model, effort: effort || null }, `${context}: show`);
    return data;
  }
  run('init');
  for (const tool of selected) for (const slot of slots) {
    const pin = tool.models.pins[slot] || (slot === 'sub-lead' ? tool.models.pins.lead : undefined);
    assert.ok(pin, `${tool.cli} ${slot}: missing default`);
    context = `init default ${tool.cli} ${slot} ${JSON.stringify(pin)}`;
    assert.equal(runExpected(pin.model === 'none' ? 3 : 0, tool.provider, slot), pin.model === 'none' ? '' : pin.model, `${context}: model`);
    assert.equal(run('effort', tool.provider, slot), pin.effort || '', `${context}: effort`);
  }
  for (const tool of selected) {
    const other = tools.find(t => t.provider === 'gpt' && t.provider !== tool.provider) || tools.find(t => t.provider === 'claude' && t.provider !== tool.provider);
    const sentinel = other.provider === 'gpt' ? 'gpt-roundtrip-sentinel' : 'claude-roundtrip-sentinel';
    context = `${tool.provider}: other ${other.provider} standard ${sentinel}`;
    run('set', other.provider, 'standard', sentinel);
    for (const slot of slots) {
      const pin = tool.models.pins[slot] || (slot === 'sub-lead' ? tool.models.pins.lead : undefined);
      assert.ok(pin, `${tool.provider} ${slot}: missing default`);
      context = `${tool.provider} ${slot} ${JSON.stringify(pin)}`;
      run('set', tool.provider, slot, pin.model, ...(pin.effort ? [pin.effort] : []));
      const shown = read(tool.provider, slot, pin.model, pin.effort);
      assert.deepEqual(shown[other.provider].standard, { model: sentinel, effort: null }, `${context}: other show`);
    }
    const effortSlot = slots.find(slot => tool.models.pins[slot]?.model !== 'none' && tool.models.pins[slot]) || slots.find(slot => tool.models.pins[slot]);
    const defaultModel = tool.models.pins[effortSlot].model;
    const effortModel = defaultModel === 'none' ? `${tool.provider}-roundtrip-model` : defaultModel;
    if (defaultModel === 'none' && (!new RegExp(tool.models.format).test(effortModel) || !/^[a-z0-9][a-z0-9._/:-]*$/.test(effortModel))) {
      assert.fail(`${tool.provider}: no candidate model ${effortModel} fits models.format and the pin-file rule; provide a sample model for the effort round trip`);
    }
    if (defaultModel === 'none') context = `${tool.provider}: effort loop uses generated sample model ${effortModel}`;
    for (const effort of tool.models.efforts) {
      context = `${tool.provider} ${effortSlot} ${effortModel} @${effort}`;
      run('set', tool.provider, effortSlot, effortModel, effort);
      const shown = read(tool.provider, effortSlot, effortModel, effort);
      assert.deepEqual(shown[other.provider].standard, { model: sentinel, effort: null }, `${context}: other show`);
    }
    read(other.provider, 'standard', sentinel, null);
    // Exercise values accepted by a format without anchors through the write path.
    if (!tool.models.format.startsWith('^') || !tool.models.format.endsWith('$')) {
      context = `${tool.provider} light invalid model with capitals`;
      run('set', tool.provider, 'light', 'INVALID');
      read(tool.provider, 'light', 'INVALID', null);
    }
  }
}

module.exports = { roundTrip, slots };

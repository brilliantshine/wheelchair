'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const adapter = require('../../connectors/agy/machine');
const bucket = (id, window, remaining_fraction) => ({ id, window, remaining_fraction, reset_time: null });
const raw = groups => ({ status: 'SUCCESS', command: { name: 'usage', data: { groups } } });
test('split pools preserve valid sibling windows and distinguish absence and invalidity', () => {
  const groups = [{ name: 'Gemini Models', buckets: [bucket('gemini-5h', '5h', .4), bucket('gemini-weekly', 'weekly', NaN)] }, { name: 'Claude and GPT models', buckets: [bucket('3p-weekly', 'weekly', .25)] }];
  assert.deepEqual(adapter.parseSplitUsage(raw(groups)), { gemini: { state: 'present', five_hour: { used: 60, resets_at: null }, invalid_windows: ['week'] }, 'third-party': { state: 'present', week: { used: 75, resets_at: null } } });
  assert.deepEqual(adapter.parseSplitUsage(raw([{ name: 'Claude and GPT models', buckets: [bucket('3p-5h', '5h', -1), bucket('3p-weekly', 'weekly', .25)] }])), { gemini: { state: 'absent' }, 'third-party': { state: 'present', invalid_windows: ['five_hour'], week: { used: 75, resets_at: null } } });
  assert.deepEqual(adapter.parseSplitUsage(raw([{ name: 'Claude and GPT models', buckets: [bucket('3p-5h', '5h', NaN)] }])), { gemini: { state: 'absent' }, 'third-party': { state: 'invalid', invalid_windows: ['five_hour'] } });
  assert.deepEqual(adapter.parseSplitUsage(raw([{ name: 'Claude and GPT models', buckets: [bucket('3p-5h', '5h', .2), bucket('3p-5h', '5h', .3)] }])), { gemini: { state: 'absent' }, 'third-party': { state: 'invalid', invalid_windows: ['five_hour'] } });
  assert.deepEqual(adapter.parseSplitUsage(raw([{ name: 'Gemini Models', buckets: null }])), { gemini: { state: 'invalid' }, 'third-party': { state: 'absent' } });
  assert.throws(() => adapter.parseSplitUsage({ status: 'FAIL' }));
});


test('catalog uses authoritative refresh contract and preserves known empty', async t => {
  const fs = require('node:fs/promises'), path = require('node:path');
  const { makeTemp } = require('../../test-support/run-dir');
  const dir = await makeTemp('agy-catalog-'), script = path.join(dir, 'model.sh');
  const prior = process.env.WHEELCHAIR_AGY_MODEL_SCRIPT;
  t.after(() => { if (prior === undefined) delete process.env.WHEELCHAIR_AGY_MODEL_SCRIPT; else process.env.WHEELCHAIR_AGY_MODEL_SCRIPT = prior; });
  process.env.WHEELCHAIR_AGY_MODEL_SCRIPT = script;
  const write = data => fs.writeFile(script, data, { mode: 0o755 });
  await write(`#!/bin/sh\n[ "$#" = 1 ] && [ "$1" = agy-catalog ] || exit 2\nprintf '%s\\n' '{"state":"known","models":[]}'\n`);
  assert.deepEqual(await adapter.modelCatalog(dir), { state: 'known', models: [] });
  await write(`#!/bin/sh\nprintf '%s\\n' '{"state":"known","models":[{"value":"gemini-test","label":"Test","efforts":["high"],"pool":"gemini"}]}'\n`);
  assert.deepEqual(await adapter.modelCatalog(dir), { state: 'known', models: [{ value: 'gemini-test', label: 'Test', efforts: ['high'], pool: 'gemini' }] });
  await write('#!/bin/sh\nexit 1\n');
  assert.deepEqual(await adapter.modelCatalog(dir), { state: 'unknown', models: [] });
});

test('split probe executes once and returns both pools while legacy shape remains', async t => {
  const fs = require('node:fs/promises'), path = require('node:path');
  const { makeTemp } = require('../../test-support/run-dir');
  const dir = await makeTemp('agy-probe-'), log = path.join(dir, 'calls');
  const body = raw([{ name: 'Claude and GPT models', buckets: [bucket('3p-5h', '5h', .5)] }, { name: 'Gemini Models', buckets: [bucket('gemini-weekly', 'weekly', .8)] }]);
  await fs.writeFile(path.join(dir, 'agy'), `#!/bin/sh\nprintf 'call\\n' >> "$PROBE_LOG"\nprintf '%s\\n' '${JSON.stringify(body)}'\n`, { mode: 0o755 });
  const oldPath = process.env.PATH, oldLog = process.env.PROBE_LOG;
  t.after(() => { process.env.PATH = oldPath; if (oldLog === undefined) delete process.env.PROBE_LOG; else process.env.PROBE_LOG = oldLog; });
  process.env.PATH = dir + ':' + oldPath; process.env.PROBE_LOG = log;
  const split = await adapter.usageProbe(dir, { split_quotas: 1 });
  assert.equal(split.pools['third-party'].five_hour.used, 50);
  assert.equal(split.pools.gemini.week.used, (1 - .8) * 100);
  assert.equal((await fs.readFile(log, 'utf8')).trim().split('\n').length, 1);
  assert.equal((await adapter.usageProbe(dir)).week.used, (1 - .8) * 100);
});

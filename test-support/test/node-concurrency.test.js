'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { chooseConcurrency } = require('../node-concurrency');
const pkg = require('../../viewer/package.json');
test('CPU counts and overrides', () => {
  for (const [cpus, expected] of [[1,2],[2,2],[4,2],[8,2],[12,4],[16,5],[24,6],[32,6]]) assert.equal(chooseConcurrency({ cpus }), expected);
  for (const override of ['1', '7', '123']) assert.equal(chooseConcurrency({ cpus: 16, override }), Number(override));
  for (const override of ['', '0', '-1', '01', '2.5', 'a', ' 3']) assert.equal(chooseConcurrency({ cpus: 16, override }), 5);
});
test('CLI reads environment override', () => {
  const result = spawnSync(process.execPath, [require.resolve('../node-concurrency')], { env: { ...process.env, WHEELCHAIR_NODE_CONCURRENCY: '4' }, encoding: 'utf8' });
  assert.equal(result.status, 0); assert.equal(result.stdout, '4\n');
});
test('viewer test script applies cap and unquoted glob', () => {
  assert.equal(pkg.scripts.test, 'node --test --test-concurrency=$(node ../test-support/node-concurrency.js) test/*.test.js');
});

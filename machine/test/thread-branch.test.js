'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const branch = require('../lib/thread-branch');

const id = '0123456789ab';

test('nameFrom normalizes titles and truncates at the specified boundary', () => {
  assert.equal(branch.nameFrom('Readable Branch Names'), 'readable-branch-names');
  assert.equal(branch.nameFrom('Café déjà vu'), 'cafe-deja-vu');
  assert.equal(branch.nameFrom('東京'), null);
  assert.equal(branch.nameFrom('Hello, 世界 42'), 'hello-42');
  assert.equal(branch.nameFrom('a'.repeat(40)), 'a'.repeat(40));
  assert.equal(branch.nameFrom('alpha-'.padEnd(40, 'b') + '-tail'), 'alpha-' + 'b'.repeat(34));
  assert.equal(branch.nameFrom('a'.repeat(41) + '-tail'), 'a'.repeat(40));
  const shortened = 'first-verylongword-' + 'b'.repeat(30) + '-last';
  assert.equal(branch.nameFrom(shortened), 'first-verylongword');
  assert.equal(branch.nameFrom(shortened).endsWith('-'), false);
  assert.equal(branch.matches(branch.named(shortened, id), id), true);
  assert.equal(branch.nameFrom(id), `t-${id}`);
  assert.equal(branch.nameFrom(''), null);
  assert.equal(branch.nameFrom(null), null);
});

test('named branch forms match only valid names and their own ID', () => {
  const titles = ['Readable Branch Names', 'Café déjà vu', 'a'.repeat(40), 'alpha beta', id];
  for (const title of titles) assert.equal(branch.matches(branch.named(title, id), id), true);
  assert.equal(branch.idOnly(id), `wc/${id}`);
  assert.equal(branch.matches(`wc/other/${id}`, id), true);
  assert.equal(branch.matches(`wc/name/ffffffffffff`, id), false);
  for (const name of ['', 'Upper', 'two--words', '-lead', 'trail-', 'a'.repeat(43), 'one/two', id, 'name\n']) {
    assert.equal(branch.matches(`wc/${name}/${id}`, id), false, name);
  }
  assert.equal(branch.matches(`wc/name/${id}\n`, id), false);
  assert.equal(branch.matches(`wc/name/${id}/extra`, id), false);
  assert.equal(branch.matches(`wc/name/${id}`, 'bad'), false);
  assert.equal(branch.matches(`wc/name/${id.toUpperCase()}`, id), false);
});

test('identity canonicalizes matching branches and preserves all others', () => {
  assert.equal(branch.identity(`wc/${id}`, id), `wc/${id}`);
  assert.equal(branch.identity(`wc/readable/${id}`, id), `wc/${id}`);
  assert.equal(branch.identity(`wc/other/${id}`, id), `wc/${id}`);
  assert.equal(branch.identity(`wc/readable/${id}`, 'ffffffffffff'), `wc/readable/${id}`);
  assert.equal(branch.identity(undefined, id), undefined);
  assert.equal(branch.identity(null, id), null);
});

test('roundName fits the branch limit and preserves the round suffix', () => {
  assert.equal(branch.roundName('Café work', 2, id), `wc/cafe-work-r2/${id}`);
  assert.equal(branch.roundName('東京', 12, id), `wc/round-r12/${id}`);
  for (const n of [2, 12, 123456]) {
    const result = branch.roundName('a'.repeat(80), n, id);
    assert.equal(branch.matches(result, id), true);
    assert.ok(result.includes(`-r${n}/`));
  }
  assert.throws(() => branch.roundName('title', 0, id), RangeError);
});

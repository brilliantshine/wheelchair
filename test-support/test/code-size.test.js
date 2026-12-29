'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { makeTempSync } = require('../run-dir');
const scope = require('../code-scope');
const size = require('../code-size');
let espree;
try { espree = require(path.join(process.env.WHEELCHAIR_LINT_MODULES || path.resolve(__dirname, '../../viewer/node_modules'), 'espree')); } catch (_) { /* Optional tool. */ }
function repo() {
  const root = makeTempSync('code-size-');
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  git('init', '-q', '-b', 'main'); git('config', 'user.email', 'test@example.com'); git('config', 'user.name', 'Test');
  const write = (file, text) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };
  const commit = () => { git('add', '-A'); git('commit', '-qm', 'fixture', '--allow-empty'); return git('rev-parse', 'HEAD'); };
  write('seed.txt', 'seed'); const base = commit();
  const check = (ref = base) => ({ files: size.checkFiles({ root, files: scope.listFiles(root).files, base: ref }), functions: espree && size.checkFunctions({ root, files: scope.listFiles(root).files, base: ref, espree }) });
  return { root, git, write, commit, base, check };
}
const block = n => 'x\n'.repeat(n);
const fn = (name, n) => `function ${name}() {\n${'void 0;\n'.repeat(n - 2)}}\n`;
const functionTest = (name, run) => test(name, { skip: !espree && 'espree unavailable' }, run);
test('1 file boundaries and unterminated line', () => {
  const r = repo();
  for (const n of [500, 501, 1000, 1001]) r.write(`f${n}.css`, block(n - 1) + 'x');
  r.git('add', '.'); const out = r.check().files;
  assert.equal(out.failures.length, 1); assert.match(out.failures[0].file, /1001/);
  assert.equal(out.warnings.filter(x => /file has/.test(x.message)).length, 3);
  assert.ok(out.warnings.some(x => x.file === null && /3 files exceed/.test(x.message)));
});
functionTest('2 function boundaries', () => {
  const r = repo(); r.write('a.js', [100, 101, 200, 201].map(n => fn(`f${n}`, n)).join('')); r.git('add', '.');
  const out = r.check().functions; assert.equal(out.failures.length, 1); assert.match(out.failures[0].message, /f201/); assert.equal(out.warnings.filter(x => /function f/.test(x.message)).length, 3); assert.ok(out.warnings.some(x => x.file === null && /3 functions exceed/.test(x.message)));
});
functionTest('3 own lines subtract direct multiline spans once including wrappers', () => {
  const r = repo();
  const inner = `const x = () => {\n${fn('deep', 150)}};\n`;
  const body = `${'void 0;\n'.repeat(199)}${inner}const a = () => {\nvoid 0;\n}, b = () => {\nvoid 0;\n};\nconst c = () => 1;\n`;
  r.write('a.js', `(function () {\n${body}})();\n`); r.git('add', '.');
  const out = r.check().functions;
  assert.equal(out.failures.length, 1);
  assert.match(out.failures[0].message, /anonymous has 202 own lines/);
  assert.ok(out.warnings.some(x => /deep has 150 own lines/.test(x.message)));
});
test('4 frozen files and unchanged giant function', () => {
  const r = repo(); r.write('a.js', fn('giant', 1003)); const base = r.commit();
  assert.equal(r.check(base).files.failures.length, 0); if (espree) assert.equal(r.check(base).functions.failures.length, 0);
  r.write('a.js', fn('giant', 1003).replace('void 0;', 'void 1;')); assert.equal(r.check(base).files.failures.length, 0);
  r.write('a.js', fn('giant', 1002)); assert.equal(r.check(base).files.failures.length, 0);
  r.write('a.js', fn('giant', 1004)); assert.equal(r.check(base).files.failures.length, 1);
});
functionTest('5 frozen functions same smaller larger', () => {
  const r = repo(); r.write('a.js', fn('a', 203)); const base = r.commit();
  r.write('a.js', fn('a', 203).replace('void 0;', 'void 1;')); assert.equal(r.check(base).functions.failures.length, 0);
  for (const n of [203, 202, 204]) { r.write('a.js', fn('a', n)); assert.equal(r.check(base).functions.failures.length, n === 204 ? 1 : 0); }
});
test('6 growth already on base passes', () => { const r = repo(); r.write('a.css', block(1000)); r.commit(); r.git('checkout', '-qb', 'feature'); r.write('a.css', 'branch\n' + block(999)); r.commit(); r.git('checkout', '-q', 'main'); r.write('a.css', block(1001)); const base = r.commit(); r.git('checkout', '-q', 'feature'); r.write('a.css', 'branch\n' + block(1000)); assert.equal(r.check(base).files.failures.length, 0); });
test('7 merge compares with first parent in Actions', () => {
  const r = repo(); r.write('a.css', 'start\n' + block(999) + 'end\n'); r.commit();
  r.git('checkout', '-qb', 'feature'); r.write('a.css', 'start\nfeature\n' + block(999) + 'end\n'); r.commit();
  r.git('checkout', '-q', 'main'); r.write('a.css', 'start\n' + block(999) + 'main\nend\n'); r.commit();
  r.git('merge', '--no-ff', '-qm', 'merge', 'feature');
  const base = size.resolveBase({ root: r.root, env: { GITHUB_ACTIONS: 'true' } }); assert.equal(r.check(base).files.failures.length, 1);
});
test('8 base selection and invalid explicit base', () => {
  const r = repo();
  r.git('checkout', '-qb', 'feature'); r.write('feature.txt', 'feature'); const feature = r.commit();
  r.git('checkout', '-q', 'main'); r.write('main.txt', 'main'); const main = r.commit();
  r.git('update-ref', 'refs/remotes/origin/main', feature);
  r.git('checkout', '-q', 'feature');
  assert.equal(size.resolveBase({ root: r.root, base: main, env: { GITHUB_ACTIONS: 'true' } }), main);
  assert.equal(size.resolveBase({ root: r.root, env: {} }), feature);
  r.git('update-ref', '-d', 'refs/remotes/origin/main');
  assert.equal(size.resolveBase({ root: r.root, env: {} }), r.base);
  assert.throws(() => size.resolveBase({ root: r.root, base: 'no-such-ref' }));
  r.git('branch', '-D', 'main');
  assert.equal(size.resolveBase({ root: r.root, env: {} }), null);
  assert.match(r.check(null).files.skipped, /no base/);
});
test('9 renamed frozen file', () => {
  const r = repo(); r.write('a.css', block(1001)); const base = r.commit(); r.git('mv', 'a.css', 'b.css'); assert.equal(r.check(base).files.failures.length, 0);
  r.write('b.css', block(1002)); assert.equal(r.check(base).files.failures.length, 1);
});
functionTest('10 same-name lists sort longest first', () => {
  const r = repo(); r.write('a.js', fn('a', 220) + fn('a', 210)); const base = r.commit();
  r.write('a.js', fn('a', 5) + fn('a', 210) + fn('a', 220)); assert.equal(r.check(base).functions.failures.length, 0);
});
functionTest('11 moves need a disappeared named function', () => {
  const r = repo(); r.write('a.js', fn('a', 201) + `test('x', () => {\n${'void 0;\n'.repeat(199)}});\n`); r.write('b.js', ''); const base = r.commit();
  r.write('a.js', ''); r.write('b.js', fn('a', 201)); assert.equal(r.check(base).functions.failures.length, 0);
  r.write('a.js', fn('a', 201)); assert.equal(r.check(base).functions.failures.length, 1);
  r.write('a.js', ''); r.write('b.js', `test('y', () => {\n${'void 0;\n'.repeat(199)}});\n`); assert.equal(r.check(base).functions.failures.length, 1);
});
functionTest('12 renamed anonymous and one-to-one matching', () => {
  const r = repo(); r.write('a.js', `(function () {\n${'void 0;\n'.repeat(199)}})();\n`); const base = r.commit();
  r.write('a.js', fn('a', 201)); assert.equal(r.check(base).functions.failures.length, 0);
  r.write('a.js', fn('a', 201) + fn('b', 201)); assert.equal(r.check(base).functions.failures.length, 1);
});
test('13 new giant beside a shrunk giant fails', () => {
  const r = repo(); r.write('a.css', block(1100)); const base = r.commit(); r.write('a.css', block(1001)); r.write('b.css', block(1001)); r.git('add', '.'); assert.equal(r.check(base).files.failures.length, 1);
});
test('14 approvals require changed reason and respect ceiling', () => {
  const r = repo(); r.write('a.css', block(1001)); r.git('add', '.');
  const approvals = (lines, reason) => JSON.stringify({ files: { 'a.css': { lines, reason } }, functions: {} });
  r.write('test-support/size-approvals.json', approvals(1001, 'agreed')); assert.equal(r.check().files.failures.length, 0); assert.match(r.check().files.warnings.at(-1).message, /approved/);
  const base = r.commit(); r.write('a.css', block(1002)); assert.equal(r.check(base).files.failures.length, 1);
  r.write('test-support/size-approvals.json', approvals(1002, 'agreed')); assert.equal(r.check(base).files.failures.length, 1);
  r.write('test-support/size-approvals.json', approvals(1002, '')); assert.equal(r.check(base).files.failures.length, 1);
  r.write('test-support/size-approvals.json', approvals(1001, 'new')); assert.equal(r.check(base).files.failures.length, 1);
});
functionTest('15 approval covers second same-named function', () => {
  const r = repo(); r.write('a.js', fn('a', 220)); const base = r.commit(); r.write('a.js', fn('a', 220) + fn('a', 201));
  r.write('test-support/size-approvals.json', JSON.stringify({ files: {}, functions: { 'a.js::a': { lines: 201, reason: 'agreed' } } })); assert.equal(r.check(base).functions.failures.length, 0); assert.match(r.check(base).functions.warnings.at(-1).message, /approved/);
});
test('16 untracked is reported and deleted tracked skipped', () => {
  const r = repo(); r.write('a.js', ''); r.commit(); fs.unlinkSync(path.join(r.root, 'a.js')); r.write('b.js', ''); const listed = scope.listFiles(r.root); assert.deepEqual(listed.files, []); assert.deepEqual(listed.untracked, ['b.js']);
});
test('17 kinds exemptions and test names', () => {
  for (const [ext, kind] of Object.entries({ js: 'js', mjs: 'js', cjs: 'js', py: 'python', sh: 'shell', css: 'css', html: 'html' })) assert.equal(scope.kindOf(`a.${ext}`, () => { throw Error(); }), kind);
  assert.equal(scope.kindOf('run', () => '#!/usr/bin/env python3'), 'python'); assert.equal(scope.kindOf('run', () => '#!/bin/bash'), 'shell'); assert.equal(scope.kindOf('run', () => '#!/bin/sh'), 'shell'); assert.equal(scope.kindOf('run', () => 'hello'), null);
  for (const p of ['viewer/vendor/a.js', 'docs/a.js', 'x/fixtures/a.js']) assert.equal(scope.kindOf(p, () => ''), null);
  for (const p of ['test/a.js', 'x/tests/a.js', 'test-support/a.js', 'a.test.js', 'a.spec.js']) assert.equal(scope.isTest(p), true);
  for (const p of ['app/a.js', 'app/test', 'fixtures']) assert.equal(scope.isTest(p), false);
  assert.equal(scope.kindOf('fixtures', () => '#!/bin/sh'), 'shell');
  assert.deepEqual(scope.exemptGlobs, ['viewer/vendor/**', 'docs/**', '**/fixtures/**']);
});
test('18 file checks need no espree', () => { const r = repo(); r.write('a.css', block(1001)); r.git('add', '.'); assert.equal(size.checkFiles({ root: r.root, files: scope.listFiles(r.root).files, base: r.base }).failures.length, 1); });
functionTest('19 invalid syntax reports file and line', () => { const r = repo(); r.write('bad.js', 'export const x = 1;\n\nconst = ;\n'); r.git('add', '.'); const out = r.check().functions; assert.equal(out.failures[0].file, 'bad.js'); assert.equal(out.failures[0].line, 3); });

functionTest('deleted and exempt sources, rename and one-to-one moves', () => {
  const r = repo(); r.write('a.js', fn('a', 201)); r.write('docs/old.js', fn('b', 201)); const base = r.commit();
  fs.unlinkSync(path.join(r.root, 'a.js')); r.write('b.js', fn('a', 201)); r.git('add', '-A');
  assert.equal(r.check(base).functions.failures.length, 0);
  r.write('c.js', fn('a', 201)); r.git('add', '-A'); assert.equal(r.check(base).functions.failures.length, 1);
  r.write('b.js', fn('renamed', 201)); assert.equal(r.check(base).functions.failures.length, 1);
  fs.unlinkSync(path.join(r.root, 'docs/old.js')); r.write('c.js', fn('b', 201)); r.git('add', '-A'); assert.equal(r.check(base).functions.failures.length, 1);
});
functionTest('renamed file retains function baseline and commonjs parses', () => {
  const r = repo(); r.write('a.js', fn('a', 201)); const base = r.commit(); r.git('mv', 'a.js', 'b.js');
  r.write('b.js', fn('a', 201).replace('void 0;', 'void 1;')); assert.equal(r.check(base).functions.failures.length, 0);
  r.write('return.js', '#!/usr/bin/env node\nif (1) return;\n'); r.git('add', '.'); assert.equal(r.check(base).functions.failures.length, 0);
});
functionTest('constructor callbacks use the constructor name', () => {
  const r = repo(); r.write('a.js', `new Promise(() => {\n${'void 0;\n'.repeat(199)}});\n`); r.git('add', '.');
  assert.match(r.check().functions.failures[0].message, /::Promise/);
});
test('git errors are not mistaken for absent base paths', () => {
  const r = repo(); r.write('a.css', block(1001)); const base = r.commit(); r.write('a.css', block(1002));
  const bin = path.join(r.root, 'bin'); fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'git'), '#!/bin/sh\nif [ "$1" = show ]; then exit 42; fi\nexec /usr/bin/git "$@"\n', { mode: 0o755 });
  const before = process.env.PATH; process.env.PATH = `${bin}:${before}`;
  try { assert.throws(() => r.check(base)); } finally { process.env.PATH = before; }
});
test('no base means approvals are inactive', () => {
  const r = repo(); r.write('test-support/size-approvals.json', JSON.stringify({ files: { 'a.css': { lines: 1200, reason: 'yes' } }, functions: {} }));
  assert.ok(!r.check(null).files.warnings.some(x => /approved/.test(x.message)));
});

functionTest('one source cannot excuse a rename and a move', () => {
  const r = repo(); r.write('a.js', fn('old', 201)); r.write('b.js', ''); const base = r.commit();
  r.write('a.js', fn('renamed', 201)); r.write('b.js', fn('old', 201));
  assert.equal(r.check(base).functions.failures.length, 1);
});
functionTest('deleted source supplies a moved function', () => {
  const r = repo(); r.write('a.js', fn('a', 201)); r.write('b.js', 'void 0;\n'); const base = r.commit();
  fs.unlinkSync(path.join(r.root, 'a.js')); r.write('b.js', 'void 0;\n' + fn('a', 201));
  assert.equal(r.check(base).functions.failures.length, 0);
});
functionTest('deleted exempt source cannot supply a moved function', () => {
  const r = repo(); r.write('docs/old.js', fn('a', 201)); r.write('b.js', 'void 0;\n'); const base = r.commit();
  fs.unlinkSync(path.join(r.root, 'docs/old.js')); r.write('b.js', 'void 0;\n' + fn('a', 201));
  assert.equal(r.check(base).functions.failures.length, 1);
});
functionTest('one deleted source cannot excuse moves into two files', () => {
  const r = repo(); r.write('a.js', fn('a', 201)); r.write('b.js', 'void 0;\n'); r.write('c.js', 'void 0;\n'); const base = r.commit();
  fs.unlinkSync(path.join(r.root, 'a.js')); r.write('b.js', 'void 0;\n' + fn('a', 201)); r.write('c.js', 'void 0;\n' + fn('a', 201));
  assert.equal(r.check(base).functions.failures.length, 1);
});

functionTest('unnamed wrappers match available baselines beside other unnamed functions', () => {
  const r = repo();
  const wrapper = (name, n) => `(function ${name}() {\n${'void 0;\n'.repeat(n - 2)}})();\n`;
  r.write('a.js', wrapper('', 201) + '[() => 1];\n'); const base = r.commit();
  r.write('a.js', wrapper('wrap', 201) + '[() => 1];\n'); assert.equal(r.check(base).functions.failures.length, 0);
  r.write('a.js', wrapper('wrap', 202) + '[() => 1];\n'); assert.equal(r.check(base).functions.failures.length, 1);
  r.write('a.js', wrapper('', 201) + wrapper('wrap', 201) + '[() => 1];\n'); assert.equal(r.check(base).functions.failures.length, 1);
  r.write('a.js', [644, 120, 30].map(n => wrapper('', n)).join('')); const base2 = r.commit();
  for (const [sizes, expected] of [[[120, 30], 0], [[300], 1], [[150], 0]]) {
    r.write('a.js', wrapper('main', 640) + sizes.map(n => wrapper('', n)).join(''));
    assert.equal(r.check(base2).functions.failures.length, expected);
  }
});
functionTest('callback rename consumes one old callback', () => {
  const r = repo(); const callback = `test('x', () => {\n${'void 0;\n'.repeat(199)}});\n`;
  r.write('a.js', callback + 'test("short", () => 1);\n'); const base = r.commit();
  r.write('a.js', fn('named', 201) + 'test("short", () => 1);\n'); assert.equal(r.check(base).functions.failures.length, 0);
  r.write('a.js', fn('named', 201) + fn('second', 201)); assert.equal(r.check(base).functions.failures.length, 1);
});
functionTest('named source still present cannot excuse rename or copy', () => {
  const r = repo(); r.write('a.js', fn('old', 201)); r.write('b.js', 'void 0;\n'); const base = r.commit();
  r.write('a.js', fn('old', 3) + fn('renamed', 201)); assert.equal(r.check(base).functions.failures.length, 1);
  r.write('a.js', fn('old', 3) + 'void 1;\n'); r.write('b.js', fn('old', 201)); assert.equal(r.check(base).functions.failures.length, 1);
});
functionTest('warnings distinguish renamed, moved and new functions', () => {
  const r = repo(); r.write('a.js', fn('old', 150) + fn('move', 201)); r.write('b.js', 'void 0;\n'); const base = r.commit();
  r.write('a.js', fn('renamed', 150) + fn('fresh', 110)); r.write('b.js', fn('move', 201));
  const out = r.check(base).functions;
  assert.equal(out.warnings.filter(w => /function (renamed|move) has/.test(w.message)).length, 0);
  assert.ok(out.warnings.some(w => /function fresh has 110 own lines \(new function;/.test(w.message)));
});
functionTest('non-parser errors propagate from current and base parsing', () => {
  const r = repo(); r.write('a.js', 'void 0;\n'); const base = r.commit(); r.write('a.js', 'void 1;\n');
  const files = scope.listFiles(r.root).files; let calls = 0;
  const broken = { parse(text, options) { if (++calls === 2) throw new Error('internal bug'); return espree.parse(text, options); } };
  assert.throws(() => size.checkFunctions({ root: r.root, files, base, espree: broken }), /internal bug/);
  assert.throws(() => size.checkFunctions({ root: r.root, files, base, espree: { parse() { throw new Error('internal bug'); } } }), /internal bug/);
});
functionTest('smallest eligible old function is reserved for renames and moves', () => {
  const r = repo(); r.write('a.js', fn('large', 240) + fn('small', 210)); r.write('b.js', 'void 0;\n'); r.write('c.js', 'void 0;\n'); const base = r.commit();
  r.write('a.js', fn('first', 205) + fn('second', 230));
  assert.equal(r.check(base).functions.failures.length, 0);
  r.write('a.js', 'void 0;\n'); r.write('b.js', fn('move', 240) + 'void 1;\n'); r.write('c.js', 'void 2;\n');
  r.write('a.js', fn('move', 240)); r.write('b.js', fn('move', 210)); const base2 = r.commit();
  r.write('a.js', fn('renamed', 230)); r.write('b.js', 'void 1;\n'); r.write('c.js', fn('move', 205));
  assert.equal(r.check(base2).functions.failures.length, 0);
});
test('size failures explain the allowance and remedies', () => {
  const r = repo(); r.write('a.css', block(1002)); r.write('a.js', fn('large', 201)); r.git('add', '.');
  const out = r.check();
  assert.match(out.files.failures[0].message, /it may have at most 1000; put new code in another file, or move code out first/);
  if (espree) assert.match(out.functions.failures[0].message, /it may have at most 200; put new code in another function, or move code out first/);
});
functionTest('moves reserve their sources before renames', () => {
  const r = repo(); r.write('a.js', fn('move', 201) + fn('other', 201)); r.write('b.js', 'void 0;\n'); const base = r.commit();
  r.write('a.js', fn('renamed', 201)); r.write('b.js', fn('move', 201));
  assert.equal(r.check(base).functions.failures.length, 0);
});
functionTest('invalid approvals fail both checks and preserve other findings', () => {
  const r = repo(); r.write('a.js', fn('large', 201)); r.git('add', '.');
  for (const text of ['{', JSON.stringify({ files: { a: { lines: 0, reason: 'yes' } }, functions: {} }), JSON.stringify({ files: {}, functions: { a: { lines: 201, reason: 2 } } })]) {
    r.write('test-support/size-approvals.json', text);
    const out = r.check();
    for (const result of [out.files, out.functions]) assert.match(result.failures[0].message, /^invalid approvals: /);
    assert.ok(out.functions.failures.some(x => /large/.test(x.message)));
  }
  const base = r.commit(); r.write('test-support/size-approvals.json', '{"files":{},"functions":{}}');
  for (const result of Object.values(r.check(base))) assert.match(result.failures[0].message, new RegExp(`invalid approvals at base ${base}:`));
});
functionTest('internal SyntaxError is not a parser diagnostic', () => {
  const r = repo(); r.write('a.js', 'void 0;\n'); r.git('add', '.');
  assert.throws(() => size.checkFunctions({ root: r.root, files: scope.listFiles(r.root).files, base: r.base, espree: { parse() { throw new SyntaxError('internal bug'); } } }), /internal bug/);
});

'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');
const { makeTempSync } = require('../run-dir');
const source = path.resolve(__dirname, '../..');
const realModules = process.env.WHEELCHAIR_LINT_MODULES || (fs.existsSync(path.join(source, 'viewer/node_modules/eslint/bin/eslint.js')) ? path.join(source, 'viewer/node_modules') : null);
function write(root, file, content) {
  const target = path.join(root, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}
function git(root, ...args) { return execFileSync('git', args, { cwd: root, stdio: 'pipe', encoding: 'utf8' }).trim(); }
function setup(real = false) {
  const root = makeTempSync('code-checks-');
  for (const file of ['test-support/code-checks.js', 'test-support/code-scope.js', 'test-support/code-size.js', 'eslint.config.js']) write(root, file, fs.readFileSync(path.join(source, file)));
  write(root, 'test-support/size-approvals.json', '{"files":{},"functions":{}}');
  write(root, 'app.js', 'module.exports = 1;\n');
  write(root, 'test/sample.test.js', 'module.exports = 1;\n');
  write(root, 'script.py', 'print(1)\n');
  write(root, 'script.sh', '#!/bin/sh\necho ok\n');
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin);
  for (const tool of ['git', 'node']) fs.symlinkSync(execFileSync('which', [tool], { encoding: 'utf8' }).trim(), path.join(bin, tool));
  for (const tool of ['pyflakes', 'shellcheck']) { write(root, `bin/${tool}`, '#!/bin/sh\nexit 0\n'); fs.chmodSync(path.join(bin, tool), 0o755); }
  const mods = path.join(root, 'mods');
  if (real) fs.symlinkSync(realModules, mods);
  else {
    write(root, 'mods/espree/index.js', "exports.parse = () => ({ type: 'Program', body: [] });");
    write(root, 'mods/globals/index.js', 'module.exports = {};');
    write(root, 'mods/eslint/bin/eslint.js', "console.log('[]');");
  }
  git(root, 'init', '-q'); git(root, 'config', 'user.email', 'test@example.com'); git(root, 'config', 'user.name', 'Test');
  git(root, 'add', '.'); git(root, 'commit', '-qm', 'base');
  return { root, bin, mods };
}
function check(ctx, ...args) {
  return spawnSync(process.execPath, [path.join(ctx.root, 'test-support/code-checks.js'), '--base', 'HEAD', ...args], { cwd: ctx.root, env: { ...process.env, PATH: ctx.bin, WHEELCHAIR_LINT_MODULES: ctx.mods }, encoding: 'utf8' });
}
function executable(ctx, name, script) { write(ctx.root, `bin/${name}`, `#!/bin/sh\n${script}\n`); fs.chmodSync(path.join(ctx.bin, name), 0o755); }

test('clean checks pass and warnings do not change the exit code', () => {
  const ctx = setup(); write(ctx.root, 'extra.js', 'let x;');
  const r = check(ctx); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /warning: untracked code files/); assert.match(r.stdout, /code checks: passed\n$/);
});
test('missing tools skip and require-all fails', () => {
  for (const [item, expected] of [['eslint', 'ESLint: eslint'], ['espree', 'function lengths: espree'], ['pyflakes', 'pyflakes: pyflakes'], ['shellcheck', 'ShellCheck: shellcheck']]) {
    const ctx = setup();
    if (item === 'eslint') fs.rmSync(path.join(ctx.mods, 'eslint'), { recursive: true });
    else if (item === 'espree') fs.rmSync(path.join(ctx.mods, 'espree'), { recursive: true });
    else fs.unlinkSync(path.join(ctx.bin, item));
    const r = check(ctx); assert.equal(r.status, 0, r.stderr); assert.ok(r.stdout.includes(`warning: skipped ${expected} is not installed`), r.stdout);
    const required = check(ctx, '--require-all'); assert.equal(required.status, 1); assert.ok(required.stdout.endsWith(`code checks: failed (${expected.split(':')[0]})\n`), required.stdout);
  }
});
test('failures do not stop later tools and list every failed check', () => {
  const ctx = setup();
  write(ctx.root, 'mods/eslint/bin/eslint.js', "console.error('crashed'); process.exit(2);");
  executable(ctx, 'pyflakes', 'echo "script.py:2:3: bad python"; exit 1');
  executable(ctx, 'shellcheck', 'echo "script.sh:2:3: warning: bad shell [SC1000]"; exit 1');
  const r = check(ctx); assert.equal(r.status, 1); assert.match(r.stdout, /crashed/); assert.match(r.stdout, /script.py:2 bad python/); assert.match(r.stdout, /script.sh:2 bad shell/); assert.match(r.stdout, /failed \(ESLint, pyflakes, ShellCheck\)/);
});
test('suppression policy enforces test paths, rules, and base counts', () => {
  const ctx = setup(); const file = 'test-support/lint-suppressions.json';
  const set = value => write(ctx.root, file, JSON.stringify(value));
  set({ 'test/sample.test.js': { 'no-unused-vars': { count: 2 } } }); assert.equal(check(ctx).status, 0);
  git(ctx.root, 'add', file); git(ctx.root, 'commit', '-qm', 'baseline');
  for (const [value, reason] of [[{ 'app.js': { 'no-unused-vars': { count: 1 } } }, 'app file'], [{ 'test/sample.test.js': { 'no-undef': { count: 1 } } }, 'rule no-undef'], [{ 'test/new.test.js': { 'no-unused-vars': { count: 1 } } }, 'new entry'], [{ 'test/sample.test.js': { 'no-unused-vars': { count: 3 } } }, 'raised count']]) { set(value); const result = check(ctx); assert.equal(result.status, 1); assert.ok(result.stdout.includes(reason), result.stdout); }
  for (const count of [1, 2]) { set({ 'test/sample.test.js': { 'no-unused-vars': { count } } }); assert.equal(check(ctx).status, 0); }
});
test('unknown argument is a usage error', () => { const r = check(setup(), '--wrong'); assert.notEqual(r.status, 0); assert.match(r.stderr, /usage:/); });

test('pyflakes module fallback and shellcheck findings are normalized', () => {
  const ctx = setup();
  fs.unlinkSync(path.join(ctx.bin, 'pyflakes'));
  executable(ctx, 'python3', 'if [ "$1" = "-c" ]; then exit 0; fi\n[ "$1" = "-m" ] && [ "$2" = "pyflakes" ] || exit 2\necho "script.py:2:3: bad python" >&2\nexit 1');
  executable(ctx, 'shellcheck', 'if [ "$1" = "--version" ]; then exit 0; fi\necho "script.sh:2:3: warning: bad shell [SC1000]"\nexit 1');
  const r = check(ctx);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /script.py:2 bad python/);
  assert.match(r.stdout, /script.sh:2 bad shell \[SC1000\]/);
  assert.match(r.stdout, /failed \(pyflakes, ShellCheck\)/);
});
test('tool crashes and invalid base fail clearly', () => {
  const ctx = setup();
  executable(ctx, 'pyflakes', 'echo python-crash >&2; exit 2');
  executable(ctx, 'shellcheck', 'echo shell-crash >&2; exit 2');
  const r = check(ctx);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /python-crash/);
  assert.match(r.stdout, /shell-crash/);
  assert.match(r.stdout, /failed \(pyflakes, ShellCheck\)/);
  const bad = check(ctx, '--base', 'not-a-ref');
  assert.match(bad.stdout, /^invalid base: not-a-ref\ncode checks: failed \(comparisons\)\n$/);
  assert.equal(bad.stderr, '');
});
test('no base and named untracked files warn', () => {
  const ctx = setup();
  write(ctx.root, 'untracked.js', 'x');
  const run = (...args) => spawnSync(process.execPath, [path.join(ctx.root, 'test-support/code-checks.js'), ...args], { cwd: '/', env: { ...process.env, GITHUB_ACTIONS: 'true', PATH: ctx.bin, WHEELCHAIR_LINT_MODULES: ctx.mods }, encoding: 'utf8' });
  const r = run();
  assert.equal(r.status, 0);
  assert.match(r.stdout, /warning: skipped comparisons: no base could be resolved/);
  assert.match(r.stdout, /warning: untracked code files are not checked; commit them first: untracked\.js/);
  assert.equal((r.stdout.match(/warning: untracked code files/g) || []).length, 1);
  assert.match(run('--require-all').stdout, /failed \(comparisons\)\n$/);
});
test('real ESLint respects area globals and unused options', { skip: !realModules }, () => {
  const ctx = setup(true);
  write(ctx.root, 'app.js', 'console.log(unknownNode);\n');
  write(ctx.root, 'viewer/pages/page.js', 'console.log(unknownPage, process);\n');
  git(ctx.root, 'add', 'viewer/pages/page.js');
  let r = check(ctx);
  assert.match(r.stdout, /app.js:1 .*unknownNode.*no-undef/);
  assert.match(r.stdout, /viewer\/pages\/page.js:1 .*unknownPage.*no-undef/);
  assert.match(r.stdout, /viewer\/pages\/page.js:1 .*process.*no-undef/);
  write(ctx.root, 'app.js', 'function f(arg) { try { throw 1; } catch (err) {} const {a, ...rest} = {a: 1}; return rest; }\nconst _ignored = 1; module.exports = f;\n');
  write(ctx.root, 'viewer/pages/page.js', 'module.exports = document; require("x");\n');
  write(ctx.root, 'viewer/test/globals.test.js', 'console.log(process, document, WCProjectLeadDraft);\n');
  write(ctx.root, 'connectors/pi/extension.js', 'console.log(process, HOOK_PATH, SESSION_NAME);\n');
  write(ctx.root, 'connectors/pi/guard.js', 'console.log(process);\n');
  write(ctx.root, 'other.mjs', 'console.log(process);\n');
  git(ctx.root, 'add', '.');
  r = check(ctx);
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
test('real ESLint honors recorded unused counts', { skip: !realModules }, () => {
  const ctx = setup(true);
  write(ctx.root, 'test/sample.test.js', 'const unused = 1;\n');
  write(ctx.root, 'test-support/lint-suppressions.json', JSON.stringify({ 'test/sample.test.js': { 'no-unused-vars': { count: 1 } } }));
  git(ctx.root, 'add', '.');
  git(ctx.root, 'commit', '-qm', 'suppressions');
  assert.equal(check(ctx).status, 0);
  write(ctx.root, 'test/sample.test.js', 'const unused = 1;\nconst another = 2;\n');
  const r = check(ctx);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /no-unused-vars/);
  write(ctx.root, 'test/sample.test.js', 'module.exports = 1;\n');
  assert.equal(check(ctx).status, 0);
});
test('malformed suppressions fail without a stack', () => {
  const ctx = setup();
  for (const content of ['{', '{"test/x.test.js":{"no-unused-vars":{}}}']) {
    write(ctx.root, 'test-support/lint-suppressions.json', content);
    const r = check(ctx);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /invalid suppressions/);
    assert.doesNotMatch(r.stderr, / at /);
  }
});

test('ESLint warnings and empty crash output are shown', () => {
  const ctx = setup();
  const stub = 'mods/eslint/bin/eslint.js';
  write(ctx.root, stub, `console.log(JSON.stringify([{filePath: ${JSON.stringify(path.join(ctx.root, 'app.js'))}, messages: [{severity: 1, line: 1, message: 'warning here', ruleId: 'x'}]}]));`);
  let r = check(ctx);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /warning: app.js:1 warning here/);
  write(ctx.root, stub, "console.log('[]'); process.exit(2);");
  r = check(ctx);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /\[\]/);
});
test('base read failure is not an absent suppression file', () => {
  const ctx = setup();
  const gitPath = fs.readlinkSync(path.join(ctx.bin, 'git'));
  fs.unlinkSync(path.join(ctx.bin, 'git'));
  executable(ctx, 'git', `case "$*" in *lint-suppressions.json*) exit 1;; esac\nexec '${gitPath}' "$@"`);
  const r = check(ctx);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /lint-suppressions.json/);
});
test('pyflakes parse errors on stderr are preserved', () => {
  const ctx = setup();
  executable(ctx, 'pyflakes', 'if [ "$1" = "--version" ]; then exit 0; fi\nprintf "script.py:2:3: invalid syntax\\n    bad code\\n    ^\\n" >&2\nexit 1');
  const r = check(ctx);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /script.py:2 invalid syntax\n    bad code\n    \^/);
  assert.match(r.stdout, /failed \(pyflakes\)/);
});

'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { makeTempSync } = require('../run-dir');
const picker = path.resolve(__dirname, '../pick-tests.js');
function fixture() {
  const dir = makeTempSync('picker-');
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
  const write = (p, s = '') => { fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }); fs.writeFileSync(path.join(dir, p), s); };
  git('init', '-q'); git('config', 'user.email', 'test@example.com'); git('config', 'user.name', 'Test');
  write('test-support/test-map.json', JSON.stringify([{ glob: 'docs/fixture/**', tests: ['viewer/test/page.spec.js'] }, { glob: 'viewer/app/pages/**', tests: ['viewer/test/page.spec.js'] }]));
  write('viewer/test/foo.test.js', "require('../foo.js')\n"); write('viewer/test/page.spec.js', '');
  write('machine/test/cross.test.js', "require('../../viewer/foo.js')\n"); write('machine/test/bar.test.js', '');
  write('viewer/foo.js', 'a'); write('machine/bar.js', 'a'); write('docs/fixture/data', 'a');
  git('add', '.'); git('commit', '-qm', 'base');
  const commit = () => { git('add', '-A'); git('commit', '-qm', 'change'); };
  const run = (...args) => spawnSync(process.execPath, [picker, ...args], { cwd: dir, encoding: 'utf8' });
  const pick = () => { commit(); const r = run('--base', 'HEAD~1', '--json'); assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };
  return { dir, git, write, pick, run };
}
const names = r => r.suites.map(s => s.suite);
test('changed tests select themselves and renamed tests use only head paths', () => {
  const f = fixture(); f.git('mv', 'viewer/test/foo.test.js', 'viewer/test/new.test.js');
  const r = f.pick(); assert.deepEqual(r.changed, ['viewer/test/foo.test.js', 'viewer/test/new.test.js']); assert.deepEqual(r.suites[0].files, ['viewer/test/new.test.js']);
});
test('deleted test selects code checks', () => { const f = fixture(); f.git('update-index', '--force-remove', 'viewer/test/foo.test.js'); f.git('commit', '-qm', 'delete'); const r = f.run('--base', 'HEAD~1', '--json'); assert.deepEqual(names(JSON.parse(r.stdout)), ['code-checks']); });
test('source imports include cross component and deleted source', () => { const f = fixture(); f.git('update-index', '--force-remove', 'viewer/foo.js'); f.git('commit', '-qm', 'delete'); const r = JSON.parse(f.run('--base', 'HEAD~1', '--json').stdout); assert.deepEqual(names(r), ['viewer-node', 'machine', 'code-checks']); assert.deepEqual(r.suites[1].files, ['machine/test/cross.test.js']); });
test('map covers docs and front-end browser specs', () => { const f = fixture(); f.write('docs/fixture/data', 'b'); f.write('viewer/app/pages/a.js', 'x'); const r = f.pick(); assert.deepEqual(names(r), ['viewer-browser', 'code-checks']); assert.equal(r.suites[0].command, 'node test-support/supervised-run.js --timeout-ms 3600000 --label viewer-browser -- node test-support/cached-run.js --suite viewer-browser -- viewer/test/page.spec.js'); });
test('shared file fans out and full selects all suites', () => { const f = fixture(); f.write('test-support/run-dir.js', 'x'); assert.deepEqual(names(f.pick()), ['viewer-node', 'viewer-browser', 'machine', 'test-support', 'code-checks']); assert.equal(JSON.parse(f.run('--full', '--json').stdout).suites.length, 10); });
test('fallbacks select viewer, machine, and every suite for root', () => { for (const [file, expected] of [['viewer/unknown.js', ['viewer-node','viewer-browser','code-checks']], ['machine/unknown.js', ['machine','code-checks']], ['root.js', ['viewer-node','viewer-browser','machine','test-support','sensitivity','codex','install','sudo-helper','secret-helper','code-checks']]]) { const f = fixture(); f.write(file, 'x'); assert.deepEqual(names(f.pick()), expected); } });
test('unmapped docs and markdown select nothing and bad base fails', () => { const f = fixture(); f.write('docs/other.txt', 'x'); f.write('note.md', 'x'); assert.deepEqual(f.pick().suites, []); assert.equal(f.run('--base', 'HEAD~1').stdout, ''); const bad = f.run('--base', 'nonsense'); assert.equal(bad.status, 1); assert.equal(bad.stderr.trim().split('\n').length, 1); });
test('a docs fixture named in the map selects its test', () => { const f = fixture(); f.write('docs/fixture/data', 'b'); const r = f.pick(); assert.deepEqual(names(r), ['viewer-browser']); assert.deepEqual(r.suites[0].files, ['viewer/test/page.spec.js']); });
test('a source file selects tests named after it without an import', () => { const f = fixture(); f.write('machine/test/baz-more.test.js', ''); f.write('machine/test/bazooka.test.js', ''); f.git('add', '.'); f.git('commit', '-qm', 'tests'); f.write('machine/baz.js', 'x'); const r = f.pick(); assert.deepEqual(names(r), ['machine', 'code-checks']); assert.deepEqual(r.suites[0].files, ['machine/test/baz-more.test.js']); assert.equal(r.suites[0].command, 'node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/baz-more.test.js'); });
test('a front-end page a Node test imports but the map does not name falls back to the viewer suites', () => { const f = fixture(); f.write('viewer/pages/x.js', 'a'); f.write('viewer/test/x.test.js', "require('../pages/x.js')\n"); f.git('add', '.'); f.git('commit', '-qm', 'page'); f.write('viewer/pages/x.js', 'b'); const r = f.pick(); assert.deepEqual(names(r), ['viewer-node', 'viewer-browser', 'code-checks']); assert.equal(r.suites[0].command, 'node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node'); });
test('real repository changes include readers across suites', () => {
  const t = realTree();
  t.reset();
  const cases = [
    ['viewer/app/project-schedule.js', [['viewer-node', 'viewer/test/app-project-schedule.test.js'], ['viewer-node', 'viewer/test/app-project-schedule-delivery.test.js'], ['viewer-node', 'viewer/test/app-project-schedule-routes.test.js'], ['viewer-node', 'viewer/test/app-project-schedule-e2e.test.js']]],
    ['viewer/pages/project-schedule.js', [['viewer-node', 'viewer/test/app-project-schedule.test.js'], ['viewer-node', 'viewer/test/app-project-schedule-delivery.test.js'], ['viewer-node', 'viewer/test/app-project-schedule-routes.test.js'], ['viewer-node', 'viewer/test/app-project-schedule-e2e.test.js']]],
    ['connectors/pi/guard.js', [['machine', 'machine/test/pi-guard.test.js']]],
    ['viewer/doc.js', [['viewer-node', 'viewer/test/routes.test.js'], ['viewer-browser']]],
    ['protocol/sensitivity.md', [['sensitivity']]],
    ['machine/sensitivity/set.sh', [['sensitivity'], ['install'], ['machine']]],
    ['install/guard.sh', [['install'], ['sensitivity'], ['sudo-helper']]],
    ['docs/plans/kimi-code/samples/wire.jsonl', [['viewer-node', 'viewer/test/app-kimi-hub.test.js']]],
    ['viewer/app/sessions.js', [['machine', 'machine/test/name-guard.test.js']]],
    ['viewer/server.js', [['viewer-node', 'viewer/test/routes.test.js'], ['viewer-browser'], ['machine', 'machine/test/name-guard.test.js']]],
    ['machine/test/fixtures/agy/transcript.jsonl', [['viewer-node', 'viewer/test/app-chat.test.js']]]
  ];
  const missing = [];
  for (const [file, expected] of cases) {
    fs.appendFileSync(path.join(t.dir, file), '\n');
    t.git('add', file); t.git('commit', '--quiet', '-m', `change ${file}`);
    const result = spawnSync(process.execPath, ['test-support/pick-tests.js', '--base', 'HEAD~1', '--json'], { cwd: t.dir, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const suites = JSON.parse(result.stdout).suites;
    for (const [suite, reader] of expected) {
      const selection = suites.find(s => s.suite === suite);
      if (!selection || (reader && selection.files.length && !selection.files.includes(reader))) missing.push(`${file}: ${reader || suite}`);
    }
  }
  assert.deepEqual(missing, []);
});
test('problem report sources select their cross-layer tests', () => {
  for (const [file, suite, reader] of [
    ['viewer/pages/problem-report.js', 'viewer-browser', 'viewer/test/problem-report.spec.js'],
    ['viewer/pages/problem-report.css', 'viewer-browser', 'viewer/test/problem-report.spec.js'],
    ['viewer/pages/browser-errors.js', 'viewer-browser', 'viewer/test/problem-report.spec.js'],
    ['machine/lib/report-logs.js', 'viewer-node', 'viewer/test/problem-report.test.js'],
  ]) {
    const f = fixture();
    f.write('test-support/test-map.json', fs.readFileSync(path.resolve(__dirname, '../test-map.json'), 'utf8'));
    f.write(file, 'before'); f.write(reader, ''); f.git('add', '.'); f.git('commit', '-qm', 'sources');
    f.write(file, 'after');
    const selection = f.pick().suites.find(s => s.suite === suite);
    assert.ok(selection && selection.files.includes(reader), `${file} selects ${reader}`);
  }
});
test('private helper changes select the cached helper suite', () => {
  const f = fixture();
  const map = require('../test-map.json');
  f.write('test-support/test-map.json', JSON.stringify(map));
  f.write('secret-helper/service.py', 'previous');
  f.write('viewer/test/app-private-secret-integration.test.js', '');
  f.git('add', '.');
  f.git('commit', '-qm', 'map and service');
  f.write('secret-helper/service.py', 'changed');
  assert.deepEqual(names(f.pick()), ['viewer-node', 'viewer-browser', 'machine', 'secret-helper', 'code-checks']);
  const result = JSON.parse(f.run('--base', 'HEAD~1', '--json').stdout);
  assert.equal(
    result.suites.find(suite => suite.suite === 'secret-helper').command,
    'node test-support/supervised-run.js --timeout-ms 600000 --label secret-helper -- node test-support/cached-run.js --suite secret-helper',
  );
});
test('an additive map entry adds its reader without turning off the fallback', () => { const f = fixture(); f.write('test-support/test-map.json', JSON.stringify([{ glob: 'machine/**', additive: true, tests: ['viewer/test/foo.test.js'] }])); f.git('add', '.'); f.git('commit', '-qm', 'map'); f.write('machine/other.js', 'x'); const r = f.pick(); assert.deepEqual(names(r), ['viewer-node', 'machine', 'code-checks']); assert.deepEqual(r.suites[0].files, ['viewer/test/foo.test.js']); assert.equal(r.suites[1].command, 'node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine'); });
test('an import without an extension finds a .json file', () => { const f = fixture(); f.write('viewer/data.json', '{}'); f.write('machine/test/reads-data.test.js', "require('../../viewer/data')\n"); f.git('add', '.'); f.git('commit', '-qm', 'json'); f.write('viewer/data.json', '{"a":1}'); const r = f.pick(); assert.deepEqual(names(r), ['machine']); assert.deepEqual(r.suites[0].files, ['machine/test/reads-data.test.js']); });

test('map entries reference tracked files and known suites at HEAD', () => {
  const root = path.resolve(__dirname, '../..');
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  const map = JSON.parse(git('show', 'HEAD:test-support/test-map.json'));
  const files = git('ls-tree', '-r', '--name-only', '-z', 'HEAD').split('\0').filter(Boolean);
  const result = require('../pick-tests').staleEntries(map, files);
  const message = result.map(({ glob, target, problem }) => `${glob} -> ${target ?? '(no matching file)'}: ${problem}`).join('\n');
  assert.deepEqual(result, [], message);
});

test('stale map entries identify missing targets and unmatched globs', () => {
  const { staleEntries } = require('../pick-tests');
  const files = ['viewer/test/a.test.js', 'viewer/app/x.js', 'machine/m.js'];
  const map = [
    { glob: 'machine/**', tests: ['machine/test/gone.test.js'] },
    { glob: 'viewer/app/**', additive: true, tests: ['no-such-suite'] },
    { glob: 'nothing/here/**', tests: ['machine'] },
    { glob: 'viewer/**', tests: ['viewer/test/a.test.js', 'machine'] }
  ];
  const result = staleEntries(map, new Set(files));
  assert.deepEqual(result.map(({ glob, target }) => ({ glob, target })), [
    { glob: 'machine/**', target: 'machine/test/gone.test.js' },
    { glob: 'viewer/app/**', target: 'no-such-suite' },
    { glob: 'nothing/here/**', target: null }
  ]);
  for (const { problem } of result) assert.ok(typeof problem === 'string' && problem.length > 0);
});

test('brace alternatives match both plan directories without matching other names', () => {
  const { staleEntries } = require('../pick-tests');
  const map = [{ glob: 'docs/plans/*/{artifacts,graphs}/**', tests: ['viewer-browser'] }];
  for (const dir of ['artifacts', 'graphs']) assert.deepEqual(staleEntries(map, [`docs/plans/example/${dir}/flow.json`]), []);
  assert.equal(staleEntries(map, ['docs/plans/example/other/flow.json']).length, 1);
});

test('test-support and viewer-node whole suites use supervised cached-run', () => {
  const f = fixture();
  f.write('test-support/helper.js', 'x');
  const r = f.pick();
  const ts = r.suites.find(s => s.suite === 'test-support');
  assert.ok(ts);
  assert.equal(ts.command, 'node test-support/supervised-run.js --timeout-ms 600000 --label test-support -- node test-support/cached-run.js --suite test-support');
});

// The real tree, cloned once and reset between tests, with the working map committed as the base.
let sharedRealTree = null;
function realTree() {
  if (sharedRealTree) { sharedRealTree.reset(); return sharedRealTree; }
  const root = path.resolve(__dirname, '../..');
  const dir = makeTempSync('picker-reuse-');
  execFileSync('git', ['clone', '--quiet', root, dir]);
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: 'pipe' }).trim();
  git('config', 'user.email', 'test@example.com'); git('config', 'user.name', 'Test'); git('config', 'core.fileMode', 'true'); git('config', 'core.symlinks', 'true');
  fs.copyFileSync(path.join(root, 'test-support/test-map.json'), path.join(dir, 'test-support/test-map.json'));
  git('add', 'test-support/test-map.json'); git('commit', '--quiet', '--allow-empty', '-m', 'map under test');
  const tested = git('rev-parse', 'HEAD');
  const run = (...args) => spawnSync(process.execPath, [picker, ...args], { cwd: dir, encoding: 'utf8' });
  const json = (...args) => { const r = run(...args); assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };
  const reuse = (base = tested, head = 'HEAD') => json('--reuse', '--base', base, '--head', head, '--json');
  const normal = () => json('--base', 'HEAD~1', '--json');
  const edit = (...files) => { for (const file of files) { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.appendFileSync(path.join(dir, file), '\n'); } git('add', '--', ...files); git('commit', '--quiet', '-m', 'edit'); };
  const reset = () => { git('reset', '--quiet', '--hard', tested); git('clean', '-qfd'); };
  sharedRealTree = { dir, git, tested, run, reuse, normal, edit, reset };
  return sharedRealTree;
}
test('split session files select the live front-door tests and direct readers', () => {
  const t = realTree();
  const map = JSON.parse(fs.readFileSync(path.join(t.dir, 'test-support/test-map.json'), 'utf8'));
  const entry = map.find(item => item.glob === 'viewer/app/sessions/**');
  assert.ok(entry && !entry.additive);
  for (const dir of ['viewer/test', 'machine/test']) {
    for (const name of fs.readdirSync(path.join(t.dir, dir))) {
      if (!/\.(?:test|spec)\.js$/.test(name)) continue;
      const file = `${dir}/${name}`;
      const source = fs.readFileSync(path.join(t.dir, file), 'utf8');
      for (const match of source.matchAll(/\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) {
        if (!match[1].startsWith('.')) continue;
        const target = path.resolve(t.dir, dir, match[1]);
        if (target.startsWith(path.join(t.dir, 'viewer/app/sessions') + path.sep)) {
          assert.ok(entry.tests.includes(file), `${file} requires ${match[1]} but is missing from the entry`);
        }
      }
    }
  }
  t.edit('viewer/app/sessions.js');
  const expected = t.normal().suites.map(suite => ({ suite: suite.suite, files: [...suite.files].sort() }));
  const node = expected.find(suite => suite.suite === 'viewer-node');
  node.files = [...new Set([...node.files, 'viewer/test/sessions-modules.test.js'])].sort();
  for (const file of ['viewer/app/sessions/start.js', 'viewer/app/sessions/event.js']) {
    t.reset(); t.edit(file);
    const actual = t.normal().suites.map(suite => ({ suite: suite.suite, files: [...suite.files].sort() }));
    assert.deepEqual(actual, expected, file);
  }
});
test('split service changes select the full machine suite and its external readers', () => {
  const t = realTree();
  t.edit('machine/lib/service/switch.js');
  const result = t.normal();
  assert.deepEqual(result.changed, ['machine/lib/service/switch.js']);
  const suite = name => result.suites.find(s => s.suite === name);
  assert.deepEqual(suite('machine').files, []);
  assert.deepEqual(suite('secret-helper').files, []);
  assert.deepEqual(suite('viewer-browser').files, ['viewer/test/app-send-now.spec.js']);
  assert.deepEqual(suite('viewer-node').files.slice().sort(), [
    'viewer/test/app-aside-retirement-integration.test.js',
    'viewer/test/app-codex-missed-turn-end.test.js',
    'viewer/test/app-comparison-fallback.test.js',
    'viewer/test/app-comparison-launch.test.js',
    'viewer/test/app-comparison-verifier-delivery.test.js',
    'viewer/test/app-durable-lead-delivery.test.js',
    'viewer/test/app-harnesses.test.js',
    'viewer/test/app-idle-backstop.test.js',
    'viewer/test/app-lead-succession-init.test.js',
    'viewer/test/app-lessons.test.js',
    'viewer/test/app-live-restart.test.js',
    'viewer/test/app-message-start.test.js',
    'viewer/test/app-native-history.test.js',
    'viewer/test/app-native-pilot.test.js',
    'viewer/test/app-native-special.test.js',
    'viewer/test/app-planning-remote-multi.test.js',
    'viewer/test/app-planning-remote-single.test.js',
    'viewer/test/app-planning-split.test.js',
    'viewer/test/app-quiet.test.js',
    'viewer/test/app-terminal-typing-integration.test.js',
    'viewer/test/multi-repo-projects.test.js',
    'viewer/test/start-problems.test.js',
  ].sort());
});
test('both schedule modules select the schedule node tests and browser spec', () => {
  const t = realTree();
  const expected = ['viewer/test/app-project-schedule.test.js', 'viewer/test/app-project-schedule-delivery.test.js', 'viewer/test/app-project-schedule-routes.test.js', 'viewer/test/app-project-schedule-e2e.test.js'];
  for (const file of ['viewer/app/project-schedule.js', 'viewer/pages/project-schedule.js']) {
    t.reset(); t.edit(file);
    const suites = t.normal().suites;
    const node = suites.find(s => s.suite === 'viewer-node');
    const browser = suites.find(s => s.suite === 'viewer-browser');
    assert.ok(node && browser, file);
    for (const reader of expected) assert.ok(node.files.includes(reader), `${file}: ${reader}`);
    assert.ok(browser.files.includes('viewer/test/app-project-schedule.spec.js'), file);
  }
});
const selected = r => r.suites.flatMap(s => s.files.length ? s.files : [s.suite]).sort();
const rules = 'viewer/test/protocol-rules.test.js';
const prompts = ['machine/test/assistant.test.js', 'machine/test/package.test.js', 'machine/test/service.test.js'];

test('reuse carries a passing run over prose and prompts, naming only their readers', () => {
  const t = realTree();
  const cases = [
    ['README.md', []],
    ['docs/guide/review-and-verification.md', []],
    ['docs/plans/reuse-full-run/PLAN.md', []],
    ['docs/maps/full-test-runs.md', []],
    ['machine/AGENTS.md', []],
    ['codex/AGENTS.md', []],
    ['connectors/README.md', []],
    ['protocol/templates/MAP.md', [rules]],
    ['protocol/testing.md', [rules]],
    ['AGENTS.md', [rules]],
    ['CONTRIBUTING.md', [rules]],
    ['protocol/templates/PLAN.md', [rules]],
    ['protocol/templates/COMPLETION.md', [rules]],
    ['protocol/app/lead.md', [...prompts, rules]],
    ['protocol/app/worker.md', ['machine/test/service.test.js', rules]],
    ['protocol/app/project-lead.md', ['machine/test/project-lead.test.js', rules]],
    ['protocol/app/aside.md', ['machine/test/pi-guard.test.js', rules]],
    ['protocol/sensitivity.md', ['sensitivity']],
    ['secret-helper/README.md', ['secret-helper']]
  ];
  for (const [file, expected] of cases) {
    t.reset(); t.edit(file);
    const r = t.reuse();
    assert.deepEqual([r.eligible, r.changed, selected(r)], [true, [file], [...expected].sort()], file);
  }
  t.reset(); t.edit('protocol/app/worker.md');
  assert.deepEqual(t.reuse().suites.map(s => s.command), [
    `node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- ${rules}`,
    'node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/service.test.js'
  ]);
  t.reset(); t.edit('protocol/sensitivity.md');
  assert.deepEqual(t.reuse().suites.map(s => s.command), ['node test-support/supervised-run.js --timeout-ms 600000 --label sensitivity -- node test-support/cached-run.js --suite sensitivity']);
  // The ordinary picker and full mode keep their broad selections and their shape.
  const ordinary = t.normal();
  assert.deepEqual([Object.keys(ordinary), ordinary.suites.length], [['changed', 'suites'], 9]);
  assert.equal(t.run('--full').stdout.trim().split('\n').length, 10);
});

test('reuse refuses code, test data and runnable Markdown, and the ordinary picker names their readers', () => {
  const t = realTree();
  const mockups = 'viewer/test/app-agreed-mockups.test.js';
  const cases = [
    ['machine/API.md', ['machine/test/hook-timing-lookup.test.js']],
    ['docs/plans/mockup-gallery/PLAN.md', [mockups]],
    ['docs/plans/easy-tools/PLAN.md', [mockups]],
    ['docs/plans/theme-options/PLAN.md', [mockups]],
    ['docs/plans/edit-thread-stub/PLAN.md', [mockups]],
    ['docs/plans/project-lead/PLAN.md', [mockups]],
    ['docs/plans/personal-assistant/PLAN.md', [mockups]],
    ['docs/plans/openrouter-harness/samples/README.md', ['machine/test/pi.test.js']],
    ['docs/plans/kimi-code/samples/wire.jsonl', ['viewer/test/app-kimi-hub.test.js']],
    ['docs/plans/example/artifacts/flow.json', ['viewer/test/browser.spec.js']],
    ['viewer/test/fixtures/plan-doc/PLAN.md', []],
    ['machine/test/fixtures/agy/README.md', []],
    ['viewer/app/API.md', []],
    ['docs/viewer.png', []],
    ['.gitignore', []],
    ['test-support/test-map.json', []]
  ];
  for (const [file, readers] of cases) {
    t.reset(); t.edit(file);
    const r = t.reuse();
    assert.deepEqual([r.eligible, r.changed, r.suites], [false, [file], []], file);
    const files = t.normal().suites.flatMap(s => s.files);
    for (const reader of readers) assert.ok(files.includes(reader), `${file}: ${reader}`);
  }
});

test('reuse judges the whole delta since the tested commit, both rename ends and tree modes', () => {
  const t = realTree();
  const refused = (label, changed) => { const r = t.reuse(); assert.deepEqual([r.eligible, r.suites], [false, []], label); if (changed) assert.deepEqual(r.changed, changed, label); };
  const commit = () => { t.git('commit', '--quiet', '-m', 'change'); };
  // A later prose fix cannot hide the code change before it.
  t.edit('viewer/server.js'); t.edit('README.md');
  refused('mixed', ['README.md', 'viewer/server.js']);
  assert.equal(t.reuse('HEAD~1').eligible, true);
  t.reset(); t.git('mv', 'docs/guide/cards.md', 'viewer/cards.txt'); commit();
  refused('rename out', ['docs/guide/cards.md', 'viewer/cards.txt']);
  t.reset(); t.git('mv', 'viewer/server.js', 'docs/server.md'); commit();
  refused('rename in', ['docs/server.md', 'viewer/server.js']);
  t.reset(); t.git('mv', 'docs/guide/cards.md', 'docs/guide/cards-moved.md'); commit();
  assert.deepEqual([t.reuse().eligible, t.reuse().changed], [true, ['docs/guide/cards-moved.md', 'docs/guide/cards.md']]);
  t.reset(); t.git('update-index', '--chmod=+x', 'README.md'); commit();
  refused('mode', ['README.md']);
  t.reset(); fs.symlinkSync('../README.md', path.join(t.dir, 'docs/link.md')); t.git('add', 'docs/link.md'); commit();
  refused('added symlink', ['docs/link.md']);
  const linked = t.git('rev-parse', 'HEAD');
  t.git('rm', '--quiet', 'docs/link.md'); commit();
  assert.equal(t.reuse(linked).eligible, false, 'removed symlink');
  t.reset(); t.git('update-index', '--add', '--cacheinfo', `160000,${t.tested},docs/module.md`); commit();
  refused('submodule', ['docs/module.md']);
});

test('reuse reads committed trees only, and separates errors from ineligibility', () => {
  const t = realTree();
  t.edit('README.md');
  const clean = t.reuse();
  fs.appendFileSync(path.join(t.dir, 'viewer/server.js'), '\n'); t.git('add', 'viewer/server.js');
  fs.writeFileSync(path.join(t.dir, 'test-support/test-map.json'), 'not json');
  assert.deepEqual(t.reuse(), clean);
  assert.deepEqual(clean, { eligible: true, changed: ['README.md'], suites: [] });
  assert.deepEqual(t.reuse(t.tested, t.tested), { eligible: true, changed: [], suites: [] });
  // Same tree contents, but the tested commit is not an ancestor of the candidate.
  const unrelated = t.git('commit-tree', `${t.tested}^{tree}`, '-m', 'unrelated');
  assert.equal(t.reuse(unrelated).eligible, false);
  assert.equal(t.reuse('HEAD', t.tested).eligible, false);
  for (const args of [
    ['--reuse', '--base', 'nonsense', '--head', 'HEAD', '--json'],
    ['--reuse', '--base', t.tested, '--head', 'nonsense', '--json'],
    ['--reuse', '--base', t.tested, '--json'],
    ['--reuse', '--base', t.tested, '--head', 'HEAD'],
    ['--reuse', '--full', '--head', 'HEAD', '--json']
  ]) {
    const r = t.run(...args);
    assert.deepEqual([r.status, r.stdout], [1, ''], args.join(' '));
    assert.match(r.stderr, /^test picker: /);
  }
});


test('code checks follow scope, special inputs, deletions and rename endpoints', () => {
  for (const file of ['viewer/foo.js', 'viewer/test/foo.test.js', 'viewer/page.css', 'script', 'test-support/size-approvals.json', 'test-support/lint-suppressions.json', 'viewer/package.json', 'viewer/package-lock.json']) {
    const f = fixture(); f.write(file, file === 'script' ? '#!/bin/sh\necho yes\n' : 'changed');
    assert.ok(names(f.pick()).includes('code-checks'), file);
  }
  for (const file of ['script', 'viewer/foo.js']) {
    const f = fixture(); f.write(file, '#!/bin/sh\necho yes\n'); f.git('add', '.'); f.git('commit', '-qm', 'script');
    f.git('rm', '-q', file); assert.ok(names(f.pick()).includes('code-checks'), file);
  }
  for (const [from, to] of [['script', 'script.txt'], ['script.txt', 'script']]) {
    const f = fixture(); f.write(from, '#!/bin/sh\necho yes\n'); f.git('add', '.'); f.git('commit', '-qm', 'script');
    f.git('mv', from, to); assert.ok(names(f.pick()).includes('code-checks'), `${from} -> ${to}`);
  }
});
test('lint configuration selects only its two suites', () => {
  const f = fixture(); f.write('eslint.config.js', 'x');
  assert.deepEqual(names(f.pick()), ['test-support', 'code-checks']);
});
test('prose, unknown data and exempt paths do not select code checks', () => {
  for (const file of ['note.md', 'viewer/vendor/a.js', 'docs/a.js', 'some/fixtures/a.js']) {
    const f = fixture(); f.write(file, 'x'); assert.ok(!names(f.pick()).includes('code-checks'), file);
  }
  const f = fixture(); f.write('unknown.data', 'x'); assert.equal(names(f.pick()).length, 9);
});
test('full includes the direct code check and maps cannot select it', () => {
  const f = fixture(); const result = JSON.parse(f.run('--full', '--json').stdout);
  assert.equal(result.suites.length, 10);
  assert.equal(result.suites.at(-1).command, 'node test-support/supervised-run.js --timeout-ms 300000 --label code-checks -- node test-support/code-checks.js');
  assert.equal(require('../pick-tests').staleEntries([{ glob: 'a', tests: ['code-checks'] }], ['a']).length, 1);
});
test('large extensionless code is read without exhausting the git buffer', () => {
  const f = fixture(); f.write('machine/large', '#!/bin/sh\n' + 'x'.repeat(1024 * 1024 + 1));
  assert.ok(names(f.pick()).includes('code-checks'));
});

test('thread modules select everything selected for the entry page', () => {
  const selected = file => {
    const f = fixture();
    const map = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../test-map.json'), 'utf8'));
    f.write('test-support/test-map.json', JSON.stringify(map));
    for (const rule of map.filter(rule => rule.glob.includes('thread.js'))) {
      for (const reader of rule.tests.filter(name => name.includes('/'))) f.write(reader, '');
    }
    f.write(file, 'before'); f.git('add', '.'); f.git('commit', '-qm', 'page');
    f.write(file, 'after');
    return f.pick().suites;
  };
  const entry = selected('viewer/pages/thread.js');
  const module = selected('viewer/pages/thread/cards.js');
  for (const expected of entry) {
    const actual = module.find(suite => suite.suite === expected.suite);
    assert.ok(actual, expected.suite);
    for (const reason of expected.reason.split(', map: ').filter(reason => reason.includes('thread.js'))) {
      assert.ok(actual.reason.includes(reason), reason);
    }
    if (expected.files.length === 0) assert.equal(actual.files.length, 0, expected.suite);
    else if (actual.files.length) for (const file of expected.files) assert.ok(actual.files.includes(file), file);
  }
});

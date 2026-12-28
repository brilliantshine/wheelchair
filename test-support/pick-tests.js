'use strict';

const path = require('node:path').posix;
const { execFileSync } = require('node:child_process');
const { kindOf } = require('./code-scope');

const suiteMeta = [
  ['viewer-node', 900000],
  ['viewer-browser', 3600000],
  ['machine', 1200000, '--setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh'],
  ['test-support', 600000],
  ['sensitivity', 600000],
  ['codex', 600000],
  ['install', 600000],
  ['sudo-helper', 600000],
  ['secret-helper', 600000],
];
const suiteCommand = (suite, timeoutMs, extraArgs, files = []) => {
  const supervisor = `node test-support/supervised-run.js --timeout-ms ${timeoutMs} --label ${suite}${extraArgs ? ` ${extraArgs}` : ''}`;
  const runner = `node test-support/cached-run.js --suite ${suite}${files.length ? ` -- ${files.join(' ')}` : ''}`;
  return `${supervisor} -- ${runner}`;
};
const suites = suiteMeta.map(([name, timeoutMs, extraArgs]) => [name, suiteCommand(name, timeoutMs, extraArgs), timeoutMs, extraArgs]);
suites.push(['code-checks', 'node test-support/supervised-run.js --timeout-ms 300000 --label code-checks -- node test-support/code-checks.js', 300000]);
const testSuite = p => /^viewer\/test\/[^/]+\.test\.js$/.test(p) ? 'viewer-node' : /^viewer\/test\/[^/]+\.spec\.js$/.test(p) ? 'viewer-browser' : /^machine\/test\/[^/]+\.test\.js$/.test(p) ? 'machine' : null;
const glob = pattern => {
  let re = '^';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '*' && pattern[i + 1] === '*') { i++; if (pattern[i + 1] === '/') { i++; re += '(?:.*/)?'; } else re += '.*'; }
    else if (c === '*') re += '[^/]*';
    else if (c === '{' && pattern.indexOf('}', i + 1) !== -1 && pattern.slice(i + 1, pattern.indexOf('}', i + 1)).includes(',')) {
      const end = pattern.indexOf('}', i + 1);
      const alternatives = pattern.slice(i + 1, end).split(',').map(part => glob(part).source.slice(1, -1));
      re += `(?:${alternatives.join('|')})`; i = end;
    }
    else re += c.replace(/[\\^$+.?()|[\]{}]/g, '\\$&');
  }
  return new RegExp(re + '$');
};

// The reuse query: which edits since a passing full run leave that run standing.
// A path qualifies only by being named here as documentation or a prompt.
const proseFiles = [
  /(^|\/)(README|AGENTS|CONTRIBUTING)\.md$/,
  /^docs\/.*\.md$/,
  /^protocol\/.*\.md$/
];
// Markdown that tests execute or load as data never qualifies, whatever else it matches.
const proseExclusions = [
  /(^|\/)(test|tests|fixtures|samples|artifacts|graphs)\//,
  /^machine\/API\.md$/, // machine/test/hook-timing-lookup.test.js runs its code blocks
  /^docs\/plans\/(easy-tools|theme-options|edit-thread-stub|project-lead|personal-assistant|mockup-gallery)\/PLAN\.md$/ // viewer/test/app-agreed-mockups.test.js
];
const isProse = p => proseFiles.some(re => re.test(p)) && !proseExclusions.some(re => re.test(p));
// Absent (added or deleted) or an ordinary file that kept its mode: no symlink, submodule or mode change.
const plainModes = (before, after) => [before, after].every(mode => mode === '000000' || mode === '100644');

function staleEntries(map, files) {
  const tracked = new Set(files);
  const names = new Set(suiteMeta.map(([name]) => name));
  const problems = [];
  for (const entry of map) {
    if (![...tracked].some(file => glob(entry.glob).test(file))) {
      problems.push({ glob: entry.glob, target: null, problem: 'glob matches no tracked file' });
    }
    for (const target of entry.tests) {
      if (!names.has(target) && !(tracked.has(target) && testSuite(target))) {
        problems.push({ glob: entry.glob, target, problem: 'not a suite name or a tracked test file' });
      }
    }
  }
  return problems;
}

module.exports = { staleEntries };

if (require.main === module) {
try {
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
  const args = process.argv.slice(2);
  let base, head, json = false, full = false, reuse = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--base' && args[i + 1]) base = args[++i];
    else if (args[i] === '--head' && args[i + 1]) head = args[++i];
    else if (args[i] === '--json') json = true;
    else if (args[i] === '--full') full = true;
    else if (args[i] === '--reuse') reuse = true;
    else throw new Error('usage: --base <commit> [--head <commit>] [--json], --full, or --reuse --base <commit> --head <commit> --json');
  }
  if (full === Boolean(base)) throw new Error('supply exactly one of --base or --full');
  if (reuse && !(base && head && json)) throw new Error('--reuse needs --base, --head and --json');
  head ??= 'HEAD';
  git('rev-parse', '--verify', `${head}^{commit}`);
  const state = new Map(suites.map(([name]) => [name, { whole: false, files: new Set(), reasons: new Set() }]));
  const files = new Set(git('ls-tree', '-r', '--name-only', '-z', head).split('\0').filter(Boolean));
  const tests = [...files].filter(testSuite).sort();
  const mark = (suite, file, reason) => { const s = state.get(suite); if (!s) return false; if (file && !files.has(file)) return false; if (file) s.files.add(file); else s.whole = true; s.reasons.add(reason); return true; };
  const whole = (names, reason) => names.forEach(name => mark(name, null, reason));
  let changed = [], eligible;
  if (reuse) {
    git('rev-parse', '--verify', `${base}^{commit}`);
    let descends = true;
    try { git('merge-base', '--is-ancestor', base, head); }
    catch (error) { if (error.status !== 1) throw error; descends = false; }
    // Renames stay a delete plus an add, so both endpoints and both modes are judged.
    const fields = git('diff-tree', '-r', '-z', '--raw', '--no-renames', '--ignore-submodules=none', base, head, '--').split('\0');
    eligible = descends;
    for (let i = 0; i + 1 < fields.length; i += 2) {
      const [before, after] = fields[i].slice(1).split(' '), p = fields[i + 1];
      changed.push(p);
      if (!isProse(p) || !plainModes(before, after)) eligible = false;
    }
    changed.sort();
    const map = JSON.parse(git('show', `${head}:test-support/test-map.json`));
    // Only named readers: the broad globs and fallbacks are what a passing full run already covers.
    if (eligible) for (const p of changed) for (const entry of map) if (entry.reader && glob(entry.glob).test(p)) for (const target of entry.tests) {
      const suite = testSuite(target);
      if (suite) mark(suite, target, `map: ${entry.glob}`); else mark(target, null, `map: ${entry.glob}`);
    }
  }
  else if (full) whole(suites.map(s => s[0]), 'full run');
  else {
    git('rev-parse', '--verify', `${base}^{commit}`);
    const fields = git('diff', '--name-status', '-M', '-z', base, head, '--').split('\0');
    for (let i = 0; i < fields.length && fields[i];) {
      const status = fields[i++]; changed.push(fields[i++]);
      if (status.startsWith('R') || status.startsWith('C')) changed.push(fields[i++]);
    }
    changed = [...new Set(changed)].sort();
    const map = JSON.parse(git('show', `${head}:test-support/test-map.json`));
    const contents = new Map(tests.filter(p => testSuite(p) !== 'viewer-browser').map(p => [p, git('show', `${head}:${p}`)]));
    const special = new Set(['eslint.config.js', 'test-support/size-approvals.json', 'test-support/lint-suppressions.json', 'viewer/package.json', 'viewer/package-lock.json']);
    for (const p of changed) {
      const readFirstLine = file => {
        const ref = files.has(file) ? head : base;
        return git('show', `${ref}:${file}`).split('\n', 1)[0];
      };
      if (special.has(p) || kindOf(p, readFirstLine)) mark('code-checks', null, 'changed code');
      if (p === 'eslint.config.js') { mark('test-support', null, 'lint configuration'); continue; }
      const ownTest = testSuite(p);
      if (ownTest) { if (files.has(p)) mark(ownTest, p, 'changed test'); continue; }
      let covered = false, mapped = false, mapEntry = false;
      if (!p.startsWith('docs/') && !/(^|\/)test\//.test(p)) {
        const sourceBase = path.basename(p, path.extname(p));
        for (const [test, text] of contents) {
          const component = p.split('/')[0];
          const baseName = path.basename(test);
          const byName = test.startsWith(component + '/test/') && (baseName.startsWith(sourceBase + '.') || baseName.startsWith(sourceBase + '-'));
          const imports = /(?:require\s*\(\s*|\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)["'](\.[^"']+)["']/g;
          let match, byImport = false;
          while ((match = imports.exec(text))) {
            const resolved = path.normalize(path.join(path.dirname(test), match[1]));
            if (resolved === p || resolved + '.js' === p || resolved + '.json' === p || resolved + '/index.js' === p) byImport = true;
          }
          if (byName || byImport) { mark(testSuite(test), test, byImport ? 'import' : 'basename'); mapped = covered = true; }
        }
      }
      for (const entry of map) if (glob(entry.glob).test(p)) for (const target of entry.tests) {
        const suite = testSuite(target);
        const marked = suite ? mark(suite, target, `map: ${entry.glob}`) : mark(target, null, `map: ${entry.glob}`);
        // An additive entry adds a reader the other rules can't see; it never stands in for the fallback.
        if (marked && !entry.additive) mapped = covered = mapEntry = true;
      }
      const fan = [];
      if (/^viewer\/test\/(helpers|fixtures)\//.test(p) || /^viewer\/(playwright\.config\.js|package(?:-lock)?\.json)$/.test(p)) fan.push('viewer-node', 'viewer-browser');
      if (p.startsWith('machine/test/')) fan.push('machine');
      if (p === 'test-support/run-dir.js') fan.push('viewer-node', 'viewer-browser', 'machine', 'test-support');
      else for (const name of ['test-support', 'machine/sensitivity', 'codex', 'install', 'sudo-helper']) if (p.startsWith(name + '/')) fan.push(path.basename(name));
      if (p === 'install.sh') fan.push('install');
      if (fan.length) { whole(fan, 'shared file'); covered = true; }
      // Rule 6: front-end files reach browser specs only through the map; unmapped ones fall back
      // even when a Node test imports them.
      const frontEnd = /^viewer\/(app\/)?pages\//.test(p) || /^viewer\/.*\.(html|css)$/.test(p) || p === 'viewer/doc.js';
      if ((!mapped || (frontEnd && !mapEntry)) && !/(^|\/)test\//.test(p) && !p.startsWith('docs/') && !p.endsWith('.md')) {
        if (p.startsWith('viewer/')) { whole(['viewer-node', 'viewer-browser'], 'viewer fallback'); covered = true; }
        else if (p.startsWith('machine/')) { whole(['machine'], 'machine fallback'); covered = true; }
      }
      if (!covered && !p.startsWith('docs/') && !p.endsWith('.md') && !['.gitignore'].includes(p)) whole(suiteMeta.map(s => s[0]), 'fallback');
    }
  }
  const result = suites.flatMap(([suite, command, timeoutMs, extraArgs]) => {
    const s = state.get(suite); if (!s.whole && !s.files.size) return [];
    const selected = s.whole ? [] : [...s.files].sort();
    if (!s.whole) command = suiteCommand(suite, timeoutMs, extraArgs, selected);
    return [{ suite, command, files: selected, reason: [...s.reasons].sort().join(', ') }];
  });
  if (json) console.log(JSON.stringify({ ...(reuse && { eligible }), changed, suites: result }, null, 2));
  else for (const s of result) for (const command of [].concat(s.command)) console.log(command);
} catch (error) {
  console.error(`test picker: ${String(error.message).split('\n')[0]}`);
  process.exitCode = 1;
}
}

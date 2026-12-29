'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { listFiles, isTest } = require('./code-scope');
const { resolveBase, readAtBase, checkFiles, checkFunctions } = require('./code-size');
const root = path.resolve(__dirname, '..');
const modules = process.env.WHEELCHAIR_LINT_MODULES || path.join(root, 'viewer/node_modules');
const args = process.argv.slice(2);
let requireAll = false;
let requestedBase;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--require-all') requireAll = true;
  else if (args[i] === '--base' && args[i + 1]) requestedBase = args[++i];
  else { console.error('usage: node test-support/code-checks.js [--require-all] [--base <ref>]'); process.exit(2); }
}
const failed = [];
function fail(name) { if (!failed.includes(name)) failed.push(name); }
function skip(name, tool) {
  console.log(`warning: skipped ${name}: ${tool} is not installed`);
  if (requireAll) fail(name);
}
function run(name, command, argv) {
  const result = spawnSync(command, argv, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.error || result.status !== 0) fail(name);
  return result;
}
function outputTool(result) {
  const output = [result.stdout, result.stderr].filter(Boolean).join('');
  if (output) process.stdout.write(output.endsWith('\n') ? output : output + '\n');
  if (result.error) console.log(result.error.message);
}
function printSize(name, result) {
  for (const item of result.warnings) console.log(`warning: ${item.file ? `${item.file}:${item.line} ` : ''}${item.message}`);
  for (const item of result.failures) console.log(`${item.file ? `${item.file}:${item.line} ` : ''}${item.message}`);
  if (result.failures.length) fail(name);
}
function modulePath(name) {
  try { return require.resolve(path.join(modules, name)); } catch (e) { if (e.code === 'MODULE_NOT_FOUND') return null; throw e; }
}
function checkSizes(files, base) { printSize('file sizes', checkFiles({ root, files, base })); }
function checkLengths(files, base) {
  const espree = modulePath('espree');
  if (espree) printSize('function lengths', checkFunctions({ root, files, base, espree: require(espree) }));
  else skip('function lengths', 'espree');
}
function parseSuppressions(text, label) {
  if (text === null) return null;
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('expected an object');
    for (const rules of Object.values(data)) {
      if (!rules || typeof rules !== 'object' || Array.isArray(rules)) throw new Error('expected rule entries');
      for (const entry of Object.values(rules)) {
        if (!entry || !Number.isInteger(entry.count) || entry.count < 0) throw new Error('missing or invalid count');
      }
    }
    return data;
  } catch (error) {
    console.log(`${label}:1 invalid suppressions: ${error.message}`);
    fail('suppressions');
    return null;
  }
}
function checkSuppressions(base) {
  const file = 'test-support/lint-suppressions.json';
  const location = path.join(root, file);
  const current = parseSuppressions(fs.existsSync(location) ? fs.readFileSync(location, 'utf8') : null, file);
  const previous = parseSuppressions(readAtBase(root, base, file), `${file} at base`);
  if (!current) return;
  for (const [fileName, rules] of Object.entries(current)) {
    for (const [rule, value] of Object.entries(rules)) {
      let reason;
      if (rule !== 'no-unused-vars') reason = `rule ${rule} is not no-unused-vars`;
      else if (!isTest(fileName)) reason = 'app file';
      else if (previous && !previous[fileName]?.[rule]) reason = 'new entry';
      else if (previous && value.count > previous[fileName][rule].count) reason = 'raised count';
      if (reason) {
        console.log(`${fileName}:1 invalid suppression: ${reason}; remove the unused name instead`);
        fail('suppressions');
      }
    }
  }
}
function checkEslint(files) {
  const eslint = path.join(modules, 'eslint/bin/eslint.js');
  const globals = modulePath('globals');
  if (!fs.existsSync(eslint) || !globals) { skip('ESLint', !fs.existsSync(eslint) ? 'eslint' : 'globals'); return; }
  const js = files.filter(f => f.kind === 'js').map(f => f.path);
  if (!js.length) return;
  const location = path.join(root, 'test-support/lint-suppressions.json');
  const options = fs.existsSync(location) ? ['--suppressions-location', location, '--pass-on-unpruned-suppressions'] : [];
  const result = run('ESLint', process.execPath, [eslint, '--config', path.join(root, 'eslint.config.js'), '--format', 'json', ...options, '--', ...js]);
  try {
    const reports = JSON.parse(result.stdout);
    let printed = 0;
    for (const report of reports) for (const msg of report.messages) {
      const prefix = msg.severity === 1 ? 'warning: ' : '';
      console.log(`${prefix}${path.relative(root, report.filePath)}:${msg.line || 1} ${msg.message} (${msg.ruleId || 'parse error'})`);
      printed++;
    }
    if (result.stderr) process.stdout.write(result.stderr);
    if (result.status !== 0 && !printed && !result.stderr) outputTool(result);
  } catch (_) { outputTool(result); }
}
function checkPyflakes(files) {
  const python = files.filter(f => f.kind === 'python').map(f => f.path);
  const probe = spawnSync('pyflakes', ['--version'], { encoding: 'utf8' });
  let command = 'pyflakes';
  let prefix = [];
  if (probe.error?.code === 'ENOENT') {
    const p = spawnSync('python3', ['-c', 'import pyflakes'], { encoding: 'utf8' });
    if (p.error?.code === 'ENOENT' || (!p.error && p.status !== 0)) command = null;
    else { command = 'python3'; prefix = ['-m', 'pyflakes']; }
  }
  if (!command) { skip('pyflakes', 'pyflakes'); return; }
  if (!python.length) return;
  const result = run('pyflakes', command, [...prefix, ...python]);
  for (const key of ['stdout', 'stderr']) if (result[key]) result[key] = result[key].replace(/^(.+?):(\d+):\d+: /gm, '$1:$2 ');
  outputTool(result);
}
function checkShell(files) {
  const shell = files.filter(f => f.kind === 'shell').map(f => f.path);
  const probe = spawnSync('shellcheck', ['--version'], { encoding: 'utf8' });
  if (probe.error?.code === 'ENOENT') { skip('ShellCheck', 'shellcheck'); return; }
  if (!shell.length) return;
  const result = run('ShellCheck', 'shellcheck', ['-S', 'warning', '-f', 'gcc', ...shell]);
  for (const key of ['stdout', 'stderr']) if (result[key]) result[key] = result[key].replace(/^(.+?):(\d+):\d+: (?:warning|error|note): /gm, '$1:$2 ');
  outputTool(result);
}
function main() {
  let base;
  try { base = resolveBase({ root, base: requestedBase }); }
  catch (error) {
    if (!requestedBase || error.message !== `invalid base: ${requestedBase}`) throw error;
    console.log(error.message);
    fail('comparisons');
    console.log(`code checks: failed (${failed.join(', ')})`);
    process.exitCode = 1;
    return;
  }
  const { files, untracked } = listFiles(root);
  if (untracked.length) console.log(`warning: untracked code files are not checked; commit them first: ${untracked.slice(0, 5).join(', ')}${untracked.length > 5 ? ` (and ${untracked.length - 5} more)` : ''}`);
  if (!base) {
    console.log('warning: skipped comparisons: no base could be resolved');
    if (requireAll) fail('comparisons');
  }
  checkSizes(files, base);
  checkLengths(files, base);
  checkSuppressions(base);
  checkEslint(files);
  checkPyflakes(files);
  checkShell(files);
  console.log(failed.length ? `code checks: failed (${failed.join(', ')})` : 'code checks: passed');
  if (failed.length) process.exitCode = 1;
}
try { main(); } catch (error) { console.error(error.stack); process.exitCode = 1; }

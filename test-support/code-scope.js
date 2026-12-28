'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const exempt = [{ path: 'viewer/vendor' }, { path: 'docs' }, { path: 'fixtures', anywhere: true }];
const exemptGlobs = exempt.map(({ path: dir, anywhere }) => `${anywhere ? '**/' : ''}${dir}/**`);
function kindOf(file, readFirstLine) {
  const parts = file.split('/');
  if (exempt.some(({ path: dir, anywhere }) => anywhere ? parts.slice(0, -1).includes(dir) : file.startsWith(dir + '/'))) return null;
  const ext = path.posix.extname(file);
  const kinds = { '.js': 'js', '.mjs': 'js', '.cjs': 'js', '.py': 'python', '.sh': 'shell', '.css': 'css', '.html': 'html' };
  if (ext) return kinds[ext] || null;
  const line = readFirstLine(file) || '';
  if (!line.startsWith('#!')) return null;
  if (/\bpython(?:\d+(?:\.\d+)*)?\b/.test(line)) return 'python';
  if (/(?:^|[ /])(?:ba)?sh(?:\s|$)/.test(line.slice(2))) return 'shell';
  return null;
}
function isTest(file) {
  return file.split('/').slice(0, -1).some(part => ['test', 'tests', 'test-support'].includes(part)) || /\.(?:test|spec)\.js$/.test(file);
}
function listFiles(root) {
  const list = args => execFileSync('git', args, { cwd: root }).toString().split('\0').filter(Boolean);
  const inspect = names => names.flatMap(file => {
    const full = path.join(root, file);
    let stat;
    try { stat = fs.lstatSync(full); } catch (e) { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return []; throw e; }
    if (!stat.isFile() || stat.isSymbolicLink()) return [];
    const kind = kindOf(file, () => fs.readFileSync(full, 'utf8').split('\n', 1)[0]);
    return kind ? [{ path: file, kind }] : [];
  });
  return { files: inspect(list(['ls-files', '-z'])), untracked: inspect(list(['ls-files', '--others', '--exclude-standard', '-z'])).map(f => f.path) };
}
module.exports = { kindOf, isTest, exemptGlobs, listFiles };

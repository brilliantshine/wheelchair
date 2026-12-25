#!/usr/bin/env python3
# Run from the repository root: python3 docs/plans/starting-branch/reports/R3-apply.py
# Exact text replacements, split over R3-apply-*.py; nothing is written unless all of them match.
from pathlib import Path

files = {}


def read(path):
    if path not in files:
        files[path] = Path(path).read_text()
    return files[path]


def once(text, old, path):
    count = text.count(old)
    assert count == 1, f'{path}: expected once, found {count}: {old!r}'


def replace(path, old, new):
    text = read(path)
    once(text, old, path)
    files[path] = text.replace(old, new)


# 1. create-tags
replace('machine/lib/branches.js',
        "await run('push', '--no-verify', `--force-with-lease=${ref}:`",
        "await run('push', '--no-verify', '--no-follow-tags', `--force-with-lease=${ref}:`")

# 2. picker-alignment
replace('viewer/pages/branch-picker.js',
        """        const mark = el('span', 'branch-mark');
        if (entry.value === value) mark.innerHTML = CHECK;
        row.append(mark, el('span', 'branch-name', entry.text + (entry.missing ? MISSING : '')));
""",
        """        if (entry.value === value) {
          const mark = el('span', 'branch-mark');
          mark.innerHTML = CHECK;
          row.append(mark);
        }
        row.append(el('span', 'branch-name', entry.text + (entry.missing ? MISSING : '')));
""")

# 4. test-repositories: base-switch.test.js
BASE = 'machine/test/base-switch.test.js'
replace(BASE,
        """// main, and dev one commit ahead of it; the thread's branch is cut from dev.
function repository(root, name) {
  const bare = path.join(root, `${name}.git`), other = path.join(root, `${name}-other`), repo = path.join(root, `${name}-repo`), worktree = path.join(root, `${name}-work`);
  execFileSync('git', ['init', '-q', '--bare', '--initial-branch=main', bare]);
""",
        """// main, and dev one commit ahead of it, with two clones. Built once and copied for each fixture.
let built;
function template() {
  if (built) return built;
  const root = makeTempSync('base-switch-template-');
  const bare = path.join(root, 'remote.git'), other = path.join(root, 'other'), repo = path.join(root, 'repo');
  execFileSync('git', ['init', '-q', '--bare', '--initial-branch=main', bare]);
""")
replace(BASE,
        """  execFileSync('git', ['clone', '-q', bare, repo], { stdio: 'ignore' });
  configure(repo);
  run(repo, 'worktree', 'add', '-q', '--no-track', '-b', BRANCH, worktree, 'origin/dev');
""",
        """  execFileSync('git', ['clone', '-q', bare, repo], { stdio: 'ignore' });
  configure(repo);
  return built = { bare, other, repo };
}

// A copy of the template; the thread's branch is cut from dev.
function repository(root, name) {
  const bare = path.join(root, `${name}.git`), other = path.join(root, `${name}-other`), repo = path.join(root, `${name}-repo`), worktree = path.join(root, `${name}-work`);
  const from = template();
  for (const [source, target] of [[from.bare, bare], [from.other, other], [from.repo, repo]]) fs.cpSync(source, target, { recursive: true });
  for (const clone of [other, repo]) run(clone, 'remote', 'set-url', 'origin', bare);
  run(repo, 'worktree', 'add', '-q', '--no-track', '-b', BRANCH, worktree, 'origin/dev');
""")

for part in ('setup', 'viewer'):
    source = Path(__file__).with_name(f'R3-apply-{part}.py')
    exec(compile(source.read_text(), str(source), 'exec'))

for path, text in files.items():
    Path(path).write_text(text)
    print('changed', path)

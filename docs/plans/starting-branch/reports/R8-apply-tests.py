#!/usr/bin/env python3
"""R8, second step: run from the repository root after R8-apply.py. Fixes two new test setups."""
FILE = 'machine/test/base-switch.test.js'
text = open(FILE, encoding='utf-8').read()

# The ten-name limit: the files are ignored before the switch, not put into its journal by hand.
start = "  // Ten names at most; a file the new base ignores"
end = "test('naming a file that was ignored before the switch commits it, and it can be published'"
assert text.count(start) == 1 and text.count(end) == 1
new = """  // Ten names at most; a file the new base ignores anyway is not one git would have committed.
  const f = fixture(); ignoring(f);
  commit(f.worktree, { 'conf/app.txt': 'app\\n' }, 'add conf');
  write(f.worktree, { ...IGNORED, ...Object.fromEntries(Array.from({ length: 12 }, (_, n) => [`conf/m${n + 10}.log`, 'x\\n'])) });
  assert.equal((await f.call('start')).outcome, 'moved');
  write(f.worktree, { '.gitignore': 'out/\\n', 'conf/app.txt': 'edited\\n' });
  const result = await commitPaths(f, ['conf']);
  assert.ok(result.stdout.includes(`${LEFT_OUT}conf/local.log, conf/m10.log, `), result.stdout);
  assert.match(result.stdout, /conf\\/m18\\.log and 3 more\\. /);
  assert.doesNotMatch((await commitPaths(f, ['.'])).stdout, /out\\/x/);
});

"""
text = text[:text.index(start)] + new + text[text.index(end):]

# The empty side commit must not sweep up the ignored files.
old = "  commit(merged.worktree, {}, 'side');\n"
assert text.count(old) == 1
text = text.replace(old, "  run(merged.worktree, 'commit', '-q', '--allow-empty', '-m', 'side');\n")

open(FILE, 'w', encoding='utf-8').write(text)
print('applied', FILE)

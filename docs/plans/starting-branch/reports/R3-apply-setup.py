# Part of R3-apply.py, which runs this with `read`, `once`, `replace` and `files` defined.
SETUP = 'machine/test/projects-setup.test.js'


def cut(title, first, last, new):
    """Replace the lines `first` through `last` inside the test named `title`."""
    text = read(SETUP)
    once(text, f"test('{title}'", SETUP)
    at = text.index(f"test('{title}'")
    end_of_test = text.index('\n});\n', at)
    start = text.index(first + '\n', at)
    stop = text.index(last + '\n', start) + len(last) + 1
    assert stop <= end_of_test + 1, f'{SETUP}: setup of {title!r} not found inside it'
    files[SETUP] = text[:start] + ('' if new is None else new + '\n') + text[stop:]


replace(SETUP,
        """const p = require('../lib/projects');
""",
        """const p = require('../lib/projects');
const { execFileSync } = require('node:child_process');

const gitText = (...args) => execFileSync('git', args, { stdio: 'pipe', encoding: 'utf8' }).trim();
// A bare remote and a clone of it with one commit on main, built once and copied for each test.
let branchTemplate;
async function buildBranchTemplate() {
  const root = await makeTemp('branch-template-');
  const remote = path.join(root, 'remote.git'), repo = path.join(root, 'repo');
  gitText('init', '--bare', '--initial-branch=main', remote);
  gitText('init', '--initial-branch=main', repo);
  gitText('-C', repo, 'config', 'user.email', 'test@example.com');
  gitText('-C', repo, 'config', 'user.name', 'Test');
  gitText('-C', repo, 'commit', '--allow-empty', '-m', 'initial');
  gitText('-C', repo, 'remote', 'add', 'origin', remote);
  gitText('-C', repo, 'push', 'origin', 'HEAD:refs/heads/main');
  return root;
}
async function branchRepository(prefix) {
  const source = await (branchTemplate ||= buildBranchTemplate());
  const root = await makeTemp(prefix);
  const remote = path.join(root, 'remote.git'), repo = path.join(root, 'repo');
  await fs.cp(path.join(source, 'remote.git'), remote, { recursive: true });
  await fs.cp(path.join(source, 'repo'), repo, { recursive: true });
  gitText('-C', repo, 'remote', 'set-url', 'origin', remote);
  return { root, remote, repo, git: gitText };
}
""")

ADD_ORIGIN = "  git('-C', repo, 'remote', 'add', 'origin', remote);"
PUSH_MAIN = "  git('-C', repo, 'push', 'origin', 'HEAD:refs/heads/main');"
REQUIRE = "  const { execFileSync } = require('node:child_process');"
for title, prefix, last, names in [
    ('branch listing reads default and hides wheelchair branches', 'branches-', ADD_ORIGIN, 'repo, git'),
    ('fetchBase refreshes a branch and distinguishes deletion from offline', 'fetch-base-', ADD_ORIGIN, 'root, repo, git'),
    ('create branches from default and selected source and reports refusals', 'create-branch-', PUSH_MAIN, 'root, remote, repo, git'),
    ('branch routes require hub authorization and serve the repository', 'branch-routes-', PUSH_MAIN, 'repo'),
]:
    cut(title, f"  const root = await makeTemp('{prefix}');", last,
        f"  const {{ {names} }} = await branchRepository('{prefix}');")
    cut(title, REQUIRE, REQUIRE, None)

LOST = 'create reads back a push whose reply was lost'
cut(LOST, "  const root = await makeTemp('lost-reply-');", PUSH_MAIN,
    """  const { root, repo, git } = await branchRepository('lost-reply-');
  const bin = path.join(root, 'bin');
  const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();""")
cut(LOST, REQUIRE, REQUIRE, None)

replace(SETUP,
        """  assert.deepEqual(await create(repo, { name: 'dev' }), { outcome: 'created', name: 'dev', commit: first });
""",
        """  // A local annotated tag on the source commit stays local.
  git('-C', repo, 'config', 'push.followTags', 'true');
  git('-C', repo, 'tag', '-a', 'local-note', '-m', 'note');
  assert.deepEqual(await create(repo, { name: 'dev' }), { outcome: 'created', name: 'dev', commit: first });
  assert.equal(git('-C', remote, 'for-each-ref', 'refs/tags'), '');
""")

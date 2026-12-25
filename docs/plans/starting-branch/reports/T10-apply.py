#!/usr/bin/env python3
"""T10: the guide, the viewer router and the test map for starting branches.

Run once from the repository root:  python3 docs/plans/starting-branch/reports/T10-apply.py

1. Exact text replacements (each old text must occur exactly once).
2. Moves the Source references that existed at the merge-base to the code the new ones were
   written against (T10-remap.py MERGE_BASE WRITTEN_AT), when both commits are in this clone.
New references are written as `~path:line` until step 2 is over, so the remap leaves them alone.

After T7 and T9 merge, run over all references:  T10-remap.py 6b8ec269d HEAD
(if this script was applied after they merged, that run is the one to make).
"""
import importlib.util
import json
import pathlib
import re
import subprocess

MERGE_BASE = '1ce85a268'
WRITTEN_AT = '6b8ec269d'
HERE = pathlib.Path(__file__).resolve().parent
texts = {}


def read(path):
    if path not in texts:
        texts[path] = pathlib.Path(path).read_text(encoding='utf-8')
    return texts[path]


def sub(path, old, new):
    text = read(path)
    assert text.count(old) == 1, f'{path}: {text.count(old)} matches for {old[:70]!r}'
    texts[path] = text.replace(old, new)


def before(path, heading, block):
    sub(path, heading, block.strip('\n') + '\n\n' + heading)


def cite(path, heading, refs):
    """Add references to the end of the Source line of the entry under `heading`."""
    text = read(path)
    assert text.count(heading + '\n') == 1, f'{path}: heading {heading!r}'
    start = text.index('\nSource: ', text.index(heading + '\n')) + 1
    end = text.find('\n', start)
    end = len(text) if end < 0 else end
    texts[path] = text[:end] + ''.join(f', `~{ref}`' for ref in refs) + text[end:]


# ---- threads.md -----------------------------------------------------------------------

T = 'docs/guide/threads.md'

sub(T, 'A new thread’s branch gets a short readable name',
    'The thread starts from a branch you can choose; see [which branch a thread starts from](#which-branch-does-a-thread-start-from). A new thread’s branch gets a short readable name')

before(T, '### How do I report a problem?', """
### Which branch does a thread start from?

On the New thread screen, **Start from** sits between **Project** and **Group**. Leave it alone to use the project's [Starting branch](projects-and-tools.md#how-do-i-choose-the-branch-new-threads-start-from) setting, or the repository's default branch when there is no setting. To choose another, open the list and use **Find a branch**. Branches that wheelchair makes for its own work are not listed.

The thread starts from the latest commit of that branch, and its pull request merges back into it. The choice is fixed when the lead first starts: changing the project's setting later does not move the thread.

Source: `~viewer/pages/new.html:38-41`, `~viewer/pages/new.js:387-422`, `~viewer/app/threads.js:97-122`, `~viewer/app/threads.js:204-224`, `~machine/service.js:1864-1876`, `~machine/lib/branches.js:6-11`, `~machine/lib/branches.js:19-25`

### Can I create a branch from the app?

Yes. Choose **Create a branch…** at the bottom of the branch list, give it a name and, if you want, change **Create from** from the repository default. The new branch is then selected. An existing branch is never moved.

The form says why when it cannot: the name is not valid or is one wheelchair uses for threads, the branch already exists (with **Use it**), the source branch is gone, this machine's GitHub account cannot push, one of GitHub's rules refuses it, or GitHub cannot be reached, in which case nothing was created.

Source: `~viewer/pages/branch-picker.js:98-137`, `~viewer/pages/branch-picker.js:243-303`, `~machine/lib/branches.js:13-17`, `~machine/lib/branches.js:45-70`

### What if the branch is gone, or GitHub cannot be reached?

**When a thread starts.** If the branch is no longer on GitHub, the start fails and says so, and no other branch is used. The thread and your first message are kept. The thread page shows the same branch list: choose a branch and the start runs again, with your message delivered once. Messages you write while it waits are kept too. Not being able to reach GitHub is reported as that, never as a missing branch.

**On the New thread screen.** If the list cannot be loaded, the default choice stays usable, the screen says the other branches could not be loaded and offers **Try again**. You can still start; the branch is checked then. A saved branch that is no longer in a loaded list is marked **no longer on GitHub**.

**In a running thread.** It keeps its checkout and work. The lead asks whether to create the branch again or move the thread to another one.

Source: `~machine/lib/branches.js:27-43`, `~viewer/app/sessions.js:1351-1366`, `~viewer/app/threads.js:151-159`, `~viewer/app/threads.js:174-201`, `~viewer/pages/branch-picker.js:315-335`, `~viewer/pages/branch-picker.js:159-163`, `~protocol/app/lead.md:118`

### How do I see which branch a thread is on?

The thread header shows **on <branch>** when the thread's branch is not the repository's own default. A thread on the default shows nothing extra. You can also ask the lead.

Source: `~viewer/app/sessions.js:498-499`, `~viewer/app/sessions.js:511-512`, `~protocol/app/lead.md:12`

### Which branch do saved ideas and follow-ups use?

A branch you pick for that thread itself always wins. Without one:

- A saved idea uses the project's setting at the time you open it. Its edit form has the same branch list; it shows the fallback, such as **Project default (dev)**, and saves a branch only when you pick one.
- A follow-up that needs its parent's work uses the branch of the parent's round that it builds on. For a repository the parent does not have, it uses the project's setting.
- An independent follow-up uses the project's setting when you open it.
- A part of a package uses the coordinating thread's branch.

Source: `~viewer/app/threads.js:88-122`, `~viewer/app/threads.js:125-134`, `~viewer/app/threads.js:489`, `~protocol/app/lead.md:1147-1149`

### Can I move a running thread to another branch?

Yes, until its work is merged: tell the lead which branch. If that branch does not exist, the lead asks whether to create it.

**What moves.** Only this thread's own changes, replayed on the new branch as one combined commit. Other work on the old branch does not come along. The originals are kept in a local backup.

**Conflicts.** The lead fixes them and carries on, or aborts. Aborting puts the old branch and base back and keeps anything new in the backup. Once GitHub has the moved branch, the switch can only be finished.

**What is checked again.** Earlier test runs, verification, screen comparisons and done cards count as history. The lead rechecks the plan or verifies again, depending on how far the thread got; on **Full**, a fresh verifier and full run come before the move is pushed. An open pull request is pointed at the new branch when the switch finishes, and the lead tells you what moved, any conflicts and what was checked.

**What refuses it.** Helpers still working or starting; a lead restart, new round or handoff under way; a running or waiting command; uncommitted changes or an unfinished merge; commits on the thread's GitHub branch that the lead has not merged in; a branch that is missing, hidden or already the thread's; a merged pull request; a fix to someone else's pull request; or a package that has already opened a part. While a switch is unfinished, nothing is pushed and no pull request, done card, handoff, new round or automatic merge goes ahead. Archiving first settles the switch.

After a merge, start [a new round from another branch](#can-a-new-round-start-from-another-branch) instead.

Source: `~protocol/app/lead.md:114-129`, `~machine/lib/base-switch.js:155-195`, `~machine/lib/base-switch.js:246-273`, `~machine/lib/base-switch.js:297-321`, `~machine/lib/base-switch.js:364-381`, `~machine/service.js:7367`, `~viewer/app/round-start.js:52-70`

### Can a new round start from another branch?

A new round keeps the thread's branch unless you ask for another. When you do, the lead puts it in the question you approve, so you can see it. It applies to that round and the later ones, including a saved next round. If the branch is gone, the round does not start and the lead asks whether to create it again or pick another. Work merged in earlier rounds does not come along to a different branch.

Source: `~protocol/app/lead.md:105-107`, `~protocol/app/cards-lead.md:81`, `~machine/lib/thread-round.js:118-140`, `~viewer/app/round-start.js:120-124`, `~protocol/app/lead.md:127`
""")

# ---- projects-and-tools.md ------------------------------------------------------------

P = 'docs/guide/projects-and-tools.md'
sub(P, 'the default checking level for new threads, which you can override per thread.',
    'the default checking level for new threads, which you can override per thread. It holds [**Starting branch**](#how-do-i-choose-the-branch-new-threads-start-from).')
cite(P, '### What can I see on the Projects page?', ['viewer/pages/projects.html:150-154'])
before(P, '### Can I hide the Projects sidebar on desktop?', """
### How do I choose the branch new threads start from?

Under **Projects → Settings → Starting branch**, pick a branch or create one. New threads in the project start there and merge their work back there. Choose the **Repository default** entry to clear the setting. You can still choose [another branch for one thread](threads.md#which-branch-does-a-thread-start-from).

The setting affects only threads started afterwards. Running threads stay as they are. A multi-repo project has one row per repository, and each setting is shared with that repository's standalone project.

Project tools, shared tools and a project lead's own copy keep using the repository's default branch.

Source: `~viewer/pages/projects.html:150-154`, `~viewer/pages/projects.js:894-949`, `~viewer/app/routes.js:665-676`, `~viewer/app/settings.js:84-89`, `~viewer/app/threads.js:204-205`, `~machine/lib/project-tools.js:66`, `~machine/lib/project-tools.js:205`, `~protocol/tools.md:101`
""")

# ---- multi-repo.md --------------------------------------------------------------------

M = 'docs/guide/multi-repo.md'
sub(M, 'ahead of its default branch.', 'ahead of its starting branch.')
cite(M, '### How many pull requests does a thread make?', ['protocol/app/lead.md:1324', 'machine/lib/multi-repo.js:56-68'])
before(M, '### Can I export a multi-repo thread?', """
### Which branch does each repository start from?

Each repository has its own choice. New thread shows one **Start from** list per repository, and each pull request merges into that repository's branch. **Projects → Settings → Starting branch** has a row per repository, and branches are created one repository at a time. A follow-up matches its parent's branches repository by repository.

If a branch is missing when the thread starts, the message names the repository. A running thread moves one repository at a time: tell the lead which repository and branch. Merged repositories keep their branch. A new round can name a different branch for any repository.

Source: `~viewer/pages/new.js:399-415`, `~viewer/app/threads.js:97-122`, `~viewer/pages/projects.js:894-924`, `~machine/lib/branches.js:27-29`, `~protocol/app/lead.md:105-107`, `~protocol/app/lead.md:116`, `~protocol/app/lead.md:129`
""")

# ---- pull-requests.md -----------------------------------------------------------------

R = 'docs/guide/pull-requests.md'
before(R, '### How do I turn on automatic merging?', """
### Which branch does the pull request go to?

The [branch the thread started from](threads.md#which-branch-does-a-thread-start-from). Wheelchair sets it when the lead opens the pull request and refuses a different one. [Moving the thread to another branch](threads.md#can-i-move-a-running-thread-to-another-branch) changes where an open pull request goes. If the branch disappears, the lead asks what to do, and reopens the pull request or opens a new one if GitHub closed it.

Source: `~machine/service.js:309-322`, `~machine/service.js:7428-7430`, `~protocol/app/lead.md:116`, `~protocol/app/lead.md:118`, `~viewer/app/pr-gate.js:21`
""")

# ---- the rest -------------------------------------------------------------------------

S = 'docs/guide/stubs.md'
sub(S, 'press **Edit** to change its title and text.',
    'press **Edit** to change its title and text, or to [pick its starting branch](threads.md#which-branch-do-saved-ideas-and-follow-ups-use).')
cite(S, '## Can I edit a saved stub before starting it?', ['viewer/app/threads.js:489'])

A = 'docs/guide/assistant-and-project-lead.md'
sub(A, 'Starting a thread needs a project and machine.',
    'Starting a thread needs a project and machine, and it can start from a branch you name.')
cite(A, '### What can the personal assistant do?', ['viewer/app/assistant-actions.js:117-125'])
sub(A, 'when asked, start or manage threads in that project.',
    'when asked, start or manage threads in that project. A thread it starts or an idea it saves can use a branch you name.')
cite(A, '### What can a project lead do?', ['protocol/app/project-lead.md:149'])

V = 'docs/guide/review-and-verification.md'
sub(V, 'An identical test failure on the main branch is recorded',
    "An identical test failure on the thread's starting branch is recorded")
cite(V, '### Does a docs or prompt fix run the full test suite again?', ['protocol/app/verifier.md:87-88'])

I = 'docs/guide/README.md'
sub(I, '- [How do I report a problem?](threads.md#how-do-i-report-a-problem)', """- [Which branch does a thread start from?](threads.md#which-branch-does-a-thread-start-from)
- [Can I create a branch from the app?](threads.md#can-i-create-a-branch-from-the-app)
- [What if the branch is gone, or GitHub cannot be reached?](threads.md#what-if-the-branch-is-gone-or-github-cannot-be-reached) Covers failed starts and running threads.
- [How do I see which branch a thread is on?](threads.md#how-do-i-see-which-branch-a-thread-is-on)
- [Which branch do saved ideas and follow-ups use?](threads.md#which-branch-do-saved-ideas-and-follow-ups-use)
- [Can I move a running thread to another branch?](threads.md#can-i-move-a-running-thread-to-another-branch) Covers what moves, conflicts, rechecks and refusals.
- [Can a new round start from another branch?](threads.md#can-a-new-round-start-from-another-branch)
- [How do I report a problem?](threads.md#how-do-i-report-a-problem)""")
sub(I, '- [Can I hide the Projects sidebar on desktop?]', """- [How do I choose the branch new threads start from?](projects-and-tools.md#how-do-i-choose-the-branch-new-threads-start-from)
- [Can I hide the Projects sidebar on desktop?]""")
sub(I, '- [Can I export a multi-repo thread?]', """- [Which branch does each repository start from?](multi-repo.md#which-branch-does-each-repository-start-from)
- [Can I export a multi-repo thread?]""")
sub(I, '- [How do I turn on automatic merging?]', """- [Which branch does the pull request go to?](pull-requests.md#which-branch-does-the-pull-request-go-to)
- [How do I turn on automatic merging?]""")

# ---- viewer router (machine/AGENTS.md already names both modules) ---------------------

W = 'viewer/AGENTS.md'
sub(W, '| `app/branch-name.js` |',
    "| `app/base-switch.js` | The hub half of switching a running thread to another base: the pending switch, the pull request's base, refusals and saving the new base. |\n| `app/branch-name.js` |")
sub(W, '| `pages/message-send.js` |',
    '| `pages/branch-picker.js`, `pages/branch-picker.css` | The branch list and create form shared by New thread, Projects settings and the thread page. |\n| `pages/message-send.js` |')

# ---- test map -------------------------------------------------------------------------


def entry(glob, tests, additive=True):
    # A target that another task of this build has not landed yet would be a stale entry.
    present = [t for t in tests if pathlib.Path(t).exists()]
    for missing in [t for t in tests if t not in present]:
        print(f'NOT MAPPED {glob} -> {missing}: the test is not in this checkout')
    out = {'glob': glob, **({'additive': True} if additive else {}), 'tests': present}
    return json.dumps(out)


entries = [
    entry('machine/lib/branches.js', [
        'machine/test/base-switch.test.js', 'machine/test/multi-repo-workspace.test.js', 'machine/test/thread-round.test.js',
        'viewer/test/app-settings.test.js', 'viewer/test/app-handoff.test.js', 'viewer/test/app-handoff-import.test.js',
        'viewer/test/app-round-start.test.js']),
    entry('machine/lib/base-switch.js', [
        'machine/test/thread-round.test.js', 'viewer/test/app-round-start.test.js', 'viewer/test/app-base-switch.test.js']),
    # Not additive: the specs stand in for the two whole viewer suites, as for problem-report.
    entry('viewer/pages/branch-picker.{js,css}', [
        'viewer/test/app-new-thread.spec.js', 'viewer/test/app-repo-law.spec.js', 'viewer/test/app-edit-stub.spec.js',
        'viewer/test/app-thread-header-menu.spec.js'], additive=False),
]
if pathlib.Path('viewer/app/base-switch.js').exists():
    entries.append(entry('viewer/app/base-switch.js', ['viewer/test/app-base-switch.test.js']))
else:
    print('NOT MAPPED viewer/app/base-switch.js: not in this checkout; add its entry once T7 is merged')

MAP = 'test-support/test-map.json'
sub(MAP, '[\n  {\n    "glob": "machine/lib/branch-rename.js",',
    '[\n' + ''.join(f'  {line},\n' for line in entries) + '  {\n    "glob": "machine/lib/branch-rename.js",')
json.loads(texts[MAP])

for path, text in texts.items():
    pathlib.Path(path).write_text(text, encoding='utf-8')

# ---- old references -------------------------------------------------------------------

have = all(subprocess.run(['git', 'cat-file', '-e', f'{c}^{{commit}}'], capture_output=True).returncode == 0
           for c in (MERGE_BASE, WRITTEN_AT))
if have:
    spec = importlib.util.spec_from_file_location('remap', HERE / 'T10-remap.py')
    remap = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(remap)
    remap.main(MERGE_BASE, WRITTEN_AT)
else:
    print(f'NOT REMAPPED: {MERGE_BASE} or {WRITTEN_AT} is not in this clone')

outside, total = [], 0
for doc in sorted(pathlib.Path('docs/guide').glob('*.md')):
    original = doc.read_text(encoding='utf-8')
    # Only the marker on a reference: the guide also quotes home paths that start with ~.
    text = re.sub(r'`~(?=[A-Za-z0-9_./-]+\.[A-Za-z0-9]+:\d)', '`', original)
    if text != original:
        doc.write_text(text, encoding='utf-8')
    for match in re.finditer(r'`([A-Za-z0-9_./-]+\.[A-Za-z0-9]+):(\d+)(?:-(\d+))?`', text):
        total += 1
        path, start, end = pathlib.Path(match[1]), int(match[2]), int(match[3] or match[2])
        if not path.is_file() or not 1 <= start <= end <= len(path.read_text(encoding='utf-8', errors='replace').splitlines()):
            outside.append(f'{doc}: {match[0]}')
print(f'references {total}, outside their file {len(outside)}')
for line in outside:
    print(f'OUTSIDE {line}')

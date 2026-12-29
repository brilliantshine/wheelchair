# Contributing

Read [README.md](README.md) for what wheelchair does. Before changing a directory,
read the root [AGENTS.md](AGENTS.md) and the nearest `AGENTS.md` below it. Those
routers say what the directory owns, its boundaries, and which source is authoritative.

Navigate in this order:

1. Read the applicable router.
2. Search the tree for the words used by the rule or behavior.
3. Use graphify only for cross-file blast radius, paths between distant concepts, or
   community structure, then confirm its results in source. A graph may be stale and
   never decides where a rule lives.

## Sources of truth

- `docs/guide/` describes wheelchair’s behaviour for users. It is never a source of rules; rules stay in `protocol/`.
- `protocol/` holds the workflow's canonical rules. If behavior changes, change it
  there.
- `docs/plans/<slug>/` holds per-feature state. It is not a source of general rules.
- `AGENTS.md` files are maintained routing documents. Update them when a change moves
  ownership or makes a file-to-role entry false.
- `graphify-out/` is a disposable, gitignored snapshot. Do not treat it as
  documentation.

For feature work, a lead in an app thread carries the work from mapping through
verification, and the persistent documents hold its state:

```mermaid
flowchart LR
  A[map current behavior] --> B[agree the idea and plan]
  B --> C[review the plan]
  C --> D[implement the approved plan]
  D --> E[verify the result]
```

The `status:` field in `docs/plans/<slug>/PLAN.md` is the workflow's state machine:
`planning -> ready-for-review -> approved -> implementing -> verifying -> done`.
A thread with verification level `skip` transitions directly from `implementing` to `done`, bypassing `verifying`. Do not otherwise edit it to skip a stage.

## Editing conventions

- When a change alters what a user can do in wheelchair or how to approach something, update the matching entries in `docs/guide/` and its index, `docs/guide/README.md`, in the same change. If a change makes an answer’s `Source:` references point at the wrong lines, update those references.
- Keep rules in one place. Shared card kinds and fields live in `protocol/app/cards.md`; lead-only
  kinds and fields live in `protocol/app/cards-lead.md`. Template changes are contract changes that must agree with the role that consumes the
  template.
- Do not hand-edit the wheelchair-owned block in `~/.claude/CLAUDE.md` or
  `~/.codex/AGENTS.md`. `machine/sensitivity/set.sh` is its only writer, and the next run
  overwrites that block.
- When ownership moves between directories, update the routers on both sides in the
  same change. Never reformat an existing router.
- Keep human-facing prose direct and grounded. Specific claims carry `file:line`, and
  anything not checked is named as unchecked rather than inferred.
- Do not commit `node_modules/`, `graphify-out/`, `viewer/test/.tmp/`, or
  `test-results/`.

## Installation and generated files

Run `./install.sh` after cloning, after installing another harness, or after pulling a
change under `viewer/`. It removes the retired skill and prompt wrappers and the old seen
hook from the harness homes, installs the viewer dependencies and both Chromium and Firefox, stops any
already-running viewer that isn't running the code you just pulled, sets up the app's state and, on a serving systemd or launchd machine, the viewer and machine
services, then updates the diagram-sensitivity block. This reaches outside the clone; the fixture suites below do
not. Because of that it runs only from the canonical clone: from a linked worktree or
anything under `~/.local/state/wheelchair/worktrees`, it and
`machine/sensitivity/set.sh` refuse (exit 3) unless `WHEELCHAIR_ALLOW_WORKTREE=1` forces them. To
check the installer from a worktree, run `bash install/test/run.sh`.

Role or card file edits reach sessions started after the edit, never running sessions: the machine copies these files into each session's starting instructions at start. For the delimited region in `protocol/sensitivity.md`, run `machine/sensitivity/set.sh` or `./install.sh` after changing it.

CI is `.github/workflows/ci.yml`. Its `code-checks` job runs the size and lint checks; its `linux` job runs `test-support/portable-suites.sh`;
its `macos` job runs those suites under macOS bash 3.2 and BSD tools, then installs and
checks the services. Pull requests use an Intel Mac only; Apple Silicon runs after merge on
`main`, or by hand from the Actions tab's "Run workflow" (once `ci.yml` is on `main`, for
someone with write access). The Mac end-to-end check is
`test-support/macos/check.sh`; `test-support/macos/` also holds its fake `claude` and
`tailscale`.

## Code size and linting

Run `node test-support/code-checks.js` (add `--require-all` to fail when a tool is missing). It checks tracked JavaScript, Python, shell, CSS and HTML; `viewer/vendor/`, `docs/`, `fixtures/` directories and data files are exempt. ESLint, pyflakes and ShellCheck look for mistakes, not style. Remove unused names instead of recording new ones.

A file over 500 lines, or a JavaScript function over 100 lines of its own, gives a warning. A new file over 1,000 lines or a new function over 200 fails. A function's own lines run from its first line to its last, minus the full span of each multi-line function nested directly inside it. Sizes are compared with main: a file or function already over the failing limit is frozen, so it passes at its size on main or smaller and fails if it grows. A long function may be renamed or moved to another file at the same size. When a file or function is frozen, put new code in another file or function, or move code out first.

**Raising a limit needs the user's approval.** A worker asks its lead, the lead asks the user, and the size and reason go in `test-support/size-approvals.json`.

## Validation

The pre-push full-run requirement applies to `full` verification threads; `quick` and `skip` threads do not run it.

Run the checks for the area you changed (`node test-support/pick-tests.js --base <commit>`
prints the commands that cover your change), then run the full set before handing off a
cross-cutting change. `bash test-support/full-run.sh <log-dir>` runs the whole set below
except `./install.sh`, plus `node test-support/supervised-run.js --timeout-ms 600000 --label test-support -- node --test test-support/test/*.test.js`, and writes `<log-dir>/summary.txt`:

```bash
node test-support/code-checks.js
bash machine/sensitivity/test/run.sh
bash codex/test/run.sh
bash install/test/run.sh
bash machine/test/run.sh
python3 -m unittest discover -s sudo-helper/test   # the root sudo helper, with shim runuser and sudo
bash sudo-helper/test/install-test.sh              # the helper's installer, against a temp root
python3 -m unittest discover -s secret-helper/test  # isolated private broker and HTTPS fixtures
bash secret-helper/test/install-test.sh            # administrator setup fixture, against a temp root
./install.sh && ./install.sh   # canonical clone only; refused from a worktree
npm --prefix viewer test
npm --prefix viewer run test:browser
```

The glob in the Node test command must be unquoted, expanded by the shell — a quoted
glob isn't discovered on Node 20, which is what the always-on service runs. Every spec runs in Chromium; whole rendering, touch, pixel, zoom, and scroll-anchoring specs in `viewer/test/firefox-specs.js` and individual `{ tag: '@firefox' }` tests in other specs also run in Firefox. Protocol documents have no test suite; review
their rendered output and make sure each stage still produces the input the next stage
expects.

Do not validate viewer changes against a manually started default server: it may reuse
an older process. Use the suites, or start an isolated server with both `--port` and
`--cache-root`.

### Test hygiene

- **Test at the lightest layer that proves the behavior.** Prefer pure Node unit tests (`viewer/test/*.test.js`, `machine/test/*.test.js`) over full-server integration tests, and both over Playwright specs (`viewer/test/*.spec.js`). Reserve Playwright for real browser rendering, DOM/CSS layout, focus/keyboard/touch input, and client-side wiring. Never duplicate server/state-machine permutations in browser specs or regex-scrape frontend source files from Node tests.
- **Keep cross-engine and viewport scope tight.** List a whole spec in `viewer/test/firefox-specs.js` only when its core purpose is cross-engine rendering, drawing, pixels, touch/pinch gestures, zoom geometry, or scroll anchoring. For functional specs with 1–2 scroll, sticky, wheel, or geometry assertions, tag those individual tests with `{ tag: '@firefox' }` instead of adding the whole file. Never wrap non-layout functional tests in `phone`/`desktop` viewport loops when behavior does not differ across viewports; run horizontal-overflow (`scrollWidth <= innerWidth`) checks at phone width only.
- **Extend existing test files and reuse fixtures.** Add tests to the existing test file for the module or feature being changed. If that file is frozen, add a test file named for the behavior it covers. Never create test files named after review/remediation rounds, gaps, fixes, follow-ups, or spec sections (such as `*-r18.test.js`, `*-gaps.test.js`, `*-corrections.test.js`, or `*-s3.test.js`). Reuse resettable harnesses (`setup({ allowReset: true })` + `ctx.reset()`, shared template repositories, `openPage`) instead of spawning a fresh server or git repository per test. Never leave unconditional `/tmp` debug screenshots in tests.
- **Keep tests fast and deterministic.** Do not wait out real multi-second production timeouts, polling intervals, or sleeps (`waitForTimeout(5500)`, `sleep 60`, `delay(2500)`). Expose injectable timeouts/clocks or poll hooks (`installPollHook`/`triggerPolls`, short `poll_interval` in Python HTTP test servers) and poll conditions at `<=50ms`. Keep multi-megabyte stress checks scaled to unit budgets by default, gating production-scale stress fixtures behind `WHEELCHAIR_PERF_TESTS=1`.
- **Maintain `test-support/test-map.json` cleanly.** Add entries only for dependencies `pick-tests.js` cannot infer from imports or filename prefixes (such as `viewer/pages/*` → `.spec.js`, cross-suite contracts, or fixture files). Never self-map a test file to itself, and keep globs narrowly scoped.

## Why the agent rules are the way they are

The diagram dial governs ordinary conversation turns before any stage reads `protocol/`. Its region is a rendering, not a hand-maintained copy: one source and one writer keep the harness instructions in sync. The sudo helper is installed from a root-owned copy so a password entered for a `sudo` card never passes through the hub, machine service or anything an agent can read.

`graphify-out/` is gitignored and per-clone, so a graph can be absent or arbitrarily old. It is a snapshot, and a stale graph can silently misroute work; it cannot carry a contract. There is no module-docstring step in navigation: the viewer and machine routers and their API tables already identify each file's role.

`install.sh` installs viewer dependencies, stops an outdated viewer, initializes the hub machine service's private state and credentials, and decides once whether to serve other tailnet devices (asking only on a headless machine without a decision). On serving systemd or launchd machines it installs both user services. It removes retired skill and prompt wrappers and the old seen hook through `install/unseen.py`, runs `codex/model.sh init`, and finally calls `machine/sensitivity/set.sh`, warning rather than failing if it refuses. It hints when the root sudo helper is absent but never installs or updates it. Its machine-wide writes would point harnesses and services at code that is about to be deleted if run from a worktree; the guard refuses linked worktrees and paths under `~/.local/state/wheelchair/worktrees` with exit 3 unless `WHEELCHAIR_ALLOW_WORKTREE=1` is set.

`.gitignore` excludes `node_modules/`, `graphify-out/`, browser `test-results/`, Python `__pycache__/`, and `viewer/test/.tmp/` from older viewer suites; `test-support/run-dir.js` sweeps entries there over an hour old.

The viewer test glob must be expanded by the shell: Node 20 does not discover a quoted glob, while Node 26.7.0 does not discover the suite from a bare directory. The unquoted glob works on both.

A viewer `--open` or `--show` start can register with an existing server at the default port and reuse its old code (`viewer/server.js:2285, 2297`). Canonicalization drops unknown keys (`viewer/server.js:154`), so a write with a newer field can return 200 while silently losing it. The test helper starts an isolated server with `--port` and `--cache-root` (`viewer/test/helpers/server.js:164`). There is no cache-root environment variable: `server.js` reads `WHEELCHAIR_NO_BROWSER`, `WHEELCHAIR_BROWSER`, and `TMUX`, `TMUX_PANE`, `CLAUDECODE` for opener labels; exporting a cache-root variable leaves the default root in use.

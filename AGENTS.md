# wheelchair — agent entry point

The app drives a feature from mapping and agreement through planning, adversarial review, building and verification. Read this file, then the router for the directory you touch.

## Layout

Every stage reads rules from `protocol/` and writes state to `docs/plans/<slug>/`; nothing else a stage needs lives in a wrapper or context window. The three kinds differ by reader:

| Kind | Directory | Read by |
|---|---|---|
| Canonical rules | `protocol/` | an agent executing a stage |
| Per-feature state | `docs/plans/<slug>/` | every stage |
| Executable | `install/`, `test-support/`, `connectors/`, `viewer/`, `machine/`, `sudo-helper/`, `secret-helper/`, `install.sh` | commands, not guidance |

The diagram-sensitivity dial is the deliberate exception: `machine/sensitivity/set.sh` is the only writer of the region rendered from `protocol/sensitivity.md` into each present harness's global instruction file, loaded every turn in every project. That repo-owned region is overwritten on every run; other context-window rules belong in `protocol/`.

The administrator installs system services from protected copies agents cannot edit. The sudo helper runs as root. The private credential service runs as a dedicated user and uses administrator-managed certificates and sockets. `./install.sh` leaves both services to their own installers.

**`status:` in `PLAN.md` is the state machine, not a label.** Stages refuse to run out of order; editing it to pass a gate skips the gate.

## Where to go

| Directory | Router | Go here for |
|---|---|---|
| `protocol/` | [AGENTS.md](protocol/AGENTS.md) | stages, writing and diagram rules, templates |
| `install/` | — | `bootstrap.sh` one-command dependency, clone, sign-in, and install bootstrapper; `guard.sh` canonical-clone guard; `unseen.py` old hook removal; `test/run.sh` installer fixtures; `test/bootstrap-test.sh` bootstrap fixtures. Temp homes and command shims only; real harness and machine state stay untouched |
| `test-support/` | — | `code-scope.js` defines checked code and tests; `code-size.js` and `code-checks.js` enforce size and lint rules; `size-approvals.json` and `lint-suppressions.json` record approvals and findings. `native-planning.js` supplies a scripted Codex planning process for machine and hub fixtures. `run-dir.js`: every temp folder a machine or viewer test makes lives in one per-process folder, removed at exit and swept when its owner is gone; `supervised-run.js` (test command supervisor), `viewer-node-run.js` and `viewer-browser-run.js` (viewer npm wrappers), `machine-hooks-setup.sh` and `machine-hooks-finalize.sh` (Gemini hooks guard), `pick-tests.js` with `test-map.json` (test picker), `dep-tracer.js` / `v8-coverage.js` / `test-cache.js` / `cached-run.js` (file-level and V8 executed-code content-addressed test cache and fail-fast runner, also reusable in any repo via `--repo` + `wheelchair-tests.json`), `test-audit.js` (repo-agnostic test-suite audit scanner), `full-run.sh` (full run), `portable-suites.sh` (the portable suite list shared by Linux and Mac CI), `run-suite.sh` (runs one shell suite and fails it if it stops before its `RESULT` line), `browser-workers.js` (worker count), `node-concurrency.js` (Node test concurrency); smoke and Mac CI checks |
| `.github/workflows/ci.yml` | — | CI: code checks and portable suites on Linux; Mac checks on Intel for every run and on Apple Silicon for main pushes and manual runs |
| `connectors/` | [README.md](connectors/README.md) | per-tool connectors: manifests, machine and hub halves, registry |
| `codex/` | [AGENTS.md](codex/AGENTS.md) | `preflight.sh` login check and model heads-up; `model.sh` GPT model pins; fixtures |
| `docs/` | — | plans, maps, proposals and known issues; state, not rules or contracts; `docs/guide/`: user guide, what wheelchair can do and how to approach things |
| `machine/` | [AGENTS.md](machine/AGENTS.md) | session service, hooks, API and tests; runs as the `wheelchair-machine` user service; [`sensitivity/`](machine/sensitivity/AGENTS.md) is the dial block writer |
| `sudo-helper/` | [AGENTS.md](sudo-helper/AGENTS.md) | root sudo helper, run page, installer and tests |
| `secret-helper/` | [AGENTS.md](secret-helper/AGENTS.md) | Linux private credential service, owner page, administrator setup and tests |
| `viewer/` | [AGENTS.md](viewer/AGENTS.md) | viewer, server, hub app, pages, vendor and tests; runs as the `wheelchair-viewer` user service |

## Files at the root

| File | Role |
|---|---|
| `eslint.config.js` | ESLint rules and known names |
| `README.md` | workflow and usage for new readers |
| `CONTRIBUTING.md` | conventions, sources of truth and validation |
| `install.sh` | idempotent installer; updates harness and user services outside the tree |
| `.gitignore` | generated dependencies, graphs, test output and scratch files |

## Navigation

1. Read the router for the directory you are touching.
2. Grep for the phrase.
   No module-docstring rung: the routers' file/role tables already say what each file does.
3. Graphify last: routers are the spine; graphify is an opt-in supplement, overriding the graphify skill's graph-first default. Never answer "where does X live" or "what owns Y" from it; use routers. Use it only for what a router cannot do, such as cross-file blast radius, shortest paths between distant concepts or community structure. Confirm every result in source before acting.

## Verification

```bash
node test-support/code-checks.js       # size and lint checks
bash machine/sensitivity/test/run.sh  # the dial's block writer, exit-code gated
bash codex/test/run.sh                # the GPT model pins and heads-up, exit-code gated
bash install/test/run.sh              # presence-aware installer assertions, exit-code gated
bash machine/test/run.sh              # the machine service, with fake tmux, CLIs and hub
python3 -m unittest discover -s sudo-helper/test   # the root sudo helper, with shim runuser and sudo
bash sudo-helper/test/install-test.sh              # the helper's installer, against a temp root
python3 -m unittest discover -s secret-helper/test  # isolated private broker and HTTPS fixtures
bash secret-helper/test/install-test.sh            # administrator setup fixture, against a temp root
node test-support/supervised-run.js --timeout-ms 600000 --label test-support -- node --test test-support/test/*.test.js     # the shared test run folder and runner tests (unquoted glob)
bash test-support/smoke/run.sh        # hearth only
bash test-support/smoke/live.sh       # hearth only, costs model turns
./install.sh && ./install.sh          # canonical clone only: refused from a worktree; elsewhere, install/test/run.sh
npm --prefix viewer test              # supervised viewer Node tests; pass `-- <file>` for targeted runs
npm --prefix viewer run test:browser  # supervised Playwright tests; fails loudly if either browser is missing
```

Run `./install.sh` only from the canonical clone; it and its two writers refuse linked worktrees and paths under `~/.local/state/wheelchair/worktrees` (exit 3 unless `WHEELCHAIR_ALLOW_WORKTREE=1`). From a worktree use `bash install/test/run.sh` instead. Leave the `node --test` globs unquoted when invoking `node --test` directly.

**Never check the viewer by starting a server by hand.** Start your own isolated server with `--port` and `--cache-root` as in `viewer/test/helpers/server.js:164`. There is no cache-root environment variable.

There is no protocol document test suite; stages enforce their order and each stage's output is the next stage's input.

Every spec runs in Chromium; whole rendering, touch, pixel, zoom, and scroll-anchoring specs in `viewer/test/firefox-specs.js` and individual `{ tag: '@firefox' }` tests in other specs also run in Firefox. See [Test hygiene](CONTRIBUTING.md#test-hygiene).

## Test picker and full run

The pre-push full-run requirement applies to `full` verification threads; `quick` and `skip` threads do not run it.

Verifiers and workers run the tests that cover a change. Each pushed commit needs full-run coverage, from its own full run or from an earlier one that the reuse query says still applies, plus its focused checks. [`protocol/app/repo-law.md`](protocol/app/repo-law.md), Full-run coverage, is the rule. On machines with `flock`, `full-run.sh` queues behind another full run and prints its holder PID and commit to stderr; a background run may wait before writing `summary.txt`, and killing a stuck holder PID frees the queue.

```bash
node test-support/pick-tests.js --base <commit>   # prints the commands that cover base..HEAD; --head <commit>, --json
bash test-support/full-run.sh <log-dir>           # every suite above except smoke, live and install.sh; uses file-level content-addressed cache by default (WHEELCHAIR_NO_CACHE=1 forces a cold run); writes <log-dir>/summary.txt
node test-support/cached-run.js --suite <name> --plan  # inspect file-level cache hits vs misses for a suite (--fail-fast, --no-cache)
node test-support/pick-tests.js --reuse --base <tested commit> --head <candidate> --json   # reuse query: does that full run still apply?
```

The reuse query is this project's opt-in to reusing a full run. It prints JSON with a boolean `eligible`, the `changed` paths and `suites` records holding the focused commands (empty when ineligible). A nonzero exit is an error and grants nothing.

`summary.txt` starts with `commit <sha>`, then one `suite <name> exit <n> seconds <s>` line per suite. The
role rules in `protocol/app/` use these commands because this heading exists.

## Maintaining routers

Keep routers true: when ownership moves between directories, update both routers as part of the change.

For the reasons and history behind these rules, see [Why the agent rules are the way they are](CONTRIBUTING.md#why-the-agent-rules-are-the-way-they-are).

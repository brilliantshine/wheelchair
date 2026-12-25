# Testing standard and test-suite audit playbook

Read this when setting up testing in a project, adopting Wheelchair's test caching and selection standard, auditing and reworking an existing test suite, or choosing coverage for a change that adds a fallible allocation, raises a payload limit, or adds concurrency over a stream, pipe or socket.

Why this exists: without explicit test-hygiene rules and content-addressed caching, agent
threads stack slow regression tests, per-round test files, fixed sleeps, and redundant
cross-browser loops on top of each other until a full verification run takes 30–60 minutes
and slows every future change.

---

## 1. Standard for every Wheelchair repo

Every repository managed by Wheelchair should carry three pieces:

1. **Test-hygiene rules in repo law (`CONTRIBUTING.md`, or the project's configured law file).**
   Workers, reviewers, sub-leads, and verifiers all read repo law on every task. Putting
   hygiene rules there makes them an enforceable gate rather than a one-time cleanup.
2. **A `## Test picker and full run` section in root `AGENTS.md`** (when the repo has
   multiple suites or a full run slower than ~1 minute). Wheelchair's `repo-law.md`
   Full-run coverage rules read this heading automatically so verifiers run targeted files
   while the starter runs the cached full run once before pushing.
3. **Content-addressed test caching** so warm verification loops only re-run tests whose
   inputs or executed code actually changed.

### Coverage for risky changes

- **Failure after allocation.** When the changed path allocates an external resource (a branch, worktree, process, file or lock) and can fail before it completes, inject a failure after the allocation. Assert that owned artifacts are cleaned up or safely retained for retry, that state which existed before is preserved, and that a retry succeeds through the same path under normal conditions. Check sibling paths that make the same allocation for the same cleanup, reusing existing coverage where it proves it. This prevents a failed start from leaking a branch that blocks the retry.
- **Large overlapping payloads.** When a change raises a payload limit or adds concurrency over a stream, pipe or socket, send at least two overlapping payloads, each larger than 64 KiB and large enough to exceed the relevant buffer, when the contract supports that size. On a route that bounds message size, send valid overlapping payloads and force pressure with a controlled receive buffer or paced reader, keeping both calls in flight through the real boundary. Use the real transport with a controlled reader, or equivalent deterministic pressure, and assert complete delivery and continued usability. This prevents ordinary backpressure from being treated as a fatal process error.

### Starter `### Test hygiene` block for `CONTRIBUTING.md`

Adapt the concrete tool/helper names to the repo:

```markdown
### Test hygiene

- **Lightest layer that proves the behavior:** Prefer unit tests -> service/API tests ->
  browser/E2E tests. Reserve browser/E2E tests for rendering, DOM/CSS, focus/input, and
  client-server wiring. Do not duplicate server state permutations in browser specs or
  scrape frontend source files with regexes.
- **No blind viewport or engine multiplication:** Tag only genuinely engine-sensitive
  tests (canvas/SVG, touch, scroll anchoring, zoom/pixel geometry) for secondary browsers.
  Do not wrap identical CRUD/logic suites in phone/desktop viewport loops; check narrow
  layout once at phone width.
- **Extend existing test files; reuse fixtures:** Add new tests to the owning module's
  existing test file rather than creating per-round or per-gap files (`*-r3`, `*-gaps`,
  `*-corrections`). Reuse shared servers, repos, or resettable fixtures across tests in a
  file instead of cold-spawning a fresh server per test. Never write unconditional `/tmp`
  debug screenshots.
- **No fixed multi-second sleeps:** Use injectable clocks/timeouts, short test deadlines,
  or fast condition polling (`<=50ms`). Never leave production retry/grace delays
  uninjected in tests.
```

### Wiring Wheelchair's reusable cached runner (`wheelchair-tests.json`)

Any repository can use Wheelchair's built-in content-addressed test cache without copying
runner code by adding `wheelchair-tests.json` at the repository root and calling
`node <wheelchair-root>/test-support/cached-run.js --repo . --suite <name>`.

Supported suite `kind` values:

| Kind | Caching granularity | Best for |
|---|---|---|
| `node-test` | Per-file dep trace + V8 executed-code skeleton matching | Node built-in `node --test` suites |
| `playwright` | Per-spec dep trace + V8 executed-code matching (filters sibling spec stats) | Playwright E2E/browser specs |
| `node-command` | Per-file dep trace + V8 executed-code matching (`{file}` placeholder) | Vitest, Jest, Mocha, `tsx --test` |
| `command` | Suite-level content hash over `inputs` prefixes + `toolVersions` | `pytest`, `go test`, `cargo test`, shell scripts, non-Node suites |

Example `wheelchair-tests.json`:

```json
{
  "cacheNamespace": "my-project",
  "lockfiles": ["package-lock.json"],
  "suites": {
    "unit": {
      "kind": "node-test",
      "glob": "test/**/*.test.js"
    },
    "vitest": {
      "kind": "node-command",
      "glob": "src/**/*.test.ts",
      "command": ["npx", ["vitest", "run", "{file}"]]
    },
    "e2e": {
      "kind": "playwright",
      "cwd": ".",
      "glob": "e2e/**/*.spec.ts",
      "configFiles": ["playwright.config.ts"]
    },
    "python": {
      "kind": "command",
      "inputs": ["py/", "pyproject.toml"],
      "commands": [["pytest", ["-q"]]],
      "toolVersions": [["python3", ["--version"]]]
    }
  }
}
```

Useful flags:
- `--plan` / `--json`: inspect cache hits vs. misses (including executed-code matches) without running tests.
- `--no-cache` (or `WHEELCHAIR_NO_CACHE=1`): force a cold run.
- `--fail-fast` (or `WHEELCHAIR_FAIL_FAST=1`): stop remaining workers on the first failing unit; recently failed units always run first on the next attempt.
- `--list-suites`: list suites configured for the repo.

For non-Node ecosystems where per-file V8 tracing does not apply:
- **Python (`pytest` / `unittest`):** Use `kind: "command"` per package/directory boundary, `poll_interval=0.02` on `HTTPServer.serve_forever()`, class/session-scoped fixtures for expensive setup (certs, DB migrations, keygen), and `pytest-xdist` (`-n auto`).
- **Go:** `go test ./...` already caches per package; keep `AGENTS.md` pointing at `go test ./...` and avoid `-count=1` unless explicitly requested.
- **Rust:** Prefer `cargo nextest run` for parallel execution and keep integration tests grouped into a small number of binary targets so link time stays low.

### Starter `## Test picker and full run` block for root `AGENTS.md`

```markdown
## Test picker and full run

The pre-push full-run requirement applies to `full` verification threads; `quick` and
`skip` threads do not run it.

```bash
bash scripts/full-run.sh <log-dir>   # runs all cached suites and writes <log-dir>/summary.txt
```

`summary.txt` starts with `commit <sha>`, then one `suite <name> exit <n> seconds <s>`
line per suite.
```

---

## 2. Auditing and reworking an existing test suite

When the user asks to audit, clean up, or speed up a repository's test suite, follow these
four steps in order. Do not skip the measurement step: guessing which tests are slow wastes
time on fast files while missing the real tail.

### Step 1 — Inventory and baseline timing (read-only)

1. Run the static scanner from the project checkout:
   ```bash
   node <root>/test-support/test-audit.js --repo .
   ```
   This reports production vs. test LOC ratio, readiness (`AGENTS.md`, `CONTRIBUTING.md`,
   cache config), monoliths (`>=1,000` LOC), fixed sleeps, repeated cold setups, viewport
   loops, serial Playwright suites, per-round filenames, tiny 1-test files, `/tmp`
   screenshots, and slow Python `serve_forever()` loops.
2. Measure an actual baseline run (or inspect the most recent full-run log) to get real
   wall time per suite and the top 10–15 slowest test files.

### Step 2 — Classify findings by real impact

Rank problems by **wall/CPU time saved and maintenance drag**, not aesthetics:

1. **Cross-product duplication:** Whole CRUD/logic specs running across multiple browsers
   or phone/desktop loops when only a small subset tests layout, scroll, touch, or pixels.
2. **Cold fixture/server respawns:** Spawning a fresh server, git repo, DB, or keypair per
   test instead of sharing one per file with a fast reset seam (`allowReset` / `beforeAll` /
   `setUpClass` / template copy).
3. **Fixed sleeps and uninjected deadlines:** Multi-second `waitForTimeout`, `setTimeout`,
   `sleep`, or production timeouts (5s–60s) that can be replaced with injectable timers,
   fake clocks, or fast condition polling.
4. **Single-worker tail monoliths and `mode: 'serial'`:** Giant files or serial blocks that
   pin one worker long after every other worker finishes.
5. **Wrong-layer or dead-weight tests:** Pure unit logic tested through a full browser,
   zero-assertion `/tmp` screenshot dumpers, duplicate per-round/characterization files, or
   multi-MB stress loops running on every commit.
6. **Missing caching and selection:** Repeatedly running unchanged suites because there is
   no `wheelchair-tests.json` / `cached-run.js` or `AGENTS.md` `Test picker and full run`
   configuration.

### Step 3 — Present a ranked audit report before editing

Show the user:
- Baseline metrics (files, prod/test LOC ratio, suite wall times, top slowest files).
- A ranked list of proposed changes with exact `file:line` references, root cause, and
  estimated savings.
- Any judgment calls (e.g. gating perf stress tests behind an env flag, deleting
  zero-assertion capture tests, splitting monoliths).
- If running as a **project lead** (read-only), stop here and offer to save the top
  items as Board ideas or hand them into a new thread.

### Step 4 — Execute in order and verify

1. **Refactor and prune tests first** so cold runs are genuinely fast (caching a bloated
   suite still leaves cold runs and shared-file edits painful). Keep coverage intact;
   never weaken assertions just to make a test faster.
2. **Add `### Test hygiene` to repo law** (`CONTRIBUTING.md`) so future threads do not
   re-introduce the bloat.
3. **Wire caching and `AGENTS.md` `Test picker and full run`** (`wheelchair-tests.json` +
   `<root>/test-support/cached-run.js` or ecosystem equivalent).
4. **Measure cold vs. warm runs** and verify that editing a single function inside a shared
   module hits the cache on unrelated tests while still failing or missing on affected ones.

# Map: temporary cleanup

Checked against: `e556cd1e6a54a5677f4a64b2bfb1658e5627e387` (origin/main)
Files covered: see [temporary storage and lifecycle](../../maps/temp-lifecycle.md) and [test temporary directories](../../maps/test-temp-dirs.md).

```text
session -> state worktree -> CLI or verifier creates temporary data -> stop removes verifier worktree
                          -> tests allocate owned run directory -> exit or next allocation cleans it
```

The machine does not assign a per-session TMPDIR in its launch environment; verifier worktree removal is separate from temporary data (`machine/service.js:975-976,1273-1293,1729-1739`). Verifier instructions require isolated cache and state but do not specify cleanup (`protocol/app/verifier.md:105-111`). The shared test allocator sweeps only its own runs, selected legacy prefixes and old viewer scratch on allocation; it does not cover arbitrary verifier, Playwright or Claude temp names (`test-support/run-dir.js:7,101-119,134-139`). Playwright config sets no temp root (`viewer/playwright.config.js:12-20`).

Machine startup and periodic screen, Windows and config sweeps offer lifecycle points to investigate; they do not constitute a general temp sweep (`machine/service.js:502-532,544-549`). The existing [full-run map](../../maps/full-test-runs.md) describes locking and concurrency; its covered role files changed since its checked commit, and the relevant current behavior is cited in the lifecycle map.

Not checked: actual leaked directories or live processes, external CLI and Playwright internals, every individual test, OS cleanup services, and every unexpected-death path.

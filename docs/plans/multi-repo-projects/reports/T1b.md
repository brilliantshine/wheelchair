# T1b report

Changes:
- `machine/lib/project-lead.js`: multi-repo sparse clones and reconciliation.
- `machine/service.js`: multi-repo project-lead launch/refresh, primary tool discovery and routing, diagnostics and Windows refusal.
- `machine/lib/win.js`: skip lifecycle operations for multi-repo sessions.
- `connectors/claude/machine.js`, `connectors/codex/machine.js`, `connectors/agy/machine.js`: generated filtered configurations and primary-checkout stdio working directories.
- `machine/test/multi-repo-workspace.test.js`: clone reconciliation, bridge refusal, discovery, connector and launch diagnostics tests.

Validation:

```text
$ bash machine/test/run.sh machine/test/multi-repo-workspace.test.js machine/test/name-guard.test.js machine/test/project-mcp-agy.test.js machine/test/project-tools-state.test.js
exit 0
# wc-test-4: project tools: .mcp.json could not be read: "invalid JSON"
# wc-test-5: project tools: invalid: skipped: not a valid stdio, http or sse entry
# machine: screen startup cleanup failed: wcscreen-f7f639a0a43e.slice
# Subtest: state ownership, invalid files, failure, reset, retry and persistence
ok 27 - state ownership, invalid files, failure, reset, retry and persistence
  ---
  duration_ms: 1321.204651
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-149a3432a217.slice
# machine: EISDIR: illegal operation on a directory, open '/tmp/wheelchair-test-run-77831-44FyMd/tools-state-kaibhw/state/project-tools/thread.json.tmp'
# Subtest: startup sweeps temporary files and write failure does not prevent start
ok 28 - startup sweeps temporary files and write failure does not prevent start
  ---
  duration_ms: 104.249948
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-4d01eb755e44.slice
# wc-test-1: project tools: a: skipped on Antigravity: uses sse, which Antigravity does not support here
# wc-test-3: project tools: a: skipped on Antigravity: uses sse, which Antigravity does not support here
# wc-test-5: project tools: a: skipped on Codex: uses sse, which Codex does not support
# Subtest: cross-CLI recomputation honors hashes and thread checkout ownership
ok 29 - cross-CLI recomputation honors hashes and thread checkout ownership
  ---
  duration_ms: 2468.38486
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-a83b7b68f48e.slice
# Subtest: missing thread directory is harmless and concurrent retry joins the same start
ok 30 - missing thread directory is harmless and concurrent retry joins the same start
  ---
  duration_ms: 99.512875
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-ee3dfee53314.slice
# wc-test-1: project tools: b: skipped on Codex: uses sse, which Codex does not support
# Subtest: verifier checkout cannot reset; deleting thread file resets
ok 31 - verifier checkout cannot reset; deleting thread file resets
  ---
  duration_ms: 240.984928
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-fcbcefc469d7.slice
# Subtest: queued saves persist the latest state after overlapping updates
ok 32 - queued saves persist the latest state after overlapping updates
  ---
  duration_ms: 31.098043
  type: 'test'
  ...
# machine: screen startup cleanup failed: wcscreen-c349e58d78ae.slice
# machine: screen startup cleanup failed: wcscreen-c349e58d78ae.slice
# machine: screen startup cleanup failed: wcscreen-c349e58d78ae.slice
# machine: screen startup cleanup failed: wcscreen-c349e58d78ae.slice
# machine: screen startup cleanup failed: wcscreen-c349e58d78ae.slice
# machine: screen startup cleanup failed: wcscreen-c349e58d78ae.slice
# machine: screen startup cleanup failed: wcscreen-c349e58d78ae.slice
# machine: screen startup cleanup failed: wcscreen-c349e58d78ae.slice
# machine: screen startup cleanup failed: wcscreen-c349e58d78ae.slice
# machine: screen startup cleanup failed: wcscreen-c349e58d78ae.slice
# Subtest: invalid saved state falls back and valid saved state loads
ok 33 - invalid saved state falls back and valid saved state loads
  ---
  duration_ms: 1024.749773
  type: 'test'
  ...
# Subtest: thread project-tools state does not replace the Settings project tools handler
ok 34 - thread project-tools state does not replace the Settings project tools handler
  ---
  duration_ms: 3.724609
  type: 'test'
  ...
1..34
# tests 34
# suites 0
# pass 34
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 5673.942958
```

Not verified directly: multi-repo keyed execution and key status, and an actual live account switch with multi-repo tools. The tests exercise the shared launch path and discovery endpoint but do not establish those cases end to end. The requested complete verification is therefore unfinished.

## Choices

- `machine/lib/project-lead.js`: compare the clone origin as a resolved local filesystem path when deciding whether to replace it.

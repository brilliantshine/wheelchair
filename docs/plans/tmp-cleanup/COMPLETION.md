---
slug: tmp-cleanup
date: 2026-12-04
implemented-by: "gpt-6-luna (Light), gpt-6.1-terra (Standard)"
verified-by:
  - round: 1
    lane: claude-opus-5-5
    checks: gpt-6-luna and gpt-6.1-terra
  - round: 2
    lane: claude-opus-5-5
    checks: gpt-6-luna and gpt-6.1-terra
---

# Completion Report — Automatic /tmp cleanup

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| §1 Timing parsing and cap | this run | `machine/lib/tmp-cleanup.js:8` | Parser unit tests and periodic service integration. |
| §1 Hashing, directory ownership, relaunch grace reset and path containment | this run | `machine/lib/tmp-cleanup.js:65`, `machine/lib/tmp-cleanup.js:73`, `machine/lib/tmp-cleanup.js:87` | Hashed and normalized name cases, private roots, wrong UID, symlinks, socket budget and relaunch. |
| §1 Safe deletion and surviving test processes | this run | `machine/lib/tmp-cleanup.js:108`, `machine/lib/tmp-cleanup.js:168` | Read-only trees, foreign-owned children, symlinks and locks, real run-dir records, PID/group checks and conservative depth guard. |
| §1 Scope A live-session guard, first-observation grace, and Claude-only live pruning | this run | `machine/lib/tmp-cleanup.js:316`, `machine/lib/tmp-cleanup.js:355` | Null tmux, first observation, fresh children, large/deep trees, live and starting session names, and Claude versus general files. |
| §1 Scope B stale strays, including canonical exclusion paths and recursive recency | this run | `machine/lib/tmp-cleanup.js:38`, `machine/lib/tmp-cleanup.js:224`, `machine/lib/tmp-cleanup.js:391` | Live prefixes, deep recent files, large and old directories, default and custom coordination paths, unrelated entries and extra roots. |
| §1 Scope C stale regular files and empty directories inside the shared Claude root | this run | `machine/lib/tmp-cleanup.js:271`, `machine/lib/tmp-cleanup.js:445` | Depth-limit, deep stale files, recent entries, retained root and symlinks. |
| §2 Connector hook and Claude's dedicated temp directory | this run | `connectors/contract.js:24`, `connectors/README.md:94`, `connectors/claude/machine.js:48` | Connector contract and name-guard checks, exact Claude command, and launch-environment integration. |
| §3 Real service and isolated fixture temp-root precedence | this run | `machine/service.js:310`, `machine/service.js:319` | Isolated state ignores ambient override, explicit fixture override, and read-only check of real-service defaults. |
| §3 Launch environment for starts and switches | this run | `machine/service.js:1004`, `machine/service.js:1306` | Exact Claude launch argv, connector environment assertions, and a real Codex sandbox write into the assigned fixture path. |
| §3 Startup and periodic sweep, starting-name protection, and timer teardown | this run | `machine/service.js:527`, `machine/service.js:566`, `machine/service.js:3120` | Startup observed before timer creation, periodic removal after grace, a protected slow start, and server close. Removing the startup call made the focused test fail. |
| §3 Existing fixture updates | this run | `machine/test/remediation-r5.test.js:20`, `machine/test/service.test.js:1192` | Both fixture tests ran in the targeted machine group. |
| §4 Per-user browser test coordination | this run | `test-support/browser-workers.js:48`, `test-support/browser-workers.js:63` | Shared POSIX default with different TMPDIR values, custom PID marker, symlink and unreadable directory fallback. |
| §5 Scratch guidance for verifier, worker, lead, sub-lead, and mapper | this run | `protocol/app/verifier.md:32`, `protocol/app/worker.md:28`, `protocol/app/lead.md:87`, `protocol/app/sub-lead.md:85`, `protocol/app/mapper.md:11` | Rendered verifier prompt and review of each role's instructions. |
| §6 Router and user guide | this run | `machine/AGENTS.md:63`, `docs/guide/machines.md:41`, `docs/guide/README.md:131` | Inspected the Q&A and verified the index anchor and affected source references. |
| Edge cases and non-goals | this run | `machine/lib/tmp-cleanup.js:108`, `machine/lib/tmp-cleanup.js:317`, `machine/service.js:527` | Coverage includes unreachable tmux, ownership and symlink guards, surviving test processes, and protected coordination paths. Tree comparison confirmed the existing run-dir allocator, aside path, stop/archive flow, and installer are intact. |

## Deviations from plan

The rendered verifier prompt check uses the established launch fixture in `machine/test/service.test.js:2235`. It runs under validation command 2 and was also run directly during implementation.

## Routers

`machine/AGENTS.md:63` routes session temp isolation and sweeping to `lib/tmp-cleanup.js`.

## Validation evidence

The starter reran all five targeted commands against the final task candidate.

| Command | Output |
|---------|--------|
| `node --test machine/test/tmp-cleanup.test.js` | Exit 0. 17 passed, 0 failed, 0 skipped. |
| `bash machine/test/run.sh machine/test/tmp-cleanup.test.js machine/test/service.test.js machine/test/remediation-r5.test.js machine/test/name-guard.test.js machine/test/connectors-contract.test.js machine/test/pane-target.test.js machine/test/pi-login.test.js machine/test/code-submit.test.js machine/test/sudo.test.js` | Exit 0. 183 passed, 0 failed, 0 skipped. |
| `node --test test-support/test/browser-workers.test.js` | Exit 0. 7 passed, 0 failed, 0 skipped. |
| `node --test test-support/test/run-dir.test.js` | Exit 0. 8 passed, 0 failed, 0 skipped. |
| `node --test machine/test/folder-tools-codex-sandbox.test.js` | Exit 0. 2 passed, 0 failed, 0 skipped. |

`git diff --check` passed. Comparing existing guide citations with the main merge-base confirmed that all 27 changed references point to identical source text.

The task reports preserve the original command output and targeted mutation checks ([T1](reports/T1.md), [T2](reports/T2.md), [T3](reports/T3.md), [T4](reports/T4.md)).

## Known gaps / residual risks

The [plan's Accepted Risks](PLAN.md#accepted-risks) records the use of modification time for manual runs and the limits around detached processes, configured overrides, process-group metadata, and concurrent path replacement. Linux was exercised directly, including the real Codex sandbox. The socket path budget was checked for macOS in unit tests.

## Remediation rounds

### Remediation 1

Claude Opus 5.5 passed cross-family verification on `8968488a6894a898440f504a14f0daa30409507d`. The full run then exposed two Kimi tests that use a prototype-only service fixture. Both fixtures now initialize a real cleanup instance rooted in their existing test directory. The command assertion confirms that a managed Kimi session receives its assigned `TMPDIR` and that sign-in stays outside session temp isolation. See [the remediation record](REMEDIATION-1.md) and [the task report](reports/T5.md).

`bash machine/test/run.sh machine/test/kimi.test.js` passed all 35 tests. The connector contract and name-guard rerun passed all 9 tests. Whitespace validation passed.

### Remediation 2

Claude Opus 5.5 passed cross-family verification on `682155f5ec61f805d9c16ce4ade954367bdd28a1` with all five Spec commands and the Kimi retry. The full machine suite passed. The browser suite then exposed a picture-comment coordinate mismatch that the focused baseline comparisons did not reproduce.

The affected test now waits for an actionable spot layer and clicks at an element-relative offset after panning. The test still checks the exact posted coordinates and confirmation. The targeted repeat passed ten runs across Chromium and Firefox. The full spec passed 61 checks with one existing skip. See [the remediation record](REMEDIATION-2.md) and [the task report](reports/T6.md).

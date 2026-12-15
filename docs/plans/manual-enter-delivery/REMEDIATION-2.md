# Remediation 2

Verification attempt 2 (`f1f4f34eab2611f34304a36400633c0ade2e7014`) confirmed both Remediation 1 fixes pass (S7 `service.test.js` 257/257, lead-input 80/80, message-start 149/149, browser 51/51) and failed on stale test-harness fake `tmux` shims that did not reflect `load-buffer`/`paste-buffer` into `capture-pane` for S7's new `pasteLanded` check (`viewer/test/app-codex-missed-turn-end.test.js`). A follow-up sweep of all remaining machine and viewer Node test suites identified the complete set of stale fake `tmux` shims and T3 clipped-draft assertions so all suites pass cleanly.

## Tasks

- **R2-1** (`viewer/test/app-codex-missed-turn-end.test.js`, `viewer/test/helpers/real-machine.js`):
  - Update `installProcessShims()` in `viewer/test/app-codex-missed-turn-end.test.js` to reflect `load-buffer`/`paste-buffer` into `$FAKE_PANE` and clear on `Enter` (while preserving `$FAKE_LOG` logging).
  - Update `viewer/test/helpers/real-machine.js` fake `tmux` script to render a valid empty Claude prompt (`❯ `) instead of `❯ Try anything` (which Claude's `observeTerminalState` classifies as `not_empty`) and reflect `load-buffer`/`paste-buffer`/`Enter` into `capture-pane`, fixing `app-comparison-publication-integration.test.js`, `app-planning-approval.test.js`, `app-planning-experience.test.js`, and `app-planning-remote-single.test.js`.
- **R2-2** (`machine/test/codex-missed-turn-end.test.js`, `machine/test/switch-http.test.js`, `machine/test/folder-tools-launch.test.js`, `machine/test/codex-lead-recovery.test.js`, `machine/test/kimi-turns.test.js`):
  - Update fake `tmux` shims in `codex-missed-turn-end.test.js`, `switch-http.test.js`, and `folder-tools-launch.test.js` to render valid empty composers and reflect `load-buffer`/`paste-buffer`/`Enter` for `settled` and `pasteLanded`.
  - Update T3/S4 clipped-draft assertions in `codex-lead-recovery.test.js:353` and `kimi-turns.test.js:358` to expect `draft` and `truncated: true`.

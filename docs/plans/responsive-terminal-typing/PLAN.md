---
slug: responsive-terminal-typing
status: ready-for-review
created: 2026-12-12
---

# Make terminal typing responsive

**Idea:** [IDEA.md](IDEA.md)

## Open Questions

## Watch List

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough planning. | Collin chose to cover input responsiveness and interactions with queued messages and warnings together. | user |
| 2 | Confirm the scope in IDEA.md. | Typing and Enter should work when taking over a running agent. View mode stays as it is. | user |
| 3 | Use the existing Typing switch for manual control. Keep pending chat out of the way and retain the original text if a terminal key can affect an in-progress draft. | This makes Typing a direct way to step in and keeps the app from silently losing or repeating a chat message. | defaulted |
| 4 | Keep the terminal layout and controls. Use short status text in the existing guidance area and reuse the existing chat delivery status and actions. Skip mockups for this limited visual change. | The change is in how keys and drafts are handled. | defaulted |
| 5 | Scope this to managed agent terminals. | Both session entry points use the shared terminal. Account sign-in has a separate lifecycle and uses different endpoints. | defaulted |
| 6 | Measure request, tmux, and echo lag separately on an isolated fixture. | The map identifies serial work per key and polling delay. The reported five seconds per character has not been measured. | defaulted |

## Spec

### 1. Send keys promptly and echo actual terminal output

- Implement one ordered Typing input path in `viewer/pages/term-view.js` for the Agents panel, its full-screen state, and the standalone agent terminal. Keep View only as the default. Preserve the current View only poll, snapshot rendering, scrollback and mouse-report filtering. Keep account sign-in on its existing input and output path.
- Begin sending a first key within one short coalescing window of at most 20 ms when idle, without waiting for a pane poll. Coalesce keys arriving in a burst or while a send is in flight into bounded ordered batches for the same session and pane. Run one ordered batch at a time and send the next pending batch immediately when it can run. Keep a supported single-key request for existing callers. Preserve typed text, paste, Unicode, control keys, navigation, Enter and the on-screen keys. Preserve input order across literal and special keys and wipe pending input on retarget, close or switching to View only.
- Use a bounded, validated payload and amortize browser-to-hub, hub-to-machine and tmux work across a burst. Use explicit literal tmux input for text and explicit key tokens for controls, both through the existing argument-vector transport. Device input must never become shell source, a tmux command separator, or a selectable target. Check session identity once per batch where safe. Remove live pane capture, prompt bookkeeping and remote waits per ordinary key. Keep normal app writes responsive while bounded manual input is in flight. Validate lifecycle gates authoritatively at mutation time and before every tmux write if the batch has multiple writes.
- While Typing, refresh actual terminal output promptly after a send, with a bounded cadence that coalesces repeated sends and keeps at most one snapshot request in flight per view. Refresh again after short CLI echo lag if necessary. Use existing polling as fallback. Avoid optimistic echo, overlapping captures, and extra history-heavy polls per key. Keep scroll position and continue reporting actual send failures. If a batch failed after any keys might have reached the pane, surface that uncertainty. Do not automatically replay it or its Enter. The user can continue typing on the same live terminal after the error.
- Capture before/after timings in the isolated browser fixture with delayed key responses. Record first key arrival at the machine double, last key/Enter arrival, round-trip count, and visible echo time separately. For a burst of at least 20 characters and Enter typed inside one artificial 200 ms first-response delay, require at most three key requests and exact machine order. For one key on a ready idle terminal with immediate fake echo, verify the refresh is triggered by typing even when the next background poll is held. Measure elapsed times for verification notes. Assert event ordering and work counts for the regression test. Do not treat the artificial delay as a measured production latency.

### 2. Let Typing reach the running session with queue accounting intact

- Turning on Typing gives the user direct keyboard control of that live managed session. Ordinary terminal input, including Enter, editing, navigation and interrupts, reaches the terminal through pending chat, owned-draft guidance, unknown UI focus, and compaction warnings. User keys obey the live CLI's behavior. Remove browser and server heuristics that refuse manual input just because the app cannot identify a composer or prompt. Keep the existing explicitly labeled prompt actions, for example the Codex picker's Back affordance, bound to the displayed prompt, with its fresh identity check. A stale labeled action fails visibly and is never silently replayed as a raw key. Keyboard input in Typing uses the direct path even when a warning is visible.
- Keep auth, thread membership, managed target binding, pane/session generation, ready and ended checks, archive and handoff fences, initialization and succession gates. A stale tab or a buffered batch must never send input to a replacement pane. Keep the machine gate authoritative. Use a concrete admission identity for Typing across browser, hub and machine. Preserve the legacy request behavior and API for callers that use the protected path and for account sign-in.
- Before the first manual key, coordinate with automated chat dispatch to the same terminal at the existing machine input boundary. Pause new automatic chat sends and automatic retries to that pane for the active Typing interval. Keep waiting chat in order. Manual input should wait only for an already active atomic terminal mutation to release the input lock, never for a queued message, delivery receipt, prompt, full model turn, or warning to settle. End the pause when Typing closes or is disabled, or after a bounded inactivity/disconnect expiry that can recover after service restart. Expiry and re-entry must require matching current identity, and another view closing must not release a current view's hold. A Typing expiry must not forward abandoned browser input.
- For a pending chat message that has never reached the CLI, preserve the same queued message and send it through its existing delivery workflow after the pause. If text was pasted or may already have been submitted, durably stop automatic paste or Enter for that exact delivery before manual keys can touch the pane. Leave the visible pane under the user's control and retain the original message text in the existing chat delivery UI. If authoritative evidence confirms submission, keep that result. When delivery remains uncertain or a buffered draft has passed to manual control, show that state and require a deliberate user retry. A raw Enter and a transport acknowledgment alone are never evidence of queued message delivery. Handle repeated requests, service restart, late receipts, already-sent messages, and multiple tabs without silently dropping text, restoring a stale hold or sending the same message twice. Use the existing receipt machinery and input locks rather than guessing from browser guidance or blindly clearing a line.
- Preserve provider bookkeeping for active turns, receipt-owned submissions, prompt cleanup and interrupts. Keep direct terminal input distinct from a tracked app submission. Preserve normal chat behavior when nobody is controlling the terminal. Cover enrolled Claude, Codex, Antigravity and Kimi leads through their common boundary and relevant provider fixtures, plus legacy non-enrolled leads and workers. Use the same contract for local and remote managed sessions.

### 3. Validate and document

- Browser: `npm --prefix viewer run test:browser -- test/app-terminal-controls.spec.js test/app-views.spec.js`. Extend the isolated terminal fixtures to cover both entry points, delayed burst admission and echo, order across mixed input, continuing after a failure, queue and prompt guidance while typing, safe retarget/disable and unchanged View only and account sign-in behavior. Verify that an uncertain send never replays Enter.
- Hub: `npm --prefix viewer test -- test/app-hub.test.js test/app-compaction.test.js`. Cover old request compatibility, bounded manual batch forwarding, direct Enter while warning or queue holds exist, lifecycle refusals, queue pause/resume, and identity on session replacement.
- Machine: `bash machine/test/run.sh machine/test/service.test.js machine/test/lead-terminal.test.js machine/test/lead-input.test.js machine/test/session-compaction.test.js`. Cover no-effect lifecycle refusals, use of literal arguments, ordered input, direct and scoped actions, already buffered/uncertain/confirmed chat, concurrent queue retry, restart and disconnect, replay after lost responses, and stale session generation. Use fixture panes and isolated servers as the repo requires.
- Update the affected terminal and chat delivery guide entries and their index descriptions in `docs/guide/`, with current source pointers. Update the viewer and machine API contracts and directory routers where behavior or ownership changes.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | Hold post-write provider receipt verification open after app paste or Enter. The manual batch reaches the same tmux pane after the atomic write releases and before receipt verification finishes. No retry or cleanup key reaches the pane while manual control is active. | 1 |

## Review Rounds

### Round 1 — 2026-12-12

**Lanes:** Claude / Opus 5.5 (intent), GPT / GPT-6.2 Sol (mechanics). Cross-family: yes.

**Input:** `bfa4b9c0b7f039d44decebc80a5d75a129b6b929`. **Outcome:** unclean.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Recognized prompts still appear to intercept keyboard keys. | upheld | Specify direct keyboard input at recognized prompts and keep scoped actions for labeled controls. |
| Intent | major | A batch can still get stuck behind the hub thread lock. | upheld | Move ordinary batch dispatch off the broad lock and test independent contention at both hops. |
| Intent | minor | The compaction refusal is left implicit. | upheld | Remove the generic compaction refusal for manual keys. |
| Intent | minor | The active pause and when it ends are invisible. | upheld | Show ownership and delivery state in existing terminal and chat guidance. |
| Mechanics | major | A queued Enter can follow a timed-out partial batch. | upheld | Discard later unsent batches on error and require fresh input. |
| Mechanics | major | Legacy resumption can send an unsubmitted manual draft. | upheld | Guard fresh dispatch on the actual input target after takeover. |
| Mechanics | major | Retry lacks a safe transition from the transferred draft. | upheld | Reconcile and retire the old receipt before admitting any fresh retry. |
| Mechanics | major | Compaction can continue writing keys after manual takeover. | upheld | Fence all unattended pane writes at the same ownership boundary. |
| Mechanics | major | Two views can send keys to the same pane simultaneously. | upheld | Bind input to one view and retire old keys on explicit takeover. |
| Mechanics | minor | Focused tests selected for hub and service changes are omitted. | upheld | Include the test picker’s focused commands. |
| Mechanics | minor | Verify that an outstanding receipt read cannot hold up a manual key. | check-once-built | Added the held-verification case to Check Once Built. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

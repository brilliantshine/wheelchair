---
slug: responsive-terminal-typing
status: verifying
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
| 7 | Bind manual typing to one view. Drop unsent keys on a failed batch or a change in ownership. | Enter must never follow input whose delivery is uncertain or come from another tab. | review-round-1 |
| 8 | Pause every unattended writer at the pane, including compaction cleanup, and resume chat only where it cannot submit a manual draft. | The app must leave the terminal under the user’s control. | review-round-1 |
| 9 | Keep the original chat entry available for review after takeover and reconcile its old delivery before any retry. | An earlier Enter may have delivered it even if the app response was lost. | review-round-1 |
| 10 | Release an inactive view after two minutes. Reuse Retry delivery and Take back for held messages. | An open panel should not stall chat indefinitely, and an uncertain message needs a way to leave the queue without sending it. | review-round-2 |
| 11 | Keep Retry delivery for attempts with actionable evidence. Use Take back for an uncertain terminal transfer. | The app cannot infer a fresh send is safe from a legacy running status or a matching line of text alone. | review-round-3 |
| 12 | Split recovery actions for uncertain chat into a follow-up. | Collin picked Split it off on card `d7aaae86-b4df-4fcd-a5e8-6c780ab781d0`. Keep responsive Typing, ownership, queue safety and retained text here. | user |

| 13 | Supersede the recovery-action portions of decisions 9–11 with decision 12. | The follow-up owns retry, Take back and new late-evidence matching. The two-minute Typing expiry still applies. | review-round-4 |

## Spec

### 1. Send keys promptly and echo actual terminal output

- Implement one ordered Typing input path in `viewer/pages/term-view.js` for the Agents panel, its full-screen state, and the standalone agent terminal. Keep View only as the default. Preserve the current View only poll, snapshot rendering, scrollback and mouse-report filtering. Keep account sign-in on its existing input and output path.
- Begin sending a first key within one short coalescing window of at most 20 ms when idle, without waiting for a pane poll. Coalesce keys arriving in a burst or while a send is in flight into bounded ordered batches for the same session and pane. Run one ordered batch at a time and send the next pending batch immediately when it can run. Keep a supported single-key request for existing callers. Preserve typed text, paste, Unicode, control keys, navigation, Enter and the on-screen keys. Preserve input order across literal and special keys and wipe pending input on retarget, close or switching to View only.
- Use a bounded, validated payload and amortize browser-to-hub, hub-to-machine and tmux work across a burst. Use explicit literal tmux input for text and explicit key tokens for controls, both through the existing argument-vector transport. Device input must never become shell source, a tmux command separator, or a selectable target. Check session identity once per batch where safe. Remove live pane capture, prompt bookkeeping and remote waits per ordinary key. Read fresh membership and lifecycle state and launch the prepared manual dispatch through a short admission boundary that is independent of unrelated work under the hub thread lock. Do not await the machine response under that lock. Use the existing Archive admission fence and preserve the effective frozen handoff, succession and pane-identity fences across the unlocked hop. Recheck them at their authoritative boundaries, including before every tmux write if the batch has multiple writes.
- While Typing, refresh actual terminal output promptly after a send, with a bounded cadence that coalesces repeated sends and keeps at most one snapshot request in flight per view. Refresh again after short CLI echo lag if necessary. Use existing polling as fallback. Avoid optimistic echo, overlapping captures, and extra history-heavy polls per key. Keep scroll position and continue reporting actual send failures. If a batch failed after any keys might have reached the pane, surface that uncertainty. Stop draining that generation and discard all unsent keys, including any Enter already waiting behind the failure. On any uncertain outcome, rotate the input generation only if this view still owns the pane. If ownership ended or moved to another view, return to View only and require an explicit Typing switch to acquire it again. Do not admit fresh keys until rotation or explicit reacquisition has completed. The machine retires the old generation under the same mutation lock used to write keys. Either the admitted write finishes before retirement, or the late old request is refused without writing. A delayed old acquire, renewal, release or duplicate batch cannot revive the retired generation. Clear queued keystrokes again before resuming, show the result in the existing status area, and never resend the failed batch. Use the same ownership check for input after reconnect.
- Capture before/after timings in the isolated browser fixture with delayed key responses. Record first key arrival at the machine double, last key/Enter arrival, round-trip count, and visible echo time separately. For a burst of at least 20 characters and Enter typed inside one artificial 200 ms first-response delay, require at most three key requests and exact machine order. For one key on a ready idle terminal with immediate fake echo, verify the refresh is triggered by typing even when the next background poll is held. Hold the hub thread lock with unrelated thread work and verify first-key dispatch reaches the machine before that work is released. Separately hold the machine atomic write and post-write verification and verify the key waits only for the write. Measure elapsed times for verification notes. Assert event ordering and work counts for the regression test. Do not treat the artificial delay as a measured production latency.

### 2. Let Typing reach the running session with queue accounting intact

- In Typing, keyboard input and the ordinary on-screen key buttons send direct keys to the live CLI, including at a recognized permission prompt or model picker and when a prompt row is offscreen. A warning, unknown focus, pending queue receipt, composer classification or compaction flag never refuses direct input. Remove the corresponding UI interception and server refusals for manual input. The existing labeled prompt actions such as the picker’s Back control still validate displayed identity against the live prompt. If that check fails, report it without sending a raw fallback.
- Keep auth, thread membership, managed target binding, exact session instance and pane generation, ready and ended checks, archive and handoff fences, initialization and succession gates. Keep the legacy request contract and protections for existing callers and account sign-in. Direct manual admission must not be reachable by accidentally treating an old request as a manual batch.
- Only one view has manual control of a pane. Explicitly turning on Typing in a second view takes control once the machine grants it and retires the prior view’s keys. Refresh, poll, heartbeat and batch requests cannot take control. Losing ownership returns the old view to View only and drops its pending keys. Close, exit, expiry, reconnection, or a replacement pane invalidates the old identity and cannot release a newer view’s hold. Condense acquisition and the first send if needed to meet the first-key target. Expire after two minutes without an admitted manual key or labeled terminal action. Passive polls, rendering, and connection keepalives never extend that interval. Explain the idle timeout in the existing Typing guidance. When ownership expires, reflect it on the next status refresh or at the next key response, whichever occurs first. Return to View only and show “Typing timed out. Turn it on to send keys.” Discard the first rejected key and any buffered input without replay. The timeout and fences survive restart or recover by invalidating the older authority before accepting new input. Unconfirmed acquisition must not leave the user guessing whether it is safe to keep typing.
- At the existing machine input boundary, starting manual control pauses all unattended writes into this pane. Cover chat sends and retries, compaction submit/retry and Escape or Ctrl-U cleanup. An admitted atomic mutation can finish first. Release the mutation lock before potentially slow post-write receipt verification, observation or compaction waits. Those operations can keep updating valid bookkeeping and cannot write keys while manual control is active. Show in the existing terminal guidance that Typing pauses queued chat and that leaving Typing starts resumption when the terminal can safely accept chat. Reuse the existing chat status area for a pause or a delivery that needs review.
- Leave the visible terminal text under the user’s control. Before the first manual mutation, durably fence exact automated attempts whose text was pasted or whose delivery is uncertain, so they cannot paste or press Enter again. Keep already confirmed deliveries confirmed. Retain the original text and an honest “may already be sent” status for affected entries in chat. Keep that held text outside automatic dispatch so other waiting messages can still resume in their original order. Never retire an affected entry as unsent solely because the pane is empty, stopped or replaced, the app never pressed Enter, or a legacy submission record is missing. A raw key, a generic legacy `running` status and matching text without unique evidence cannot confirm delivery. Preserve the old entry, exact attempt binding and available evidence across Stop, archive, replacement and reconnect. Held entries have no Send now, Retry delivery or Take back control. Reject stale requests for those actions before changing priority or writing to the pane. The follow-up owns recovery actions and new late-evidence matching.
- On release or expiry, wake the existing queue pump. At the machine input boundary, check that the intended target is ready, safely accepts chat, and cannot include a leftover manual draft. Require a positively empty composer for paths that paste and press Enter, including legacy paths after manual control. For Pi/OpenRouter, identify the live editor boundaries in the current pane and verify its editable region is present, focused and empty using fixtures of a ready empty pane, typed single- and multi-line drafts, and unknown or incomplete layouts. Footer readiness alone is insufficient. If a draft or unknown input state remains, keep the waiting messages queued and expose the reason. Recheck using the existing idle and queue retry work until positive safe evidence allows normal ordered delivery. Never inject a clear or submission key to make the terminal ready.
- Preserve provider bookkeeping for active turns, receipt-owned submissions, prompt cleanup and interrupts. Keep direct terminal input distinct from tracked app submission. Preserve normal chat when nobody has taken over the pane. Cover enrolled Claude, Codex, Antigravity and Kimi leads through their common boundary and relevant fixtures, plus legacy non-enrolled leads and workers. Use the same contract for local and remote managed sessions.

### 3. Validate and document

- Browser: `npm --prefix viewer run test:browser -- test/app-terminal-controls.spec.js test/app-views.spec.js`. Extend the isolated terminal fixtures to cover both entry points, delayed burst admission and echo, order across mixed input, continuing after a failure, queue and prompt guidance while typing, abort of a pending Enter after an ambiguous failure, diagnosed ownership changes between tabs, safe retarget/disable and unchanged View only and account sign-in behavior. Verify that an uncertain send never replays Enter.
- Hub: `npm --prefix viewer test -- test/app-hub.test.js test/app-compaction.test.js`. Cover old request compatibility, bounded manual batch forwarding, direct Enter while warning or queue holds exist, lifecycle refusals, contention under the hub thread lock, queue pause/resume, and identity on session replacement.
- Machine: `bash machine/test/run.sh machine/test/service.test.js machine/test/lead-terminal.test.js machine/test/lead-input.test.js machine/test/session-compaction.test.js machine/test/pi.test.js`. Cover no-effect lifecycle refusals, use of literal arguments, ordered input, direct and scoped actions, already buffered/uncertain/confirmed chat, concurrent queue retry and compaction, preserving transferred entries without resending or falsely settling them after Stop, continuing waiting chat in order, release on idle without a draft and with a draft, Pi empty and nonempty editor evidence, restart and disconnect, delayed batches after timeout, and stale or superseded view and session identity. Use fixture panes and isolated servers as the repo requires.
- Run all focused commands emitted by `node test-support/pick-tests.js --base <comparison-commit>` for the changed files, omitting whole suites covered by the full run. The additive hub route and machine service mappings include the comparison fallback, launch, publication, verifier delivery, runtime, cleanup and upload source fixtures.
- Update the affected terminal and chat delivery guide entries and their index descriptions in `docs/guide/`, with current source pointers. Update the viewer and machine API contracts and directory routers where behavior or ownership changes.

### Typing and chat delivery

```mermaid
flowchart TD
  Typing[Turn on Typing and press a key] --> Pause[Pause automatic writes to this session]
  Pause --> Affected{Could typing affect a message already in the terminal?}
  Affected -->|Yes| Hold[Keep the original in chat with its delivery status]
  Affected -->|No| Send[Send keys to the live terminal in order]
  Hold --> Send
  Send --> Ready{Can the terminal safely accept chat after Typing ends?}
  Ready -->|Yes| Resume[Resume waiting chat in order]
  Ready -->|No| Wait[Keep messages queued and show why]
```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | Hold post-write provider receipt verification open after app paste or Enter. The manual batch reaches the same tmux pane after the atomic write releases and before receipt verification finishes. No retry or cleanup key reaches the pane while manual control is active. | 1 |
| 2 | Hold verification for an enrolled receipt open. Clear the transferred draft manually and let later queued chat with identical text deliver. The later entry delivers in order, and the original keeps its text and uncertainty status. | 4 |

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


### Round 2 — 2026-12-12

**Lanes:** Claude / Opus 5.5 (intent), GPT / GPT-6.2 Sol (mechanics). Cross-family: yes.

**Input:** `fdd3252f10bb6b5d5693fd2bfbb55202c28ba7af`. **Outcome:** unclean.

**Changed since Round 1:** Direct prompt and compaction input, hub and machine lock contention, failure drain, exclusive view ownership, pause and resume with drafts, old receipt retry, and focused validation.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | An open but idle terminal can retain its chat hold. | upheld | Set a key-activity expiry and exclude passive browser traffic. |
| Intent | minor | The current queue has no per-entry Retry action. | upheld | Reuse queue-level Retry delivery and the existing Take back action with exact-entry protection. |
| Intent | minor | There is no trigger for checking if held chat can resume. | upheld | Wake on release and recheck on the existing idle and queue retry paths. |
| Mechanics | blocking | The retry contract assumes enrollment for legacy sessions. | upheld | Use protocol-appropriate evidence and original delivery path, without treating a missing legacy record as proof. |
| Mechanics | major | Stop finalization can declare a manually controlled draft unsent. | upheld | Keep transfer fencing and exact late evidence through stop, removal and replacement. |
| Mechanics | major | Pi readiness does not establish empty input. | upheld | Require a positive Pi editor observation and validate both empty and draft panes. |
| Mechanics | major | A timed-out old batch can reach the machine after fresh input. | upheld | Retire the failed input generation at the mutation boundary before sending any fresh keys. |


### Round 3 — 2026-12-12

**Lanes:** Claude / Opus 5.5 (intent), GPT / GPT-6.2 Sol (mechanics). Cross-family: yes.

**Input:** `21f34ceeb11544bea1746eedca9bdab62dabd151`. **Outcome:** unclean.

**Changed since Round 2:** Failed input generation retirement, inactivity expiry, exact late evidence after Stop, enrolled and legacy retry, Take back, and a positive composer check and recheck for resumed chat.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Retry offers little on entries known only to be uncertain. | upheld | Keep Retry for actionable delivery evidence. Give uncertain transferred entries Take back. |
| Intent | minor | Typing expiry can appear to swallow input. | upheld | Show an explicit expiry status and discard expired input without replay. |
| Intent | minor | Failure recovery could retake a pane from another view. | upheld | Rotate the input generation only for the current owner. Reacquisition needs explicit Typing. |
| Mechanics | major | Legacy running status is not proof of delivery. | upheld | Require independent exact evidence. Preserve unresolved entries for review. |
| Mechanics | major | A later identical send can be matched to the older attempt. | upheld | Require exclusive linkage and prevent ambiguous evidence from settling either attempt. |
| Mechanics | major | A reload after Take back can lose the text before restoration. | upheld | Persist an idempotent authenticated recovery result atomically with removing the queue entry. |


### Round 4 — 2026-12-12

**Lanes:** Claude / Opus 5.5 (intent), GPT / GPT-6.2 Sol (mechanics). Cross-family: yes.

**Input:** `c2702fd1e280f556fae1dd0e0a065b8316eed19b`. **Outcome:** clean.

**Changed since Round 3:** Carry the approved recovery split, retain affected chat outside automatic dispatch, clarify expiry and generation renewal, and add focused Pi validation.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Held messages can retain existing recovery buttons. | upheld | Hide Send now, Retry delivery and Take back for held entries. |
| Intent | minor | The older decision entries still mention recovery actions. | upheld | Record the parts superseded by the approved split in decision 13. |
| Mechanics | minor | Check that late matching text cannot settle the original receipt. | check-once-built | Added the delayed verification and later identical input case. |
| Mechanics | minor | A stale Send now request can change the retained entry’s queue priority. | upheld | Refuse stale requests before queue changes or input. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | tricky — Machine manual Typing ownership, wire and direct/scoped writes | machine/lib/{terminal-typing,lead-terminal}.js and manual sections of machine/service.js, machine/test/lead-terminal.test.js, API and router | GPT Heavy / gpt-6.2-sol | wc-398f904b2bc2-worker-8 | Machine lead-terminal and isolated ownership/transport checks | done |
| T2 | tricky — Hub Typing admission and queue accounting | viewer/app/, viewer/AGENTS.md, viewer/test/app-hub.test.js and viewer/test/app-compaction.test.js | GPT Heavy / gpt-6.2-sol | wc-398f904b2bc2-worker-12 | Approved hub suite, supports integrated Check Once Built #2 | done |
| T3 | tricky — Ordered browser batches, visible echo and terminal guidance | viewer/pages/ and terminal browser fixtures | GPT Heavy / gpt-6.2-sol | wc-398f904b2bc2-worker-10 | Approved browser suite and before/after timings | done |
| T4 | Guide entries and source references | docs/guide/ | GPT Standard / gpt-6.1-terra | wc-398f904b2bc2-worker-18 | Verify guide links and source pointers against integrated code | done |
| T5 | tricky — Enrolled receipt atomic write and transfer fence | machine/lib/lead-input.js, enrolled completion hook section of machine/service.js, and machine/test/lead-input.test.js | GPT Heavy / gpt-6.2-sol | wc-398f904b2bc2-worker-13 | Machine lead-input and receipt contention checks #1–2 | done |
| T6 | tricky — Legacy and managed-turn submission atomicity and exact transfer | Legacy submit and recovery sections of machine/service.js, machine/lib/managed-turns.js, machine/test/service.test.js, machine contracts | GPT Heavy / gpt-6.2-sol (xhigh) | wc-398f904b2bc2-worker-21 | Machine service, legacy transfer and typed hold checks | done |
| T7 | tricky — Compaction writes, retry, and cleanup obey terminal control | Compaction sections of machine/service.js and machine/test/session-compaction.test.js | GPT Standard / gpt-6.1-terra (xhigh) | wc-398f904b2bc2-worker-17 | Machine compaction and Check Once Built #1 cleanup | done |
| T8 | Positive Pi editor evidence after manual typing | Pi machine adapter, connector contract and machine/test/pi.test.js | GPT Standard / gpt-6.1-terra (xhigh) | wc-398f904b2bc2-worker-20 | Pi editor fixture gate | done |
| T9 | Keep exact pane identity in existing service integration fixtures | Codex missed-turn, S4 planning, and Pi turn tests | GPT Standard / gpt-6.1-terra | wc-398f904b2bc2-worker-24 | Full failing Node and machine files | done |
| T10 | Make the cursor theme fixture acquire managed Typing | `viewer/test/theme-rendering.spec.js` | GPT Standard / gpt-6.1-terra | wc-398f904b2bc2-worker-22 | Theme browser suite | done |
| T11 | Investigate the Firefox keyboard focus fixture failure | `viewer/test/app-project-board.spec.js` | GPT Standard / gpt-6.1-terra | wc-398f904b2bc2-worker-23 | Project board browser suite and failing case | done |

## Log

- 2026-12-13 — T9 accepted (band: scout): `ad39c0376`. The independent Codex and S4 viewer files passed all 17 tests. The supervised Pi machine file passed all 13 tests.
- 2026-12-13 — Choice: T9, fake transport identity: return fixed synthetic tmux server, window and pane IDs for the observed live session. Normalize the Codex capture target with a fixture helper and normalize the one S4 target inline.
- 2026-12-13 — The board keyboard failure reproduced on the comparison commit with the same second-Space assertion and error. Preserve the board and its fixture. The existing name-guard failure also matches comparison.

- 2026-12-13 — T11 investigation accepted (band: scout): `4acc496f5`. Independent board run passed 49 cases and skipped one. The unchanged Firefox case reproduced once during the worker's stress run. Isolated redraw observation identifies a possible unrelated board race but does not prove the original timing. The next verification still includes the full board file.
- 2026-12-13 — Choice: T11, reproduction: repeat the existing keyboard test 12 times per browser with six workers, then force a redraw between Space key events in a temporary fixture to isolate the activation behavior. Preserve the committed fixture and report the possible product race.

- 2026-12-13 — T10 accepted (band: scout): `c6f2ede6a`. Independent theme run passed all 50 cases across Chromium and Firefox. No unbriefed choices.

- 2026-12-13 — The first independent verifier passed `73b4877a4`. Its full run uncovered fixture compatibility gaps and a one-off board focus failure. Opened remediation tasks T9–T11. The existing machine name guard failure matches the comparison commit.

- 2026-12-13 — T6 accepted (band: self): `86ebd69d1`. Independent final service and compaction gate passed all 267 tests on fixed source. Exact legacy write custody, Archiving after paste without Enter, typed hold responses and the legacy-submit/compaction contention check passed. Empty visual evidence was checkpointed.
- 2026-12-13 — Choice: T6, pane binding: pin legacy writes to the tmux server PID and window/pane IDs as well as the exact session instance and generation.
- 2026-12-13 — Choice: T6, claim and recovery: give a competing verification request 503, retire only the exact claim after durable transfer, and preserve pending or unknown status without treating it as delivery.
- 2026-12-13 — Choice: T6, custody: save unresolved exact attempts in a private per-session Stop record. Recover older protected claims only with the exact binding and allow anonymous pre-takeover retry only on the same live pane.
- 2026-12-13 — Choice: T6, resumption: capture the unjoined Pi viewport and cursor together and recheck positive evidence before paste. End Pi startup retries when manual Typing takes over.
- 2026-12-13 — Choice: T6, managed turns: adapt guard preparation and exact settlement to the shared submit sequence and delay managed recovery while the submit claim is active.
- 2026-12-13 — Choice: T6, compaction and fixtures: use the existing submitting set and readiness response, hold real provider verification in an Antigravity fixture and check the second archived draft's persisted text and binding.

- 2026-12-13 — T6 draft `fad641ae6` implements exact pinned legacy submissions and passed 249 of 250 service tests, including the new legacy and Pi-capture cases. The remaining test counts only unqualified Enter targets and expects a missing status where durable write intent now preserves a pending attempt. Returned for the fixed-snapshot gate and a direct compaction admission check while a legacy verifier is held.

- 2026-12-13 — T8 accepted (band: scout): `9b1022db1` passed 44 Pi tests on independent rerun. The scout confirmed that installed Pi can omit auto-compaction and reasoning labels from valid footers. The sub-lead added three regressions, reproduced their failure and corrected the footer recognition. All 47 integrated Pi tests passed. Empty visual evidence was checkpointed.
- 2026-12-13 — Choice: T8, editor evidence: require matching editor rules, exact viewport and in-editor cursor, and return the same unavailable result for drafts and unknown layouts.
- 2026-12-13 — Choice: T8, fixtures: use actual offline observations for the primary layout and supply an explicit synthetic Home cursor for the archived viewport, which has no cursor metadata.
- 2026-12-13 — Choice: T8, connector contract: register and type-check the optional composer evidence hook.

- 2026-12-13 — T8 had two idle turns after nudge without a commit or handoff. Replaced the session with the exact editor observations from an isolated offline Pi probe and the cursor context coordinated with T6. The probe did not submit any text or use an account.

- 2026-12-13 — T3 accepted (band: self): `51143adf1`. The isolated two-file browser gate independently passed 214 tests with 30 skips. The real hub and HTTP machine double received the ordered 20-character burst and Enter in two requests per browser under the artificial delay. Chromium measured 24 ms first arrival, 240 ms Enter and 402 ms visible echo. Firefox measured 25 ms, 267 ms and 402 ms. Checkpointed the standalone Typing screenshot without a mockup.
- 2026-12-13 — Choice: T3, cadence: coalesce for 10 ms, wait at least 50 ms between prompt pane captures, and follow up after 250 ms for CLI echo lag.
- 2026-12-13 — Choice: T3, uncertain release: use a five-second deadline and immediate release with retries at 150 and 600 ms, and require a scoped state and revision that rule out stale admission.
- 2026-12-13 — Choice: T3, reconnect and teardown: reconcile unresolved release before reacquisition, send keepalive cleanup on pagehide, and cancel the proposed generation when abandoning an uncertain rotation.
- 2026-12-13 — Choice: T3, IDs: generate 128-bit URL-safe view and generation IDs using browser cryptography available on HTTP origins.
- 2026-12-13 — Choice: T3, chat: show transferred text with uncertainty and hide Send now while ordinary queued chat is paused or waiting for the draft to clear.
- 2026-12-13 — Choice: T3, fixtures: use an opt-in machine responder with separate admission and reply barriers, observe xterm rows separately from HTTP arrival, and wait for dock geometry before checking tree scroll limits.

- 2026-12-13 — T4 accepted (band: scout): `2ec8a53cd`. Five guide headings and index anchors and 62 cited ranges passed independently against the worker's declared source revisions. Its browser references target T3's accepted-candidate source. The sub-lead will confirm all references on the integrated tip. Empty visual evidence was checkpointed.
- 2026-12-13 — Choice: T4, chat guidance: retain the existing Antigravity queued-messages setting and restart note while removing obsolete draft-copy guidance.
- 2026-12-13 — Choice: T4, terminal guidance: explain how failed input discards any pending Enter.

- 2026-12-12 — T6 attempt 2 at `1e66f3a46` verified the legacy raw-key guard in an owned pane. Ordinary and managed-turn legacy submits still needed exact pre-write reservations, split observation, and resumption checks. Escalated the focused legacy writer task with the integrated T5 and T7 patterns available.

- 2026-12-12 — T7 accepted (band: self): `105e3b604` passed all 15 compaction tests on independent rerun and timed actual Typing admission before verification release. Empty visual evidence was checkpointed. The integrated compatibility check then passed all 16 tests. It added cleanup for pre-upgrade records only on panes with no takeover marker.
- 2026-12-12 — Choice: T7, durable ownership: stamp each owner's first manual mutation with a UUID and persist the exact takeover, session instance and pane generation on each compaction.
- 2026-12-12 — Choice: T7, fixture design: hold the real mutation callback and provider verification separately, and use a distinct release regression to show old retry and cleanup stay fenced.

- 2026-12-12 — T7 draft `ea29f00c3` separated compaction write and observation waits, but the contention fixture used an ownership double and did not independently hold the post-write verifier. Retry requires the real controller, an explicit verification hold and exact compaction cleanup after earlier manual takeover.

- 2026-12-12 — T2 accepted (band: self): `243ef0bdc`. Independent unchanged-snapshot hub and compaction gate passed all 235 tests. Verified scoped admission under held unrelated thread work, exact custody across restart and Archive, and same-ID retry after proven pause refusal. Empty visual evidence was checkpointed.
- 2026-12-12 — Choice: T2, durable admission: persist exact at-risk attempts through the existing atomic thread-state queue and retain those records across stale saves.
- 2026-12-12 — Choice: T2, legacy binding: use the original entry and submit IDs to recover captured pane coordinates for old entries.
- 2026-12-12 — Choice: T2, reconciliation: coalesce scans by exact attempt and hold uncertainty on unavailable, mismatched or generic running evidence.
- 2026-12-12 — Choice: T2, Archive: carry exact transfer identity through admission or restart custody, and record known no-effect typing refusals as unsent.
- 2026-12-12 — Choice: T2, thread persistence: restore exact typing custody before moving stale queued inputs into Archive history.
- 2026-12-12 — Choice: T2, fixtures: compare zero-write and one-write contention, hold the manual reply in Archive, simulate restart before custody, and log exact IDs and relative time in the HTTP receipt race.

- 2026-12-12 — T5 accepted (band: self): `4e0914d9c` stages provider receipt and Stop evidence outside the mutation locks where a live pane can accept Typing. Independent lead-input gate passed all 27 tests. The real Codex fixture covered the direct hook, raw spool, confirmed Stop, live lock-held revisit and transfer during first-bind observation. Empty visual evidence was checkpointed.
- 2026-12-12 — Choice: T5, unattended admission: report `typing_paused` if the Typing integration is unavailable.
- 2026-12-12 — Choice: T5, provider evidence: fence separate receipt, turn and structured Stop phases with a durable attempt ID, and persist cloned boundary changes only after validating the original receipt.
- 2026-12-12 — Choice: T5, initialize Stop: reuse the existing pending candidate and one retry after first-provider binding, with startup and readiness revisits for live lock-held delivery.
- 2026-12-12 — Choice: T5, confirmed Stop: permit inline initialize evidence in caller-held locks when the tmux session is proven absent.
- 2026-12-12 — Choice: T5, Kimi polling: mark exact-session polls as caller-locked during Stop or pane loss, including when the registry is still ready.
- 2026-12-12 — Choice: T5, fixtures: wrap the real Codex evidence adapter after a positive observation and use saved real rollout and Kimi wire fixtures.

- 2026-12-12 — T6's first attempt through `af7256e10` verified the typed HTTP error projection and documented isolated tmux, with legacy write atomicity, compaction and Pi still open. Narrowed T6 to legacy writers and split compaction into T7 and Pi editor evidence into T8. T7 supports Check Once Built #1 alongside the enrolled writer fixture and the sub-lead's integrated run.

- 2026-12-12 — T5 attempt 2 at `ddd661d21` passed 21 machine tests and moved slow receipt turn and structured Stop observation outside the mutation locks. Its experimental pre-observation still runs before a genuine first Codex hook binds the transcript. Returned for an exact initialization hook fix and real-provider fixture. The enclosed service hook region is separate from T6's legacy submit and compaction work.

- 2026-12-12 — T2 draft `26e0e34eb` fixed the live held-receipt regression in a targeted run and added restart custody. Its two combined suite runs loaded changing code, and its durable marker was session-wide. Returned for exact attempt-scoped custody and one fixed-snapshot combined gate.

- 2026-12-12 — T5 draft through `7081cc3b4` passed the machine lead-input gate and the atomic/held-verifier scenario. The staged path still needs compatible initialize-Stop reconciliation and removal of slow structured receipt verification from the mutation locks. The retry owns enrolled staging and will give the sub-lead the exact service hook seam. T6 owns HTTP projection of the stable pause and draft codes.

- 2026-12-12 — T3 attempt 2 at `5352cf96a` fixed picker guidance and passed targeted cases, but left delayed acquisition cancellation and machine-double latency unverified. The complete browser gate produced no final summary. The sub-lead added exact-generation cancellation to the existing release operation, including cancellation before admission and after a lost acknowledgment. The machine terminal gate passed 37 tests. The Heavy browser retry must use that contract and finish machine-arrival and integrated browser evidence.

- 2026-12-12 — T1 accepted (band: self): `4f9fb5ea8` fixed the escaped semicolon and pins the batch to one physical tmux pane. Independent rerun passed 37 tests, including the exact-byte isolated tmux fixture. Empty visual evidence was checkpointed.
- 2026-12-12 — Choice: T1, pane identity: bind the server PID, window ID and pane ID on acquire, and retire ownership when a later request sees a different active pane.
- 2026-12-12 — Choice: T1, pane status: probe physical identity only when the requesting view and generation identify the current owner.
- 2026-12-12 — Choice: T1, payload: match the hub's key vocabulary and URL-safe identifier validation.
- 2026-12-12 — Choice: T1, literal transport: append an empty argv word after literal Enter or C-m so the existing idle backstop records only named submission keys.
- 2026-12-12 — Choice: T1, generation rotation: keep the existing lease and clear the incomplete-write hold after rotation. A scoped no-effect refusal consumes the sequence without requiring rotation.
- 2026-12-12 — Choice: T1, labeled actions: capture and write to the pinned pane, and settle a pending intent when the last write check declines it.
- 2026-12-12 — Choice: T1, verification: assert raw bytes in two fixture panes under an isolated tmux socket, with a temp PATH shim selecting that socket for the normal machine write boundary.

- 2026-12-12 — T1 attempt 2 at `5d4612c0a` passed the isolated machine lead-terminal suite (36 tests) on independent rerun. A real isolated tmux argv check then showed its trailing-semicolon escape adds a visible backslash. The draft also re-runs tmux list-sessions for each sub-write. Returned to a narrower Heavy attempt with the corrected escaping and one liveness lookup per batch as acceptance requirements.

- 2026-12-12 — T2 draft `2696981f7` did not pass the live receipt-order regression consistently. T3 prototype `1e1fa5593` did not pass its browser gate. Neither was integrated. Fresh narrowed retry briefs retain their owned draft commits as starting material and require complete passing evidence.

- 2026-12-12 — T1's first Standard attempt stopped after baseline validation and reported no implementation. Reassigned the same task ID with a narrower manual ownership brief. Split enrolled receipt changes into T5 and legacy/compaction/Pi changes into T6. T6 follows T1's shared service file. Check Once Built #1 remains sub-lead-owned for the integrated result, supported by T5's enrolled-write and T6's cleanup fixtures. #2 stays sub-lead-owned on the integrated build.

- 2026-12-12 — Decomposed the approved revision into machine, hub, browser and guide lanes. Check Once Built #1 is task-owned by T1. #2 is owned by the sub-lead on the integrated build, with T1 and T2 supplying evidence at their respective boundaries.

- Round 3 pending review decision: offer a separate follow-up for recovering chat messages when delivery is uncertain. The parent still delivers fast direct Typing, preserves affected text with its uncertainty status, and resumes safe waiting chat. The follow-up owns evidence reconciliation and recovery actions for that retained text. Proposed destination: Threads & app UI. No commit dependency is named. The follow-up depends on the parent's behavior.
- Issued the Round 3 split question as card `d7aaae86-b4df-4fcd-a5e8-6c780ab781d0`.

- Outstanding stub handoff from card `d7aaae86-b4df-4fcd-a5e8-6c780ab781d0`.
  - Title: Recover uncertain chat after terminal typing
  - Summary: After Make terminal typing responsive, help Collin recover a chat message that may already have reached the agent when he took over the terminal. Reconcile late evidence against the original delivery, keep later identical sends distinct, and let him take the original text back across a reload with a clear warning if it may already have sent. Offer Retry delivery when evidence shows a fresh attempt is safe. See docs/plans/responsive-terminal-typing/PLAN.md and its Review Rounds table.
  - Depends on parent: true
  - Commits: none
  - Group: Threads & app UI
- Stub handoff complete. Card `8e61b5fc-085d-461a-a660-e12ca5005917` opened the dependent thread `844981eb7e2b`.
- Ready check: the app and machine respond on hearth and were started together from the canonical checkout at `bf1eb3150`. Claude and Codex reviewer sessions ran on hearth. Codex preflight passed.

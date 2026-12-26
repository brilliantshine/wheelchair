# T1a — helper message Enter and paste custody

## Cause

The helper watcher refused ambiguous transcript evidence before inspecting the draft and could mark an ignored Enter as delivered. The restored implementation checked the pane after Enter, but the route fixtures never cleared the composer. The remaining paths dropped the chip rendering, used asymmetric text cleanup, omitted the live typing lease from the shared check, recorded pane ownership after the paste call, and could expire a watch as `unstarted` without a transcript boundary.

## Changes

- `machine/lib/own-paste.js:124` and `:139` own the Enter decision. Intact continuity gives the paste record authority. Client activity alone permits a whitespace-normalized text match or an exact match of the recorded chip when the lease is idle. The exported `contradicts` now applies the same cleanup to both sides.
- `machine/lib/message-start.js:402` records pre-paste continuity with the durable paste intent, passes the live lease into the shared decision, uses that decision during recovery at `machine/lib/message-start.js:561`, and scans for proven starts first. The same post-Enter observation distinguishes a retained draft from an empty composer. The watch at `machine/lib/message-start.js:499` needs a boundary before it can expire as `unstarted`.
- The Codex, Claude, Antigravity and Kimi composer readers carry `paste_text` alongside the chip flag. The readers keep the full visible composer text when they recognize a chip. Accompanying words cause a recorded chip-only match to fail.
- The two route fixtures clear the composer on Enter by default. The route and controller checks cover ownership, custody, evidence and recovery. The assigned lead-input assertion now observes the shared decision.

## Refusal and verdict contract

| Decision point | Result | `pasted` | `no_keys` |
|---|---|---|---|
| Before a paste or Enter, including a typing pause that prevents the paste call from writing | Existing state and reason, including `blocked / not_ready` and `blocked / held_takeover` | false | true |
| Paste call fails with uncertain effect | `blocked / paste_uncertain` | true | absent |
| After paste, readiness lost at either Enter guard | `blocked / paste_pending` | true | absent |
| After paste, landing missing, typing held, or foreign text after client activity | `blocked / paste_unconfirmed`, `held_takeover`, or `foreign_text` | true | absent |
| After paste, observed pane or session identity, screen, or typing stamp fails | Existing blocked reason such as `screen_unavailable`, `screen_unsafe`, `pane_changed`, `session_changed`, or `typed` | true | absent |
| Recovered paste intent with owned text visible and ready | `blocked / paste_pending` | true | absent |
| Recovered after possible paste, before Enter, with insufficient ownership or readiness | `blocked / interrupted_before_enter` | true | absent |
| Enter failed with uncertain effect | `unavailable / enter_uncertain` | true for paste, false for Enter-only | absent |
| After Enter, owned text remains and the agent is idle | `blocked / paste_pending` | true for paste, false for Enter-only | absent |
| After Enter with no boundary | `unverified / boundary_unavailable` only when the composer is focused, readable and empty, otherwise `watching` unless owned text is pending | true for paste, false for Enter-only | absent |

Takeover settlement retains `takeover_ended` and the original attempt's custody. Legacy verdicts derive `pasted` from their saved action. The write-ahead value is conservative when the paste call might have written before an error or interruption.

## Numbered tests

| Brief | Test | File under `machine/test/` |
|---|---|---|
| 1 | Owned draft gets one Enter and one delivery with unreadable evidence or a missing boundary, unreadable-evidence row | `message-start.test.js` |
| 2 | Owned draft gets one Enter and one delivery with unreadable evidence or a missing boundary, missing-boundary row | `message-start.test.js` |
| 3 | Codex sends the owned draft once with an unknown footer row still visible | `message-start.test.js` |
| 4 | Authored ellipsis and paste chip strings submit after client activity | `message-start-own-paste.test.js` |
| 6 | paste refusal reports custody on the reply, verdict and recovery | `message-start.test.js` |
| 7 | 4. Busy screen before paste -> not_ready, no keys, then a fresh attempt pastes | `message-start-own-paste.test.js` |
| 8 | A typing lease acquired after client activity holds Enter until release | `message-start.test.js` |
| 9 | Unreadable evidence with an empty box blocks re-paste and expires only after the watch window | `message-start.test.js` |
| 10 | A proven start wins over an apparently retained owned draft | `message-start.test.js` |
| 11 | 5. Typing stamp changed between paste and Enter. 6. Client activity increased after paste with matching text. 10. Automatic attempt after client activity with different text. Client activity permits only the same recorded paste chip | `message-start-own-paste.test.js` |
| 12 | ignored Enter is pending immediately, while a working agent suppresses it. Codex retries a retained matching draft above the status line without pasting again | `message-start.test.js` |
| 13 | No boundary leaves an unreadable or overlaid composer watching until it is known empty | `message-start.test.js` |
| 14 | Recovery locates the paste after interruption before the landed observation. 12. recover() on pasted-not-entered attempt | `message-start.test.js`, `message-start-own-paste.test.js` |
| 15 | boundary retries use a transiently available boundary | `message-start.test.js` |
| 16 | Unreadable evidence with an empty box blocks re-paste and expires only after the watch window | `message-start.test.js` |

The brief skips number 5.

## Changed existing assertions

| Test | Assertion changes | Spec section 2, Machine item |
|---|---|---|
| `own-paste.test.js`, 12, mayEnter precedence | Intact continuity permits Enter even with divergent text | 1 |
| `message-start-own-paste.test.js`, 4, busy before paste | Added reply and verdict custody and a successful fresh attempt | 3, 5 |
| `message-start-own-paste.test.js`, 6, increased activity | Matching text yields `watching` and one Enter, replacing `blocked / client_keys` and zero Enters | 1 |
| `message-start-own-paste.test.js`, 7, different rendering | Intact continuity yields `watching` and one Enter, replacing `blocked / foreign_text` and zero Enters | 1 |
| `message-start-own-paste.test.js`, 10, increased activity on retry | Changed the fixture to a different draft and assert `foreign_text`. Preserved `blocked`, `no_keys` and the original Enter count | 1 |
| `message-start-own-paste.test.js`, 12, recover after paste | Seed a retained matching draft with later client activity and assert custody for the matching and replaced-pane cases | 1, 3 |
| `message-start.test.js`, Codex retry above status line | First ignored Enter immediately produces `paste_pending` instead of `watching` then `unstarted`. Changed rendering permits Enter-only and brings the total to two Enters | 1, 2, 4 |
| `message-start.test.js`, designer message above a warning | Changed the mismatch case to `watching` plus one Enter. Adjusted cumulative Enter counts from one/two to two/three. Initial pre-existing draft still refuses | 1 |
| `message-start.test.js`, Codex box-drawing divider and suffix | Each retry yields `watching` and `enter_only`. One Enter per rendering replaces the refusal and retained-pane assertions. Paste count stays one | 1 |
| `message-start.test.js`, shared T7 cases 1–4 and indented prompt glyph | Each retry yields `watching` and `enter_only`. One Enter per rendering replaces the refusal and retained-pane assertions. Retry paste count stays zero | 1 |
| `message-start.test.js`, Claude transcript proof | Initially sends once despite different rendering. The submitted attempt can now prove its original turn even on a replacement pane, so both branches report `earlier_attempt_started` with no retry keys | 1, 2 |
| `message-start.test.js`, Codex prompt and pane-change controls | Mid-paste rendering difference yields `watching` and the total Enter count grows from four to five. The genuine prompt and changed-pane refusals remain checked | 1 |
| `lead-input.test.js`, buffered ordinary retry with `something else` | `predecessor_turn_unsettled` replaces `draft_unverified` with intact continuity | 1 |
| Connector composer contracts | Codex and Kimi exact object assertions include `paste_text`. Codex, Claude, Antigravity and Kimi terminal observation tests assert the chip rendering | 1 |

Confirmation prompts, manual takeover and occupied-composer controls retain their key-count and refusal assertions. Their fixture states explicitly restore any draft they intend to leave or type in the box.

## Growth

Measured with the real controller, a 60-attempt chain with one paste, 60 ignored Enters, 60 pending verdicts, UUID identities and matching submit/status replies. The serialized JSON reply was **21,740 bytes**. Attempts and verdicts all remained available.

## T5 documentation

- `docs/guide/threads.md`, “What if an agent may have missed a message?” makes visible foreign-looking text part of continuity. It needs the intact-continuity rule, the exact draft or chip match after client activity, and the distinction between unreadable transcript evidence and a retained paste. The section's card and retry limits are the separate hub changes in the plan.
- `machine/API.md`, “Ordinary message start watch” needs `pasted` and `no_keys` semantics for replies and verdicts, immediate `paste_pending`, the boundaryless `unverified` condition, and the boundary/read window behavior.
- `connectors/README.md` needs `paste_text` in the composer observation contract when `paste_indicator` is set. No further affected facts found in the machine router or protocol for this task.

## Choices

- Kept `paste_text` separate from `draft_text` so existing consumers of full draft evidence still distinguish chips. Kept the pre-existing fallback to `landed_observation.text` for saved observations.
- Kept the whitespace-only equality rule for full visible drafts after client activity. The display-artifact cleanup remains in `contradicts` for partial readings and cannot turn a different chip into a match.
- In `message-start.js`, store the pane and typing stamp before calling paste so the crash test can interrupt immediately after the write. Preserve the existing queued-provider hold even when the composer still resembles the draft.
- In `message-start.js`, reuse the post-Enter observation for empty and retained checks and permit later `unverified` when an obscured composer becomes visibly empty.
- Kept the restored 150 ms default Enter clear wait and 100 ms boundary poll. Named the unrecognized footer in the test fixture. The Codex parser already gives the needed focus and empty flags for that case.

## Validation

All runs used the isolated fixtures. The selected machine suite was the only picker-selected suite in this task's area.

| Command | Output |
|---|---|
| `node --test machine/test/message-start.test.js machine/test/message-start-own-paste.test.js machine/test/own-paste.test.js machine/test/lead-input.test.js machine/test/lead-input-s3.test.js` | `exit 0`, 106 tests, 106 passed |
| `node --test machine/test/{connectors-contract,codex-lead-recovery,agy-submit-recovery,kimi-turns,char-hook,connector-s4-observe}.test.js` | `exit 0`, 105 tests, 105 passed |
| `node --test machine/test/{message-start-evidence,connectors-contract,codex-lead-recovery,agy-submit-recovery,kimi-turns,char-hook,connector-s4-observe}.test.js` | `exit 1`, 113 tests, 112 passed, 1 failed in `message-start-evidence.test.js` |
| `node test-support/pick-tests.js --base 51be6e92af30c68cdcbc0f412d5ddade7b475750` | `exit 0`, selected the machine suite below |
| `node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine` | `exit 1`, `[cache] machine: 101 passed, 6 failed, 33 cached` |
| `git diff --check 51be6e92..HEAD` | `exit 0` |

### Outside the assigned files

Each file below was rerun with `node --test machine/test/<file>`.

| File | Picker result | Single-file result |
|---|---|---|
| `message-start-core.test.js` | `exit 1`, 11 passed, 12 failed | `exit 1`, 11 passed, 12 failed. Ten assertions still expect `foreign_text` for different rendering with intact continuity. One still expects an immediate `unavailable` result, and one expects `not_ready` after the paste. |
| `message-start-evidence.test.js` | `exit 1`, 7 passed, 1 failed | `exit 1`, 7 passed, 1 failed. The first assertion in the old-pane recovery test expects `foreign_text` from a display mismatch. The fake terminal ignores the now-permitted Enter and the watcher reports `paste_pending`. |
| `service.test.js` | `exit 1`, 171 passed, 1 failed | `exit 0`, 172 passed |
| `screen.test.js` | `exit 1`, 44 passed, 3 failed, 1 skipped | `exit 1`, 45 passed, 2 failed, 1 skipped on the first rerun. Expected `systemctl stop` and `xdotool windowfocus` calls were missing. The isolated rerun after the picker finished exited 0 with 47 passed and 1 skipped. |
| `service-live-restart.test.js` | `exit 1`, 44 passed, 1 failed | `exit 0`, 45 passed |
| `folder-tools-launch.test.js` | `exit 1`, 58 passed, 2 failed | `exit 0`, 60 passed |

### Mutation checks

Ran `node --test --test-name-pattern=<test> machine/test/<file>` with one deliberate change at a time. All 17 runs exited 1 with one expected failure. The sources were restored before the successful focused validation. The mutations removed or bypassed symmetric cleanup, literal text comparison, whole-chip equality, the lease check, shared recovery, paste custody, pre-paste custody, durable crash recovery, draft-before-refusal ordering, empty-screen checks after Enter and during sampling, the evidence window, the re-paste guard, proven-start precedence, immediate pending classification, unknown-footer handling or the boundary retry.

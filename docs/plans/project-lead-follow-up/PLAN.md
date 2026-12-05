---
slug: project-lead-follow-up
status: implementing
created: 2026-12-04
---

# Project lead follow-up

**Idea:** [IDEA.md](IDEA.md)

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan this follow-up in Thorough mode. | Collin chose to plan the full follow-up here. | user |
| 2 | Confirm the scope in IDEA.md. | Collin confirmed the draft. | user |
| 3 | Verify the existing pop-up backlog with a reload regression check (D2). | The pop-up already reads pending user messages from the stored queue. | defaulted |
| 4 | Draft mockups using the shared row title, Archived alignment, composer, keyboard focus, preview and link styles (D4–D6, D8–D9). | Consistent controls and clear keyboard and link affordances make the screens easier to use. | defaulted |
| 5 | Show the current Assistant and project leads Settings category in the mockups (D7). | The switch now lives with the Personal assistant switch in a dedicated category. Check the heading and switch together at both agreed sizes. | defaulted |
| 6 | Collin agreed to the eight refreshed mockups in the first version, listed below. | The screens document today's design. The follow-up changes the message behavior and filtering described below. | user |

| 7 | Record project lead display attribution independently of queue kind and card authorization. | A message, a press and display credit follow different rules. A project lead keeps the same limits on which cards it can press. | review-round-1 |

## Spec

The [current map](MAP.md) gives the sources and test ownership for all items from the [parent plan](../project-lead/PLAN.md#deferred).

### S1. Attribute project lead messages and card presses (D1)

Use `[wc:project-lead]` as the transcript marker for instructions a project lead includes when starting a thread, messages to existing threads, and card presses. Keep the queue's existing `source` values and semantics, including `user` for a forwarded message and `card` for a press. Read display attribution from the marker. A receiving lead treats the instruction as coming from the user through their project lead, including when a card press follows. Update role guidance and marker documentation together.

In the target thread, show “From your project lead” for queued and delivered messages and presses. Format a press's text as “Your project lead: <press>” in the places where the equivalent assistant press uses “Your assistant: <press>”. Set `card.answered_by` to `project-lead` on cards the project lead answered and show “by your project lead” in answer labels, including check cards and the pop-up. Personal-assistant and historical assistant-tagged entries keep their existing labels.

Preserve the existing authorization actor for presses. Derive display attribution separately from the authorized project lead policy at the hub, and carry that through the common card handling. Retain all restrictions on agent presses, including project lead refusals for command, sudo, reach and permit cards. Keep existing queue transfer, user-turn bookkeeping and handoff behavior. Apply the existing assistant Take back exclusion to both transcript markers on the server and in the thread and pop-up, where those controls are offered. Apply the same answered check-card rendering rules to both agent values. This item covers messages and card presses.

Validation: `node --test viewer/test/assistant.test.js viewer/test/assistant-render.test.js viewer/test/project-lead.test.js viewer/test/protocol-rules.test.js`; cover a project-lead-initiated start, a queued and delivered message, a press and its answered card, blocked card kinds, and the personal assistant comparison. Cover server rejection of Take back for a queued project lead message, with ordinary user messages still eligible. Use `npm --prefix viewer run test:browser -- app-project-lead.spec.js app-assistant-popup.spec.js` for target-thread attribution, the answered check-card label and the Take back guard in both message views.

### S2. Verify the pop-up backlog and recover after an unexpected exit (D2–D3)

The pop-up already renders stored pending user entries. Add a browser regression that accepts a message, leaves it queued, reloads the page and reopens the pop-up, and shows the message once through its eventual delivery. Use the durable queue as the source of truth.

When the hub confirms that a project lead disappeared unexpectedly, and that lead has a pending user message, try to start a replacement and carry the existing queue forward through the normal restart path. An unconfirmed machine outage, an intentional stop, disabling project leads, a background auto-group wake alone, and a queue with no pending user message do not qualify. Check eligibility under the same per-thread lock used for manual restart and sending, immediately before starting. Schedule the per-thread work outside the session polling sweep so one slow start does not block death detection on other threads. Reuse present project lead guards, placement and admission checks. The ordinary send and Restart paths still work if they reach the lock first.

Persist which pending user entries have had their automatic attempt before asking the machine to start. Keep that record when the queue moves to a replacement. A replacement that dies with only previously attempted entries queued does not start a chain of replacements. A newly accepted user message can qualify for recovery after a later unexpected exit. A failed automatic start keeps the queue intact and exposes a persisted failure message in the project lead thread and its pop-up, including after reload. Once an automatic recovery error has been published, replace it with the latest error if a subsequent project lead message or manual Restart fails to start a lead. Clear it when a start succeeds. Keep the existing Restart action available after a failure. The normal slot-waiting state continues to mean a start is pending and must not trigger a competing start.

Validation: `node --test viewer/test/project-lead.test.js viewer/test/assistant.test.js`; cover the confirmed-dead race with queued user text, no eligible work, an overlapping user start, and failure followed by another poll or a replacement exit with the same queue. Use fake machine calls and verify the saved queue and failure state. Browser checks for both message surfaces and the reload behavior run with `npm --prefix viewer run test:browser -- app-project-lead.spec.js app-assistant-popup.spec.js`.

#### Recovery flow

```mermaid
flowchart TD
  A[Confirm an unexpected project lead exit] --> B{Is a user message still queued and eligible?}
  B -- No --> C[Leave the queue available for a send or Restart]
  B -- Yes --> D[Record the attempt and start a replacement]
  D --> E{Did the replacement start?}
  E -- Yes --> F[Carry the waiting messages to the replacement]
  E -- No --> G[Keep the queue and show the start error]
```

### S3. Recognize references to other projects (D10–D11)

In project lead action results, recognize known GitHub PR links by host, owner, repository and numeric PR number. Match bare links and links with a trailing slash, tab paths such as `/files`, queries or fragments such as `#issuecomment-…`, including Markdown links. Compare GitHub owner and repo case-insensitively and stop the number at the URL path boundary, so pull request 12 does not match 123. Preserve existing exact-link checks for any known links outside that GitHub URL shape. Keep the current rules for identifying other projects' PRs and omit matching values through the existing cleaner.

Handle known project paths separately from opaque thread and session identifiers. Match whole path components. Recognize references to a project or a file below it, with the longest known owning project path taking precedence when paths overlap. In particular, a reference to `/x/other` is filtered from `/x/other-local` even though its spelling is a prefix. References to `/x/other-local` and paths under it remain visible to its own lead. Preserve the existing project identity and same-path handling across machines, the current policy on cross-project actions, and the cleaner's cooperative yielding.

Validation: `node --test viewer/test/project-lead.test.js`; cover the deferred variants and Markdown, another PR number sharing a digit prefix, current-project links, distinct sibling and nested paths, and unrelated longer names.

### S4. Reconcile the mockups with the app (D4–D9)

Use the agreed follow-up mockups as the record of these decisions. Threads uses the shared row title weight and current centered Archived control (D4); the project lead thread uses the shared composer and divider (D5); the pop-up uses underlined links and a visible keyboard focus ring in both project lead and personal assistant modes (D6); the Settings mockups show the dedicated Assistant and project leads category (D7); the desktop lead row uses the shared one-line preview (D8); the project lead reply uses ordinary underlined links (D9). These decisions update the design record. S1–S3 define the app changes. At the two agreed viewport sizes, compare the real Settings heading and toggle with the mockups and record the observed layout. The mockups document this layout, so any difference calls for a correction to the mockup record. The mockup font fallback can wrap the Settings label differently.

#### Mockups

All files are under `docs/plans/project-lead-follow-up/artifacts/`.

| File | Screen and state | Size |
|------|------------------|------|
| `mockup-threads-phone.html` | Threads list with a pinned project lead | 390 × 844 |
| `mockup-threads-desktop.html` | Threads list with a pinned project lead | 1280 × 800 |
| `mockup-thread-phone.html` | Project lead conversation | 390 × 844 |
| `mockup-thread-desktop.html` | Project lead conversation | 1280 × 800 |
| `mockup-popup-phone.html` | Project lead pop-up with a queued message | 390 × 844 |
| `mockup-popup-desktop.html` | Project lead pop-up with a queued message | 1280 × 800 |
| `mockup-settings-phone.html` | Assistant and project leads Settings | 390 × 844 |
| `mockup-settings-desktop.html` | Assistant and project leads Settings | 1280 × 800 |

Validation: `npm --prefix viewer run test:browser -- app-project-lead.spec.js app-settings.spec.js`. Compare the visible states with the agreed mockups using an isolated fixture with both viewport sizes.

### S5. Guide

Update `docs/guide/assistant-and-project-lead.md` and `docs/guide/README.md` for the corrected attribution, pending messages and recovery behavior. Check the index anchors and source references against the updated app.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-04

**Lanes:** intent claude / claude-opus-5-5; mechanics gemini / gemini-4-neon; cross-family: yes.

**Changed since the previous round:** First review, whole Spec.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | blocking | A distinct source can bypass checks keyed to the assistant actor. | upheld | Keep authorization on the existing actor and carry project lead display attribution separately. Preserve project lead card exclusions and test them. |
| Intent | major | The card's own answer label also uses the assistant actor. | upheld | Store and display project lead attribution on answered cards as well as queued and delivered turns. D1 covers messages and presses; restart and archive are separate actions. |
| Intent | minor | D6 also covered the pop-up in personal assistant mode. | upheld | State that the shared link and focus decision applies in both modes. |
| Intent | minor | S4 does not say what to do if the Settings layout differs from the mockup. | upheld | Treat the viewport check as observational for the current visual design; correct the mockup record if the app differs. |
| Intent | minor | D2 appears twice in Prior Work. | upheld | Removed the duplicate, keeping the row with the source and reload check. |
| Mechanics | blocking | A shared new queue source would erase the difference between messages and card presses. | upheld | Retained queue kinds and made the marker carry attribution. |
| Mechanics | major | Answered cards and press text lack explicit attribution rules. | upheld | Defined the card field, answer label and press text. |
| Mechanics | minor | A failed manual start can leave an older recovery error visible after reload. | upheld | Record the latest error while the recovery error is shown and clear it on success. |
| Mechanics | minor | The target-thread browser check had no named command. | upheld | Named the project lead browser spec. |

### Round 2 — 2026-12-04

**Lanes:** intent claude / claude-opus-5-5; mechanics gemini / gemini-4-neon; cross-family: yes.

**Changed since Round 1:**

- S1 keeps the existing queue kinds and authorization actor, and specifies the marker, answered-card attribution, press text and validation.
- S2 states when the recovery error is replaced or cleared.
- S4 confirms both pop-up modes are covered and makes the Settings comparison observational. Removed the duplicate Prior Work row.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | The project lead marker needs the same Take back guard as the assistant marker, and the check card renderer only shows the answered label for the assistant. | upheld | Apply the shared restrictions to both markers on the server and in both message views. Treat both agent values alike in check-card rendering. |
| Mechanics | — | No findings. | — | — |

### Round 3 — 2026-12-04

**Lanes:** intent claude / claude-opus-5-5; mechanics gemini / gemini-4-neon; cross-family: yes.

**Changed since Round 2:** S1 explicitly requires the same Take back guard and answered check-card rules for both agent attributions and names their server and browser checks.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | — | No findings. | — | — |
| Mechanics | — | No findings. | — | — |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|
| D2 pop-up queue rendering | pre-existing | `viewer/pages/assistant-popup.js:115–118,232–251` | High, verify through reload |
| D7 dedicated Settings category | pre-existing | `viewer/pages/settings.js:15,1355–1362` | High for placement, verify at agreed sizes |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

| T1 | Attribute forwarded messages and card presses (S1, tricky) | Attribution server, connectors, thread/pop-up, marker protocol and S1 Node/browser tests | standard / claude-sonnet-5-5 (retry, high effort) | wc-7943d8c37ef7-worker-3 | S1 Node and browser commands | done |
| T2 | Recover queued project lead messages (S2, tricky) | Recovery server, thread/pop-up and S2 Node/browser tests after T1 | standard / gpt-6.1-terra (retry, xhigh effort) | wc-7943d8c37ef7-worker-9 | S2 Node and browser commands | done |
| T3 | Filter other projects’ pull requests and paths (S3, tricky) | `viewer/app/project-lead-actions.js` only | standard / claude-sonnet-5-5 (retry, high effort) | wc-7943d8c37ef7-worker-7 | `node --test viewer/test/project-lead.test.js` | done |
| T4 | Compare the shipped screens with the eight mockups (S4) | Approved mockup artifacts and visual observations only | standard / gemini-4-hydrogen | wc-7943d8c37ef7-worker-2 | S4 browser command at both agreed viewport sizes | done |
| T5 | Update the guide and verify source references (S5) | Affected guide pages after T1–T2 | standard / claude-sonnet-5-5 | wc-7943d8c37ef7-worker-8 | Guide anchors and source references | done |

| T6 | Add project filtering regression cases (S3, tricky) | `viewer/test/project-lead.test.js` after T2 and T3 | standard / gpt-6.1-terra | wc-7943d8c37ef7-worker-10 | `node --test viewer/test/project-lead.test.js` | done |

## Log

- Ready check passed on hearth. The service version matched the canonical hub checkout, the thread CLI was signed in, and Codex preflight passed.
- 2026-12-04 — T4 accepted (band: scout): report-only change. Isolated comparison reproduced at 390 × 844 and 1280 × 800. Browser rerun passed 255 tests with 2 skipped. The approved mockups match the shipped layout, with the documented Settings font fallback wrapping.
- 2026-12-04 — T1 attempt 1 reviewed (band: self). The popup displayed the internal project-lead marker on a queued forwarded message. Rebriefed the exact case for attempt 2 at high effort. The hub placed the retry on Claude Sonnet.
- 2026-12-04 — Choice: T1, card presses: carry attribution on the common press input and honor it only under the existing assistant actor.
- 2026-12-04 — Choice: T1, popup backlog: strip and label the project-lead marker, keep historical assistant queue text, and display the attribution above the message and queued tag.
- 2026-12-04 — T1 accepted (band: self): verified 147 Node and 64 browser tests after the pop-up fix.
- 2026-12-04 — T2 attempt 1 reviewed (band: self). A second sweep could wait on the recovering thread, deferred machine-start failure could evade persisted error handling, and a local error could mask the latest saved error. Rebriefed all three on Standard with high effort.
- 2026-12-04 — Split S3 production code (T3) from its checked-in tests (T6) so the filter work can proceed while T2 owns the shared test file. The S5 guide can run alongside T6 after its S1 and S2 sources are stable.
- 2026-12-04 — T3 attempt 1 reviewed (band: self). The filter kept the opaque identifier cutoff for project paths and treated common valid filename characters as delimiters. Rebriefed both cases on Standard with high effort.
- 2026-12-04 — T2 attempt 2 passed 99 Node and 69 browser tests. Review found that a pre-machine refusal could end an ordinary slot-waiting lead as well as an automatic replacement. Rebriefed the single guard and a regression case on Standard with xhigh effort.
- 2026-12-04 — Choice: T3, paths: exclude filesystem roots from path token matching, preserve trailing backslash normalization for Windows-style matching, and treat letters, digits, marks, underscore, hyphen, plus, at sign and tilde as continuations. Common prose punctuation remains a delimiter.
- 2026-12-04 — Choice: T3, links: normalize leading zeroes as strings for exact numeric comparison and retain the prior exact-link check for non-GitHub URLs.
- 2026-12-04 — T3 accepted (band: self): 62 Node tests passed on the implementation branch. The worker's isolated scratch check also covered short paths, component boundaries, link variants and numeric precision. T6 adds the checked-in regression cases after recovery lands.
- 2026-12-04 — Choice: T2, persistence: store `lead_start_error` on the thread, `recovery_attempted` on the queued message, and `recovery_start` on a slot-waiting automatic replacement. An ordinary send, Restart or waiting start updates an already published error. The existing non-silent restart path transfers the messages.
- 2026-12-04 — Choice: T2, polling: skip the thread while its recovery owns its lock and check it in a later sweep. An already-live or slot-waiting lead's Restart refusal does not replace a published failure.
- 2026-12-04 — Choice: T2, tests: use a failed send for the locally remembered browser error, and a reversible project-removal check for pre-machine refusal. Check both ordinary and automatic waiting starts.
- 2026-12-04 — T2 accepted (band: self): 101 Node and 69 browser tests passed. The two waiting paths and independent poll sweep are covered.
- 2026-12-04 — Choice: T5, guide: add four entries and index links. Remap existing references from the merge-base and resolve two changed lines against the text they cite.
- 2026-12-04 — T5 accepted (band: scout): source references checked against the worker tree and all 13 local guide links resolved. Integration cited the queue transfer and pop-up reload sources directly.
- 2026-12-04 — Choice: T6, tests: use grouped chat-result assertions for GitHub link variants and component-path ownership, with a separate exact-link case for a non-GitHub host.
- 2026-12-04 — T6 accepted (band: self): 79 project-lead Node tests passed, including the committed S3 regressions and the existing scope tests.

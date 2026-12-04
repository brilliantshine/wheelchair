---
slug: project-lead-follow-up
status: ready-for-review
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

## Spec

The [current map](MAP.md) gives the sources and test ownership for all items from the [parent plan](../project-lead/PLAN.md#deferred).

### S1. Attribute project lead messages and card presses (D1)

Give project lead messages and card presses their own stored source and transcript marker, `project-lead` and `[wc:project-lead]`. Apply it to the user instruction included when a project lead starts a thread, messages to existing threads, and the card-press instruction. In the target thread show “From your project lead” for queued messages and delivered turns. Carry attribution through queue persistence and promotion after restart, transcript rendering, and any conversational view that renders these entries. Keep the press text and card effect intact. A receiving lead treats the marker as the user's instruction passed on by a project lead, including a following card press. Update role guidance and marker documentation together. Retain all existing assistant behavior and labels for personal-assistant and historical assistant-tagged entries. Preserve the restrictions on withdrawing agent-authored turns. Restart and archive records retain their current semantics.

Validation: `node --test viewer/test/assistant.test.js viewer/test/assistant-render.test.js viewer/test/project-lead.test.js viewer/test/protocol-rules.test.js`; cover a project-lead-initiated start, a queued and delivered message, a press, and the personal assistant comparison. Include a browser assertion for the label in the target thread.

### S2. Verify the pop-up backlog and recover after an unexpected exit (D2–D3)

The pop-up already renders stored pending user entries. Add a browser regression that accepts a message, leaves it queued, reloads the page and reopens the pop-up, and shows the message once through its eventual delivery. Use the durable queue as the source of truth.

When the hub confirms that a project lead disappeared unexpectedly, and that lead has a pending user message, try to start a replacement and carry the existing queue forward through the normal restart path. An unconfirmed machine outage, an intentional stop, disabling project leads, a background auto-group wake alone, and a queue with no pending user message do not qualify. Check eligibility under the same per-thread lock used for manual restart and sending, immediately before starting. Schedule the per-thread work outside the session polling sweep so one slow start does not block death detection on other threads. Reuse present project lead guards, placement and admission checks. The ordinary send and Restart paths still work if they reach the lock first.

Persist which pending user entries have had their automatic attempt before asking the machine to start. Keep that record when the queue moves to a replacement. A replacement that dies with only previously attempted entries queued does not start a chain of replacements. A newly accepted user message can qualify for recovery after a later unexpected exit. A failed automatic start keeps the queue intact and exposes a persisted failure message in the project lead thread and its pop-up, including after reload. Clear the obsolete error when a later start succeeds. Keep the existing Restart action available after a failure. The normal slot-waiting state continues to mean a start is pending and must not trigger a competing start.

Validation: `node --test viewer/test/project-lead.test.js viewer/test/assistant.test.js`; cover the confirmed-dead race with queued user text, no eligible work, an overlapping user start, and failure followed by another poll or a replacement exit with the same queue. Use fake machine calls and verify the saved queue and failure state. Browser checks for both message surfaces and the reload behavior run with `npm --prefix viewer run test:browser -- app-project-lead.spec.js app-assistant-popup.spec.js`.

### S3. Recognize references to other projects (D10–D11)

In project lead action results, recognize known GitHub PR links by host, owner, repository and numeric PR number. Match bare links and links with a trailing slash, tab paths such as `/files`, queries or fragments such as `#issuecomment-…`, including Markdown links. Compare GitHub owner and repo case-insensitively and stop the number at the URL path boundary, so pull request 12 does not match 123. Preserve existing exact-link checks for any known links outside that GitHub URL shape. Keep the current rules for identifying other projects' PRs and omit matching values through the existing cleaner.

Handle known project paths separately from opaque thread and session identifiers. Match whole path components. Recognize references to a project or a file below it, with the longest known owning project path taking precedence when paths overlap. In particular, a reference to `/x/other` is filtered from `/x/other-local` even though its spelling is a prefix. References to `/x/other-local` and paths under it remain visible to its own lead. Preserve the existing project identity and same-path handling across machines, the current policy on cross-project actions, and the cleaner's cooperative yielding.

Validation: `node --test viewer/test/project-lead.test.js`; cover the deferred variants and Markdown, another PR number sharing a digit prefix, current-project links, distinct sibling and nested paths, and unrelated longer names.

### S4. Reconcile the mockups with the app (D4–D9)

Use the agreed follow-up mockups as the record of these decisions. Threads uses the shared row title weight and current centered Archived control (D4); the project lead thread uses the shared composer and divider (D5); the pop-up uses underlined links and a visible keyboard focus ring (D6); the Settings mockups show the dedicated Assistant and project leads category (D7); the desktop lead row uses the shared one-line preview (D8); the project lead reply uses ordinary underlined links (D9). These decisions update the design record. S1–S3 define the app changes. At the two agreed viewport sizes, check the real Settings category heading and toggle together. The mockup font fallback can wrap the Settings label differently.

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
| Intent | minor | D2 appears twice in Prior Work. | declined | Prior Work has one D2 row and one D7 row in the reviewed plan. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|
| D2 pop-up queue rendering | pre-existing | `viewer/pages/assistant-popup.js:115–118,232–251` | High, verify through reload |
| D7 dedicated Settings category | pre-existing | `viewer/pages/settings.js:15,1355–1362` | High for placement, verify at agreed sizes |
| D2 | Existing | `viewer/pages/assistant-popup.js:115–118,232–251` renders stored queued messages. | High |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

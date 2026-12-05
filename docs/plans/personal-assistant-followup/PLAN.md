---
slug: personal-assistant-followup
status: implementing
created: 2026-12-04
---

# Personal assistant fixes

[IDEA.md](IDEA.md) records the seven confirmed fixes. [MAP.md](MAP.md) traces them to the current app and the [original assistant plan](../personal-assistant/PLAN.md#deferred).

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough mode. | Include all seven confirmed fixes. | user |
| 2 | Plan cross-project updates in the separate “Personal assistant thread updates” follow-up. | The seven fixes can ship independently. | idea-change |
| 3 | Reuse the agreed original mockups and skip a new design pass. | The visual fixes restore specific dimensions and controls from those mockups. | defaulted |
| 4 | Show queued assistant card presses as status bubbles. | The existing queue controls apply to user messages. Card presses have already been recorded and follow their existing delivery rules. | defaulted |
| 5 | Use the thread page’s import cutoff for the shared conversation read and keep the project lead’s existing scope and redaction rules. | Both roles should see the same history boundary as the user. | defaulted |
| 6 | Apply the import cutoff only for the personal assistant. This supersedes Decision 5. | The confirmed fix concerns the personal assistant’s view of imported chats. | review-round-1 |
| 7 | Use the most recent activity time within a folded peer line for marking and detecting unread activity. | Several messages can share a line whose position is set by the first message. | review-round-1 |

## Spec

```mermaid
flowchart TD
  A["The assistant presses a card"] --> B{"Is the press waiting for the lead?"}
  B -->|Yes| C["Show the queued action in the target thread"]
  B -->|No| D["Use the normal conversation history"]
  C --> E["Delivery or removal clears the queued action"]
  E --> D
```

### Queued assistant card presses

When the personal assistant presses a card and that press waits for the target thread’s lead, show a pending bubble in that thread’s conversation on the first refresh that includes the queue entry. Show it after reload and in queue order. Use the existing assistant card wording and attribution (for example, “Your assistant: Picked …”), and show the queued state. Use the real `source: 'card'` queue entry with the assistant card marker. Keep normal messages, other card events and existing owner controls on their current paths. The pending card bubble has no Send now or Take back button. Derive it from the queue so delivery, restart dropping the item, or another queue removal clears it. The delivered transcript supplies the normal bubble when it arrives. Keep repeated presses separate while queued and avoid keeping a pending copy after the corresponding queue entry disappears.

In browser coverage, use a real-shaped card queue entry and exercise the transition to delivered plus a queue removal without delivery. Also cover an ordinary queued message and an unrelated card entry. Exercise the hub press path for a busy target so the test establishes the source and assistant marker the browser relies on. A personal assistant press targets a work thread, so this item is about the target thread page.

### Imported chat

Filter the personal assistant’s `thread` action `recent` transcript at the same boundary as the thread page before applying its 30-entry limit. Include entries at the cutoff, omit earlier entries, and use the page’s existing fallback for missing or invalid timestamps. Keep the existing transcript types and authorization. Exercise older, exact-cutoff and later entries in the personal assistant test. The project lead caller retains its existing history and redaction behavior through the shared action.

### Pop-up unread activity

New tool steps and peer activity in the personal assistant conversation light its floating button’s unread dot using the existing seen timestamp. The dot clears when that conversation is viewed in the pop-up or on its thread page. Already seen items and the user’s own messages do not light it. Continue to include assistant replies, context and cards. On pages that offer a project lead and a personal assistant, track the selected conversation separately and preserve the project lead’s activity rules.

Carry the latest activity timestamp on folded peer items from the hub alongside their first-entry `at`, which continues to determine position. Use that timestamp for the personal assistant’s unread and mark-seen calculations in both views, falling back to `at` when absent. Exercise a second event within an already-seen folded line, verify that the line stays in place and the dot relights, and verify that both views clear the dot.

### Mockups

Original agreed references are under `docs/plans/personal-assistant/graphs/`. Measure the normal empty composer and closed button at these viewport sizes. Preserve responsive sizing at narrower widths, multiline composer growth, focus and keyboard access, and the phone button’s existing placement around the composer and jump-to-latest button.

| Files | Screen and state | Phone / desktop |
|-------|------------------|-----------------|
| `mockup-thread-{phone,desktop}.html` | Assistant thread, empty composer and conversation | 390 × 844 / 1280 × 800 |
| `mockup-threads-{phone,desktop}.html` | Pinned assistant row with an open Needs you item | 390 × 844 / 1280 × 800 |
| `mockup-closed-{phone,desktop}.html` | Closed personal assistant pop-up | 390 × 844 / 1280 × 800 |

- **Composer and list control.** Match the reference’s roughly 58 CSS px empty `.composer-box` on phone and desktop. Reduce padding as needed while keeping the phone send and text controls at least 44 CSS px tall. Hide the desktop thread-list collapse control on the personal assistant page and keep the desktop list visible there even when it was collapsed on another thread page. Respect the saved preference when returning to those other pages. Update the existing `app-ui.spec.js` regression to cover the assistant’s visible list with the collapsed preference set and retain the project lead’s collapse and reload checks.
- **Pinned row.** Show a blue dot next to the amber Needs you badge on the assistant row. Keep the badge’s count and existing behavior.
- **Closed button.** Match the reference’s roughly 129 CSS px width for the default personal assistant button at both reference sizes. Let the content size naturally when needed and preserve the current positioning rules.
- **Desktop conversation.** Aim for a 772 CSS px maximum content width inside the 820 CSS px outer wrapper and a 14 CSS px gap between entries at the desktop breakpoint. Keep the phone conversation’s current spacing.

Scope visuals using the personal assistant identity. The existing `body.assistant-thread` class also covers project leads, so use a personal-assistant-specific selector for the new thread styles. Test the reference sizes and a regular thread or project lead where a shared rule is affected. Run geometry checks in Chromium and Firefox.

### Validation

- Hub read and press regressions: `node --test viewer/test/assistant.test.js viewer/test/project-lead.test.js`.
- Pending bubble, unread activity, row state, and desktop and phone geometry: `npm --prefix viewer run test:browser -- app-assistant.spec.js app-assistant-phone.spec.js app-assistant-popup.spec.js app-threads.spec.js app-ui.spec.js`. Any spec that gains geometry or touch checks belongs in `viewer/test/firefox-specs.js`.
- Update the assistant user guide and its index entry for finding queued card presses and recognizing unread activity. Follow `CONTRIBUTING.md` for the guide’s source references.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-04

**Lanes:** intent, Claude / claude-opus-5-5. Mechanics, Gemini / gemini-4-neon. Cross-family: yes.

**Changed since the previous round:** First round, full Spec.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | The shared import cutoff also changes the project lead’s history. | upheld | Scope the filter to the personal assistant caller. |
| Mechanics | blocking | List collapse on the personal assistant conflicts with an existing browser test, and the shared class also applies to project leads. | upheld | Scope styles by personal assistant identity and update the assistant assertion while retaining the project lead test. |
| Mechanics | major | New activity folded into an already-seen peer line retains the first event’s timestamp. | upheld | Carry the latest timestamp for unread and seen calculations in both assistant views. |
| Mechanics | minor | The composer dimension could be applied to the outer wrapper or by reducing phone touch targets. | upheld | Measure `.composer-box` and retain the 44 px phone controls. |

### Round 2 — 2026-12-04
**Lanes:** intent, Claude / claude-opus-5-5. Mechanics, Gemini / gemini-4-neon. Cross-family: yes.

**Changed since Round 1:** Scope the import cutoff and layout to the personal assistant, track folded peer activity for unread and seen, and clarify composer geometry and browser coverage.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | Imported chat cutoff and real busy-target assistant press regression (tricky) | assistant-actions.js, assistant.test.js, project-lead.test.js | Standard / gemini / gemini-4-hydrogen | wc-a59bea4b319b-worker | Node assistant and project-lead tests | done |
| T2 | Pending press bubbles, composer, desktop list and conversation (tricky) | thread.js/css/html, app-assistant, app-assistant-phone, app-ui, firefox-specs | Standard / claude / claude-sonnet-5-5 | wc-a59bea4b319b-worker-4 | Browser assistant, phone and UI specs | done |
| T3 | Folded activity and unread state, closed button width (tricky) | chat.js, assistant-popup.js/css, thread seen logic and script wiring, popup and chat tests | Standard / claude / claude-sonnet-5-5 | wc-a59bea4b319b-worker-7 | Browser popup spec and targeted Node chat tests | done |
| T4 | Blue pinned row dot beside Needs you | threads.js and app-threads.spec.js | Standard / gemini / gemini-4-hydrogen | wc-a59bea4b319b-worker-3 | Browser threads spec | done |
| T5 | Guide and source references (tricky) | docs/guide/ | Standard / claude / claude-sonnet-5-5 | wc-a59bea4b319b-worker-9 | Citation and link check, git diff --check | done |

## Log

- 2026-12-04 — Collin confirmed the seven fixes. Models, account details, and auto-merge shipped in PR #217. Project-tool edits remain manual under the Settings plan’s Decision 5.
- 2026-12-04 — Choice: T1, shared action: an explicit personal-assistant policy flag enables import filtering.
- 2026-12-04 — Choice: T1, cutoff source: prefer the authorized chat thread record and use the listing snapshot if the chat response omits its thread.
- 2026-12-04 — T1 accepted (band: self): implementation and report checked, and task validation passed independently.
- 2026-12-04 — T2 first attempt returned with a shared composer rule that also changed the project lead’s geometry. Tightened the brief to scope the attachment spacer to the personal assistant and check the project lead’s original style. Started a new Standard attempt at high effort.
- 2026-12-04 — Choice: T2, empty composer: hide the attachment spacer with the personal-assistant layout rules at both viewport sizes so its margin does not set composer height.
- 2026-12-04 — Choice: T2, desktop list: use the cached thread list for an immediate assistant identity when available, then reconcile with the chat response. Keep the saved collapse preference available for other threads.
- 2026-12-04 — Choice: T2, browser checks: include the live assistant thread in the shared geometry test and assert its attachment spacer is hidden alongside checks that regular and project-lead threads still show the spacer.
- 2026-12-04 — T2 accepted (band: self): implementation and report checked, and task validation passed independently.
- 2026-12-04 — Choice: T4, canonical sidebar test: added assertions for the blue dot and absence of the amber class.
- 2026-12-04 — Choice: T4, row regression: used two assistant needs items to check the exact badge count, tested ordinary and project-lead amber dots, and checked that search preserves the assistant row and badge. The worker reported “none”; the scout listed these test choices from the diff.
- 2026-12-04 — T4 recheck: 223 browser tests passed. The Chromium S4 double-tap check failed with the identical assertion on the worktree and on comparison commit 13e338e36, where six Chromium repeats reproduced it.
- 2026-12-04 — T4 accepted (band: scout): implementation and report checked, and task validation re-run independently.
- 2026-12-04 — T3 first attempt widened the project lead’s button, used folded timestamps in its seen marker, and included screenshot binaries outside its ownership. Tightened the brief to preserve the existing project-lead behavior and use scratch screenshots. Started a new Standard attempt at high effort.
- 2026-12-04 — Choice: T3, peer metadata: use `last_at` on every non-limit peer item, with the first event’s `at` retained for position.
- 2026-12-04 — Choice: T3, pop-up style: set `data-kind` on the button and use a 129 px minimum width for the personal assistant so longer content can grow.
- 2026-12-04 — Choice: T3, unread eligibility: gate tool steps and peer lines on personal-assistant identity at the pop-up’s timestamp calculation.
- 2026-12-04 — Choice: T3, activity tests: enable Tool steps, register chat response waits before navigation, and remove the generated Needs you card from the lead test fixture so its timestamp cannot mask which peer timestamp was used.
- 2026-12-04 — Choice: T3, visual comparison: capture the regular work-thread button in Chromium. Its desktop bottom offset follows the open Files layout.
- 2026-12-04 — T3 accepted (band: self): implementation and report checked, and task validation re-run independently.
- 2026-12-04 — T5 first attempt cited the user-message pairing line for queued card presses. Tightened the guide brief to cite the queue rendering and repeated-press key and use card press wording. Started a new Standard attempt at high effort.
- 2026-12-04 — T5 second attempt overstated ordinary queue controls. Supplied exact copy for card presses and the two supporting lines. Started a new Standard attempt at xhigh effort.
- 2026-12-04 — Choice: T5, guide structure: add the two answers after the assistant’s limits and link to them from the index. Use the card press heading and its matching anchor.
- 2026-12-04 — Choice: T5, guide source maintenance: remap unchanged cited lines by script and select the matching collapse and Send now lines where the original lines changed. Keep citations in source order in the new card press answer.
- 2026-12-04 — Choice: T5, guide scope: describe how to find queued card presses and recognize unread activity. Leave the layout, pinned row and import cutoff to the Spec.
- 2026-12-04 — T5 accepted (band: self): implementation and report checked, and task validation re-run independently.

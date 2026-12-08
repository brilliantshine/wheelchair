---
slug: mockup-gallery
status: ready-for-review
created: 2026-12-07
---

# Group mockups in chat

**Idea:** `IDEA.md`

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough planning. | Cover browsing, finding mockups, revisions, and spot feedback in one feature. | user |
| 2 | Preserve each mockup's identity when presenting it in the gallery. | Existing full-size links and spot feedback refer to the individual card and versioned file. | defaulted |
| 3 | Use the designer's publication as the boundary for new versions. | A set has an explicit order and version even when chat messages arrive in between. Existing records do not identify designer result boundaries. | defaulted |
| 4 | Use `artifacts/mockup-phone.html` and `artifacts/mockup-desktop.html`, both first versions. Show Mockups only after a mockup is published. | “looks good. make sure the mockups button doesn't show until there are actual mockups” | user |
| 5 | Keep the gallery at the first mockup's position in chat. Offer earlier publications within the same gallery. | A revision can be found immediately without moving or adding a chat message. | defaulted |

## Spec

### Compatibility and publication

- Update the lead role and card contract so each designer result is published as one ordered version. The publication request carries a stable per-thread publication ID and a nonempty ordered list of the existing mockup artifact fields. Validate each file with the current mockup path, size and dimension rules and reject duplicate artifact paths in the same request. Store the entire set in a single thread state update. Repeating an identical request with the same publication ID returns the existing result, including after retry or restart. The same ID with different content is an error. Assign version order at acceptance. An invalid request leaves the gallery and version history untouched.
- Retain an individual artifact card ID and body for every file, using the existing full-size and spot-comment routes. Persist explicit publication membership and item order with those records. Treat existing standalone mockup artifacts as one unversioned history entry, in their existing chat order, labeled “Earlier mockups” once explicit versions exist. A later old-format post joins that entry. Never guess boundaries from filenames or timestamps. Keep individual cards addressable by ID for old picture links, Files, archived threads, and direct card navigation. Keep paired image cards, diagrams, forms and other artifacts in their existing presentation.
- Project one gallery row in the ordered timeline before slicing chat pages. Anchor it to the first mockup row's position and give it that card's stable row key. Suppress other mockup artifact rows in the display only. Include bounded-page-independent gallery membership, order and item references in the thread chat projection using the mockup bodies already returned across pages. A direct card target for any gallery member maps to the gallery row and selects that member. Apply this to the thread's compact and fallback rendering paths so both show one message. Cover late arrivals against existing cursor and revision behavior. Legacy records and handoff or archive flows that carry artifact cards must preserve their usable identities and explicit membership where present.

### Browsing and access

- The app shows no gallery placeholder or Mockups shortcut on a thread with zero published mockup artifacts. As soon as the first published mockup is present, show the gallery message and the Mockups shortcut in the thread header on desktop and phone. Publication means a saved standalone mockup artifact or an accepted batch, never an HTML file alone. Both surfaces use the same eligibility condition.
- The header shortcut opens the same gallery, even when its row is outside the current chat page. Reuse card-targeted paging and focus the gallery heading once it is in view. Opening the shortcut intentionally starts at the latest version. Regular chat updates leave the current screen and version selected, retain focus, and do not shift the gallery down the chat. If a later version is available, expose it through version history without auto-switching.
- On initial view show the first screen in the latest version, or the first earlier mockup when legacy cards are all that exist. Render only the selected preview. Show the screen title and position, with Previous and Next controls for the current set. Controls stop at either end. The history menu lists saved versions newest first and offers a way back to the latest from an earlier one. Switching versions starts on the first screen in that set. Direct links may select a particular screen instead.
- Use named native buttons, visible keyboard focus and touch targets at least 44 CSS pixels across each dimension. Announce the new screen title and position to screen readers after navigation. The order and labels work without swiping. Keep controls outside the preview iframe and keep the gallery usable on narrow phones and desktop. Use the current preview sizing and sandbox.
- Open full size and Comment on a spot operate on the selected artifact. Preserve the current per-file draft if the user switches screens or versions, including the exact file, dimensions and point or area on submission. Preserve full-size zoom, pan, downloads and the archive restriction on leaving feedback. Keep Files links useful for direct access to individual mockups.

### Mockups

Agreed by Collin. The header shortcut is conditional on the presence of a published mockup.

| Path | Screen and state | Size |
|------|------------------|------|
| `artifacts/mockup-phone.html` | Phone thread with the inline gallery and Mockups shortcut | 390 × 844 |
| `artifacts/mockup-desktop.html` | Desktop thread with version history open | 1280 × 900 |

### Validation

- Extend hub and card coverage for complete, idempotent publication, legacy records, one row across pagination, access to individual members, and a thread with no published mockups. Run `npm --prefix viewer test -- test/app-mockup-cards.test.js test/app-chat.test.js test/protocol-rules.test.js`.
- Extend browser coverage for empty-to-published state, the old gallery outside the loaded chat page, keyboard and phone controls, revision arrival without a selection or focus reset, legacy links and spot drafts across screen switches. Run `npm --prefix viewer run test:browser -- app-mockups.spec.js app-chat-stability.spec.js app-files.spec.js app-pictures.spec.js app-spot-comment.spec.js app-picture-zoom.spec.js`. Phone and scrolling coverage belongs in the Firefox allowlist.
- Update the lead protocol, the card contract and the relevant guide entries and index links together. Check that the documented operation and browser controls match the exercised paths.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds
### Round 1 — 2026-12-07

**Lanes:** intent GPT (gpt-6.2-sol), mechanics GPT (gpt-6.2-sol), cross-family: no.

**Input:** `a7238b919`. **State:** reserved.

**Changed since:** n/a (initial whole-Spec review).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | Major | A partial revision can hide unchanged screens from the latest version. | Upheld, major. The designer reports revised files as new versions (`protocol/app/designer.md:29–45`), while the current Spec treats each publication list as the whole replacement. | Specify complete current manifests with references to unchanged cards and stable screen identity. |
| Intent | Major | Older standalone diagram mockups may be excluded from the gallery. | Upheld, major. `viewer/pages/thread.js:3267–3283` renders both card kinds as mockups when their format matches. | Make both standalone card kinds eligible for the gallery and shortcut. |
| Intent | Minor | The standard handoff expectation is ambiguous. | Upheld, minor. A handoff exports artifact titles as history, then creates a thread with an empty card list (`viewer/app/handoff.js:68,91–103`, `viewer/app/handoff-ops.js:157–164`). | State the handoff behavior explicitly. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log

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
| 6 | Publish a complete current set on each revision and reuse unchanged cards. Carry the collection through handoff. | A reader can still find current screens after a partial revision or a move to another hub. | review-round-1 |

## Spec

### Compatibility and publication

- Update the designer result contract to include a nonempty ordered manifest of the complete set, using the artifact name, title and dimensions for each screen. A revision keeps unchanged screens in that manifest using their exact existing entries in the intended order. The lead briefs a replacement designer with the last accepted set. Removing a screen requires explicit direction in the revision brief and is reflected by omitting it from the complete manifest. Keep the human-readable result summary. Store the manifest in the result card and expose the ID in the lead's live notice and in restart context. A successful result from the thread's designer supplies the publication ID, and publishing it consumes the saved manifest. On restart, compare saved successful results with accepted publication IDs and publish an unaccepted result for the active mockup assignment using its saved manifest and same ID before asking for agreement. Previously issued result cards without a manifest keep the standalone path.
- The lead publishes through a synchronous, lead-only card operation. Check that the source result belongs to this thread, has the mockups task and succeeded, and was authored by a designer started by this thread's lead. The operation acknowledges only a committed hub update. On an unavailable or uncertain response the machine does not spool the publication, the CLI reports that it could not confirm acceptance, and the lead retries the same result ID before asking for review. Return the original receipt for a repeated accepted ID, even after restart. Assign version order when accepted. Store the entire version in one thread state update. An invalid request leaves the gallery and version history untouched.
- For each new file verify the regular HTML file and the size ceiling of 2 MiB in the actual primary worktree being published. Reuse the preview's resolved-path rules. The plan and artifacts directory must resolve under that checkout's `docs/plans/<slug>/artifacts/`, and a file must resolve to a direct child of that actual directory. Apply the existing dimension limits. Enforce the check at the authoritative machine or hub boundary using trusted session checkout metadata, including for calls that skip the CLI. Check all new files before persisting any part of a version. Reject duplicate file paths in one manifest and conflicting metadata for a previously published path. Reuse the original artifact card ID and body for an unchanged entry. Each publication stores an ordered list of member IDs independently of other versions so a screen can appear in several versions with the same identity.
- Both standalone `artifact` and legacy `diagram` cards qualify when their format is `mockup`. Standalone mockups form one unversioned history entry in chat order, labeled “Earlier mockups” once explicit versions exist. A later old-format post joins that entry. Never guess boundaries from filenames or timestamps. Keep individual cards addressable by ID for old picture links, Files, archived threads, and direct card navigation. Paired image cards, non-mockup diagrams, forms and other artifacts keep their presentation.
- Project one gallery row in the ordered timeline before slicing chat pages. Anchor it to the first eligible mockup row's position and use its stable row key. Suppress other mockup rows in the display only. Return gallery order and membership independently of the loaded page, using references to individual cards. A direct target for a member maps to the gallery row and selects that member. When the same member belongs to multiple versions, select the newest containing it. Apply this to both compact and fallback rendering. Keep late arrivals compatible with existing cursor and revision behavior.
- In a standard handoff, carry an optional structured gallery payload with just the mockup card fields and IDs needed to render and link them, and the ordered version membership. Validate it as untrusted input, including path shapes, matching plan, unique IDs, limits, and references to the exported members. Keep old exports without a payload readable. Fresh import and advance install the incoming gallery under the existing handoff operation, preserve member IDs and avoid duplicates on retry. Render its single row at the handoff boundary on the destination even though imported historical chat comes before the current chat window. Keep other card history and import behavior unchanged. A transferred artifact is read from the destination checkout using the same validated file routes. Archive retains the gallery and allows read-only use through the existing archived artifact routes.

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
- Cover the synchronous relay and pre-acceptance file checks, including lost acceptance, no queued receipt, a symlink escaping the preview directory and an invalid item among valid items. From the repo root run `node --test machine/test/service.test.js machine/test/name-guard.test.js`.
- Cover fresh import, advance, operation retry, existing handoff files, malformed gallery payload, membership and member-ID preservation. Run `npm --prefix viewer test -- test/app-handoff.test.js test/app-handoff-import.test.js test/app-handoff-ops.test.js test/app-handoff-restart.test.js`.
- Extend browser coverage for empty-to-published state, the old gallery outside the loaded chat page, keyboard and phone controls, revision arrival without a selection or focus reset, legacy links and spot drafts across screen switches. Run `npm --prefix viewer run test:browser -- app-mockups.spec.js app-chat-stability.spec.js app-files.spec.js app-pictures.spec.js app-spot-comment.spec.js app-picture-zoom.spec.js`. Phone and scrolling coverage belongs in the Firefox allowlist.
- Update the lead protocol, the card contract and the relevant guide entries and index links together. Check that the documented operation and browser controls match the exercised paths.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | Put the gallery outside the newest chat page, open an earlier-only member from its card link, and focus a gallery control. Publish a new version during polling. The picked member and control focus remain. Opening Mockups from the header then selects the new version's first screen and focuses the gallery heading. | review-round-1 |

## Review Rounds
### Round 1 — 2026-12-07

**Lanes:** intent GPT (gpt-6.2-sol), mechanics GPT (gpt-6.2-sol), cross-family: no.

**Input:** `a7238b919`. **Outcome:** unclean.

**Changed since:** n/a (initial whole-Spec review).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent and mechanics | Major | A partial revision can hide unchanged screens from the latest version. | Upheld, major. The designer reports revised files as new versions (`protocol/app/designer.md:29–45`), while the original Spec treats each publication list as the whole replacement. | A complete ordered manifest keeps unchanged entries and their existing IDs. |
| Intent | Major | Older standalone diagram mockups may be excluded from the gallery. | Upheld, major. `viewer/pages/thread.js:3267–3283` renders both card kinds as mockups when their format matches. | Both standalone card kinds qualify. |
| Intent and mechanics | Minor and major | Standard handoff drops gallery continuity. | Upheld, major. A handoff exports artifact titles as history, then creates a thread with an empty card list. Advance cuts the older rows (`viewer/app/handoff.js:68,91–103`, `viewer/app/handoff-ops.js:105–114,157–164`, `viewer/app/compact.js:80–83`). | Carry and validate structured gallery data and restore on fresh import and advance. |
| Mechanics | Major | A replacement lead cannot safely recover an unpublished designer result. | Upheld, major. The result notice generally omits the ID, and restart sees stored cards (`viewer/app/cards.js:691–699`, `viewer/app/threads.js:332–351`). | Keep the manifest on the result, use its ID for publication and compare accepted IDs on restart. |
| Mechanics | Major | A queued receipt can lead to asking for agreement before the gallery is visible. | Upheld, major. The normal relay returns 202 for spooled cards (`machine/service.js:4816–4827`). | Use confirmed synchronous acceptance and retry by result ID. |
| Mechanics | Major | A file accepted at publication can be rejected by the preview's containment check. | Upheld, major. The current CLI stat and preview realpath checks differ (`viewer/app/card.js:515–520`, `viewer/server.js:1719–1732`). | Validate each new file at the authoritative boundary against the same primary checkout and directory rules. |
| Mechanics | Minor | Validation omits the machine name guard. | Upheld, minor. The picker selects it for viewer app and page changes (`test-support/test-map.json:160–172`). | Name the targeted command. |
| Mechanics | Minor | Focus and selection on an older member need a check during arrival of a new version. | Check once built. The expected behavior is in the Spec but depends on the actual DOM and polling behavior. | Row 1 in Check Once Built. |

### Round 2 — 2026-12-07

**Lanes:** intent GPT (gpt-6.2-sol), mechanics GPT (gpt-6.2-sol), cross-family: no.

**Input:** `2cc4dfb8f`. **State:** reserved.

**Changed since Round 1:** Complete ordered manifests with retained screen IDs and restart recovery, synchronous batch acceptance and preview path validation, explicit legacy eligibility and handoff continuity, and targeted validation additions.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | Major | A partial revision cannot carry forward an unchanged legacy screen in `graphs/`. | Upheld, major. The manifest only names canonical artifacts while `viewer/pages/diagram.js:13–26` still serves legacy cards from their original directory. | Add a manifest entry that reuses an existing gallery member by ID and resolves through its existing card. |
| Intent | Major | Advancing on a pre-upgrade handoff can hide mockups already on the destination. | Upheld, major. Standard advance retires the local cards and the compact view excludes pre-import rows (`viewer/app/handoff-ops.js:105–114`, `viewer/app/compact.js:80–83`). | Preserve the local gallery on advance when the incoming export has no gallery payload. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log

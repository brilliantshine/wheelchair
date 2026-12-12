---
slug: mockups-popup
status: ready-for-review
created: 2026-12-11
---

# View and comment on mockups in one popup

**Idea:** [IDEA.md](IDEA.md)

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough planning. | Cover normal interaction and regression scenarios in one change. | user |
| 2 | Confirm the scope in IDEA.md. | The popup is where Collin wants to inspect and comment on mockups. | user |
| 3 | Use the existing Mockups dialog with a full-size viewer inside it. | The dialog already owns version and screen selection, history, and return to chat. | defaulted |
| 4 | Use the same popup for mockups outside the current gallery. | Opening a historical screen or a standalone mockup must still show the exact artifact that was picked. | defaulted |
| 5 | Use ordinary scrolling to move around the mockup. | This gives scrolling a distinct job alongside drag-to-pan and pinch or button zoom. | defaulted |
| 6 | Approve the desktop and phone screens in the frozen set recorded under Log. | Collin approved the exact layout proposal. | user |

## Spec

### Mockups

| Path | Screen | Size |
|------|--------|------|
| `artifacts/mockup-popup-desktop-dark-v2.html` | Desktop dark, wide mockup at fit | 1440 × 900 |
| `artifacts/mockup-popup-phone-light.html` | Phone light, zoomed with a spot comment | 390 × 844 |

### Opening and selection

- Use one Mockups popup. The thread header opens the usual gallery selection. A mockup’s Open full size opens its exact original artifact in that popup with its known version and group context. Cover the gallery, designer replies, approval groups, legacy cards, the mockup side of comparisons and image pairs, and mockup files in the thread. A standalone mockup can appear alone when there is no applicable gallery group. Use the source card and explicit version to resolve identity, never a screen title or the latest version as a substitute. Keep old deep links and direct picture URLs usable. Remove the popup’s own Open full size control.
- Preserve access to version history and files, existing exports, and disabled or unavailable states. Closing restores the prior reading position and focus to the invoking control when possible. An Open full size action from the phone Files sheet opens the popup and returns to the same Files entry when closed. With a desktop aside open, keep it mounted and inert behind the popup, preserve its draft, and restore focus to the originating chat control when the popup closes. Legacy picture pages and non-mockup artifact routes retain their current behavior, including scroll-to-zoom on picture pages that have it.

### Layout, viewing, and comments

- Center the dialog in the usable viewport and let the viewing area take the available space on desktop and phone. Use the app theme for the surrounding surface and preserve the original design colors and dimensions. Keep essential controls reachable at narrow widths, when resizing, and with the phone keyboard open. Exact layout comes from the agreed mockups.
- Render the original sandboxed HTML at its declared dimensions. Support fit, actual size, zoom, and drag-to-pan within the viewer. In the popup, ordinary wheel or trackpad scrolling moves the view along the input axes; pinch and explicit zoom controls zoom. Support touch pan and keyboard zoom, fit, and panning when focus is in the viewer. Browser pinch events over the viewer may zoom the content. Keep wheel scrolling inside the open dialog from moving the thread behind it. Preserve the original HTML route and sandbox. Reuse the current picture viewport and spot-comment logic where they fit, and scope their listeners and cleanup to the active viewer, including screen changes, closing, and reopening. Give the preview and the controls an accessible name and maintain dialog focus and Escape behavior.
- Let the user place a point or drag an area with the existing spot-comment controls. In normal viewing, one-pointer drag pans. In spot mode, tap or click places a point and drag marks an area. Keep scrolling and pinch available while placing a comment, and support Space-drag to pan on desktop in spot mode. An interrupted drag, a pan or a pinch must not leave an accidental mark. The mark remains attached to the original pixel coordinates across zoom, pan, and resize. Preserve drafts by exact mockup identity when switching screens or closing and reopening. Keep the draft on send failure. Send the existing comment format naming the correct file and original coordinates.
- Keep the open viewer, chosen version, scroll and zoom position, and draft stable across normal thread polls. Reset viewport state when choosing a different original. Show a clear unavailable state when the chosen artifact stops being accessible.

### Validation

- Run `npm --prefix viewer run test:browser -- app-mockups.spec.js app-picture-zoom.spec.js app-spot-comment.spec.js app-pictures.spec.js app-chat-stability.spec.js` for markup, responsive layout, routing, viewport gestures, and spot-comment regression coverage in the configured Chromium and Firefox projects. Cover a mockup larger than the viewing area, both theme families, an older version and a standalone mockup, touch and mouse interactions, sending after zoom and pan, and restoring focus after closing. Cover poll stability with a zoomed or panned mockup and an active comment draft, and exercise layout with the phone keyboard open.
- Update the mockup instructions in `docs/guide/asides-diagrams-mockups.md` and the matching entry and source references in `docs/guide/README.md` where affected. Update the viewer router if file ownership changes.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-11

**Lanes:** Intent (Claude Opus 5.5), mechanics (GPT-6.2 Sol). Cross-family: yes.

**Input:** `aee67f2e6829afc4b611617361bf788cec1b442a`. **State:** reserved.

**Changed since Round N-1:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Shared wheel handler could alter direct picture and screenshot behavior. | upheld | Specify that scroll-to-pan is for the popup, with legacy picture behavior preserved. |
| Intent | minor | The popup’s own Open full size control needs an explicit disposition. | upheld | Remove the redundant control inside the popup. |
| Intent | minor | The open-aside and Files guards could prevent mockup links from opening. | upheld | Define the modal and focus behavior for both entry points. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log

Decision 6 approved question `8bb51cff-1ff3-4f40-b7c5-0cdb33eae38a`, group `ga-b8ac0929-93f0-4d7a-a30d-ece9074a9054`, version `gv-0582ed4c-df13-4c08-a6c3-905a1f316b86`. Frozen screens in order:

| Card | Path | Screen | Size |
|------|------|--------|------|
| `bad4bd14-269f-43fe-87ca-63090ac8bcc7` | `docs/plans/mockups-popup/artifacts/mockup-popup-desktop-dark-v2.html` | Mockups dialog, desktop dark, wide mockup at fit | 1440 × 900 |
| `f7aa757e-75ee-4eca-a7f4-b176eb724183` | `docs/plans/mockups-popup/artifacts/mockup-popup-phone-light.html` | Mockups dialog, phone light, zoomed with spot comment | 390 × 844 |

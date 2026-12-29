---
slug: mockups-canvas
status: verifying
created: 2026-12-28
---

# See mockups side by side

**Idea:** `IDEA.md`. Current behaviour: `MAP.md`.

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | A link in a mockup can replace the frame's page with another one (MAP, Security and interaction) | How to keep jumps within a mockup working while links that leave it do nothing, in Chromium and Firefox | no | Settled: Spec 5, tested in both browsers |
| 2 | Built vs mockup rows that are not on the loaded chat page are missing from page data (MAP, Comparison data) | Where the popup gets the built picture that matches a gallery mockup, and what happens when several match | no | Settled: Spec 7, `gallery_built` |
| 3 | The viewer holds one mounted mockup, one timer and one load (MAP, Viewport) | How many mockups can be shown at once without slowing a phone, and which are loaded | no | Settled: Spec 6, four loads at a time, near the visible area |
| 4 | thread.js, thread.css and other files over 1,000 lines may not grow | New code goes in new files; what must move out of thread.js and thread.css | no | Settled: Spec 10 |
| 5 | The unavailable text colour relies on the light background | Theme colours for that text once the background changes | no | Settled: Spec 8, `--ink-2` |
| 6 | "Split up giant code files and add linting" (fe85c7628f70) may touch the same page files | Asked its lead whether it is splitting thread.js or thread.css | no | Settled: decision 9 |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan thoroughly | Collin's choice on the planning card | user |
| 2 | Scripts stay blocked in mockups; links, hover and simple controls are what the full view enables | In the confirmed IDEA.md | user |
| 3 | Clicking a small mockup preview in the chat opens that mockup in the full view; the preview itself no longer takes clicks | Things in the preview are too small to hit (card 84276bad-ba95-4e4d-d415-fbc0ec46b3e8) | user |
| 4 | On a computer, all screens show on a pan and zoom canvas, in rows. The sideways-scrolling row is dropped there; a phone keeps the sideways swipe | The whole set is visible at once (card c729b477-569a-e7a6-7289-73e6a4484972) | user |
| 5 | The mockups are agreed. Question d8cbf385-68c3-4604-b02a-c454af3287ec, group ga-f002e47b-ba4d-47b6-8be4-a3cb476396fc. Files, in order, all under docs/plans/mockups-canvas/artifacts/: mockup-all-canvas-v2.html "All screens on a canvas" 1440x900 (a01da065-ad3b-4b4b-b088-bc5d9c14e3f4); mockup-all-phone.html "All screens on a phone" 390x844 (35c857ce-21e6-4a76-a42b-2766046486dd); mockup-one-use-v2.html "One screen with use mode" 1440x900 (6c446a1d-f673-4407-a17f-465ffd461444); mockup-split-desktop-v3.html "Built and mockup side by side" 1440x900 (5bf71024-bb2a-4be2-80ff-f72d66f640c2); mockup-split-phone-v2.html "Built and mockup on a phone" 390x844 (7339f43f-f1a9-4e2e-b51f-459a9a20d7a2); mockup-cards-dark-v5.html "Chat cards in dark theme" 900x1100 (abbed164-f5bc-41a8-8bc7-ce625f6cc770); mockup-cards-light-v5.html "Chat cards in light theme" 900x1100 (0235ceae-359a-4c1c-89c4-a919eb7c25a9) | Collin in chat (message 879ee275-8fc9-4019-8388-357530fc134c): "all the designs in the current mockup are good to me" | user |
| 6 | In the Approve mockups card, Open full size and the approve/change buttons share one line: Open full size on the left, the answers on the right. When the card is too narrow they wrap | Collin asked for it in the same message. Today they are two separate rows (viewer/pages/thread.css:1095,1105) | idea-change |
| 7 | A mockup opened in the full view starts in Use it; Move is one press away and zoom buttons work in both | It opens fitted, so dragging is rarely needed first (card ff6ce53f-62ff-64ee-4fc0-79167504aad2) | user |
| 8 | The thread header's Mockups button opens All screens; opening a particular mockup from the chat opens One screen on it. A set with one mockup always opens on One screen | The header button is about the set, a card is about one screen (card 68aa80fe-f887-dd38-ba8d-d629be532792) | user |
| 9 | Overlap with fe85c7628f70: keep the plan as it is. New code goes in new files; the later behaviour-free split of thread.js (shared work, not started by that thread) stays with that thread and starts from this version if this merges first (overlap card 4a562e49-1afe-b164-757d-346d1524aaf6) | Nothing to untangle if this merges first | user |
| 10 | The built vs mockup card's pictures open the split view; Open Built and Open Mockup still open one side | Pressing a pair to compare it is what the split is for; follows decisions 3 and 8 | defaulted |
| 11 | Links that leave a mockup look like links but do nothing; jumps inside it work | Tested 2026-12-29: an ordinary link replaces the mockup with another page | defaulted |
| 12 | The canvas reuses the popup's zoom and pan code, with a computed arrangement | Dragging, pinch and keys already work there; a separate scrolling area would need them written again | defaulted |
| 13 | A gallery screen matches a built picture only by its exact card id; newest wins | Names and files can repeat across versions | defaulted |
| 14 | Open this version on a reply opens All screens | It names a set, like the header button | defaulted |
| 15 | The separate picture page keeps its behaviour | It is only reached in a new tab or by direct link | defaulted |
| 16 | A single screen opened from Files, a mockup card or a link brings its whole gallery version along when one holds it | IDEA.md wants the set visible from the popup; found in review | review-round-1 |

## Spec

### 1. What changes

The Mockups popup gains three views of its set, chosen with one switch: **One screen**, **All screens** and **Built vs mockup**. One screen gains a **Move / Use it** switch. Chat previews become plain pictures that open the popup. The area behind previews follows the theme. The approval card's buttons share one line. Current behaviour is in `MAP.md`; whatever this Spec does not mention stays as it is.

In short: the header button opens every screen, a preview in the chat opens that one screen, and a built vs mockup picture opens the pair. From there the switch moves between the three.

```mermaid
flowchart TD
  A[Mockups button at the top] --> B[All screens on a canvas]
  C[Mockup preview in the chat] --> D[One screen, ready to use]
  E[Built vs mockup picture in the chat] --> F[Built and mockup side by side]
  B -- pick a screen --> D
  D -- switch --> B
  D -- switch, if something is built --> F
  F -- switch --> D
```

### 2. Mockups

The look is these agreed files, all in `docs/plans/mockups-canvas/artifacts/`. Sample content and the 78% figure are filler; the real zoom level shows the true scale of the picture.

| File | Screen and state | Size |
|---|---|---|
| `mockup-all-canvas-v2.html` | All screens on a canvas, desktop | 1440x900 |
| `mockup-all-phone.html` | All screens on a phone | 390x844 |
| `mockup-one-use-v2.html` | One screen with Use it on, desktop | 1440x900 |
| `mockup-split-desktop-v3.html` | Built and mockup side by side, desktop | 1440x900 |
| `mockup-split-phone-v2.html` | Built and mockup side by side, phone | 390x844 |
| `mockup-cards-dark-v5.html` | Chat cards, dark theme | 900x1100 |
| `mockup-cards-light-v5.html` | Chat cards, light theme | 900x1100 |

At 1100px wide the One screen toolbar keeps Prev, name, Next and the view switch on its first row, and zoom, Move / Use it and Comment on a spot wrap together to a second. On a phone (599px and under) the rows are: view switch; picker and zoom; then Move / Use it (One screen only) and the comment button (One screen and Built vs mockup).

### 3. Views and what opens where

- The switch is a labelled group of buttons with `aria-pressed`. **All screens** is offered when the set has two or more screens. **Built vs mockup** is offered when the selected screen has a built picture (section 7), and stays while that view is open. With only One screen on offer the switch is hidden.
- Opening view:

| Opened from | View |
|---|---|
| The thread header's Mockups button, or a bare `#mockups` link | All screens, first screen selected |
| Open this version on a designer reply | All screens of that version, first screen selected |
| Open full size, a preview picture, a Files entry, or a link naming a screen | One screen, on that screen |
| Either picture in a built vs mockup card, when both sides are available | Built vs mockup, on that entry |
| Open Mockup in that card, or the mockup picture when the built side is unavailable | One screen, on that entry |

- When a Files entry, a mockup card or a link names one screen, the set is the current gallery version if it holds that screen, otherwise the newest version that does, with exactly that screen selected. Only a screen that no version holds opens as a set of its own.
- A set with one screen always opens on One screen, except from a built vs mockup picture as above.
- Changing version in Version history keeps the view when the new version offers it, and otherwise uses One screen. Picking a screen in the rail, the phone picker, or with Prev and Next keeps the view. Prev and Next are hidden in All screens.
- A poll never changes the view, the selection, the zoom or a loaded picture. The one exception: if a poll leaves one screen in the set while All screens is open, it becomes One screen on that screen. A selected screen that a poll drops from the set keeps its place, marked unavailable, as today, in All screens too; it still counts as one of the set's screens.
- The Files panel's downloads act on the selected screen in every view, and are disabled when it is unavailable.
- Escape, Tab order, closing, returning to the chat position and focus return keep today's rules.

### 4. One screen: Move and Use it

- The popup opens in **Use it**. The choice holds while the popup is open, across screens and views, and is not saved.
- **Move** is today's behaviour: drag, wheel and pinch act on the picture, and the mockup receives nothing.
- In **Use it** the mockup receives pointer and keyboard input: links, hover, open and close sections, and simple controls. Zoom buttons work in both. Dragging or scrolling on the empty canvas around the picture still moves it. Over the picture, wheel, drag and pinch belong to the mockup and do not move or zoom it.
- The hint reads "Use links and simple controls · scripts do not run" in Use it, and today's text in Move.
- The mockup joins the Tab order only in Use it. While focus is inside a mockup, keys including Escape go to the mockup; clicking anywhere outside it returns them. The rail's key help says so in Use it: "Click outside the mockup first, then Esc closes."
- While a spot comment is open the mockup receives nothing and drag and pinch behave as they do today for comments. The Move / Use it switch is disabled until the comment is sent or cancelled, then the earlier choice applies. Starting a comment does not reload the mockup, so an opened section stays open and can be commented on.
- Selecting another screen, or leaving and returning to One screen, loads the mockup fresh.

### 5. Safe interactive mockups

Every mockup drawn in the popup, in all three views, comes from its existing download address (`htmlHref`), which already returns inert HTML carrying a restrictive content policy and no refresh tag (`viewer/app/html-download.js`). It is prepared in the browser and drawn with `srcdoc` in an iframe with an empty `sandbox`. No route, response header or sandbox permission changes.

Preparation parses the HTML with `DOMParser`, without running it, and:

- rewrites a link whose address starts with `#` to `about:srcdoc#…`, so jumps and `:target` panels work inside the mockup;
- rewrites every other link address (`a`, `area` and SVG `a`, `href` and `xlink:href`) to `javascript:void 0`, which cannot run in the locked frame, so the link keeps its look, hover and keyboard focus, and clicking it changes nothing, including a panel already opened by a jump;
- removes `target`, `ping` and `download` from links;
- adds `html{touch-action:pan-x pan-y}`, so a pinch on the mockup does not zoom the whole page;
- keeps the document's standards or quirks mode when writing it back out.

Checked 2026-12-29 in Chromium and Firefox with an empty sandbox: an ordinary link replaces the frame's page, `#id` in a `srcdoc` frame goes to the parent page's address, `about:srcdoc#id` jumps and matches `:target` correctly, and `javascript:void 0` does nothing on a click, Ctrl click or middle click while an open `:target` panel stays open.

Loading has one path for all originals. The first load answers: success draws it; 404 or 410 means gone; anything else shows "Mockup unavailable. Please try again." with Retry, except that an original already confirmed gone in this page stays gone, with its draft shown read-only, until a load of that same original succeeds. This replaces the older rule that drew a frame from the address after an unclear first answer. The 15 second re-check of the mounted original, the unavailable state and keeping an unsent draft on a gone original stay as they are. Code that only served the address-drawn frame is removed.

### 6. All screens

- **Arrangement, 600px and wider:** screens flow in set order into rows, left to right, at one shared scale. The scale is the largest, up to 100%, at which the whole set fits the canvas, and never below 12%; past that the set continues below and is reached by moving. Each screen has a slot at least 130px wide, its name and size above and **Open screen** (44px high) below, with 28px between slots and 24px between rows. Bottom edges in a row line up.
- **Arrangement, 599px and under:** one row. Each screen has its own scale, up to 100%, to fit 78% of the canvas width and the free height, so part of the next one shows.
- **Fit** is that arrangement and is the furthest out you can zoom. Zoom in reaches 400% of a screen's true size. The level shows the shared scale, or the selected screen's scale on a phone. 100% is offered on wide screens only. Names, sizes and buttons keep their size on screen at every zoom.
- **Moving:** drag, wheel, pinch, arrow keys and zoom keys work as in Move. The set cannot be dragged past its edges, and stays centered along a direction in which it fits. On a phone at Fit, letting go of a drag settles on the nearest screen in the drag's direction, at once when reduced motion is set.
- **Selecting:** the selected screen has the outline and the "Selected" mark. A pick in the rail or picker selects a screen and brings it into view. Pressing a picture or its Open screen button opens it in One screen. A drag never counts as a press. A double click on empty canvas returns to Fit.
- Pictures here are not interactive and take no spot comments. The comment button is hidden. Unsent drafts are kept and reappear in One screen.
- **Loading:** a screen loads when it is within 200px of the visible canvas, at most four at a time, and then stays loaded until the view, version or popup changes. Each has its own loading text, "Mockup unavailable" with Retry after a failed load, and "This screen is no longer available" when gone, without affecting the others. There are no re-check timers in this view; a poll that reports a screen gone marks it.
- Resizing recomputes the arrangement without reloading pictures. Entering the view always starts at Fit with the selected screen in view.

### 7. Built vs mockup

- **Which built picture:** a pure server function takes the public comparison rows and the gallery and returns, for each gallery screen, the newest entry whose built picture is available and whose `mockup.member` is that screen's card id, after the gallery's aliases. Newest is by the row's time, then its sequence and order; within one row the first listed entry wins. On an archived thread a built picture counts as available only if the thread's `kept_files` holds its file, the same rule the picture's address follows, and this is applied before choosing the newest. Title or file name alone never makes a match. The chat response carries it as a top-level `gallery_built` map, `{ <card id>: { group, entry, card, width?, height? } }`, in both the full and compact forms, so it does not depend on which chat page is loaded. It is not part of the gallery object, so it does not disturb compact paging. The field is absent when there are no matches.
- For a popup opened from a comparison card, the built side is that entry's own picture, and the set is that card's entries in order. An older image card with a mockup uses its own picture. In every case a picture removed by archiving counts as not available.
- **Layout:** Built left, Mockup right, equal halves at every width, each labelled. The built picture is drawn at the mockup's width, and both are aligned at the top. With no mockup, it is drawn at its own natural width and Fit fits it alone.
- **Linked movement:** one set of zoom controls. Zooming, moving, Fit and 100% on either side apply to both at once.
- The mockup side is not interactive here and Move / Use it is hidden. **Comment on mockup** places a comment on the mockup side only, with today's text, coordinates and draft.
- If the screen picked while in this view has no built picture, the left half says "Nothing built to compare yet." and the right half still shows the mockup. An entry without a mockup says "No mockup for this screen." on the right. A failed picture shows its message and Retry in its own half.

### 8. Chat cards

- Every mockup preview in a chat card is a picture: the mockup inside receives no pointer or keyboard input. Pressing it does what that card's Open full size link does, including opening the picture page on a modified or middle click. It is not an extra Tab stop; the link stays the keyboard's way in. Where there is no Open full size link, pressing does nothing. While a spot comment is open on the preview, presses go to the comment.
- In a built vs mockup card, pressing either picture follows the table in section 3. When the entry has no available mockup, the built picture opens the image popup as today. Open Built still opens the image popup.
- The area behind previews (`.mg-stage`, including comparison halves) uses `--panel-3`. The preview's edge is `color-mix(in srgb, var(--dim) 60%, var(--panel-3))`, close to the agreed files in both themes, including in comparison cards, so dark and white mockups both keep a visible edge. Text there (`.mg-unavailable`) uses `--ink-2`. No fixed light colour remains in these rules. A mockup's own page keeps its white default.
- In the Approve mockups card, Open full size sits at the left of the line that holds the approve and change buttons at the right. When they do not fit they wrap, Open full size first. When there is no Open full size the answers stay as today.

### 9. Owners

| Rule or state | Owner | Callers |
|---|---|---|
| Preparing a mockup's HTML and its first load | `viewer/pages/mockup-html.js` (new) | `mockup-popup.js`, `mockup-board.js` |
| Arrangement of screens (pure) | `viewer/pages/mockup-layout.js` (new) | `mockup-board.js` |
| The All screens canvas: tiles, loading limit, settling | `viewer/pages/mockup-board.js` (new) | `mockup-views.js` |
| The current view, which views are offered, Move or Use it, the split view and its built picture | `viewer/pages/mockup-views.js` (new) | the popup code in `thread.js` |
| One original, its comment, re-check and gone state | `viewer/pages/mockup-popup.js` | `mockup-views.js` |
| Zoom, pan, bounds and setting a view from outside | `viewer/pages/picture-viewport.js` | `mockup-popup.js`, `mockup-board.js`, `mockup-views.js`, and today's picture page and image popup |
| Built picture per gallery screen | `viewer/app/gallery-built.js` (new) | `chat.js`, passed through by `compact.js` |
| Popup frame, set, selection, history, closing | `viewer/pages/thread.js` | unchanged |
| Styles for the new views | `viewer/pages/mockup-views.css` (new) | `thread.html` |

`thread.js` passes the set, the selection and callbacks to `mockup-views.js` and holds no view rules. New viewport options default to today's behaviour, so the picture page and image popup do not change.

### 10. Limits from the repo's rules

- `thread.js`, `thread.css`, `app-mockups.spec.js` and `app-picture-zoom.spec.js` are over 1,000 lines and may not grow, and functions over 200 lines may not grow. New code goes in the new files. Room for the wiring in `thread.js` comes from moving popup drawing helpers it replaces (such as `popupScreen`, `showSelected`, `paintFilesView`) into the new modules. Nothing unrelated moves. No entry is added to `size-approvals.json`.
- Update `viewer/AGENTS.md` for the new files, `viewer/app/API.md` for `gallery_built`, `test-support/test-map.json` for the new page files, and the mockup answers in `docs/guide/asides-diagrams-mockups.md` with its index line, including `Source:` lines that move.

### 11. Not included

- Scripts, form sending or outside links in mockups.
- The separate picture page (`/wheelchair/app/picture`) and mockups in the conversation pop-up: unchanged.
- Saving the view, zoom or Move / Use it choice between openings.
- Comments, dragging to rearrange, or notes on the canvas. Comments on the built side.

### 12. Validation

Extend existing files where they are not frozen. Test at the lightest layer that proves the behaviour.

| Covers | Test | Command |
|---|---|---|
| 6 arrangement: order, largest scale, 12% floor, slot width, phone scales | `viewer/test/mockup-layout.test.js` (new, Node) | `npm --prefix viewer test -- test/mockup-layout.test.js` |
| 7 matching: exact id, alias, newest, unavailable, retracted, removed by archiving with an older one kept, two entries for one mockup, no match; present in full and compact on an unloaded page | `viewer/test/app-comparisons.test.js` | `npm --prefix viewer test -- test/app-comparisons.test.js` |
| 3 opening views; 4 modes, comment while using, Tab; 5 links in both browsers; 6 opening, moving, load limit, retry; 7 linked movement, comment, missing sides; 8 previews, theme colours, approval line | `viewer/test/app-mockup-views.spec.js` (new; tag the link and gesture tests `@firefox`) | `npm --prefix viewer run test:browser -- app-mockup-views.spec.js` |
| Unchanged popup, comments, zoom, downloads, chat | existing specs | `npm --prefix viewer run test:browser -- app-mockups.spec.js app-spot-comment.spec.js app-picture-zoom.spec.js app-mockup-png.spec.js app-chat-stability.spec.js app-screenshot-view.spec.js` |
| Gallery, compact and handoff data | existing Node tests | `npm --prefix viewer test -- test/app-gallery.test.js test/app-chat.test.js test/app-mockup-access.test.js` |
| Size, lint and layout of the repo | code checks | `node test-support/code-checks.js` |

Existing assertions change only where this Spec changes the behaviour: the header button's opening view, the popup iframe using `srcdoc` rather than an address, the unclear first load, and the default mode for tests that drag on the picture.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Ctrl and wheel over a mockup in Use it zooms the browser page | The mockup's frame receives it and the page cannot; Move and the zoom buttons work | planning |
| A mockup taller than its declared size can shift after a jump link, so a comment placed then has shifted coordinates | Needs an oversized mockup, a jump link and a comment together; picking the screen again resets it | planning |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | Open a mockup whose HTML has a script, a refresh tag and an outside image, in Chromium and Firefox. Preparing and drawing it requests nothing from outside, runs no script, and the frame stays on the mockup | 1 |
| 2 | Share a comparison that matches a gallery screen, load a chat page that no longer holds its row, and open Built vs mockup from the gallery. That exact built picture shows beside that screen | 1 |
| 3 | In All screens, hold one screen's download, withdraw that screen while another is selected, then release the download. The withdrawn screen stays unavailable; the selection and zoom do not move | 1 |
| 4 | In All screens, select another screen and download HTML and PNG: both are that screen. Select a comparison entry with no mockup: both are disabled | 1 |

## Review Rounds

### Round 1 — 2026-12-29

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `5ee4de4a9b4466545122c6ede3dda5085c90a7c2`. **Outcome:** clean.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Files and mockup cards open a set of one, so All screens is missing | upheld | Section 3; decision 16 |
| intent | minor | `--line-2` edge is fainter than the agreed files | upheld | Section 8 |
| mechanics | blocking | A picture removed by archiving can hide an older one that still works | downgraded to minor | Only on an archived thread whose newest picture was not kept; worst case the split view is missing or says unavailable. Fixed in section 7 |
| mechanics | major | First-load Retry rule against the known-gone rule | downgraded to minor | Section 5 already kept gone originals as they are and the existing test in section 12 checks it. Exception now written out |
| mechanics | major | Shrinking to one screen against keeping the selection | downgraded to minor | The specific rule already read as the exception; nothing is lost. Both cases now written out in section 3 |
| mechanics | minor | A blocked link clears an open panel | upheld | Section 5, tested in both browsers |
| mechanics | minor | No reference width without a mockup | upheld | Section 7 |
| mechanics | minor | No tie-break inside one row | upheld | Section 7 |
| mechanics | minor | Safe loading of hostile HTML | check-once-built | Row 1 |
| mechanics | minor | Off-page built picture, end to end | check-once-built | Row 2 |
| mechanics | minor | Late download of a withdrawn screen | check-once-built | Row 3 |
| mechanics | minor | Downloads follow the selection | check-once-built | Row 4 |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Say which built picture belongs to each gallery screen (`gallery_built`) | viewer/app/gallery-built.js, chat.js, compact.js, API.md, app-comparisons.test.js | standard / gpt-6.1-terra | wc-b18d90c3cfa7-worker | app-comparisons, app-gallery, app-chat, app-mockup-access tests; check row 2 (data) | done |
| T2 | Prepare safe usable mockup HTML and the arrangement maths; add the new files to the page | mockup-html.js, mockup-layout.js, skeletons, thread.html, their tests | standard / gpt-6.1-terra | wc-b18d90c3cfa7-worker-2 | mockup-layout test, app-mockup-html spec; check row 1 | done |
| T3 | New options for the shared zoom and pan view | picture-viewport.js, app-mockup-board.spec.js | standard / gpt-6.1-terra | wc-b18d90c3cfa7-worker-3 | app-mockup-board, app-picture-zoom, app-screenshot-view, app-spot-comment specs | done |
| T4 | Chat previews open the popup, theme background, approval buttons on one line | thread.js card drawing, thread.css card rules, diagram.js, app-mockup-views.spec.js | standard / gpt-6.1-terra | wc-b18d90c3cfa7-worker-6 | app-mockup-views, app-mockups, app-spot-comment, app-chat-stability, app-screenshot-view specs | done |
| T5 | The All screens canvas | mockup-board.js, board section of mockup-views.css, app-mockup-board.spec.js | standard, effort high (raised once: first try came back unfinished with faults) / gpt-6.1-terra | wc-b18d90c3cfa7-worker-7 | app-mockup-board spec; check row 3 (loading) | done |
| T6 | One screen: Move and Use it, safe loading, and the view switch | mockup-popup.js, mockup-views.js, popup code in thread.js, popup specs | standard, effort high (raised once: first try stopped unfinished) / gpt-6.1-terra | wc-b18d90c3cfa7-worker-10 | app-mockup-views, app-mockups, app-spot-comment, app-picture-zoom, app-mockup-png specs; check row 1 (popup) | done |
| T7 | All screens in the popup, and what opens where | mockup-views.js, popup code in thread.js, popup specs | standard / gpt-6.1-terra | wc-b18d90c3cfa7-worker-11 | same specs; check rows 3 and 4 | done |
| T8 | Built vs mockup side by side, for a gallery set | mockup-split.js, mockup-views.js, mockup-popup.js, popup code in thread.js, split spec | standard, effort high (raised once: first try stopped early) / gpt-6.1-terra | wc-b18d90c3cfa7-worker-14 | same specs; check rows 2 and 4 | done |
| T9 | Guide, routers and test map | docs/guide, viewer/AGENTS.md, test-support/test-map.json | standard / gpt-6.1-terra | wc-b18d90c3cfa7-worker-19 | code checks, test-support tests, Source line check | done |
| T10 | All screens canvas: corrections to zoomed resizing, pressing, edges and polls (runs before T7) | mockup-board.js, board section of mockup-views.css, app-mockup-board.spec.js | standard / gpt-6.1-terra | wc-b18d90c3cfa7-worker-9 | app-mockup-board spec; check row 3 (loading) | done |
| T11 | Corrections to the combined popup: keeping a withdrawn screen, links while open, toolbar order, phone glide, test room (runs before T8) | mockup-views.js, mockup-popup.js, mockup-board.js, popup code in thread.js, popup specs | standard / gpt-6.1-terra | wc-b18d90c3cfa7-worker-12 | popup specs; check row 3 | done |
| T13 | Corrections to Built vs mockup (runs after T8) | mockup-split.js, mockup-views.js, mockup-popup.js, mockup-views.css, spot() in diagram.js, split spec | standard, effort high (corrects T8, which needed that rung) / gpt-6.1-terra | wc-b18d90c3cfa7-worker-15 | split, popup and comment specs | done |
| T12 | Opening Built vs mockup from the chat's comparison cards (runs after T13) | renderComparison and legacy image card in thread.js, mockup-views.js, mockup-board.js, split spec | standard, effort xhigh (raised once: first try left gaps on the older image card) / gpt-6.1-terra | wc-b18d90c3cfa7-worker-17 | split and popup specs; check row 4 | done |
| T14 | The older image card keeps its place and controls while its mockup loads (runs after T12) | image card in thread.js, mockup() in diagram.js, opening and comment specs | standard / gpt-6.1-terra | wc-b18d90c3cfa7-worker-18 | opening, split, comment and chat specs | done |
| T15 | Last corrections before verification: untested Spec points, a temporarily unavailable built picture, guide and test map (runs after T9) | mockup specs, loadPreview, guide, viewer/AGENTS.md, test-map.json | standard / gpt-6.1-terra | wc-b18d90c3cfa7-worker-21 | mockup specs, code checks, test-support tests | done |

## Log

- 2026-12-29 Ready check: machine service and hub answer, Claude and GPT signed in, Codex preflight passed.
- 2026-12-29 Nine tasks. T1 to T4 run together (T4 alone edits thread.js), then T5 and T6, then T7, T8, T9 in turn. Check Once Built: row 1 T2 and T6, row 2 T1 and T8, row 3 T5 and T7, row 4 T7 and T8.
- 2026-12-29 Choice: build, tests: module tests go in app-mockup-html.spec.js and app-mockup-board.spec.js beside app-mockup-views.spec.js, so tasks can run together and no spec passes 1,000 lines. The Spec section 12 command for app-mockup-views.spec.js gains those two files.
- 2026-12-29 Checked in Chromium and Firefox: a srcdoc frame is always laid out in standards mode, with or without a doctype. Section 5's "keeps standards or quirks mode" can only mean keeping the doctype as written. All 340 mockups in this repo have a doctype.
- 2026-12-29 T1 accepted (band: scout): gallery_built in full and compact chat; 186 targeted tests pass here.
- 2026-12-29 Choice: T1, gallery-built.js: a picture is offered only for a screen still held by a version or Earlier mockups and still live.
- 2026-12-29 Choice: T1, gallery-built.js: a row with an unreadable time counts as oldest.
- 2026-12-29 Choice: T1, app-comparisons.test.js: the matcher cases are grouped into three tests, plus one endpoint test.
- 2026-12-29 T2 accepted (band: bigger-scout): safe HTML, arrangement and skeletons; check row 1 passes on the real download route in both browsers. Small follow-ups go to T5 (phone rows centered, stronger layout tests) and T6 (load's catch, template links, stronger link tests).
- 2026-12-29 Choice: T2, mockup-layout.js: 30px padding wide and 16px on a phone, on all four sides; phone returns a top-level scale of 1; bad sizes count as zero.
- 2026-12-29 Choice: T2, mockup-html.js: the doctype text is kept exactly; the touch rule goes last in the head; the download's own policy is moved first, and none is added.
- 2026-12-29 Choice: T2, app-mockup-html.spec.js: outside requests are checked at the network routing layer.
- 2026-12-29 T3 accepted (band: bigger-scout): viewport options; 156 existing zoom and comment tests pass here. Follow-ups go to T5: panning at Fit must count as leaving Fit, linked resize shifts once, level button scale, weak tests.
- 2026-12-29 Choice: T3, picture-viewport.js: 0.005 scale tolerance for being at Fit's zoom; a custom hint also replaces the touch hint.
- 2026-12-29 Choice: T3, app-mockup-board.spec.js: real pinch is tested in Chromium only, since Firefox offers no way to send one.
- 2026-12-29 T4 first attempt sent back (band: bigger-scout): approval answers shift when a missing screen is picked, several tests could not fail, and comments were deleted to make room. A second attempt restores its files and fixes these. The pinned-copy check does not apply: question cards are never pinned.
- 2026-12-29 T5 first attempt sent back: it stopped over cancelling downloads, which is not needed (a screen that goes away keeps its loading slot until its download ends), and the review found faults in resizing, settling, keyboard presses and label sizes. A second attempt restores its files with a rewritten brief.
- 2026-12-29 Choice: T5: a phone means the window is 599px or narrower, not the canvas, matching the popup's own styles.
- 2026-12-29 T4 accepted on its second attempt (band: bigger-scout). One Firefox comment test failed once in its long run and passed alone (app-spot-comment.spec.js:109, a 49px page shift); watch it in later runs. Small tidying goes to T6; the built picture's edge in the comparison card goes to T8.
- 2026-12-29 Choice: T4, diagram.js: a press is caught by a cover over the preview that passes plain clicks to the card's own link and leaves modified clicks to the browser.
- 2026-12-29 Choice: T4, thread.js: drawing the approval answers moved into its own helper to stay inside the size limit.
- 2026-12-29 Choice: T4, tests: Shift and Meta clicks are checked as left to the browser, since the test browser does not open tabs for them reliably.
- 2026-12-29 Choice: T4 (not listed by the worker): the legacy image card no longer has a fallback for a missing frame, which cannot happen.
- 2026-12-29 T5 accepted on its second attempt (band: bigger-scout): 24 board tests and 5 arrangement tests pass here, and the screens match the agreed files. The review found faults in zoomed resizing, mouse presses on half-visible screens, edge thickness and polls moving the view; T10 fixes them before T7 builds on the canvas.
- 2026-12-29 Choice: T5, picture-viewport.js: staying at Fit on resize is opt-in, and the 400% limit is shared as one constant.
- 2026-12-29 Choice: T5, mockup-board.js: names and buttons sit in their own ordered layer, so reordering does not reload pictures.
- 2026-12-29 Choice: T5, mockup-board.js: the phone settle animation is 180ms, ends on any new input, and has a 220ms fallback.
- 2026-12-29 Choice: T5, mockup-board.js: onChange fires once per screen whose drawn state changed, not once per update.
- 2026-12-29 T6 first attempt sent back: it stopped on a picture-page test in Chromium. That failure is a test fault from T4, seen equally without T6 (Playwright misses a background tab's first navigation under load; the tab itself is right). The review also found the pressed buttons too faint, a view switch that cannot take more views, a second copy of the gone rule, and one weakened test. A second attempt starts from its work.
- 2026-12-29 T10 accepted (band: bigger-scout): 154 canvas, zoom and picture tests pass here and the screens match the agreed files. Small leftovers go to T7: Retry covers its message, the cursor on a missing screen, three weak tests and unused options.
- 2026-12-29 Choice: T10, mockup-board.js: 40px is kept free at the bottom of the arrangement for the hint.
- 2026-12-29 Choice: T10, mockup-board.js: the thin screen edges are drawn in their own layer, so they stay the same thickness at every zoom.
- 2026-12-29 Choice: T10, mockup-board.js: when the screen at the centre goes away, the view centres on the selected one.
- 2026-12-29 Choice: T10, mockup-board.js: a screen removed while loading frees its loading slot at once. This replaces the earlier note that it keeps the slot.
- 2026-12-29 Choice: T10, picture-viewport.js: every listener now ends when a view is destroyed.
- 2026-12-29 T6 accepted on its second attempt (band: self): 435 popup, comment, zoom, download and chat tests pass here. Check row 1 passes in the real popup. Two leftovers go to T7: the switch must keep focus across polls, and the gap after a short screen name.
- 2026-12-29 Choice: T6, mockup-views.css: the version and size text is hidden between 600 and 1100px wide, and zoom and comment buttons are more compact up to 800px, so the agreed rows fit.
- 2026-12-29 Choice: T6, mockup-views.css: a very short window (keyboard open) keeps the toolbar on fewer rows.
- 2026-12-29 Choice: T6, mockup-views.js: when the current view stops being offered, the first offered view is chosen.
- 2026-12-29 Choice: T6, app-mockup-views.spec.js: in Chromium a drag inside the locked frame is sent through the browser's own debugging input.
- 2026-12-29 T7 accepted (band: bigger-scout): 492 popup, canvas, comment, zoom, chat and download tests pass here. Check rows 3 and 4 (selected screen's downloads) pass in the real popup. T11 fixes what the review found in the combined popup before T8 builds on it.
- 2026-12-29 The lead confirmed (question f7c2fcd2): a Files entry shows its containing version's heading and set, with that screen open in One screen.
- 2026-12-29 Choice: T7, mockup-views.css: a long screen name is cut so three view buttons fit on the first row, and a very short window puts the toolbar on one row that scrolls sideways.
- 2026-12-29 Choice: T7, mockup-views.js: when the switch disappears while it has keyboard focus, focus goes to Move.
- 2026-12-29 Choice: T7, mockup-board.js: Retry sits just below its message.
- 2026-12-29 Choice: T7, mockup-popup.js: All screens and One screen build downloads with the same function.
- 2026-12-29 T11 accepted (band: bigger-scout): 499 popup, canvas, comment, zoom, chat and download tests pass here. Small leftovers go to T8: two small rules written twice, the zoom controls' place at 900px, and three stronger opening tests.
- 2026-12-29 Choice: T11, mockup-views.js: when keyboard focus loses its place because the canvas goes away, it goes to Move.
- 2026-12-29 Choice: T11, mockup-views.css: between 600 and 1100px All screens keeps the switch and zoom on one row.
- 2026-12-29 Choice: T11, helpers/mockup-popup.js: the popup specs share one fixture and helper file.
- 2026-12-29 T8 first attempt stopped early: my brief left mockup-board.js outside its boundary, and it did not go on with the rest. Its small finished part is kept. The task is split: T8 builds the side by side view, T12 opens it from the chat's comparison cards.
- 2026-12-29 T8 accepted (band: bigger-scout): merged 81cd97e5 as f8bd149e; my rerun 501 passed, 3 skipped, code checks passed. The review found defects in comment controls, hints, edges and repeated downloads; T13 fixes them before T12.
- 2026-12-29 Choice: T8, mockup-split.js: the built side owns the one visible set of zoom controls and the mockup side follows it.
- 2026-12-29 Choice: T8, mockup-split.js: when the shown built picture's data changes, the shown one stays until its own address answers 404 or 410.
- 2026-12-29 Choice: T8, mockup-popup.js: in the split the comment composer spans both halves, as in One screen.
- 2026-12-29 Choice: T8, mockup-views.js: on a phone the heading is "Built vs mockup" and the screen count is its accessible name; focus goes to the view button when a control hides.
- 2026-12-29 Choice: T8, mockup-views.css: the side labels are 61px high from 600 to 800px, where the comment note wraps.
- 2026-12-29 Choice: T8, not listed by the worker: the words "Built image unavailable.", a comment button with words on phones, an outline on the chat card's built picture, and "Nothing built" once a withdrawn picture has no successor.
- 2026-12-29 Choice: T8, app-mockup-split.spec.js: a disposable project with three sample screens and two published built pictures; synthetic pinch in both browsers.
- 2026-12-29 T13 accepted (band: bigger-scout): merged 8838909d as 91c03d5a; my rerun 458 passed, 3 skipped, code checks passed. Small leftovers on focus, label alignment and three weak tests go to T12.
- 2026-12-29 Choice: T13, picture-viewport.js: both halves share one hint element; a hint function that returns nothing means the usual words.
- 2026-12-29 Choice: T13, mockup-split.js: the shown built picture is checked at once when a newer one appears, then every 15 seconds, also after a failed check.
- 2026-12-29 Choice: T13, mockup-views.js: an address that leaves the split for One screen puts focus in its canvas.
- 2026-12-29 Choice: T13, mockup-views.css: the note beside Mockup is hidden on phones, where the hint says it.
- 2026-12-29 Choice: T13, not listed by the worker: focus kept inside the split always goes to the Built half, and the popup refreshes its hint on every movement.
- 2026-12-29 Choice: T13, app-mockup-split.spec.js: a virtual clock drives page updates and rechecks.
- 2026-12-29 T12 first attempt (worker-16, 4113f428) passed my rerun (533 passed, 3 skipped) but was sent back: the older image card opened the side by side view with no mockup, checked the network on every press, and one freshness rule was written twice. It also sent two results, which cannot be merged. The second attempt restores its files and fixes the list.
- 2026-12-29 T12 accepted (band: self): merged 6a5b1781; my rerun 541 passed, 3 skipped, code checks passed. Check row 4: an entry with no mockup requests and offers no download. T14 repairs how the older image card loads its mockup.
- 2026-12-29 Choice: T12, thread.js: a comparison opened in the popup is a snapshot; entries keep their names, and a changed or withdrawn side says so instead of switching.
- 2026-12-29 Choice: T12, thread.js: when a whole comparison row is withdrawn or replaced, the open popup keeps both pictures, as today's rule for rows off the page.
- 2026-12-29 Choice: T12, thread.js: a picture still loading counts as available when pressed.
- 2026-12-29 Choice: T12, mockup-board.js: a tile with no mockup uses the card surface colour, so it does not look withdrawn.
- 2026-12-29 Choice: T12, mockup-views.js: a press on a view button puts focus on that button, also in browsers that do not do so themselves.
- 2026-12-29 Choice: T12, not listed by the worker: an older image card that was replaced counts as withdrawn; its mockup HTML comes from the download form of the same address.
- 2026-12-29 Choice: T12, helpers/mockup-popup.js: the split fixture moved here from the split spec to stay under the size limit.
- 2026-12-29 T14 accepted (band: scout): merged 4d28775c as fd98c089; my rerun 452 passed, 2 skipped, code checks passed. Left for T9: keep the link and comment button on a temporary failure, and focus after Retry.
- 2026-12-29 Choice: T14, diagram.js: the older card's preview, its loading, failure and Retry live in one new function there; a comment draft stays open through a failure.
- 2026-12-29 Choice: T14, mockup-views.css: Retry sits above the comment layer so it can be pressed while a draft is open.
- 2026-12-29 Merged origin/main as 62f32e89 with the lead's agreement, no conflicts. Old base 6f25a057, new base 75a90616; verifiers compare against the new one. Repo law did not change; code checks pass against the new main. Last commit tested before the merge: fd98c089. The picker asks for every suite after this merge, so the final full run covers it, with the hub's own tests run now.
- 2026-12-29 T9 accepted (band: bigger-scout): merged 08fd9371; my rerun: 86 passed, 1 skipped in the opening and comment specs, 191 of 191 test-support tests, 101 of 101 protocol tests, code checks passed. A line by line check of the Spec found points without a test and three guide sentences to correct; T15 does them.
- 2026-12-29 After the merge of main: hub tests 5,248 of 5,248 on the second run. The first run had one failure that did not repeat and whose name I did not keep; watch for it in the full run. Side by side, opening, view and board specs: 114 passed, 1 skipped.
- 2026-12-29 Values our tests feed in were traced to the real server: none hides a failure. Several withdrawn states cannot be produced by today's server and are only defensive.
- 2026-12-29 Choice: T9, diagram.js: focus is put back after Retry only when Retry had it.
- 2026-12-29 Choice: T9, guide: the approval actions are described as one row that can wrap.
- 2026-12-29 Choice: T9, test-map.json: the shared popup helper and the built picture matcher select the specs that use them.
- 2026-12-29 T15 first attempt (worker-20, 119d5b93) finished all but one item and stopped as blocked on what Retry means for a built picture with no address. The lead settled it: no address, no Retry, show the reason. The second attempt restores its files and finishes; same tier and effort, since the gap was in the brief.
- 2026-12-29 T15 accepted (band: scout): merged c50b415d as 79d00834; my rerun 290 passed, 1 skipped in the six mockup specs, 191 of 191 test-support tests, 101 of 101 protocol tests, code checks passed. Accepted leftovers: no test now asserts that focus goes to Open full size after a successful Retry on the older card (it did before), and one early return in mockup-split.js for a comparison entry with no picture has no visible effect.
- 2026-12-29 Choice: T15, mockup-split.js: a comparison entry's own reason is shown for a missing or failed built picture; the older image card's popup follows the same rule.
- 2026-12-29 Choice: T15, mockup-views.js: an entry with no built picture keeps its data but does not offer Built vs mockup when opened directly.
- 2026-12-29 Choice: T15, app-mockup-opening.spec.js and app-mockup-views.spec.js: held real downloads and a virtual clock drive the loading and recheck checks; an HTML details element is the opened section.
- 2026-12-29 Choice: T15, app-mockup-split.spec.js: two new browser tests on really published data, and an earlier gallery version added to the draft test.
- 2026-12-29 Choice: T15, test-map.json: the new entries add to existing mappings instead of replacing them.
- 2026-12-29 Verification attempt 1 passed with no gaps on 80cb0cf4 (Gemini verifier). Full run on 80cb0cf4: passes, with two failures confirmed on main (a hub test that fails at random under load, and a test-support test that cannot pass with the cache switched off). An earlier full run had one cancelled test in app-native-pilot.test.js that did not repeat and stays unexplained. Details in COMPLETION.md.

# Map: the Mockups overlay, its entry points and "Open full size"

Checked against: `5f5ef6a524c7c559560e5d37ced7a71830df3384` (origin/main).
Files covered: `viewer/pages/thread.js`, `viewer/pages/thread.css`, `viewer/pages/diagram.js`, `viewer/pages/picture.js`, `viewer/pages/picture.css`, `viewer/pages/picture-viewport.js`, `viewer/app/routes.js`, `viewer/test/app-mockups.spec.js`, `viewer/test/app-picture-zoom.spec.js`, `viewer/test/app-spot-comment.spec.js`, `viewer/test/firefox-specs.js`.

This is the current code. It supersedes the "overlay" and "gallery" parts of [mockup viewer flow](mockup-viewer-flow.md) and [artifact viewport](artifact-viewport.md). Gesture and spot detail is in the latter, rechecked below.

```text
"▣ Mockups" / "Open this version" / chat deep link / "#mockups" return hash
    -> openMockups -> dialog over a scrim, thread made inert
    -> updateOverlay -> buildGroup: thumbnail stage + screen list + actions
         |-- Comment on a spot -> inline spot layer on the thumbnail
         |-- Open full size (link) -> leaves the thread for /app/picture?card=..&back=mockups&version=..
    -> Escape / "Back to chat" -> closeMockups -> scroll + focus restored
picture page -> viewport (zoom/pan/pinch) + spot composer -> "Back" -> thread#mockups-<card>&version=<v> -> overlay reopens
```

## What happens

1. **Opening.** `openMockups` needs `data.gallery`; it does nothing if an aside, the Files sheet is open (`viewer/pages/thread.js:4002-4006`). Callers: the header `▣ Mockups` button (`:3347`), a reply row's "Open this version" button (`:3908`), a chat deep link to a card with no chat row (`:322-326`), and the `#mockups-<card>&version=<v>` hash a picture page returns to (`:346-353`, hash then erased with `replaceState`). A second call while open just changes the selection (`:4003`).
2. **Building.** It adds `.mo > .mo-scrim + .mo-dialog` (`role=dialog`, `aria-modal`) to `document.body`, marks the chat row nearest mid-screen "You were here", makes the rest of the page `inert`, adds `body.mockups-open` (scroll lock) and focuses the title (`:4008-4039`). The head holds title, Version history, Files, "Back to chat" and a hidden "Open full size" copy used on phones (`:4013-4021`).
3. **Content.** `updateOverlay` picks a gallery version and screen (`overlayDefault`, `:3994-3999`) and mounts one `buildGroup({kind:'overlay'})` (`:4088`). The group renders the selected card with `renderCard`, then moves that card's "Open full size" link and "Comment on a spot" button out of its bar into `.mg-actions`, and its spot box into `.mg-spot` (`:3589-3618`). So the stage is the same inline card as in chat: a sandboxed iframe at its design size, scaled down to fit, never up (`viewer/pages/diagram.js:80-107`).
4. **Spot comment in the overlay.** `spotButton` (`thread.js:781`) calls `WCDiagram.spot` on the `.mockup-box`. A click rounds and clamps the point to the design pixel grid using the layer's own scale (`diagram.js:168-172`); mouse drag draws a rectangle; touch can only tap, because `touchDrag` is off here (`diagram.js:124-125`). Draft key is `overlay|<card id>|<file>` (`thread.js:783`).
5. **Open full size.** The link's href is `/wheelchair/app/picture?thread=..&card=<card id>` (`thread.js:1484`) plus `&back=mockups&version=<v>` (`:3618`). It is a normal navigation: the thread page is torn down.
6. **Picture page.** `picture.js showCard` (`:181`) finds the card in `/chat`, builds an iframe at true `width x height` (`:200-202`), and `offerSpotComment` (`:100`) mounts `WCPictureViewport` around it plus the same `WCDiagram.spot` with `touchDrag`, `canStart`, `canPlace`, key `<card id>|<file>`. The viewport has wheel/pinch zoom, drag pan, keys `+ - 0 1`, double-click, Center/Fit (`picture-viewport.js:60-110,121-229`). Back link is `/wheelchair/app/thread?id=..#mockups-<card>&version=..` (`picture.js:17-21`).
7. **Closing.** `closeMockups` removes the dialog, un-inerts, restores scroll to the chat place, then focuses the opener, else the reply's "open version" button, else the header Mockups button, else the header (`thread.js:4044-4056`). Escape closes unless an aside or assistant panel is on top; Tab is trapped inside the dialog (`:1621-1634`). Scrim click closes too (`:4009`).

## Why the screenshot looks as it does

- Stage background is a hard-coded pale `#e9edf0` (`viewer/pages/thread.css:972`), not a theme token; "no screen" text is hard-coded `#4a5560` (`:980`).
- The stage height is capped: `--stage-h: min(376px, calc(100vh - 330px))` in the overlay (`:1060`), and `.mg-stage` has `max-height: stage-h + 22px` (`:972`). The dialog body below is empty. Phone: `min(226px, 100vh - 460px)` (`:1094`).
- The scrim is a fixed `#000c` (`:1045`), not a theme colour. The dialog is `inset: 84px 60px 30px 210px` above 900px (`:1046`), so it is offset right (left gap 210, right gap 60), not centred; 40/24/24/24 from 600-899px (`:1076`); a bottom sheet with `inset: 112px 0 0 0` below 600px (`:1078`).
- Theme tokens exist: `--figure` (dark figure background, `viewer/pages/app.css:23`, per theme in `theme-palette.js:28,43,68,83`). The picture page canvas already uses `var(--figure)` (`picture.css:38`).

## Identity and versions

- A screen is one `artifact` card (legacy `diagram`) with `format: 'mockup'`; the card id is its identity. Each version is a separate file and card, never overwritten (`protocol/app/designer.md:29`). The overlay holds a version id plus member card id (`state`), resolves members through `data.gallery.members/versions/aliases` (`thread.js:3465`, `:4074-4080`), and `gallery.current` is the latest.
- The HTML for a card is served by `GET /threads/<id>/mockups/<card id>/html` (and `/download`) (`viewer/app/routes.js:1142`, `diagram.js:17-18`). The response CSP is `default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; ... sandbox` (`routes.js:36`) and the iframe has `sandbox=""`. This is the original artifact.
- Version survives a full-size round trip only through the `&version=` query on the link and the hash on return (`thread.js:3618`, `picture.js:17`). The picture page itself knows only the card.
- Spot-comment text names the exact file path, so the version travels with the comment (`diagram.js:97`).

## Interactive HTML constraints

Scripts, network, forms and navigation are blocked by the CSP and `sandbox=""`; only CSS (hover, `:focus`, `:target`-style) can act. In the picture viewport the iframe has `pointer-events: none` (`picture.css:41`) so the viewport receives every gesture; in the overlay thumbnail the iframe does receive pointer events. Iframes get `tabIndex -1` so the group keeps its own keys (`thread.js:3603`). `scrolling="no"` is set at true size, so any inner scroll in the artifact is clipped (`picture.js:203`).

## Gesture and coordinate code (reusable)

- `WCPictureViewport.attach({toolbarEl, bodyEl, contentEl, width, height, getSpotActive})` (`picture-viewport.js:18`) takes plain elements; it does not need `.picture-page` (that is an optional `closest`). It returns `viewportEl, setHint, spotHint, canStartSpot, consumeSuppressedClick, getState, destroy`. It adds window-level `keydown/keyup/blur/pointerup` listeners, removed by `destroy()` (`:235-240,272-283`). `+ - 0 1` and Space (when spot is on) are handled page-wide, so inside the overlay they would also run while the dialog has focus; inputs and textareas are skipped (`:222-228`).
- `WCDiagram.spot(host, after, spec, opts)` places its layer over `host` and the composer after `after` (`diagram.js:122,130`). Coordinates use the layer's bounding rect divided by design size, so they stay correct under a CSS transform (`:168-172`). Pins invert the zoom with `--spot-inv-scale`, set on the stage by `render()` (`picture-viewport.js:67`, `thread.css:598-599`).
- `offerSpotComment` in `picture.js:100` is private to that page; the overlay cannot call it without extracting it.
- Pan vs placement: a 6px move is a pan and suppresses the next click; `canPlace` consumes that flag (`picture-viewport.js:166-186`, `picture.js:109`).
- Visual viewport / soft keyboard: picture page sets `--picture-vh` from `visualViewport` (`picture.js:25-30`); the overlay has no equivalent and its phone sheet is `position: fixed` grid (`thread.css:1079`).

## Which entry points are mockups, which are not

Mockup: header `▣ Mockups`; reply and approval groups (their stage link, `back=row-<key>`, `thread.js:3931`, `:3979`); the overlay itself; the plain artifact card's link when `format==='mockup'` (`:4569`); image-card Mockup half (`:4608`, link uses `thread.slug` plan); Files panel entries from `pictureList` (`:1485-1492`); the comparison "Built vs Mockup" mockup side (`:3693`, `view=mockup`); legacy inline gallery row (`renderGallery`, used when compact rows are off, `:1945`).
Not mockups, leave alone: aside graph "Open full size" (`viewer/pages/aside.js:65`), image-card Built half and screenshot cards (`view=image`, `thread.js:1483,4600`), diagram/form/html artifacts in the same Files list and the same card case (`:4569`).

## Tests

`viewer/test/app-mockups.spec.js`: overlay open/focus/close and keyboard trap (`:295-299`, `:989-1000`), geometry on phone and wide (`:660-710`, with hard pixel assertions at `:684-701`), history (`:740-756`), full size then return (`:817-840`), comparison and image halves (`:850-858`). `app-picture-zoom.spec.js`: fit, wheel, touch, pinch, spot-in-viewport, soft keyboard. `app-spot-comment.spec.js`: coordinates, drafts, retry. All three are in `viewer/test/firefox-specs.js` (`app-spot-comment`, `app-picture-zoom`, `app-mockups`). Desktop and phone projects are in `viewer/playwright.config.js`.

## Wrong or at odds

- The user's complaint is real in code: a light hard-coded stage inside a dark popup, a capped stage height with an empty body, an off-centre dialog (above).
- The overlay hint says "open full size to drag an area" on touch (`diagram.js:125`); that only holds while full size is a separate page.
- `app-mockups.spec.js:684-701` asserts exact stage/grip/footer coordinates for the current overlay; a layout change breaks them by design.

## Not looked at

Live browser behaviour or screenshots beyond the one supplied; the server's gallery projection (`gallery.versions/members/aliases`); archived-thread HTML route; remote machine paths; `theme-palette.js` token values per theme beyond `--figure`; the full text of `app-mockups.spec.js`. No tests were run.

# Map: mockup spot comments and picture gestures

Checked against: `cfc0a8edf4c9a93783f20102641cdf6e6ff68ddd` (origin/main).
Files covered: `viewer/pages/diagram.js`, `viewer/pages/thread.js`, `viewer/pages/thread.css`, `viewer/pages/picture.js`, `viewer/pages/picture.css`, `viewer/pages/picture-viewport.js`, `viewer/app/routes.js`, `viewer/app/sessions.js`, `protocol/app/lead.md`, `protocol/app/designer.md`, `docs/guide/asides-diagrams-mockups.md`, `viewer/test/app-spot-comment.spec.js`, `viewer/test/app-picture-zoom.spec.js`, `viewer/test/firefox-specs.js`, `viewer/playwright.config.js`.

> Mockup-gallery overlap rechecked at `27128858798a568aa290ee983aa6924d27a3f580`: see [mockup gallery map](../plans/mockup-gallery/MAP.md). Other claims retain their historical checked commit.

```text
mockup card or picture -> activate spot mode -> click point -> draft pin and text
    -> send user message -> lead queue -> lead forwards feedback -> designer revises
picture pointer movement -> pan or pinch -> suppress placement click
```

## Flow

Thread mockup artifacts and the mockup half of image cards offer the shared spot control; inline mockups use a sandboxed iframe scaled down to fit (`viewer/pages/thread.js:1625,1633,1640,1653`; `viewer/pages/diagram.js:77`). Full-size mockups instead mount the same control inside a zoomable picture viewport (`viewer/pages/picture.js:90,128`). Drafts keyed by card and file live outside card DOM and retain point, text, pending and error state across redraws. Activating shows an overlay; a click rounds and clamps the layer-relative coordinates to the mockup's pixel bounds, accounting independently for horizontal and vertical scale. A pin is positioned as percentages; nonempty text and a point are required to send. Failure retains the draft, success removes it (`viewer/pages/diagram.js:98,102,110,128,148,153,163`). The layer is inset for the picture border, while the pin uses inverse zoom scaling; the picture composer sits below the canvas (`viewer/pages/picture.js:97`; `viewer/pages/thread.css:476`; `viewer/pages/picture.css:43`).

The emitted text is `Comment on mockup "<title>" (docs/plans/<plan>/<dir>/<file>.html, <width>x<height>) at x=<x>, y=<y>: <comment>` (`viewer/pages/diagram.js:97`). Both surfaces post a normal user message: the thread uses its composer path, while picture checks current thread state again before posting (`viewer/pages/thread.js:187,199`; `viewer/pages/picture.js:85,103`). The hub queues it for the latest live lead; delivery waits for a live, ready, unheld session and normally the end of its turn, and removes it only after machine submission succeeds (`viewer/app/routes.js:1042`; `viewer/app/sessions.js:575,602,620`). The lead forwards feedback verbatim and retains the location line; the designer interprets x/y from the mockup's top-left and renders the file before changing it (`protocol/app/lead.md:1054,1061`; `protocol/app/designer.md:42`). After Start building, design changes go to a dependent stub (`protocol/app/lead.md:1075`).

## Gesture interaction

The picture viewport transforms a fixed-size stage, opens fitted, and supports toolbar, wheel, keyboard, drag and pinch (`viewer/pages/picture-viewport.js:3,53,62,104,121,128,213,236`). A single pointer crossing 6 pixels becomes pan, captures the pointer and suppresses the next click; two pointers start pinch and also suppress it. The flag persists through pointer-up until consumed or the next pointer-down resets it (`viewer/pages/picture-viewport.js:7,144,155,166,186`). Picture's `canPlace` consumes that flag before the shared overlay places a point (`viewer/pages/picture.js:97`; `viewer/pages/diagram.js:153`). `getSpotActive` only prevents double-click zoom: it does not disable drag pan or pinch (`viewer/pages/picture-viewport.js:155,166,204`). A rectangle drawn by dragging would therefore compete with existing pan in this surface; the inline control has no viewport `canPlace` callback (`viewer/pages/thread.js:199`; `viewer/pages/picture.js:97`).

The guide mentions feedback on a spot and opening pictures, but the inspected guide search found no explanation of picture zoom or pan (`docs/guide/asides-diagrams-mockups.md:23,31`).

## Checks

`app-spot-comment` covers coordinate rounding and bounds, failure/retry, pending, redraw persistence, cancellation, both card forms, picture sending, layout and legacy paths (`viewer/test/app-spot-comment.spec.js:43,67,103,126,161,179,195,242,325,469,513`). `app-picture-zoom` exercises fitting, mouse and touch gestures, pinch in spot mode, coordinates below and above 100%, pan versus placement, cancellation, and soft-keyboard layout (`viewer/test/app-picture-zoom.spec.js:140,203,305,379,450,491,538`). Both specs run in Firefox as well as Chromium (`viewer/test/firefox-specs.js:18,31`; `viewer/playwright.config.js:3,16`).

## What I did not look at

Live browser behavior, other guide directories beyond the text search, all graph editing and export behavior, server message validation beyond this route, and other test suites. No application tests were run for this documentation-only map.

> Recheck at `5f5ef6a524c7c559560e5d37ced7a71830df3384`: `picture.js`, `picture-viewport.js` and `diagram.js` changed after the commit above and their line numbers have shifted; the gesture, pan-suppression and spot claims were re-read and still hold. Current line numbers and the Mockups overlay are in [mockups overlay](mockups-overlay.md).

# Map: artifact viewports and spot comments

Checked against: `d42af89f3efc1b7a064b742f7bf345d05bd90410` (origin/main).
Files covered: `viewer/pages/picture.html`, `viewer/pages/picture.js`, `viewer/pages/picture.css`, `viewer/pages/picture-export.js`, `viewer/pages/diagram.js`, `viewer/pages/thread.js`, `viewer/pages/thread.css`, `viewer/pages/assistant-popup.js`, `viewer/index.html`, `viewer/playwright.config.js`, `viewer/test/firefox-specs.js`, `viewer/test/app-mockups.spec.js`, `viewer/test/app-pictures.spec.js`, `viewer/test/app-spot-comment.spec.js`, `viewer/test/app-picture-download.spec.js`, `viewer/test/app-mockup-png.spec.js`.

```text
thread card -> inline artifact or Built / Mockup -> Open full size -> picture page
mockup -> comment layer -> design coordinates -> thread message
picture -> format-specific download -> original image, HTML or PNG
picture graph -> graph viewer -> pan / zoom -> graph export without view transform
```

## Flow

Thread artifact cards call shared `draw`, link to Picture, and add spot comments for mockups; image pairs separately link Built and Mockup to Picture (`viewer/pages/thread.js:1473-1510`). Inline mockups use a sandboxed iframe at design dimensions, scaled down to the card width by a ResizeObserver, with an aspect-ratio box and no inner scroll (`viewer/pages/diagram.js:75-92`; `viewer/pages/thread.css:367-378`). Source URLs choose live worktree or archived thread routes and distinguish `artifacts/` from legacy `graphs/` (`viewer/pages/diagram.js:12-29`). The assistant popup's image pair instead links the Built image directly to its file and only labels the Mockup; this path does not draw that mockup (`viewer/pages/assistant-popup.js:275-294`).

Picture loads thread/card or aside data and chooses: natural-size image in an overflow-auto body; fixed-size sandboxed mockup iframe in a scrollable wrapper; responsive form DOM; or a viewport-filling iframe for HTML or graph (`viewer/pages/picture.js:61-70,100-151`; `viewer/pages/picture.css:2-22`). HTML is sandboxed; graph and aside frames run the graph viewer. Picture's bar has download and spot controls but no zoom or center control (`viewer/pages/picture.html:18-29`; `viewer/pages/picture.js:79-98`).

Downloads follow format: image is the original file, HTML is the source with `download=1`, forms use the same cached value that was drawn, graphs clone the iframe SVG, and mockups refetch HTML for rasterization (`viewer/pages/picture.js:31-58,61-70,119-138`). Graph export removes the view transform and uses the full bounding box plus 24px; mockup export strips scripts and event attributes, reads background and font in a hidden sandbox, then rasterizes a foreignObject at design dimensions. PNG scaling is 2x capped at 8192px per side (`viewer/pages/picture-export.js:5-12,43-73,89-155`). Thus viewport changes and export dimensions have separate paths.

## Coordinates and graph gestures

Spot mode adds an absolute overlay and percentage-positioned pin, with a sticky comment panel; its draft is keyed outside the card DOM so a redraw can restore it (`viewer/pages/diagram.js:100-140`; `viewer/pages/thread.css:473-490`; `viewer/pages/picture.css:20-22`). A click divides offsets from the overlay's bounding rectangle by `min(1, rect.width / design width)`, rounds and clamps to `[0, dimension - 1]`; the message names the file, design size and coordinates (`viewer/pages/diagram.js:94-98,141-160`). **That scale cap assumes the mockup is never enlarged:** a zoom above 1 without changing this mapping would send wrong coordinates. The picture wrapper also uses an inset overlay for its border (`viewer/pages/picture.js:79-84`; `viewer/pages/thread.css:475-476`).

The graph viewer transforms its SVG root with translation and scale; +/- buttons zoom around the viewport center, wheel around the pointer, and scale is clamped to 0.3–2.5 (`viewer/index.html:252-253,291,1926,2383-2400`). Pinch keeps the prior midpoint's world point under the new midpoint and can translate simultaneously; a second touch interrupts the existing gesture (`viewer/index.html:2165-2244`). One-finger background drag pans unless touch Select is active; mouse pan uses Alt-drag or middle drag, while plain background drag selects (`viewer/index.html:2246-2267,2293`). Initial `fitToView` is a name for positioning at 1x, centering each fitting axis and anchoring oversized axes with 60px margin; group centering also translates without scaling (`viewer/index.html:794-807,819-844,862-864`). The control bar exposes no reset, center or fit button (`viewer/index.html:248-254`).

## Existing checks

`app-mockups` covers dimensions, inline fit and pair layout (`viewer/test/app-mockups.spec.js:62-99,124-150`); `app-pictures` covers format routing, file lists and archives (`viewer/test/app-pictures.spec.js:32-59,127-173`). Spot tests cover rounded/clamped coordinates, drafts, sending and visible controls on tall or scrolled mockups (`viewer/test/app-spot-comment.spec.js:43-82,103-190,238-316`). Picture download tests cover graph extent after pan/zoom, form snapshot and HTML; mockup PNG tests cover background, script isolation, browser failure and responsive styles (`viewer/test/app-picture-download.spec.js:62-156`; `viewer/test/app-mockup-png.spec.js:62-126`). Chromium runs all specs; the Firefox list includes pictures, spot comments and both PNG specs, but not `app-mockups` (`viewer/playwright.config.js:3-18`; `viewer/test/firefox-specs.js:15-25`).

## What I did not look at

Live browser behavior, server-side artifact and message validation, all graph editing interactions, and other test suites. No application tests were run for this documentation-only map.

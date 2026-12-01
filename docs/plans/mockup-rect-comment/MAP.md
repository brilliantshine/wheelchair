# Map: rectangle comments on mockups

Current behavior checked against `cfc0a8edf4c9a93783f20102641cdf6e6ff68ddd` (origin/main); see `docs/maps/artifact-viewport.md` for the flow and coverage.

```text
thread card or picture -> spot mode -> click point -> draft -> user message -> lead -> designer
picture drag or pinch -> pan or zoom -> suppress click
```

The shared spot control stores one rounded, clamped x/y point and text; its message includes the mockup path, dimensions and that point (`viewer/pages/diagram.js:97,102,153,165`). It runs both on inline mockup cards and on the full-size picture page (`viewer/pages/thread.js:199,1634`; `viewer/pages/picture.js:90,128`). The lead passes the location line verbatim and the designer uses mockup pixels from the top-left (`protocol/app/lead.md:1054,1061`; `protocol/app/designer.md:44`). A rectangle needs an agreed message representation and corresponding role guidance; the existing format describes only a point.

On the picture page, a drag of at least 6 pixels pans even in spot mode; a pinch zooms, and either gesture suppresses point placement. `getSpotActive` suppresses only double-click zoom (`viewer/pages/picture-viewport.js:7,155,166,186,204`; `viewer/pages/picture.js:97`). A drag-to-draw rectangle must resolve this existing gesture conflict, including touch and zoomed coordinates. The inline path does not attach that viewport (`viewer/pages/thread.js:199`).

Point placement, delivery, drafts and failures are covered in `viewer/test/app-spot-comment.spec.js:43,103,161,325`; zoom, touch, spot-mode pan and coordinate cases are in `viewer/test/app-picture-zoom.spec.js:379,450,491`. Both are in Firefox's list (`viewer/test/firefox-specs.js:18,31`). The guide mentions spot feedback but the guide search found no picture zoom/pan instructions (`docs/guide/asides-diagrams-mockups.md:23,31`).

## What I did not look at

Live behavior, a proposed rectangle interaction or format, unrelated artifact flows, and test suites beyond those named. No application tests were run for this documentation-only map.

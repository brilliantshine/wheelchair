# Map: artifact zoom, pan and center

The current rendering, gesture, export and browser-test paths are mapped in [artifact viewport](../../maps/artifact-viewport.md), checked against `d42af89f3efc1b7a064b742f7bf345d05bd90410`.

```text
thread card -> inline mockup -> full-size picture -> format-specific viewport and download
                           -> spot overlay -> design coordinates -> message
```

Picture uses distinct surfaces for mockups, images, forms, HTML and graphs; graph zoom already lives inside its own iframe (`viewer/pages/picture.js:61-70,100-151`; `viewer/index.html:2383-2400`). Inline mockups scale only down, and spot clicks assume scale is at most 1: enlarging a mockup requires revisiting coordinate conversion and pin placement (`viewer/pages/diagram.js:75-91,123-129,141-147`). Downloads use separate format-specific paths, including graph export that removes the view transform and mockup export at design dimensions (`viewer/pages/picture-export.js:43-73,119-155`).

## What I did not look at

Live browser behavior, server-side validation, other graph editing interactions and other test suites. No application tests were run for this documentation-only map.

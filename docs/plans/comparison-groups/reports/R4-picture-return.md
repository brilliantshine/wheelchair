# R4-2 · Picture return link initialization

## Cause
`viewer/pages/picture.html` shipped `#back` and `#spot-back` with a static `href="/wheelchair/app/threads"`; the exact thread/entry/version href was only set when the deferred `picture.js` ran. A fast click before then navigated the placeholder (generic "Pick a thread" page).

## Changes
- `viewer/pages/picture.html`: removed the placeholder `href` from `#back` and `#spot-back`; an anchor without `href` is not activatable, so Playwright/users cannot navigate before initialization.
- `viewer/pages/picture.js`: always sets `#back` href (exact target when a thread id exists, `/wheelchair/app/threads` fallback otherwise) and copies it to `#spot-back`. Derivation stays client-side only, unchanged.
- `viewer/test/app-screenshot-view.spec.js`: two tests: picture.js held via `page.route`, asserting both anchors have no `href`, then the exact href after release; and the no-thread fallback.

## Validation
- Cause check: with the old `picture.html` restored and picture.js delayed, the new test failed in Chromium and Firefox (`Received: "/wheelchair/app/threads"`); restored afterwards.
- `npm --prefix viewer run test:browser -- test/app-mockups.spec.js test/app-screenshot-view.spec.js test/app-spot-comment.spec.js --grep 'full-size link follows the viewed version|comparison'` → exit 0, 44 passed (Chromium + Firefox, includes the line 1377 desktop/phone tests).
- `git diff --check` → exit 0.

## Choices
- Chose removing the markup `href` over a JS-disabled/aria-disabled placeholder (smallest change); with JavaScript off the back links are inert.
- Fixture asserts `#spot-back` by suffix since it already copied the resolved absolute href.

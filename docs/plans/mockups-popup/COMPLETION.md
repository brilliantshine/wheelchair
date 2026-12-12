---
slug: mockups-popup
date: 2026-12-11
implemented-by: "Standard (Claude Sonnet 5.5), accepted by sub-lead (GPT-6.2 Sol)"
verified-by: []
---

# Completion Report — View and comment on mockups in one popup

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| Desktop dark, 1440 × 900, wide original fitted at 78% | this run | `viewer/pages/thread.css:1045`, `viewer/pages/thread.css:1084`, `viewer/pages/picture-viewport.js:65` | Exact approved desktop capture, geometry and scale assertions at `viewer/test/app-mockups.spec.js:1918` |
| Phone light, 390 × 844, 100% zoom and placed draft | this run | `viewer/pages/thread.css:1131`, `viewer/pages/thread.css:1145`, `viewer/pages/diagram.js:126` | Exact approved phone capture and 390px and 320px layout checks at `viewer/test/app-mockups.spec.js:2190` |
| Gallery header, legacy gallery, designer reply, Files and standalone open the exact screen with version context where available | this run | `viewer/pages/thread.js:1487`, `viewer/pages/thread.js:3356`, `viewer/pages/thread.js:3452`, `viewer/pages/thread.js:3959`, `viewer/pages/thread.js:4093`, `viewer/pages/thread.js:4106`, `viewer/pages/thread.js:4851` | Focused browser checks for current, historical, missing version, non-compact and single-screen openers |
| Approval opens its frozen order and respects question availability | this run | `viewer/pages/thread.js:4005`, `viewer/pages/thread.js:4106` | Desktop and phone approval group tests covering pending, settled, imported, withdrawn and replaced states |
| Comparison and legacy image Mockup halves preserve their distinct file, dimensions and route | this run | `viewer/pages/thread.js:3779`, `viewer/pages/thread.js:4041`, `viewer/pages/thread.js:4065`, `viewer/pages/thread.js:4894` | Comparison retry and terminal cases, legacy image-pair and exact route tests, Check Once Built 1 |
| Direct picture URLs, Built screenshots and other artifacts keep their routes and gestures | this run | `viewer/pages/thread.js:4093`, `viewer/pages/thread.js:4849`, `viewer/pages/picture-viewport.js:19`, `viewer/pages/diagram.js:136` | Focused picture, screenshot, chat stability, spot-comment and picture-zoom specs |
| Version history and popup Files actions stay scoped to the selected original, including PNG failure and thread Files handoff | this run | `viewer/pages/thread.js:4150`, `viewer/pages/thread.js:4218`, `viewer/pages/thread.js:4229`, `viewer/pages/thread.js:4308` | Exact HTML and PNG routes, held PNG failure while switching, version history and thread Files entry tests |
| Closing restores reading position and focus, including phone Files fallbacks and desktop aside | this run | `viewer/pages/thread.js:1625`, `viewer/pages/thread.js:4119`, `viewer/pages/thread.js:4184`, `viewer/pages/thread.js:4245` | Phone entry, Files Close and thread-header fallback tests, Check Once Built 3 |
| The themed canvas uses the sandboxed original at its declared size and handles scroll, pan, fit, actual size, zoom, pinch and keyboard input | this run | `viewer/pages/mockup-popup.js:49`, `viewer/pages/mockup-popup.js:89`, `viewer/pages/picture-viewport.js:65`, `viewer/pages/picture-viewport.js:144`, `viewer/pages/picture-viewport.js:256` | Both themes, sandbox, both wheel axes, touch and mouse movement, explicit zoom controls and scoped shortcuts |
| Controls and composer remain reachable while resizing and while the phone keyboard offsets and shrinks the visual viewport | this run | `viewer/pages/thread.js:4189`, `viewer/pages/thread.css:1145` | Narrow phone and visual-viewport-only keyboard simulation at `viewer/test/app-mockups.spec.js:2315` |
| Place a point or area, place at center by keyboard, then pan or move the original mark while retaining its draft | this run | `viewer/pages/mockup-popup.js:62`, `viewer/pages/mockup-popup.js:100`, `viewer/pages/diagram.js:157`, `viewer/pages/diagram.js:239`, `viewer/pages/picture-viewport.js:199` | Open composer, pin and rectangle, keyboard placement through Send, outside-center disabling, one-finger pan, pinch and Move pin |
| Send original coordinates with the exact artifact name, preserve per-original drafts and keep a failed send available for retry | this run | `viewer/pages/thread.js:4041`, `viewer/pages/thread.js:4273`, `viewer/pages/diagram.js:97`, `viewer/pages/diagram.js:227` | Exact-coordinate send after zoom and pan, cross-screen and reopened drafts, failed send and retry |
| Normal polls preserve the open original, viewport and draft. Unavailable originals stay identified with artifact actions disabled | this run | `viewer/pages/thread.js:4058`, `viewer/pages/thread.js:4065`, `viewer/pages/thread.js:4308`, `viewer/pages/mockup-popup.js:139`, `viewer/pages/mockup-popup.js:157` | Held comparison response, gallery/version disappearance, exact comparison and image withdrawal, all Check Once Built rows |
| User guide, index and affected source references | this run | `docs/guide/asides-diagrams-mockups.md:43`, `docs/guide/README.md:158`, `viewer/AGENTS.md:103` | Guide and source reference review |

## Deviations from plan

The built capture uses the active app palette, including its Close and Send accent. The desktop rail keeps the existing changed and unchanged version labels. Longer phone screen names and status text can wrap, and the zoomed sample can show a different crop depending on how it was panned. The accepted capture pair is at the exact approved viewport sizes.

## Routers

`viewer/AGENTS.md` records the popup's canvas module and the shared viewport ownership, alongside the thread's opener, selection and dialog responsibilities.

## Validation evidence

Implementation commit `b2b4923e091b4427dfa4058b903ab2697a6b084b`. The acceptance checkout matched all eight committed viewer files after the final shared-composer assertion was copied. Source guides and tests passed `git diff --check`.

```bash
npm --prefix viewer run test:browser -- app-mockups.spec.js app-picture-zoom.spec.js app-spot-comment.spec.js app-pictures.spec.js app-chat-stability.spec.js app-screenshot-view.spec.js
```

```text
Running 456 tests using 2 workers
2 skipped
454 passed (11.5m)
exit 0
```

The complete focused run used the final product files and assertions through the visual correction. The final commit added one shared-composer-order assertion. Both browsers passed that case and the adjacent legacy focus, desktop fit and phone layout cases in the delta run.

```text
10 passed (13.5s)
exit 0
```

An earlier run on the second candidate had three existing timing failures. The same comparison commit, `5f5ef6a524c7c559560e5d37ced7a71830df3384`, reproduced Chromium jump-to-latest missing `#card-history-239` and both Firefox stored-reply position assertions with 40.4000244140625 px of drift against a 1 px limit. The later acceptance run passed all three. A separate worker run failed the Firefox legacy-focus case once. The worker's isolated repeat and the independent focused and delta runs passed it.

### Check Once Built

Integrated command on `1af19eef7a02744f76dbff372fcec3f15ea9f6ba`:

```bash
npm --prefix viewer run test:browser -- app-mockups.spec.js --grep 'a late comparison response after the popup closed|a selected original retracted by a poll while zoomed|with an open desktop aside and an unsent draft'
```

| Row | Integrated evidence | Result |
|---|---|---|
| 1 | `viewer/test/app-mockups.spec.js:1759`. Waited for the held comparison response to complete after reopening on another original. The new original, viewport, user text and pin stayed intact. Zoom shortcut changed the open viewer once. | Chromium and Firefox passed |
| 2 | `viewer/test/app-mockups.spec.js:2417`. Poll retracted the zoomed selection. It stayed selected and explicitly unavailable, retained the pin and draft, disabled artifact actions and never substituted a neighbor. | Chromium and Firefox passed |
| 3 | `viewer/test/app-mockups.spec.js:2625`. Opened from chat while a desktop aside held an unsent draft. Tab and Shift+Tab stayed in the popup. Escape closed it, focused the opener and preserved the aside draft. | Chromium and Firefox passed |

```text
6 passed (19.3s)
exit 0
```

### Full run and later checks

Pending independent verification.

## Known gaps / residual risks

Layout comparisons used real browser captures and geometry assertions. The comparison was reviewed visually. The task's optional uncommitted follow-up fixture edits were saved in scratch after its result. The stopped worker checkout was left in place because the cleanup command refused the dirty worktree.

## Remediation rounds

None started.

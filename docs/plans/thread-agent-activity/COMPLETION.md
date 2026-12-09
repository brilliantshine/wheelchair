---
slug: thread-agent-activity
date: 2026-12-09
implemented-by: Standard Claude Sonnet 5.5 (backend and frontend, frontend retry at xhigh), GPT-6.2 Sol sub-lead (integration and guide)
verified-by: []
---

# Completion Report — See helper agents working from the thread

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| Flow and authenticated API | this run | `viewer/app/routes.js:1181`, `viewer/app/agents.js:234`, `viewer/pages/thread.js:4700` | 12 Node checks and the integrated Chromium/Firefox run |
| Managed live helper selection, sorting and succession | this run | `viewer/app/agents.js:237`, `viewer/app/agents.js:244`, `viewer/app/agents.js:269` | Node selection, ordering and succession cases, plus row 2 below |
| Open app needs cards and quiet exemptions | this run | `viewer/app/agents.js:252`, `viewer/app/agents.js:255`, `viewer/app/agents.js:258` | Node permission, startup, quiet, closed card, resumed turn and waiting-on-workers cases |
| Account-held starts and public fields | this run | `viewer/app/agents.js:251`, `viewer/app/agents.js:265`, `viewer/app/agents.js:264` | Node field and account-held checks, plus browser account-only summary |
| Empty and archived threads, unknown guard refusal | this run | `viewer/app/agents.js:209`, `viewer/app/routes.js:73`, `viewer/test/app-thread-helpers.spec.js:62` | Node archive and auth checks, plus browser no-request checks |
| Sticky composer, expansion, overflow, phone pins and jump controls | this run | `viewer/pages/thread.html:67`, `viewer/pages/thread.css:986`, `viewer/pages/thread.js:4604` | Chromium and Firefox scroll and phone layout cases |
| Summary, row title and step, role, timing, amber badge, and plain text | this run | `viewer/pages/thread.js:4616`, `viewer/pages/thread.js:4648`, `viewer/pages/thread.js:4677` | Browser count, turn refresh, amber badge and HTML-looking title checks |
| Agents deep link | this run | `viewer/pages/thread.js:938`, `viewer/pages/agents.js:52` | Browser query check and row 2 below |
| Polling cadence, chat 304, failure, finishing and visibility | this run | `viewer/pages/thread.js:4694`, `viewer/pages/thread.js:4715` | Browser row 1, in-flight response and completion checks |
| Handoff shares the composer’s visibility | this run | `viewer/pages/thread.html:66`, `viewer/pages/thread.html:67`, `viewer/pages/thread.js:1099` | DOM containment and the current composer handoff rule |
| Agreed working and stuck mockups on phone and desktop | this run | `viewer/pages/thread.css:970`, `viewer/pages/thread.css:972`, `viewer/test/app-thread-helpers.spec.js:402` | Four screenshot comparisons at 390×844 and 1280×800 |
| Guide answer and index | this run | `docs/guide/threads.md:18`, `docs/guide/README.md:9` | Guide text and source-reference audit |
| Scope boundaries | this run | `viewer/app/agents.js:273`, `viewer/pages/thread.html:67`, `viewer/pages/thread.js:4700` | Diff inspection and existing Agents regression suite |

## Deviations from plan

The list can be shorter than the Spec’s maximum when expanded pins already occupy vertical space on a phone. This keeps conversation visible while preserving the four-row and 30dvh upper bounds. The strip uses the real app’s thread column at desktop widths. The first eligible open app needs card in thread order supplies the stuck title when several match. See the build Log for remaining display decisions.

## Routers

The existing viewer router covers the touched Agents projection, routes, thread page and suites. Ownership did not move.

## Validation evidence

`node --test viewer/test/app-thread-helpers.test.js viewer/test/app-agents.test.js` exited 0.

```text
# tests 32
# suites 0
# pass 32
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 437.384001
```

`WC_SHOT_DIR=<scratch> npm --prefix viewer run test:browser -- test/app-thread-helpers.spec.js` exited 0. This command exercised behavior and screenshot capture in Chromium and Firefox. The separately captured Chromium images were used for the four visual comparisons.

```text
  ✓  36 [chromium] › test/app-thread-helpers.spec.js:399:3 › working-phone screenshot at 390x844 (3.0s)
  ✓  37 [firefox] › test/app-thread-helpers.spec.js:368:1 › a reader at the bottom of a long chat is still at the bottom when the strip appears and goes (5.2s)
  ✓  38 [chromium] › test/app-thread-helpers.spec.js:399:3 › working-desktop screenshot at 1280x800 (3.0s)
  ✓  40 [chromium] › test/app-thread-helpers.spec.js:399:3 › stuck-phone screenshot at 390x844 (3.0s)
  ✓  39 [firefox] › test/app-thread-helpers.spec.js:399:3 › working-phone screenshot at 390x844 (3.3s)
  ✓  41 [chromium] › test/app-thread-helpers.spec.js:399:3 › stuck-desktop screenshot at 1280x800 (3.0s)
  ✓  42 [firefox] › test/app-thread-helpers.spec.js:399:3 › working-desktop screenshot at 1280x800 (4.1s)
  ✓  43 [firefox] › test/app-thread-helpers.spec.js:399:3 › stuck-phone screenshot at 390x844 (3.1s)
  ✓  44 [firefox] › test/app-thread-helpers.spec.js:399:3 › stuck-desktop screenshot at 1280x800 (3.1s)

  44 passed (2.2m)
```

The working and stuck screenshots at 390×844 and 1280×800 were compared against the four agreed mockups. The strip retains the accent and warning states, row separators, role pills, truncation and composer placement. The shipped thread has its own nav, pins, side columns and composer spacing. The Spec controls summary text and replacing a stuck row’s elapsed time with its reason.

The overflow and expanded-pin tests were rerun after preserving the 30dvh limit at a 160px viewport height. Chromium and Firefox reported `4 passed (10.7s)`.

### Check Once Built

| Row | Result and evidence |
|-----|---------------------|
| 1 | Passed in Chromium and Firefox. The browser test returned chat 304 while helpers changed, then returned a failed helpers response while a successful chat poll visibly changed the title. The last helper strip persisted and recovered on the next successful helpers response. `viewer/test/app-thread-helpers.spec.js:218` |
| 2 | Passed in an isolated real hub and browser on Chromium and Firefox. A saved lead succession kept the helper’s original `started_by`, made the successor the active lead, and left the helper live. The helpers route returned one matching record, the strip rendered one row, and clicking it opened the matching agent in the Agents detail panel. |

```text
chromium: real helpers route returned one inherited helper, the strip showed one row, and Agents opened that helper in its detail panel.
firefox: real helpers route returned one inherited helper, the strip showed one row, and Agents opened that helper in its detail panel.
```

### Full run and later checks

Pending independent verification.

## Known gaps / residual risks

None identified by the focused and integrated checks.

## Remediation rounds

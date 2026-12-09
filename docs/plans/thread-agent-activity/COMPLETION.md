---
slug: thread-agent-activity
date: 2026-12-09
implemented-by: Claude Sonnet 5.5 Standard, Claude Haiku 5.5 Light, and GPT-6.2 Sol for integration and guide
verified-by:
  - round: 1
    lane: GPT / GPT-6.2 Sol
    checks: Claude Standard workers and the integrated build
  - round: 2
    lane: GPT / GPT-6.2 Sol
    checks: Claude Standard and Light workers and the integrated fixes
  - round: 3
    lane: GPT / GPT-6.2 Sol
    checks: Claude Standard and Light workers and the final integrated build
---

# Completion Report — See helper agents working from the thread

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| Flow and authenticated API | this run | `viewer/app/routes.js:1181`, `viewer/app/agents.js:235`, `viewer/pages/thread.js:4701` | 13 Node checks and the integrated Chromium/Firefox run |
| Managed live helper selection, sorting and succession | this run | `viewer/app/agents.js:238`, `viewer/app/agents.js:245`, `viewer/app/agents.js:270` | Node selection, ordering and succession cases, plus row 2 below |
| Open app needs cards and quiet exemptions | this run | `viewer/app/agents.js:253`, `viewer/app/agents.js:256`, `viewer/app/agents.js:259` | Node permission, startup, quiet, closed card, resumed turn and waiting-on-workers cases |
| Account-held starts and public fields | this run | `viewer/app/agents.js:252`, `viewer/app/agents.js:266`, `viewer/app/agents.js:265` | Node field and account-held checks, plus browser account-only summary |
| Empty and archived threads, unknown guard refusal | this run | `viewer/app/agents.js:234`, `viewer/app/routes.js:73`, `viewer/test/app-thread-helpers.spec.js:62` | Node archive and auth checks, plus browser no-request checks |
| Sticky composer, expansion, overflow, phone pins and jump controls | this run | `viewer/pages/thread.html:67`, `viewer/pages/thread.css:986`, `viewer/pages/thread.js:4604` | Chromium and Firefox scroll and phone layout cases |
| Summary, row title and step, role, timing, amber badge, and plain text | this run | `viewer/pages/thread.js:4616`, `viewer/pages/thread.js:4646`, `viewer/pages/thread.js:4678` | Browser count, turn refresh, amber badge and HTML-looking title checks |
| Agents deep link | this run | `viewer/pages/thread.js:4634`, `viewer/pages/agents.js:283` | Browser query check and row 2 below |
| Polling cadence, chat 304, failure, finishing and visibility | this run | `viewer/pages/thread.js:4695`, `viewer/pages/thread.js:4716` | Browser row 1, in-flight response and completion checks |
| Handoff shares the composer’s visibility | this run | `viewer/pages/thread.html:66`, `viewer/pages/thread.html:67`, `viewer/pages/thread.js:1099` | Chromium and Firefox handoff case and DOM containment |
| Agreed working and stuck mockups on phone and desktop | this run | `viewer/pages/thread.css:970`, `viewer/pages/thread.css:972`, `viewer/test/app-thread-helpers.spec.js:447` | Four screenshot comparisons at 390×844 and 1280×800 |
| Guide answer and index | this run | `docs/guide/threads.md:18`, `docs/guide/README.md:9` | Guide text and source-reference audit |
| Scope boundaries | this run | `viewer/app/agents.js:274`, `viewer/pages/thread.html:67`, `viewer/pages/thread.js:4701` | Diff inspection and existing Agents regression suite |

## Deviations from plan

The list can be shorter than the Spec’s maximum when expanded pins already occupy vertical space on a phone. This keeps conversation visible while preserving the four-row and 30dvh upper bounds. The strip uses the real thread column at desktop widths, as the lead confirmed in verification. The first eligible open app needs card in thread order supplies the stuck title when several match. See the build Log for remaining display decisions.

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
| 1 | Passed in Chromium and Firefox. The browser test returned chat 304 while helpers changed, then returned a failed helpers response while a successful chat poll visibly changed the title. The last helper strip persisted and recovered on the next successful helpers response. `viewer/test/app-thread-helpers.spec.js:259` |
| 2 | Passed in an isolated real hub and browser on Chromium and Firefox. A saved lead succession kept the helper’s original `started_by`, made the successor the active lead, and left the helper live. The helpers route returned one matching record, the strip rendered one row, and clicking it opened the matching agent in the Agents detail panel. |

```text
chromium: real helpers route returned one inherited helper, the strip showed one row, and Agents opened that helper in its detail panel.
firefox: real helpers route returned one inherited helper, the strip showed one row, and Agents opened that helper in its detail panel.
```

### Full run and later checks

The third independent verifier passed the exact commit below. Its focused run passed 13 route tests and 44 browser checks with the screenshot capture enabled, confirmed both Check Once Built rows, and compared all four agreed mockups.

The first full-run process stopped before writing a summary. The restarted full run completed on the same clean commit.

```text
commit 99d01ba246b4b3c04bcb7ff806018e4d8cfca51c
suite viewer-browser exit 0 seconds 1169
suite viewer-node exit 0 seconds 328
suite machine exit 0 seconds 695
suite test-support exit 0 seconds 78
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 14
suite install exit 0 seconds 37
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 33
```

Focused checks on later commits: none.

## Known gaps / residual risks

None identified by the focused and integrated checks.

## Remediation rounds

### Remediation 1

The first independent verifier passed both Check Once Built rows and found two feature gaps. At 390×550, the expanded list and expanded build pin left no visible conversation. The existing scrollable pin list now takes a smaller share on short phones when the two panels are open. With both open at the same viewport, an isolated Chromium run measured 55 px of open conversation space where the verifier measured a 28 px overlap. The browser spec checks both this short viewport and the existing 390×844 case in Chromium and Firefox.

An ordinary helper that has yet to start stays in the expanded list. If only ordinary starts are present, the summary is empty and the toggle has its accessible name. The browser counts test checks one and two ordinary starts, and also checks that the button name follows the visible account count when it returns.

The lead confirmed that the desktop strip follows the app’s actual thread column between its sidebars. The mockup’s wider column did not require remediation. See `REMEDIATION-1.md` for the original findings.

The integrated browser rerun covered the two fixes and Check Once Built #1, with six passing cases across Chromium and Firefox. The real-route succession check also passed again on both browsers, covering Check Once Built #2.

### Remediation 2

At 390×550 with a multiline draft, verification 2 found a roughly 22 px overlap. The short-phone layout now holds the helper list to one scrollable row and uses the measured composer height to cap the expanded pin list. The same real server fixture measured 42 px of conversation in Chromium and 42 px in Firefox with the composer at its 120 px draft limit. The focused spec also covers the empty-draft state. `viewer/pages/thread.css:1009`

The stuck badge wraps long reasons in the row. The browser spec and real-route measurements in both browsers cover the full quiet-card title at 390 px. `viewer/pages/thread.css:997`

The quiet exemption uses the detector’s predicate on live children with work outstanding. A live worker waiting for its sub-lead’s answer no longer hides a quiet warning for that sub-lead. The Agents projection still governs the regular waiting state. The helpers and unchanged Agents output checks passed together, 33 tests. `viewer/app/agents.js:253`

The integrated browser checks covered the multiline draft, the long badge, and Check Once Built #1 in Chromium and Firefox. The real succession and deep link check passed in both browsers for Check Once Built #2.

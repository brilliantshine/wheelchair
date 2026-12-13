# Mockups popup remediation 2

Verification 2 checked commit `e7e7648ac67d32b0c6f32aca1ee891728e0e6aea`. Check Once Built 1–3 and the narrow, landscape and Files checks passed in Chromium and Firefox. The six-spec command finished with 469 passed, two skipped and the Firefox status-recovery failure below. The machine tool-name guard matched the comparison commit. The full runner has yet to start.

GAP: [desktop-layout] Approved desktop dark at 1440 × 900 — The Gear checklist V1 badge is gray on charcoal. The approved rail uses the same green treatment for V1 and both V2 badges. The captured V1 fill is #1c1f25 versus #1d2a23 in the reference. `viewer/pages/thread.js:4384`, `viewer/pages/thread.css:968-969`.
GAP: [phone-layout] Approved phone light at 390 × 844 — The composer and its actions sit 8 px too high. The empty error row adds 8 px below the actions and shortens the canvas. Send comment also renders on one line at 12 px versus two lines at 14 px in the approved layout with the same Inter font. `viewer/pages/thread.css:1184-1189`.
GAP: Exact-original polling — Conditional chat polls that return 304 skip the popup’s availability recheck. With a listed card and a seeded draft, the exact route was set to return 404. Chromium and Firefox processed 38 and 44 unchanged polls, respectively, without requesting that route again or showing the unavailable veil. A chat render can resume probing. `viewer/pages/thread.js:5562`, `viewer/pages/thread.js:5696-5712`, `viewer/pages/mockup-popup.js:169`.
GAP: Reopening an unavailable original — After a confirmed 404, closing and reopening during a 503 re-enables Send on the saved draft before any 200. Reproduced in Chromium and Firefox. `viewer/pages/mockup-popup.js:185-191`.
GAP: Comparison draft continuity — After drafting on a bound comparison original, close and reopen it while the exact comparison route returns 404. The dialog keeps the screen name and shows “Mockup unavailable.” The draft has no visible composer. Reproduced in Chromium and Firefox. `viewer/pages/mockup-popup.js:152-165`.
GAP: Focused browser validation — Firefox’s “an open original that goes 404 stays unavailable through a 503 and returns only on a 200” failed at `viewer/test/app-picture-zoom.spec.js:808`. After the fixture switched to 200, `.mp-veil` remained visible through the 5 s assertion timeout. The isolated Firefox retry passed. The exact test is absent at the comparison commit.
GAP: repo law CONTRIBUTING.md:43 — The picture guide retains stale viewport references after the shared controller moved. For example, its Space and middle-button gesture citation still points to line 160, which now handles wheel zoom. The gesture branch moved to line 196. — `docs/guide/asides-diagrams-mockups.md:35`, `viewer/pages/picture-viewport.js:160`, `viewer/pages/picture-viewport.js:196`.

## Tasks

- T4 owns exact-source availability across unchanged polls and reopen, comparison draft continuity, deterministic route regressions and the shared viewport guide citations.
- T5 owns the remaining desktop version badge and phone composer geometry and typography, including the two exact visual states.

The original comparison roster and its evidence remain historical. Verification 2's fresh receipt and evidence are kept with its own round. Continue Full verification at the repaired commit after both tasks have passed acceptance.

The verifier saved its FAIL report and captures, but the authorized exact reconciliation reported no recorded completion. Custody was preserved with zero missing sources. The same reconciliation confirmed the exact stop. A same-slot recovery start then returned the replacement verifier's name and attempt, which match the roster. The roster omits the replacement's checkout fields, and its isolated Git checkout is pinned to `e7e7648ac67d32b0c6f32aca1ee891728e0e6aea`. It will supply the current round's result while T4 and T5 repair the checked findings. The original report and captures are retained separately.

### Findings added by the same-slot rerun

GAP: Check once built #2 — Retracting a zoomed selection in a two-screen Earlier mockups set switches to the neighboring original at Fit and hides the unsent draft. The published-version fixture passes. Both browsers reproduced the legacy case.

GAP: Bound comparison availability — When the exact comparison route starts returning 404 while the chat row still advertises it, polls leave Send and downloads enabled. Reopening on that 404 shows the unavailable message but hides the saved composer until the original loads successfully. Reproduced in both browsers.

GAP: Space-drag during placement — Immediately after Comment on a spot focuses Place pin at center, holding Space and dragging draws an area and leaves the viewport stationary. Focusing the canvas first lets the same gesture pan. Reproduced in both browsers.

The desktop layout finding also identified the filled blue outline on Fit as a difference from the approved dark render. The phone layout finding also identified the default primary color as `#2c6fb3` instead of the approved `#1f6fb8` for Close and Send. These refine the two layout findings already listed above.

T6 owns the three added functional cases. T7 follows T5 on the remaining layout treatments. The other route and composer gaps corroborate the original verification 2 findings.

The same-slot rerun's exact reconciliation found its durable report. The comparison checkpoint accepted the report and published both captures. The roster confirmed the verifier stopped. Receipts are preserved with the pass 2 launch and comparison evidence.

# Private entry verification fixes

Checked commit `cd3748126a490cd16e1bdeb9a2865fc9d25eb9d1`.

## Findings

- GAP: Two-tab stale Remove validation — The required browser run timed out waiting for the stale Remove error in Firefox. The edit form remained open, and three isolated reruns passed — viewer/test/app-private-secret-card.spec.js:1172, browser.log.
- GAP: Deadline cleanup — Rare path: a redraw just after the deadline can clear the expiry timer while the unchanged waiting payload leaves both Open buttons visible. Both browsers reproduced this with a redraw 1 ms after expiry. Activation still kept the page closed — viewer/pages/thread.js:1955 and :3392, deadline.log.
- GAP: Approved light mockups — All four built states use a lighter blue primary button with dark text. The approved light mockups use dark blue with white text. The sampled fills were #5b9dd9 built and #2c6fb3 approved in both browsers — screenshot pairs below.
- GAP: mockup-thread-waiting-saved-desktop.html — At 1280 × 900 the sign-in address wraps to two lines in both built captures. The approved desktop card fits the same address on one line next to the code — viewer/pages/thread.css:736 and :797, desktop pair below.
- GAP: Lead card guidance — The canonical private-secret card instructions still tell leads to direct users to a bookmark, which conflicts with the updated guidance to use the saved address from the card when available — protocol/app/cards-lead.md:359 and protocol/app/lead.md:1060.

A single ordinary render after expiry can leave the obsolete actions visible until another state change. The explicit deadline acceptance requires timely cleanup during normal polling, so this goes to remediation with the other findings.

## Tasks

- T4 fixes the deadline redraw and the approved colors and desktop layout in the thread page.
- T5 stabilizes the two-tab regression test and updates the lead's private-secret card guidance.

# Verification attempt 2 remediation

Checked commit `8eac534b76aef7646bccad6299065bcd7fc9e5c2`. GPT-6.2 Sol ran after the requested Claude lane was unavailable. The first remediation reproductions passed, as did every completed Spec and picker command.

## Gaps as reported

GAP: S1 — A queued project-lead press is missing from the receiving thread. An authorized press saved the expected marker with `source: card` and showed “by your project lead” on the answered card, but the chat had no queued press. `viewer/pages/thread.js:307` filters the queue to `source: user`. The browser test seeds its press as `source: user` at `viewer/test/app-project-lead.spec.js:453`. [Isolated reproduction](/tmp/wc-1000/bab5b44104d7/wc-scratch-aX9Kfy/queued-press.log)

GAP: S4 — Both project lead conversation mockups place the message field and Send button 8 px too high. The outer composer and divider match. The controls start at y=769 in the phone mockup versus y=777 in the app, and y=725 versus y=733 on desktop. [Measurements](/tmp/wc-1000/bab5b44104d7/wc-scratch-aX9Kfy/detail/measurements.json)

GAP: S4 — `mockup-popup-desktop` shows a 50 px Usage page composer behind the pop-up. The app shows a 122 px composer, with its divider about 72 px higher. The question’s answer field matches within 1 px. [Measurements](/tmp/wc-1000/bab5b44104d7/wc-scratch-aX9Kfy/detail/measurements.json)

## Tasks

| Task | Scope | Validation |
|---|---|---|
| R4 | Render a real queued project lead press, retaining the card queue kind and existing user actions. | Project lead and pop-up browser specs, isolated press reproduction, guide citation check. |
| R5 | Match inner conversation composer controls and the desktop pop-up background composer in the mockups. | Isolated screenshots and the S4 browser command. |

## Dispatch

| Task | Session | Ownership | Review |
|---|---|---|---|
| R4 | `wc-7943d8c37ef7-worker-17`, Standard GPT-6.1 Terra | Thread chat rendering, faithful browser regression, and shifted guide references | tricky |
| R5 | `wc-7943d8c37ef7-worker-18`, Standard GPT-6.1 Terra | Three approved mockup artifacts | tricky |

- R4 accepted (band: self). Only the receiving thread's pending chat includes the project-lead card entries. Its message count and user-only actions continue to use user entries. The 69 browser tests passed, and the original isolated machine-route reproduction showed the card source, correct attribution, and queued press bubble. The altered Send now source line was checked against the guide citation.
- R5 accepted (band: self, three approved artifact endpoints reviewed). Moving each inner send row 8 px matches the app at both sizes. The desktop pop-up's background composer box is 122 px high, with the divider within one pixel of the app. The isolated measurements were independently reproduced and the S4 browser rerun passed 259 tests with 2 skipped.

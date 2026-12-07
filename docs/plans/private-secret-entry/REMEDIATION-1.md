# Verification remediation 1

Checked commit `0ddc22676559ff8be0b11c87252a32cb18a46492`. GPT reported seven gaps. Gemini reported none.

## Findings

- GAP: Spec §3 grant expiry — An expired grant stays in broker memory while the service is idle and clears on the next request. The eight-hour limit prevents further use, but it does not clear the idle grant at expiry — `secret-helper/broker_state.py:166`, `secret-helper/service.py:482`, [fake-clock probe](/tmp/wc-1000/c3b25e618ac0/wc-scratch-Ezim0R/idle-expiry.log).
- GAP: Spec §3 historical receipts — The thread says “Available up to 8h” for every supplied card, including a late definitive receipt whose data explicitly omits availability because the grant may have expired or changed — `viewer/app/private-secrets.js:227`, `viewer/pages/thread.js:2562`.
- GAP: `mockup-thread-request-mobile-v3.html` — The built 390×844 initial viewport clips the blocked-card heading and approval badge. The real stale-revision path also returns a generic “Refused” card with no destination, while the browser comparison injects the approved “Needs owner approval” state — `secret-helper/broker_state.py:391`, `viewer/pages/thread.js:2533`, [real broker fixture](/tmp/wc-1000/c3b25e618ac0/wc-scratch-Ezim0R/owner-boundary.log), [comparison](/tmp/wc-1000/c3b25e618ac0/wc-scratch-Ezim0R/shots/comparison-thread-request-mobile.png).
- GAP: `mockup-thread-after-warning-mobile-v3.html` — The post-exposure warning omits the replacement-request row and “Copy request code” action shown in the approved screen. The warning only offers Dismiss — `viewer/pages/thread.js:1425`, [comparison](/tmp/wc-1000/c3b25e618ac0/wc-scratch-Ezim0R/shots/comparison-thread-after-warning-mobile.png).
- GAP: `mockup-private-entry-mobile-v3.html` — The built destination grid swaps Machine and Approved host, and the active-key removal strip sits directly below the paste form instead of at the bottom of the 390×844 view — `secret-helper/web/index.html:95`, [comparison](/tmp/wc-1000/c3b25e618ac0/wc-scratch-Ezim0R/shots/comparison-private-entry-mobile.png).
- GAP: `mockup-private-entry-desktop-v3.html` — The approved overview groups owner sign-in, destination approval and removal in three panels. The built overview puts sign-in on a separate screen and uses the third panel for recent submissions, moving approval and removal to different columns — `secret-helper/web/index.html:47`, `secret-helper/web/index.html:168`, [comparison](/tmp/wc-1000/c3b25e618ac0/wc-scratch-Ezim0R/shots/comparison-private-entry-desktop.png).
- GAP: repo law CONTRIBUTING.md:97 — Both new browser specs assert horizontal scroll containment and are missing from the Firefox list — `viewer/test/app-private-secret-card.spec.js:135`, `viewer/test/private-secret-owner.spec.js:692`, `viewer/test/firefox-specs.js:43`.

## Work

| Gap | Task | Objective |
|---|---|---|
| 1 | T8 | Clear idle grants at expiry and test the timer without request traffic. |
| 2 | T9 | Show historical submission status without claiming current availability. |
| 3 | T9 | Fit the thread state in the approved viewport and show the real broker approval refusal. |
| 4 | T9 | Show a copied request only when the lead explicitly requests a replacement for a credential exposed in chat. |
| 5 | T10 | Restore the approved mobile grid and bottom removal control. |
| 6 | T10 | Show sign-in status, approval, and active keys as the three desktop panels. |
| 7 | T9 and T10 | Run both layout specs in Chromium and Firefox and handle any browser fixture differences. |

All gaps apply to ordinary workflow, an approved screen, or repository law.

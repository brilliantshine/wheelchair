# Verification remediation 3

Checked commit `9563134bae11fb651f9ac12aec1a71bf20b09c83`. Gemini passed. GPT found three distinct gaps. The previous v3 gaps about visibility, action placement, warning copy and owner controls passed. The lack of card spacing and loss of draft edits while paused were first reported in this attempt.

## Findings

- GAP: `mockup-thread-request-mobile-v3.html` — The three mobile cards touch. The approved view has 10 px between cards. The waiting card is 327 px tall in the build and 374 px in v3. — [Browser measurements](/tmp/wc-1000/1b8c1163022f/wc-scratch-vpyu8r/geometry.log)  
- GAP: Spec §4, preserve surrounding draft text — Safe text typed while the composer is paused disappears on reload. A second credential detection replaces the previously preserved paragraph. — [Browser reproduction](/tmp/wc-1000/1b8c1163022f/wc-scratch-vpyu8r/paused-draft.log) · [thread.js](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-a4102d8f545b-verifier-5/viewer/pages/thread.js:81)  
- GAP: Spec §3, browser validation — The Firefox dark-theme run failed twice because the test checked the captured presses immediately after clicking “Talk about it” and had only captured Decline. A scratch version that waited for both requests passed. The comparison commit has no copy of this spec. — [Failed run](/tmp/wc-1000/1b8c1163022f/wc-scratch-vpyu8r/browser-dark-retry.log) · [Timing check](/tmp/wc-1000/1b8c1163022f/wc-scratch-vpyu8r/timing.log)

## Work

| Gap | Task | Objective |
|---|---|---|
| 1 | T13 | Use v3 spacing between adjacent private request cards and bring the waiting card height in line with the approved mobile layout. |
| 2 | T13 | Persist scrubbed surrounding draft text while paused, including safe edits and repeated credential detections across reload. |
| 3 | T13 | Wait for both observed requests in the browser test before asserting, including Firefox in dark theme. |

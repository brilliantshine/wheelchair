# Verification remediation 4

Checked commit `9ea1c699d4cbf91a2fdcd93b3fa41acf7e302a13`. Gemini passed. GPT confirmed the prior Firefox timing and paused-draft persistence fixes. It found a remaining waiting-card height difference and a new draft formatting regression.

## Findings

- GAP: `mockup-thread-request-mobile-v3.html` — Both gaps between cards measure 10 px, and every request control is visible at 390 × 844. The waiting card measures 357.5 px in Chromium and Firefox versus 374.0 px and 374.1 px in v3. The directions take two lines instead of three, and “Talk about it” stretches to the width of the Copy button. — [Built measurements](/tmp/wc-1000/2bc214f1552d/wc-scratch-lIfOMx/light.log) · [v3 measurements](/tmp/wc-1000/2bc214f1552d/wc-scratch-lIfOMx/mockups.log) · [Side-by-side](/tmp/wc-1000/2bc214f1552d/wc-scratch-lIfOMx/shots/comparison-thread-request-mobile.png)  
- GAP: Spec §4, preserve surrounding unsent text — Safe edits survive reload and merge when a second credential is appended. The composer still strips indentation and drops legitimate repeated paragraphs within a single paste. In both browsers, “Request private entry” restored an indented `worker A` without its indentation and reduced two `Retry` paragraphs to one. — [Browser reproduction](/tmp/wc-1000/2bc214f1552d/wc-scratch-lIfOMx/paused-draft.log) · [Draft merge code](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-a4102d8f545b-verifier-7/viewer/pages/thread.js:39)

## Work

| Gap | Task | Objective |
|---|---|---|
| 1 | T14 | Match the approved waiting card directions and Talk about it action width. Preserve the measured 10 px gaps and viewport fit. |
| 2 | T14 | Preserve indentation, blank lines and repeated safe paragraphs verbatim during draft scrubbing and recovery. |

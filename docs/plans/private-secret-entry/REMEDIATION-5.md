# Verification remediation 5

Checked commit `4f6a66847db43bbf251f2f33340b66a0fed80546`. Gemini passed. GPT confirmed the waiting card, draft fidelity, browser suites, and Round 14 fixes, and measured a desktop panel alignment difference. It confirmed the prior panel order, viewport fit, visible controls and approval explanation.

## Finding

- GAP: `mockup-private-entry-desktop-v3.html` — At 1280 × 900, the three owner panels start 69 px higher and are 97–98 px taller than v3 in both browsers. All controls fit, but the spacing differs visibly from the approved screen. — [Built geometry](/tmp/wc-1000/c3d1e8da60f1/wc-scratch-J8g4wr/light-owner.log) · [v3 geometry](/tmp/wc-1000/c3d1e8da60f1/wc-scratch-J8g4wr/mockups.log)

## Work

| Gap | Task | Objective |
|---|---|---|
| 1 | T15 | Match the desktop positioning and vertical proportions of the three owner panels and paste form while retaining the required live controls and detail disclosures. |

# Verification remediation 7

Checked commit `b9c7a10e75d3b81c44d9976205e4e23621fbc4ef`. Both verifiers accepted long operation metadata wrapping and the v3 screens. GPT reproduced one new heading overlap at the 720px desktop breakpoint, present before metadata wrapping. Gemini passed.

## Finding

- GAP: Spec §2, owner destination review at 720 × 900 — In Chromium and Firefox, the Active keys panel covers part of the pending proposal count, and Refresh extends past the viewport. The proposal count ends at x≈493 while the next panel starts at x=480. Refresh ends at x≈721.4. The same failure reproduces with the pre-Remediation-6 stylesheet. [CSS](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-a4102d8f545b-verifier-13/secret-helper/web/entry.css:698) · [Probe, exit 1](/tmp/wc-1000/adb8d32787eb/wc-scratch-e8lBCb/heading.log) · [Pre-remediation probe, exit 1](/tmp/wc-1000/adb8d32787eb/wc-scratch-e8lBCb/heading-baseline.log) · [Desktop owner v3, 720 px stress capture](/tmp/wc-1000/adb8d32787eb/wc-scratch-e8lBCb/shots/chromium-owner-header-overflow-720x900.png)

## Work

| Gap | Task | Objective |
|---|---|---|
| 1 | T17 | Keep panel headings, pending count, owner sign-in status and Refresh inside their columns at the desktop breakpoint. |

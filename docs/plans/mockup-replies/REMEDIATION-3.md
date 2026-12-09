# Verification attempt 3 remediation

Checked commit `8c0232e049a8da0c5fdde680583aafaa3cbfc5ce`. Comparison commit `4e7226ebdd2578e1fb5812706a81974d953319db`. Picker base `5efa7e7dc3c05ca032ffea8de46eee744ccf2902`.

## Findings

GAP: Historical full-size return — When Versions 1 and 2 share their first card, switching to Version 1 leaves the full-size link pointed at Version 2. The picture page’s Back to thread link reopens Version 2. Reproduced in Chromium and Firefox at both viewports. The link updates only when the selected card remounts.
GAP: Approved preview framing — The approved captures show the bottom navigation inside the sample mockup. The built previews clip it in both reply, approval and twelve-screen captures and in the phone overlay. For example, the desktop reply iframe extends to y=764 while the stage clips it at y=639. The phone approval iframe extends to y=490 while its stage clips it at y=410.

## Tasks

| Finding | Deliverable | Owner and scope | Validation |
|---------|-------------|-----------------|------------|
| 1 | Refresh desktop and mobile full-size href when the overlay version changes even if the card and iframe stay mounted | T10, group stage and overlay JS | Two saved versions share the first card. Switch to the earlier version, assert same iframe, open full size and return to exact earlier version in Chromium and Firefox on phone and desktop |
| 2 | Fit the complete screen within the bounded reference stage, preserving the layout and actions | T10, stage CSS and Playwright assertions | Isolated approved sample captures show the entire preview at both device sizes. Validate iframe bounds and visible bottom content while preserving established stage geometry and row/focus checks |

The third verifier passed the prior approval, handoff and layout findings. These two defects are the first independent findings for the unchanged-card link refresh and the clipped preview content. Neither is a rare path.

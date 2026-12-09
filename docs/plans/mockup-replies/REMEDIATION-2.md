# Verification attempt 2 remediation

Checked commit `5efa7e7dc3c05ca032ffea8de46eee744ccf2902`. Comparison commit `4e7226ebdd2578e1fb5812706a81974d953319db`. Picker base `31a374b02abb49490bd214e9a00dd4475fd5cbf4`.

## Findings

GAP: Exact approval ownership — After an Approve press closed the old question, retraction returned 422. A newer proposal opened, but `agree` still promoted the old members and left the newer question pending. The newer-proposal check applies only to ordinary chat evidence.
GAP: Reopened revision after v5 handoff — The imported thread retained agreement `B` and current version `C`. The prescribed restore returned `409 an imported approval is read-only`, so the agreed set could not become the baseline for the next revision.
GAP: Lead agreement protocol — The lead instructions say to match the Spec’s paths and sizes to the agreement receipt. The receipt contains ordered card IDs only, and the instructions omit the lookup needed to obtain the paths and sizes.
GAP: Desktop reply mockup — The preview height now matches within 2 CSS px and the actions are visible. The preview measures 656 px wide against 782 px approved.
GAP: Current overlay mockups — Phone lacks the sheet handle, starts the preview at y=184 instead of y=219, and places **Open full size** under the list instead of beside **Version history** in the footer. Desktop lacks the visible **Screens** heading.
GAP: Desktop approval mockup — Both decisions are visible, but the stage is 232 px wide against 388 px approved. The approved near-even preview/list split becomes 232/380 px.
GAP: Twelve-screen phone mockup — **Changed** is inside the selected row and the row is visible. The approved guidance below the list explaining how to select a screen and scroll the list is missing.
GAP: Twelve-screen desktop mockup — At the approved reading position, the action row starts at y=751 behind the composer at y=745. The approved view shows both actions above the composer and gives the preview 402 px of width. The built preview has 266 px.

## Tasks

| Finding | Deliverable | Owner and scope | Validation |
|---------|-------------|-----------------|------------|
| 1 | Supersession fence for all new agreement evidence | T8, approval transition | Press, typed and chat evidence cannot promote an older question after a newer proposal |
| 2 | Restore the recorded baseline after import | T8, approval/gallery relay and protocol | v5 import with agreed B and current C, restore B by recorded set, next revision uses B, imported question remains read-only |
| 3 | Exact paths and sizes for the lead workflow | T8, receipts and protocol | Resolve ordered card IDs to real authenticated artifacts and exact dimensions |
| 4 | Desktop reply stage width | T9, thread layout | Same 1440 × 900 sample reading position, stage near approved 782 and actions visible |
| 5 | Overlay grip, header, footer and desktop list heading | T9, thread layout | Phone stage top near y=219, original sheet top 112, visible footer actions, desktop Screens, anchor and focus |
| 6 | Desktop approval preview/list split | T9, thread layout | Stage near approved 388, exact selected order and both actions visible |
| 7 | Phone long-list guidance | T9, thread layout | Clear selection/scroll instructions near list, badge and original row still visible |
| 8 | Desktop long-list stage width and actions | T9, thread layout | Stage near approved 402, at approved feedback/byline reading position both actions clear composer |

The first attempt’s four handoff corrections passed independently in the second attempt. The remaining visual items are the second pass on the affected surfaces. No rare paths were accepted.

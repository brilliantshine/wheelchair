# Verification attempt 5 remediation

Checked commit `3f1bf7d16a38b652a316457d8b26ff7da47f94a7`. Comparison commit `4e7226ebdd2578e1fb5812706a81974d953319db`. Picker base `15a68887d894612049182d48fd496f29ae16c13d`.

## Findings

GAP: Twelve-screen desktop mockup — The approved state shows all 12 rows beside a 398 px preview. At the same viewport, the built preview is 334 px high and the list shows seven full rows with screen 11 selected. This is the same sizing recorded in attempt 4.

GAP: Twelve-screen phone mockup — The approved hint tells the reader that the preview stays above the list and gives the count of names above the current scroll position. The built hint only says to scroll for more names.

GAP: Canonical mockup card protocol — The card rules still say all mockups appear in one gallery at the first mockup’s place in chat. The verified workflow places new publications in designer reply rows and opens the current set in an overlay.

GAP: Legacy agreement receipt contract — The card rules specify `artifacts/` for the exact agreed file path. Recovering, proposing and agreeing a legacy diagram returned `docs/plans/demo/graphs/legacy.html` in both receipts. The app preserved the correct legacy path.

| Finding | Deliverable | Owner and scope | Validation |
|---------|-------------|-----------------|------------|
| Desktop list | Show all twelve names and the approved preview scale at the reference desktop viewport, with both actions reachable above the composer at the matched reading position | T12, shared group renderer/styles and browser fixture | Approved sample capture and measured stage, rows, actions and full frame visibility at 1440 × 900 |
| Phone hint | Explain the location of the preview and report the offscreen name count above the list as it scrolls | T12, same renderer and fixtures | Approved sample capture and selection/manual scrolling at 390 × 844 |
| Card description | Describe designer reply placement, overlay and preserved legacy links | T13, canonical cards-lead.md | Compare with current protocol, guide and observed UI |
| Receipt path | Describe the actual frozen paths for artifacts and legacy graphs | T13, canonical cards-lead.md | Existing protocol rules fixture and actual legacy proposal/agreement receipt |

All six suites passed, including the full handoff browser spec and both originally failing cases. Check Once Built row 1, the original standalone comparison links and shared-member historical return passed at both sizes in both browsers. Full remains pending. No gap was accepted as rare.

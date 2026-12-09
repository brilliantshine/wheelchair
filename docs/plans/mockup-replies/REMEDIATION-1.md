# Verification attempt 1 remediation

Checked commit `31a374b02abb49490bd214e9a00dd4475fd5cbf4`. Comparison and picker base `4e7226ebdd2578e1fb5812706a81974d953319db`.

## Findings

GAP: v5 handoff reply ordering — Advance saved two distinct replies with sequence `3`, then the next export failed with `invalid mockup reply` — `viewer/app/handoff-groups.js:57`, `:177`.
GAP: v5 handoff approval settlement — Advance received a settled approval for version `B`, but retained the matching imported question as pending and re-exported it with no settled version — `viewer/app/handoff-groups.js:184`.
GAP: v5 handoff exact agreement — The validator accepted a question for ordered members `[c, a]` with an agreement pointing to `[b, c]` — `viewer/app/handoff-groups.js:77`, `:81`.
GAP: Publication replay after Advance — The merge discarded the local publication metadata. A retry with a changed caption went from HTTP 409 to replay success — `viewer/app/gallery.js:161`, `:219`.
GAP: Phone-only reply mockups — The preview stage is substantially taller at both sizes. At 390 × 844 its action buttons extend below the visible chat area in the approved reading position — phone and desktop captures, `viewer/pages/thread.css:974`, `:1012`.
GAP: Current overlay mockups — The phone sheet starts at 56 px instead of the approved 112 px, and the desktop preview is substantially taller. The return hint sits at the bottom of the overlay at both sizes, separated from the list and preview actions — phone and desktop captures, `viewer/pages/thread.css:1034`, `:1043`, `:1054`.
GAP: Approval mockups — The tall preview pushes both approval actions out of view at 390 × 844 and partially clips them at 1440 × 900 in the approved question position — phone and desktop captures, `viewer/pages/thread.css:974`, `:999`.
GAP: Twelve-screen mockups — The selected screen’s **Changed** badge is outside its list row. At 390 × 844 the enlarged preview pushes the selected row off-screen when the feedback and reply heading are in view — phone and desktop captures, `viewer/pages/thread.js:3352`, `viewer/pages/thread.css:974`.

## Tasks

| Finding | Deliverable | Owner and scope | Validation |
|---------|-------------|-----------------|------------|
| 1 | Unique retained reply order after Advance | T6, handoff group merge | Colliding seq, equal-time order, idempotent Advance and export |
| 2 | Updated historical settlement with original identity | T6, handoff approval restore | Pending to settled with version, re-export, preserved native evidence |
| 3 | Exact agreement membership fence | T6, handoff validator | Reject member mismatch and wrong order before claim |
| 4 | Private local receipt retention | T6, gallery version merge | Exact replay and conflict after Advance without current mutation |
| 5 | Phone-only stage/actions matching reference | T7, thread JS/CSS | Phone and desktop capture plus stage/action geometry |
| 6 | Overlay placement, stage and return hint | T7, thread JS/CSS | Phone and desktop capture, modal test and real chat anchor |
| 7 | Approval stage and readable actions | T7, thread JS/CSS | Phone and desktop capture, exact question controls |
| 8 | Twelve-screen stage and selected row badge | T7, thread JS/CSS | Phone and desktop capture, selection/list geometry |

The four handoff items touch shared model files. One worker sequences them on its own branch. The four visual items use the same renderer and stylesheet, so a second worker sequences those on a disjoint branch. All are normal-use or approved visual requirements. Accepted risks remain empty.

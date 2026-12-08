# Verification 2 remediation

Checked commit `ab9d5a68dda02ed118be8fa049a9e30c6016f1df`. Both new gaps affect normal use. The first three regressions passed this attempt.

## Verifier gaps

GAP: Live updates — A reader following the bottom falls behind when one poll contains both a historical edit and a disjoint latest page. In Chromium and Firefox, editing an existing row and adding 110 rows left the timeline at `history-154` while the hub returned `history-239`. Both browsers reached `history-239` at the comparison commit. — [Revision handling](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-373f4059e53f-verifier-2/viewer/pages/thread.js:4040), [browser evidence](/tmp/wc-1000/4bcf02be37dc/wc-scratch-x7W807/bottom-revision.log)

GAP: Assistant notice history — Once a source notice is marked seen, reloading drops the notice and its source link. Loading older messages did not recover either in Chromium or Firefox. Both browsers retained the notice and link at the comparison commit. — [Discovery filter](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-373f4059e53f-verifier-2/viewer/pages/thread.js:3765), [browser evidence](/tmp/wc-1000/4bcf02be37dc/wc-scratch-x7W807/notice.log)

## Tasks

### R2-1 — Follow the latest page across a simultaneous historical edit

The GPT sub-lead owns the latest polling branch in `viewer/pages/thread.js` and the regression in `viewer/test/app-chat-stability.spec.js`. Use the latest page directly for a bottom follower if a historical mutation also leaves a disjoint page. Merge refreshed and latest pages only when their current keys overlap. Verify a simultaneous old-row edit and 110-row append, the resulting latest position, the older cursor and the existing seam check in Chromium and Firefox.

### R2-2 — Preserve seen source notices and their links in loaded history

A GPT worker owns the notice projection and its older controls in `viewer/pages/thread.js`. Separate seen status from visibility. Retain discovered notice records and show seen notices in the loaded interval, with bounded display and a way to load prior notice history through the existing button. Preserve existing reveal of the first unseen notice even when discovery encounters only seen pages first. Cancel stale import responses and apply warm removals and genuinely backdated notices. The sub-lead owns the reload and older history regression in `viewer/test/app-assistant.spec.js`. Validate with the three specified browser suites.

## Integration evidence

- R2-1 passed a ten-test Chromium and Firefox run. The simultaneous edit and 110-row append kept a bottom follower at the latest page, with omitted rows reachable from the older cursor. The original disjoint, anchored, seam, and import checks also passed in both browsers.
- R2-2 was dispatched to `wc-373f4059e53f-worker-16` (GPT Standard). The integration test reloads after marking a source notice seen and opens the older page to confirm the existing source link. An assistant conversation containing only seen notices also has a bounded initial display and working older control.
- R2-2 accepted (band: self) after integration. Seen source notices remain indexed and appear within the displayed time window. The notice-only load extends the display in batches of 50. The assistant reload regression and the seen-notices-only bound passed in both engines.
- Corrected the withdrawal fixture to put the historical card in historical card order and open its link after withdrawal. Its previous append gave an earlier timestamp to a latest-list entry, contrary to the renderer's ordering contract. The final integrated browser rerun passed all 91 tests.

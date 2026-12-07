# Verification 1 remediation

Checked commit `99a2146852ad0eab683b50710b69711c0702485f`. All three gaps affect ordinary thread usage and need fixes.

## Verifier gaps

GAP: Files sidebar — When two cards reference the same artifact and only the newer card is in the recent page, the sidebar links to the older card. The synthetic browser fixture showed “Old flow” in compact chat and “Current flow” at the comparison commit. [Card ordering](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-373f4059e53f-verifier/viewer/pages/thread.js:107) · [Sidebar selection](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-373f4059e53f-verifier/viewer/pages/thread.js:1227)

GAP: Historical completion state — A historical Done card showed `Ready` and `Waiting` after its merge receipt fell outside the loaded page. The same synthetic completion showed both PRs as `Merged` at the comparison commit. [Compact projection](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-373f4059e53f-verifier/viewer/app/compact.js:120) · [Badge calculation](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-373f4059e53f-verifier/viewer/pages/thread.js:2758)

GAP: Card links — An edit between initial load and lookup caused the page to discard a valid response for an unloaded card. The next poll caught up to the new revision, but the hash still pointed to an absent card. [Lookup revision check](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-373f4059e53f-verifier/viewer/pages/thread.js:165) · [Initial hash handling](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-373f4059e53f-verifier/viewer/pages/thread.js:4071)

## Tasks

### R1-1 — Preserve metadata card order

The sub-lead owns `viewer/app/compact.js`, the metadata adapter in `viewer/pages/thread.js` and the Files browser regression in `viewer/test/app-chat-stability.spec.js`. Carry original card positions only for returned bodies and combine them when the browser keeps multiple pages. The latest of two artifact cards pointing to the same file must win even when the older card is outside the page. Validate with targeted Node API tests and the Chromium and Firefox Files regression.

### R1-2 — Keep PR merge outcomes independent of history window

The sub-lead owns `viewer/app/compact.js`, the badge helper in `viewer/pages/thread.js` and the completion browser regression in `viewer/test/app-chat-stability.spec.js`. Publish only the PR URLs supported by merge notices. Showing a Done card with its merged notice outside both the recent and target pages must still show the two Merged badges. Validate with targeted Node API tests and the Chromium and Firefox completion regression.

### R1-3 — Resolve link after racing revision

A GPT worker owns lookup state in `viewer/pages/thread.js`. Retain the same target for a latest refresh and a bounded retry on revision change. Discard requests across import, jump-to-latest or another explicit target. A successful lookup renders and focuses the target. The existing main-page hash, decision and aside paths share the retry. The sub-lead owns the damaging race regression in `viewer/test/app-chat-stability.spec.js`. Validate with the specified browser command and the focused race.

## Integration evidence

- R1-1 and R1-2 passed the real-hub browser run in Chromium and Firefox, four tests total. The sidebar chooses the newer card for the shared artifact. Two PR badges remain Merged when the historical receipt row is absent from the DOM.
- The specified viewer Node command passed 86 tests after the metadata changes.
- R1-3 was dispatched to `wc-373f4059e53f-worker-15` (GPT Standard).
- R1-3 accepted (band: self). Explicit navigation retries three times at most and keeps its own cancellation token. Chromium and Firefox focused checks passed for the actual raced link.
- The integrated focused rerun passed 10 tests across all three gaps and both Check Once Built rows. The specified browser suites passed all 87 tests.

# Full-run remediation after verification attempt 2

Independent verification passed on `4a4bd463b96f7f27d29c364e0d752ea5123d8f50`. The starter full run exposed a branch-specific scroll regression in narrow thread detail.

> GAP: The sidebar redraw interrupts scrolling in the narrow conversation, where the sidebar is hidden. Jump to the latest message can remain visible after its click because the hidden sidebar cancels the chat's smooth jump.

The cached full browser suite failed `viewer/test/app-screenshot-view.spec.js` in Chromium at line 57, “a screenshot loading in place updates the jump-to-latest button.” The Jump to the latest message button stayed visible. A deterministic follow-up instrumented document scroll writes and dispatched the existing list refresh event on a real narrow thread. The branch wrote document scroll once even though its list was hidden. Comparison commit `ea3b574c6564e08e034620d3e3d8f0d72fe3431c` wrote zero times. Repeating the existing screenshot test on main passed four times.

The browser suite also saw a transient failure in `viewer/test/app-chat-stability.spec.js`, “an anchored reader can jump to latest after a multi-page append,” with the last card missing at its five-second assertion. Targeted reruns passed on both the build and comparison commit. Re-run both suite files on the next pinned revision without classifying the latter failure as already on main.

The viewer Node suite exceeded its 900000ms supervisor limit under host load. The same suite command then completed with 82 passing files and 163 cache hits on the same commit.

## T3 · Confine document scroll restoration to narrow Threads

Own `viewer/pages/threads.js` scroll ownership and the existing `viewer/test/app-screenshot-view.spec.js` coverage. A hidden narrow detail sidebar must never read or write the conversation's document scroll as its restoration target. Keep desktop list scrolling and narrow Threads jump/scroll/focus behavior. Prove that an actual sidebar refresh on narrow detail does not write document scroll while the conversation is jumping, and demonstrate regression on the old implementation. Run code checks and named focused browser suites. Write the cause note before editing and include it in the fix commit and report.

The exact screenshot test reproduced this failure in all eight branch repeats.

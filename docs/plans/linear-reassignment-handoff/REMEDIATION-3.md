# Remediation 3 — Approved handoff screen details

Pass 3 checked `b1b774e9aa5975c0ec93f5efccef35870d41dbc5`. All focused and retry commands passed. The verifier found four visual and wording gaps in the exact approved mockups.

## Findings

- [blocked-actions] The recipient blocked phone screen arranges its parts differently from the approved mockup. The approved buttons are stacked and the fallback is below the Active lane. The built controls share a row and the fallback sits inside that lane. Evidence at `viewer/pages/board-linear.css:79-80`, `viewer/pages/project-board.js:367-368` and approved `mockup-recipient-blocked-phone.html:153-155`.
- [blocked-banner] The blocked banner has the wrong text and drops a reassurance. The approved banner says “Repository access is missing for this handoff. Nothing has been changed in Linear or on your branch.” Evidence at `viewer/pages/board-linear.js:346` and the approved phone mockup at line 127.
- [return-thread-id] The desktop return card (v2) is missing the thread ID chip. The approved example shows `wc-29a1` at the right of the issue row. Evidence at `viewer/pages/board-linear.js:292-340` and approved `mockup-recipient-board-desktop-v2.html:280`.
- [picked-up-undo] The sender's picked-up screen omits “undo is no longer available here.” from the “If HB-418 returns later” note. Evidence at `viewer/pages/thread/linear-handoff.js:190-191` and approved `mockup-sender-picked-up-phone-v2.html:177`.

No feature behavior gap or repo-law issue was reported. Keep the full retry commands in `REMEDIATION-2.md` until the repository full run passes. No live Linear workspace is authorized for testing.

## Tasks

### R3-1 — Match the blocked phone actions and fallback layout

Scope: viewer/pages/board-linear.css, viewer/pages/project-board.js and the blocked-phone browser fixture.

On the 390 × 844 blocked phone screen, place View attachment in Linear above Check access again, both full width. Put the issue-specific fallback outside the Active lane's section, immediately below the lane, and never displace unrelated cards, mobile scroll, desktop lanes, or other handoff states. Preserve links, check-only and focus behavior. Assert button rectangles/order and that the fallback is outside the lane, using the existing browser test. The real application may need to scroll the fallback into view to check it. Keep the spec within its 1,000-line limit. Other workers own banner copy and return identifier.

Write the cause note before editing and include it under Cause in the fix commit and report. Run code checks and the local synthetic browser fixture. Capture the matched approved screen where practical and submit one result with the exact commit.

### R3-2 — Match the blocked banner and its no-changes reassurance

Scope: viewer/pages/board-linear.js handoffBanner and its focused browser assertion.

For the actual repository access blocker show the approved text 'Repository access is missing for this handoff. Nothing has been changed in Linear or on your branch.' Preserve a truthful brief first sentence for repository mismatch or temporary availability, with the same no-changes reassurance when the handoff is blocked. Keep read-only access semantics. Add a minimal assertion to the existing blocked phone browser test while preserving its 1,000-line limit. A sibling owns its layout assertions.

Write the cause note before editing and include it under Cause in the fix commit and report. Run code checks and the local synthetic browser fixture. Capture the matched approved screen where practical and submit one result with the exact commit.

### R3-3 — Show the original thread identifier on the desktop return card

Scope: viewer/pages/board-linear.js, viewer/pages/board-linear.css and desktop return browser test.

In the revised 1280 × 800 desktop return screen, place the original thread identifier chip on the right side of the existing Linear issue row. Derive the visibly shortened wc- prefix from the actual linked original thread ID, as in the approved example. Preserve the existing row, status, repo/issue binding, Open and pickup. Hide the chip on ordinary and unlinked rows and follow the desktop-only placement. Assert it on the existing desktop browser test without exceeding the 1,000-line file limit.

Write the cause note before editing and include it under Cause in the fix commit and report. Run code checks and the local synthetic browser fixture. Capture the matched approved screen where practical and submit one result with the exact commit.

### R3-4 — Restore the picked-up screen’s Undo wording

Scope: viewer/pages/thread/linear-handoff.js and its focused sender browser test.

In the existing picked-up return note, include the approved sentence 'undo is no longer available here.' before instructing the user to pick up the newer transfer from their project board. Keep the exact file-access warning and intent, native undo guards and other states. Verify the picked-up 390 × 844 existing focused browser fixture and check whether the additional sentence affects scroll or obscures actions. No new state or API fields.

Write the cause note before editing and include it under Cause in the fix commit and report. Run code checks and the local synthetic browser fixture. Capture the matched approved screen where practical and submit one result with the exact commit.

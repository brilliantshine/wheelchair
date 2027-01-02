# Remediation 1 — Linear reassignment handoff

Verification pinned `23b5a80d2fb97eae3114b2a5742bf43b922ddb45`. The verified Spec commands passed.

## Findings

- Recipient pickup and return — After a successful pickup, the recipient's board keeps showing the working thread as "Pickup incomplete" with a "Resume pickup →" button. It replaces the card's normal Move and Group controls. This is normal use, on every completed board pickup or return while the issue stays assigned to that person.
- Recipient pickup action on the board — The pickup button keeps disappearing while a handoff is waiting, and the card falls back to "Start →".
- [review-contents] Sender review must show what the exact handoff file contains — The review never says that the file also carries mockups and thread lessons. The approved mockup has the line "Plus 2 mockups & 1 thread lesson". The built summary always shows the same three chips (chat history, stage, no credentials), so the sender learns about the rest only by reading raw JSON.
- [pickup-file-facts] Recipient pickup phone mockup — The file size and share time ("48 KB · 5:34 PM") are missing.
- [blocked-detail] Recipient blocked phone mockup — The built card says "Handoff access" and "This machine cannot access the GitHub repository for the handoff." The mockup says "Missing GitHub repository access" and names the repository, branch and commit that could not be read. The built card names none of them, although the server already sends the repository. The separate "Open HB-418 in Linear" link in the fallback box is also missing.
- [return-status] Recipient desktop v2 mockup — The return card shows "Active" where the mockup shows "Handed off", and the file size is missing.
- Recipient pickup — Rare path: after five handoffs of one issue to the same person, pickup is refused as "no longer available".

The first seven tasks address the verifier's findings. Repeated handoffs are normal use and the refusal persists, so the attachment history limit is a fix. The last task addresses the manual claim preflight ordering raised during native integration.

## Work

### R1-1 — Clear completed pickup from the active board row

Full verification remediation for approved docs/plans/linear-reassignment-handoff/PLAN.md. Only use the local synthetic Linear fixture. Write a cause note before edits; include it under Cause: in the fix commit and in a Cause section of the report. Put the fix in the named owner and run code checks and focused regression. Submit one result with the exact commit and report.

The verifier reproduced a completed board pickup and return showing "Pickup incomplete" and replacing normal board controls. After a truly completed native pickup, suppress the recovery display. Preserve real recovery for a landed or saved import that still needs apply, receipt enqueue or lead resume. A repeated POST with the exact successful pickup ID must still reopen the same thread harmlessly, even when the discovery projection no longer offers Resume. Use the saved native completion state and trace active/Archive behavior. Cover post-success board reads (including after refreshing) and repeated POST using the real synthetic board route, and pending recovery if the existing fixture lacks it. Own only target/check/pickup completion logic and tests in its native test loop; another worker owns pacing and the attachment selection limit.

### R1-2 — Keep verified pickup visible during refresh

Full verification remediation for approved docs/plans/linear-reassignment-handoff/PLAN.md. Only use the local synthetic Linear fixture. Write a cause note before edits; include it under Cause: in the fix commit and in a Cause section of the report. Put the fix in the named owner and run code checks and focused regression. Submit one result with the exact commit and report.

The verifier reproduced holes in pickup display with a 5 s board poll and 10 s hub tick, including a backlog of 60 eligible issues. The display is discarded automatically when next refresh comes due even when no new evidence exists, with only four candidates per refresh. Preserve a verified view while a bounded refresh is due or queued, clearing it on confirmed invalidation and immediate context fences (scope, account, assignment, relevant issue/row changes). Ensure an action still rechecks latest exact live evidence. Bound the work and avoid broad hidden fallback. Test one issue and a backlogged board with the production-like cadence and current synthetic route or a focused recipient scheduler fixture. Own project/kick/refresh and separate focused tests. Coordinate changes to recipient class with sibling owners but do not take on completed pickup, attachment history count or new display fields.

### R1-3 — Show mockup and lesson counts in exact-file review

Full verification remediation for approved docs/plans/linear-reassignment-handoff/PLAN.md. Only use the local synthetic Linear fixture. Write a cause note before edits; include it under Cause: in the fix commit and in a Cause section of the report. Put the fix in the named owner and run code checks and focused regression. Submit one result with the exact commit and report.

The approved sender review lists included mockups and thread lessons. Present accurate counts for those actually present in the approved export response, using safe text and existing layout, including singular/plural and no fabricated placeholder on absence. Read approved review v2 HTML, the real v7 handoff schema, and sender review test. Verify a fixture with both contains the displayed counts and the exact JSON file/approval remain bound. Keep tabs and scrolling usable at 390×844. Own sender page and its browser test. Include exact approved capture or report if available.

### R1-4 — Display the exact handoff file size and share time

Full verification remediation for approved docs/plans/linear-reassignment-handoff/PLAN.md. Only use the local synthetic Linear fixture. Write a cause note before edits; include it under Cause: in the fix commit and in a Cause section of the report. Put the fix in the named owner and run code checks and focused regression. Submit one result with the exact commit and report.

The approved pickup phone includes file size and share time. Project actual verified byte length and ISO exported_at from exact.bytes/file as handoff.size_bytes and handoff.shared_at. These are display facts only and must never enter admission. Show humanized size and localized share time on pickup; make size usable on return too. Confirm field names with R1-6 if needed. Own the display-view fields in Recipients.check and the file metadata lines in board-linear.js, plus the pickup phone browser fixture/test. Other sibling tasks edit target, inspect errors, and status or fallback in the same modules. Use narrowly scoped edits and maintain privacy. Capture the approved 390×844 pairing if practical.

### R1-5 — Show repository access details and Linear fallback link

Full verification remediation for approved docs/plans/linear-reassignment-handoff/PLAN.md. Only use the local synthetic Linear fixture. Write a cause note before edits; include it under Cause: in the fix commit and in a Cause section of the report. Put the fix in the named owner and run code checks and focused regression. Submit one result with the exact commit and report.

The approved blocked phone needs a reason-specific heading, name of the repository, branch and commit that could not be read, and a fallback "Open <identifier> in Linear" link. Expose only already-public Git location display fields derived from verified file as handoff.branch and handoff.head (short SHA for display, or short in projection) and a typed reason for the existing repository-access/mismatch/unavailable cases. UI names missing repository access only for that reason. Reuse current repository field and safe link construction. Keep check-only behavior, existing controls, and no horizontal scroll on 390×844. Own blocked projection extras in catch and blocked rendering/fallback only; R1-4 handles regular metadata. Test the actual data rendering and link with synthetic repo fields. Capture the approved blocker pairing if practical.

### R1-6 — Show handed-off status on the desktop return row

Full verification remediation for approved docs/plans/linear-reassignment-handoff/PLAN.md. Only use the local synthetic Linear fixture. Write a cause note before edits; include it under Cause: in the fix commit and in a Cause section of the report. Put the fix in the named owner and run code checks and focused regression. Submit one result with the exact commit and report.

The approved return desktop v2 row uses the "Handed off" badge for the original thread being returned and shows exact file size. Use the recipient return display condition in the board handoff component to label the existing stage pill for this row only, retaining "Newer handoff" and the original row/link and controls. Use handoff.size_bytes provided by R1-4 and its formatter; R1-4's brief includes sharing file size on return. If testing before R1-4 integration, validate the pill independently and tell me the exact expected size assertion to run in integration. Own the return-specific stage/desktop test, avoid nearby blocked and size metadata edits, and capture the approved 1280×800 screen when practical.

### R1-7 — Ignore completed handoff history when selecting an actionable export

Full verification remediation for approved docs/plans/linear-reassignment-handoff/PLAN.md. Only use the local synthetic Linear fixture. Write a cause note before edits; include it under Cause: in the fix commit and in a Cause section of the report. Put the fix in the named owner and run code checks and focused regression. Submit one result with the exact commit and report.

The verifier found confirmed historical pickups stay on the issue and consume a hard four-candidate download cap, so five legitimate sends to the same teammate block another. Treat repeated returns as supported user workflow. Use proven settled history to exclude completed exports from the active candidate limit while preserving the exact pending locally applied import, duplicate POST reopening, current proofs and bounded attachment pages/download work. Avoid assuming unauthenticated receipt fields alone prove branch ownership and avoid unbounded refetches. Synthetic test needs at least five old completed exports and one current actionable handoff. Own attachment discovery/latest cap behavior and new focused test outside the native pickup loop. Coordinate with R1-1 on the exact completed replay path.

### R1-8 — Verify the exact Linear attachment before local claim creation

Full verification remediation for approved docs/plans/linear-reassignment-handoff/PLAN.md. Only use the local synthetic Linear fixture. Write a cause note before edits; include it under Cause: in the fix commit and in a Cause section of the report. Put the fix in the named owner and run code checks and focused regression. Submit one result with the exact commit and report.

Manual v7 currently checks live issue and link reservation before claim-commit and exact attachment proof only before claim-push. The build request asks to check before claiming or writing. Verify exact attachment, signed-in scope and Git head before constructing a new Linear claim-commit, retaining the existing independent recheck just before dispatch. Already-landed recovery must take its existing path without assignment, attachment or a second push; legacy/manual v1–v6 and native Undo behavior remain unchanged. Extend synthetic native tests to show stale or wrong bytes never invoke claim-commit and a reassignment during commit still blocks push, and retain the landed restart proof. Own native claim order and app-handoff-restart tests. No shared issue/comment feed or linked-issue lookup interface changes.

# Remediation 2 — project-lead-hand-thread

Verification attempt 2 on `817b538f22b230435c562302bb252093cc50c095` (one independent verifier, gpt-6.2-sol: `wc-39bdd85fa18e-verifier-3`, `VERDICT: FAIL`). Gap list, as reported:

1. §1.2 Plan ready — The project-lead protocol never tells the lead to stop at the approval gate for `plan_ready`. The wake-up supplies the editable finish label without the finish kind, and the action handler admits `Start building` on that delegation — `protocol/app/project-lead.md:199`, `viewer/app/project-follow-delivery.js:156`, `viewer/app/project-lead-actions.js:476`.
2. §2.3 Message limit — A user reply resets the effective limit and clears the value shown by `delegations`, but the saved `limit_paused_at` still holds the prior pause timestamp. Reproduced after a real reply to the isolated hub — `viewer/app/sessions.js:1452`, `viewer/app/project-delegation.js:132`.
3. §5 Target banner after Stop — After a finish edit, a `/chat` response fetched before Stop can bring back the active banner after Stop succeeds. Reproduced the banner reappearing when the earlier response was released, then disappearing when the fresh response was released — `viewer/pages/thread.js:5708`, `viewer/pages/thread.js:6089`.
4. `[long-banner]` §5 Handoff text — At 390 px, a valid finish label and boundary note run past the viewport, and the label runs behind **Stop handoff**. The capture shows both strings cut off — `viewer/pages/thread.css:43`, `viewer/pages/thread.css:57`.
5. repo law CONTRIBUTING.md:44 — The delegation cache-key rule is defined twice. The primary cached-response check computes its own key instead of using the delegation module's key owner as §5 specifies — `viewer/app/chat-cache.js:260`, `viewer/app/chat-cache.js:367`, `viewer/app/project-delegation.js:489`.
6. `[followed-desktop]` §5 Mockup — The dropdown matches the four rows, counts, badges, finish labels, and Stop controls. The full screen places `wheelchair lead` inside the project group, adds search and sort above it, and uses longer sidebar subtitles. The mockup shows a separate **Project lead** group and a `wheelchair · Project lead` heading.
7. `[followed-phone]` §5 Mockup — The rows and counts match, but the dropdown starts 16 px lower and is 16 px taller. The inherited popup header includes **Open thread** and puts the project-lead tab before Assistant. Remediation 1 treated that header and tab order as outside the dropdown change. Both are visible in the requested whole-screen comparison.
8. `[target-desktop]` §5 Mockup — The banner shows the agreed finish, boundary, and Stop control. The screen uses a single overflow menu where the mockup shows separate **Agents** and **Export** controls, adds a **Pinned** header above build progress, and shows **Project documents** where the mockup shows a changed-files list.
9. `[target-phone]` §5 Mockup — The banner now says "Project lead is driving this thread." It fits on one line and is 18 px shorter than the approved two-line banner. The build progress wraps into a taller pinned panel, and the project-lead action appears as a larger attributed bubble.

## Triage

- Gaps 1–5 are fixed. None is a rare path.
- Gap 2 is the second report of the message-limit status: Remediation 1 corrected what `delegations` shows but left the saved field. This is its second fix attempt.
- Gaps 6–9 are not gaps of this build. In each, the part the plan adds (dropdown rows, badges, counts and Stop; banner text, finish, boundary and Stop; the handoff lines in the thread list) matches. What differs is the app around it: thread-list grouping, search and sort, the pop-up header and tabs, the thread header's menu, the **Pinned** header and progress card, the documents panel, message bubbles and the app's font. This branch does not change any of those, and Spec §5 asks only for the dropdown and the banner. The mockups redrew that surrounding frame loosely.

## Tasks

| Task | Gaps | Lane |
|------|------|------|
| R4 | 1–5 | standard, `--provider gemini` (the builder) |

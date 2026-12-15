# Remediation 3 — project-lead-hand-thread

Verification attempt 3 on `2ee6e821c58ea50e05dee6eaa718e5368a848208` (one independent verifier, gpt-6.2-sol: `wc-39bdd85fa18e-verifier-4`, `VERDICT: FAIL`). None of the gaps fixed in Remediation 1 or 2 was reported again. Gap list, as reported:

1. §1.1 delegation write protection — The save hook clears the persisted `limit_paused_at` without `ALLOW_FOLLOW_WRITE`. A fixture with a newer user reply reproduced the write with no authorization marker. — `viewer/app/project-follow.js:236`, `viewer/app/project-delegation.js:140`
2. `[long-finish]` §5 Followed threads popup — At 390 px, the popup clips a valid custom finish and hides its boundary note. The finish row had 807 px of text in 256 px of available width and no way to expand it in the popup. — `viewer/pages/assistant-popup.css:93`, `viewer/pages/assistant-popup.js:330`
3. `[phone-dropdown]` §5 phone dropdown mockup — The dropdown's own header is 57 px tall compared with 40 px in the approved mockup. That difference is within the dropdown itself. — `viewer/pages/assistant-popup.css:77`
4. `[phone-banner]` §5 phone target mockup — The handoff title occupies one line and the banner is 57 px tall. The approved screen wraps the title onto two lines and uses a 75 px banner. — `viewer/pages/thread.css:51`
5. repo law CONTRIBUTING.md:44 — The new follow-fact path duplicates the rule that selects the preceding Done card and checks its head for a broken Check. — `viewer/app/project-follow.js:194`, `viewer/app/threads.js:1274`, `viewer/app/chat.js:476`
6. repo law CONTRIBUTING.md:44 — The answered Start building approval rule is defined separately for finish detection and wake-up facts. — `viewer/app/project-delegation.js:97`, `viewer/app/project-follow.js:190`

## Triage

- Gaps 2, 3, 5 and 6 are fixed. None is a rare path.
- Gap 1 is not a gap. `ALLOW_FOLLOW_WRITE` stops a caller's stale or unapproved copy of `_project_delegations` from being saved. The clear is not a caller's write: it runs inside `protectDestinationState`, the function that enforces that guard, under the same destination-thread lock and only after the saved state has been restored over the caller's copy. §2.3 requires the marker to clear when the user's reply advances `user_at`, and those saves are ordinary ones with no marker. Setting the marker there would also let the caller's journal copy through (`ensureJournal`), which is worse.
- Gap 4 is not a gap. The banner has the agreed words, finish, boundary and Stop button. The mockup file falls back to a wider font, so its title wraps; in the app's font the same words fit on one line at 390 px, and they wrap when the screen is narrower. Forcing a line break would only waste space.

## Tasks

| Task | Gaps | Lane |
|------|------|------|
| R5 | 2, 3, 5, 6 | standard / gemini (the builder) |

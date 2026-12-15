# Remediation 1 — project-lead-hand-thread

Verification attempt 1 on `46156cc78508ac6d13dc9a0d2c045f568352614e` (two independent verifiers, gpt-6.2-sol: `wc-39bdd85fa18e-verifier` and `wc-39bdd85fa18e-verifier-2`, both `VERDICT: FAIL`). Merged gap list, as relayed by the lead:

1. §2.1 Private credential redaction/projection (both): the project-lead `thread` read returns private-entry metadata (`data.code`, `tool_id`, `why`, `operation_id`) where the Spec requires a generic credential-needed projection. (`viewer/app/assistant-actions.js:66,109`, `viewer/app/project-lead-actions.js:147`, `viewer/app/private-secrets.js:63`)
2. §2.1 Follow fact deduplication (`verifier-2`): delegating a thread with a plain-follow update already pending caused the same open question, with the same fact ID, to be reserved twice. (`viewer/app/project-delegation.js:306`, `viewer/app/project-follow.js:1336`)
3. §2.1 Broken Check facts (`verifier`): delegation uses the current Done card as both sides of the completion comparison. A fixture with the same commit on a different PR replayed an obsolete broken Check that the thread's card handler would reject. (`viewer/app/project-follow.js:194`, `viewer/app/threads.js:1276`)
4. §1.3 Activation with open decisions (`verifier`): an open approval was queued for a `plan_ready` handoff, yet activation returned `already_satisfied: true`. (`viewer/app/project-delegation.js:304,361`)
5. §2.2 Protocol v1 upgrade status (both): delegated updates wait silently on a v1 lead or machine; both status projections return `null` without the required `upgrade_required` pause. (`viewer/app/project-follow-delivery.js:365,387,1097`)
6. §2.2 Stop serialization for retry-delivery (both): the project-lead lock covers token lookup only; validation, eligibility and completion processing run after it is released, so a Stop committed in between still lets retry reach its dispatch callback. (`viewer/app/project-lead-actions.js:232,455,458`, `viewer/app/retry-delivery.js:16,19`)
7. §2.3 Message-limit status (both): a user reply resets the budget while `limit_paused_at` stays visible in `delegations` until the next target message. (`viewer/app/project-delegation.js:149`, `viewer/app/assistant-actions.js:145,164`, `viewer/app/sessions.js:1452`)
8. §3 Shared verification action (`verifier`): `PUT /threads/:id/verification` returned 400 for `verification: "default"` before reaching the shared setter. (`viewer/app/routes.js:1231`, `viewer/app/threads.js:1631`)
9. §3 and §6 Recovery press attribution (`verifier-2`): `stop-and-restart` drops the project-lead attribution; recovery resolves the card as `app`. (`viewer/app/threads.js:1169`, `viewer/app/succession.js:1008,1029`)
10. §5 Stop refresh (both): with a Followed threads GET in flight, the post-Stop refresh exits and the old GET leaves the stopped row marked **Driving**. (`viewer/pages/thread.js:1140,1216-1217`, `viewer/pages/assistant-popup.js:189,226-227`)
11. `[phone-banner]` §5 (both): the built banner says "Project lead is driving" instead of "Project lead is driving this thread". (`viewer/pages/thread.js:5733`)
12. `[desktop-sidebar]` §5 (both): built desktop screens omit the sidebar handoff count and per-thread "Driven by project lead" subtitles.
13. `[phone-popup]` / `[phone-dropdown]` §5 (both): the built popup puts the project-lead tab first and Assistant second, with a taller header that shifts the dropdown lower.

## Triage

- Gaps 1–12 are fixed. None is a rare path: each is a Spec requirement that ordinary use or a single event reaches, or (6) a lock rule the Spec states outright, or (1) a credential exposure, which is always fixed.
- Gap 12 was earlier noted as background context. Reversed: the handoff lines in the thread list are handoff information in two mockups Collin approved, so they are built.
- Gap 13 is not a gap in this build. The pop-up's tab order (project lead, then Assistant) and its header are unchanged from the merge-base (`git show 2265e1195:viewer/pages/assistant-popup.js`, line 86), Spec §5 asks only for the dropdown inside the pop-up, and nothing in the plan asks to reorder the tabs. The mockup redrew existing frame loosely.

## Tasks

| Task | Gaps | Lane |
|------|------|------|
| R1 | 2, 3, 4, 5, 7 | standard, `--provider gemini` (the builder) |
| R2 | 1, 6, 9 | standard, `--provider gemini` |
| R3 | 10, 11, 12 | standard, `--provider gemini` |
| sub-lead | 8 (one guard line removed in `routes.js`, parity test 12 updated) | direct edit |

Gaps that touch the same files are grouped so that no two workers edit one file.


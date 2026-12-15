# Remediation 4 — project-lead-hand-thread

Verification attempt 4 on `3c12ac0bd7daeff2d8f5f26afb5ad18bfdbb4985` (one independent verifier, gpt-6.2-sol: `wc-39bdd85fa18e-verifier-5`, `VERDICT: FAIL`). No earlier gap was reported again. Gap list, as reported:

1. §5 completion summary — A finished handoff saves its summary and the popup shows it, but the full project-lead thread drops it. The real finish action returned `200 completed`. Regular `/chat` returned one notice, `/chat?compact=1` returned zero, and the full page rendered zero. The browser test passed because it substitutes a noncompact response. — `viewer/app/compact.js:74`, `viewer/pages/thread.js:6107`, `viewer/test/app-project-lead.spec.js:1008`
2. §5 popup notices — The popup renders a Kimi transcript warning as "Finished: Untitled thread." It treats every project-lead `notice` as a completed handoff. — `connectors/kimi/hub.js:81`, `viewer/pages/assistant-popup.js:507`
3. `[followed-order]` §5 Followed threads — Both approved dropdowns put **Driving** rows first. When two plain follows predate two handoffs, both built dropdowns put the **Following** rows first. — `viewer/app/project-follow.js:1078`, `viewer/pages/thread.js:1278`, `viewer/pages/assistant-popup.js:319`
4. repo law CONTRIBUTING.md:44 — Reservation, reconciliation, delivery, and sidebar polling define their own active-delegation checks alongside the owner specified in §1.1. — `viewer/app/project-delegation.js:172`, `viewer/app/project-follow.js:1326`, `viewer/app/project-follow.js:1588`, `viewer/app/project-follow-delivery.js:330`, `viewer/app/polling.js:41`

Found by the sub-lead's own sweep for test data that hides real behaviour:

5. §2.2 protocol negotiation — The machine starts a project lead with `follow_update_protocol: 2`, but the hub records the number only when it equals 1. A project lead started or restarted after the upgrade therefore has no protocol on record, and gets neither handoff updates nor the plain follow updates that work today. Every test sets the field by hand. — `viewer/app/sessions.js:716`, `viewer/app/sessions.js:1228`, `machine/service.js:2271`

## Triage

- All five are fixed. None is a rare path. Gap 5 is the most serious: without it the feature does not work for a newly started project lead.
- The same sweep raised two points that are not gaps. `publicForTarget` reads every thread, but from the hub's cached snapshots, as other poll paths do. A researcher's reply after an account-limit continuation keeps its visibility through the session's recorded `turn_visibility`.

## Tasks

| Task | Gaps | Lane |
|------|------|------|
| R6 | 1–5 | standard / gemini (the builder) |

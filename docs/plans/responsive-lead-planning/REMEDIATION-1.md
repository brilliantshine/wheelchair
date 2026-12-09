# Verification remediation 1

Checked commit `2ff339f231fcc15deb3399a4e1c343c166fe87c0`. Claude Opus 5.5 passed.
GPT-6.2 Sol reported the four gaps below. Each is required under the Thorough plan:
approval and ordering affect ordinary use, private projection is a required check,
and the shared contract follows repo law.

## Verifier gaps

GAP: S1/S4 — After the drafter retires, the normal session command can launch a fresh build while the approval card is still unanswered. The isolated probe returned HTTP 200 and registered a build session before any Start building press. The integrated S4 fixture issues the build command only after the press, while the targeted hub fixture explicitly expects the early start to succeed. `viewer/app/sessions.js:2426`, `viewer/test/app-hub.test.js:4666`, `viewer/test/app-planning-experience.test.js:291`.

GAP: S2/S3 — A replacement lead defers a result behind new messages even after restart context and all inherited input have settled. In isolation, Send → saved result → Send left two user entries with no result notice between them. The later Send reached the lead first. The ordinary Send path itself follows the existing order. The planning result gate causes the overtaking. `viewer/app/planning.js:443`, `viewer/app/planning.js:454`.

GAP: Check once built #3 — The replacement lead retrieved the stopped drafter’s report, and browser chat exposed its distinctive text in a Bash tool result during the restart turn with **Tool steps → Show**. The isolated probe used the actual lookup response in a scripted Claude transcript. The existing fixture checks chat without recording the lookup output in the transcript. This also violates S2’s public projection requirement. `protocol/app/lead.md:1552`, `connectors/hub-common.js:154`, `viewer/app/chat.js:401`, `viewer/test/app-planning-experience.test.js:216`.

GAP: repo law CONTRIBUTING.md:44 — The planning role repeats the shared result-card contract and directs blocked drafters to fill both `summary` and `report`, where the canonical contract requires `report` only for `done`. `protocol/app/planning-sub-lead.md:47`, `protocol/app/planning-sub-lead.md:51`, `protocol/app/planning-sub-lead.md:67`, `protocol/app/cards.md:226`.

## Tasks

| Task | Objective | Ownership | Required validation |
|------|-----------|-----------|---------------------|
| T5 | Require Start building after delegated planning and preserve ordinary queue order after inherited input | Viewer planning, sessions, restart/succession and matching hub fixtures | Prove both failures before the fix; app-hub, restart-routing and follow-through-r18 |
| T6 | Keep the recorded private lookup report out of public browser tool steps | Connector and chat privacy processing, chat and S4 experience fixtures | Browser chat with Tool steps Show, ordinary and compact projection, actual lookup tool result in replacement lead transcript, app-chat and app-planning-experience |
| T7 | Use the shared planning-result card contract in the purpose prompt | Planning sub-lead prompt and protocol rule fixture | Protocol-rules and planning-sub-lead |

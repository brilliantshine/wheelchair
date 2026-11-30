# Remediation 2 — `multi-repo-projects`

## Verifier Gaps (Attempt 2, commit `a8f10157`)

Merged verbatim gaps from `wc-8dde1d84ec1a-verifier-3` (`claude / claude-opus-5-5`) and `wc-8dde1d84ec1a-verifier-4` (`gpt / gpt-6.2-sol`):

1. `GAP: §8 Browser validation — The manual-merge test fails in Chromium and Firefox because its fixture omits pr_states_head. The hub suppresses PR state without a matching Done-card head. — viewer/test/app-multi-repo.spec.js:300, viewer/app/chat.js:159`
2. `GAP: §§1–2 Repository aliases — The project validator accepts --repo and --tricky, but the documented --repo <alias> syntax rejects git fetch --repo --repo origin and diff size feature worker --repo --tricky — viewer/app/multi-repo.js:28, viewer/app/wc.js:53, viewer/app/wc.js:151`
3. `GAP: §5 Done-card status — After the first PR is merged and the second is closed, the card labels the closed PR "Ready" and says "checks passed," even though the chat API reports CLOSED — viewer/pages/thread.js:1187, viewer/pages/thread.js:1206`

(Two mockup items from `verifier-4` — existing Projects Work board card markup and the Spec §5 manual repo picker row in the Create sheet — were recorded in `PLAN.md` Accepted Risks under `verification-2`.)

## Remediation Tasks

- **R3 (`--provider gpt`, standard):** Fix Gap 2 in `viewer/app/wc.js` + test in `viewer/test/app-settings.test.js`.
- **R4 (`--provider claude`, standard):** Fix Gap 1 (`pr_states_head` in `viewer/test/app-multi-repo.spec.js`) and Gap 3 (`CLOSED` PR state badge/subtitle in `viewer/pages/thread.js` + test in `viewer/test/app-multi-repo.spec.js`).

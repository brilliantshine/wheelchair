# Remediation 3 — `multi-repo-projects`

## Verifier Gaps (Attempt 3, commit `073f1e10`)

Verbatim gaps from `wc-8dde1d84ec1a-verifier-6` (`gpt / gpt-6.2-sol`); `wc-8dde1d84ec1a-verifier-5` (`claude / claude-opus-5-5`) reported `PASS`:

1. `GAP: §4 Project lead restart — After the first multi-repo project lead launch, the hub stores default_branch: null and sends it on restart. The real machine validator rejected the captured restart request with HTTP 400 invalid start body. — viewer/app/sessions.js:285, viewer/app/sessions.js:466, machine/service.js:900`
2. `GAP: §3 Permit branch ownership — A matching GitHub repository and branch is ignored when the owning multi-repo thread runs on another registered machine. — viewer/app/cards.js:27, viewer/app/cards.js:38, viewer/test/multi-repo-projects.test.js:227`
3. `GAP: §6 Verifier protocol — The report still requires git rev-parse HEAD from a single worktree, while multi-repo verifiers launch above the Git checkouts. The new COMMITS: rule leaves the mandatory first COMMIT: line unspecified for that workspace. — machine/service.js:776, protocol/app/verifier.md:3, protocol/app/verifier.md:134, protocol/app/verifier.md:144`
   (Plus small polish in `viewer/app/wc.js`: skip `-m`/`--message` value token in `takeRepo` so a literal `--repo` commit message is preserved.)

(Three other items from `verifier-6` — single-repo `wc.js git pr --repo` returning 400 per Spec §2, Projects button height matching its sibling button, and pre-existing Firefox flake in `app-settings.spec.js:2060` reproduced on comparison commit `6350ecf1` — were recorded in `PLAN.md` Accepted Risks under `verification-3`.)

## Remediation Tasks

- **R5 (`--provider gpt`, standard):** Fixes Gaps 1, 2, 3 and `wc.js` `-m` token handling (`viewer/app/sessions.js`, `viewer/app/cards.js`, `viewer/app/wc.js`, `protocol/app/verifier.md`, plus tests).

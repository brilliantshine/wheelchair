# Remediation 1 — `research-agent`

Attempt 1 verifiers checked commit `becd3651ec2ce0a16b50e1412a2a81139794562b`:
- `wc-323c2cc553d6-verifier` (`claude / claude-opus-5-5`): `VERDICT: PASS`
- `wc-323c2cc553d6-verifier-2` (`gpt / gpt-6.2-sol`): `VERDICT: FAIL`

One reported gap (`connectors/codex/hub.js:47` empty Codex turn after an earlier interrupted turn) was judged a rare path under `realism.md` and recorded in `PLAN.md` Accepted Risks (`verification-1`).

## Verbatim gap list (going to remediation)

- `GAP: Spec §5, researcher restart instructions — Both replacement roles are told to wait for reports from any live researcher. When the lead and sub-lead each have a live researcher, each report follows its own starter’s role — protocol/app/lead.md:1106, protocol/app/sub-lead.md:172, viewer/app/sessions.js:550.`
- `GAP: repo law CONTRIBUTING.md:43 — The build leaves guide citations pointing at source lines that moved — docs/guide/settings.md:51 still cites viewer/pages/settings.js:1360 for the Project leads switch, which moved to line 1361. The citation audit found further shifts across the guide.`

## Tasks

### R1-1 — Scope researcher restart instructions to each starter's role
- **Owner:** `protocol/app/lead.md`, `protocol/app/sub-lead.md`
- **Provider / tier:** `gpt` / `light` (same provider as T3)
- **Objective:** Update `protocol/app/lead.md:1106` and `protocol/app/sub-lead.md:172` inline (keeping line counts unchanged) so each replacement role waits for and stops only still-live researchers started by its own dead role (noting that researchers started by the other role route to that role).
- **Validation:** `node --test viewer/test/protocol-rules.test.js`

### R1-2 — Update all shifted `Source:` citations across `docs/guide/`
- **Owner:** `docs/guide/*.md`
- **Provider / tier:** `gpt` / `standard` (same provider as T5)
- **Objective:** Audit every `Source:` `file:line` citation across all files in `docs/guide/` against the current repository files, update every citation whose target line shifted due to edits in this branch (including `docs/guide/settings.md:51` and all other guide files citing shifted lines in `protocol/app/lead.md`, `protocol/app/sub-lead.md`, `viewer/pages/settings.js`, `viewer/app/settings.js`, `machine/service.js`, etc.), and verify every cited line directly states the claim it supports.
- **Validation:** Run a Python audit script over all `docs/guide/*.md` checking every `Source:` `file:line` citation exists and matches its claim, and verify all `docs/guide/README.md` heading links resolve.

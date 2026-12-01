# Remediation 4 — research-agent

Verification attempt 4 (`98150981d17a2fa25c24bee15d70d9afa82e93ea`) passed on GPT (`gpt-6.2-sol`) and passed all Spec checks, R1, R2, and R3 on Claude (`claude-opus-5-5`), with one remaining dropped citation in `docs/guide/projects-and-tools.md:23`.

## Gaps (verbatim)

- `GAP: repo law CONTRIBUTING.md:52 — This branch removed the only citation for a specific claim in a guide answer that T5 edited. It is the same kind of gap as Remediation 2's escalation-timing gap and Remediation 3's Models gap; neither remediation covered this one. docs/guide/projects-and-tools.md:21 says "Antigravity receives a private per-agent configuration file". At the comparison commit, its Source line (docs/guide/projects-and-tools.md:23) cited connectors/agy/machine.js:162 (const dir = path.join(context.stateDir, 'agy-tools', encodeURIComponent(session.name));) and connectors/agy/machine.js:166 (the mcp_config.json file written there). Commit 15ef0ba8c ("Document research agent in user guide") dropped both. The later restore commit 65c378864 did not bring them back. Neither line has moved, since connectors/agy/machine.js is unchanged on this branch. The only Antigravity lines HEAD still cites are 138, 143 and 148, which are about skipped server names, ${...} forms and env passthrough, so nothing supports the per-agent configuration file. — git show 15ef0ba8c -- docs/guide/projects-and-tools.md shows connectors/agy/machine.js:162, connectors/agy/machine.js:166 removed from the Source line; grep -n "agy/machine.js:16[26]" docs/guide/*.md → no matches.`

## Tasks

### R4-1: Restore the Antigravity per-agent configuration citations in `docs/guide/projects-and-tools.md:23`

- **Provider:** `gpt` (same provider that built T5, R1-2, R2-1, and R3-1)
- **Files:** `docs/guide/projects-and-tools.md`
- **Changes:**
  - On `docs/guide/projects-and-tools.md:23`, restore `` `connectors/agy/machine.js:162` `` and `` `connectors/agy/machine.js:166` `` alongside the existing `connectors/agy/machine.js:138`, `143`, `148` citations so "Antigravity receives a private per-agent configuration file" is directly supported.
- **Done when:**
  - `docs/guide/projects-and-tools.md:23` cites `connectors/agy/machine.js:162` and `connectors/agy/machine.js:166`.
  - Audit confirms 0 out-of-bounds citations, 0 retained unshifted citations, and 0 broken `docs/guide/README.md` heading links across all 17 `docs/guide/*.md` files.
  - Changes are committed cleanly and reported in `docs/plans/research-agent/reports/R4-1.md`.

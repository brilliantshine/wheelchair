# Remediation 3 — research-agent

Verification attempt 3 (`6fb8cbfa55e96daf61d059ff455534d5dbbe69c5`) passed on GPT (`gpt-6.2-sol`) and passed all Spec checks, R1-1, R1-2, and R2-1 on Claude (`claude-opus-5-5`), with one remaining dropped citation in `docs/guide/settings.md:21`.

## Gaps (verbatim)

- `GAP: repo law CONTRIBUTING.md:52 — This branch removed the only citation for a specific claim in a guide answer that T5 edited. This is the same kind of gap as Remediation 2's escalation-timing gap, but R2-1 did not cover it. docs/guide/settings.md:19 says "Set models and role tiers under **Models**". At the comparison commit, its Source line (docs/guide/settings.md:21) cited viewer/pages/settings.js:1330, the tier-panel (Tier models) panel, which is now line 1331. HEAD's Source line cites only viewer/pages/settings.js:26-29 (the tier names) and 1346-1350 (the escalation rows), so nothing supports "models and role tiers under Models". The citation was dropped in 15ef0ba8c (T5), and the later restore commits did not bring it back. Suitable lines are viewer/pages/settings.js:1289 ("Choose a tier for each role.") and viewer/pages/settings.js:1314 or 1331 (Tier models). — git show 7b9a01e8:docs/guide/settings.md | sed -n 21p against sed -n 21p docs/guide/settings.md`

## Tasks

### R3-1: Restore the Models / role-tiers citations in `docs/guide/settings.md:21`

- **Provider:** `gpt` (same provider that built T5, R1-2, and R2-1)
- **Files:** `docs/guide/settings.md`
- **Changes:**
  - On `docs/guide/settings.md:21`, add `` `viewer/pages/settings.js:1289` ``, `` `viewer/pages/settings.js:1314` ``, and `` `viewer/pages/settings.js:1331` `` so "Set models and role tiers under **Models**" is directly supported alongside the tier names (`26`–`29`) and escalation lines (`1346`–`1350`).
- **Done when:**
  - `docs/guide/settings.md:21` cites `1289`, `1314`, and `1331` in addition to `26`–`29` and `1346`–`1350`.
  - Audit confirms 0 out-of-bounds citations, 0 retained unshifted citations, 0 unsupported claims from dropped base citations, and 0 broken `docs/guide/README.md` heading links.
  - Changes are committed cleanly and reported in `docs/plans/research-agent/reports/R3-1.md`.

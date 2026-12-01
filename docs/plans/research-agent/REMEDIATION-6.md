# Remediation 6 — research-agent

Verification attempt 6 (`190e086d4520a566698ba73232efe53a7c666b8a`) passed on Claude (`claude-opus-5-5`) and passed R5-1 (`app-lessons-history.test.js`: 20/20) and all Spec checks on GPT (`gpt-6.2-sol`), with one remaining dropped T5 citation in `docs/guide/agents-and-models.md:39`. To close the entire dropped-citation surface from T5 (`15ef0ba8c`), R6-1 restores `viewer/app/agents.js:71,74` along with all remaining valid supporting citations dropped from `7b9a01e8` in `docs/guide/agents-and-models.md`, `docs/guide/settings.md`, and `docs/guide/projects-and-tools.md` (mapped to `HEAD` line numbers).

## Gaps (verbatim)

- `GAP: repo law CONTRIBUTING.md:52 — The Agents guide drops the source for its claim that archived packages appear only when they have a coordinator lead record. The remaining citations cover rendering and navigation. — docs/guide/agents-and-models.md:37, docs/guide/agents-and-models.md:39, viewer/app/agents.js:71, viewer/app/agents.js:74`

## Tasks

### R6-1: Restore `viewer/app/agents.js:71,74` and all remaining valid dropped `7b9a01e8` citations in the three T5-edited guide files

- **Provider:** `gpt` (same provider that built T5, R1-2, R2-1, R3-1, and R4-1)
- **Files:** `docs/guide/agents-and-models.md`, `docs/guide/settings.md`, `docs/guide/projects-and-tools.md`
- **Changes:**
  1. `docs/guide/agents-and-models.md`:
     - Line 15: restore `` `viewer/app/providers.js:4` ``
     - Line 21: restore `` `viewer/app/balancer.js:137` ``
     - Line 27: restore `` `viewer/pages/settings.js:1325` ``, `` `viewer/app/settings.js:31` ``, `` `viewer/app/balancer.js:107` ``
     - Line 33: restore `` `viewer/pages/agents.js:169` ``, `` `viewer/pages/agents.js:176` ``, `` `viewer/pages/agents.js:254` ``
     - Line 39: restore `` `viewer/app/agents.js:71` ``, `` `viewer/app/agents.js:74` ``
  2. `docs/guide/settings.md`:
     - Line 27: restore `` `viewer/pages/settings.js:2607` ``, `` `viewer/pages/settings.js:2718` ``
     - Line 39: restore `` `viewer/pages/settings.js:1625` ``
     - Line 45: restore `` `viewer/pages/settings.js:2045` ``, `` `viewer/app/theme.js:7` ``
  3. `docs/guide/projects-and-tools.md`:
     - Line 23: restore `` `viewer/app/sessions.js:881` ``
- **Done when:**
  - All 16 restored citations point to valid supporting lines in `HEAD`.
  - Audit across all 17 `docs/guide/*.md` files confirms 0 out-of-bounds citations, 0 retained unshifted citations, 0 broken `docs/guide/README.md` heading links, and 0 valid dropped `7b9a01e8` citations.
  - Changes are committed cleanly and reported in `docs/plans/research-agent/reports/R6-1.md`.

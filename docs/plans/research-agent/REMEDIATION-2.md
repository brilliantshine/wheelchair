# Remediation 2 — research-agent

Verification attempt 2 (`91e1ccce2e00ae0bc574dfc5907063df9a0d9d93`) failed on shifted `Source:` citations in two user-guide files edited in T5 (`docs/guide/settings.md` and `docs/guide/agents-and-models.md`). All Spec checks and R1-1 passed on both verifiers.

## Gaps (verbatim)

- `GAP: repo law CONTRIBUTING.md:43 — The branch moved lines in viewer/pages/settings.js by one. Three guide citations still use the old numbers and now point at a neighbouring line, so the Remediation 1 claim of "0 remaining branch shifts" is false. — docs/guide/settings.md:39 cites viewer/pages/settings.js:1969 for "Lessons learned are guidance saved by agents … with possible AI and project limits". At the comparison commit 1969 was the hint "Agents save these as they go … only on the AI and in the project". On this branch that hint is line 1970, and 1969 is now just the heading h2 'Lessons learned · …'. docs/guide/agents-and-models.md:15 cites viewer/pages/settings.js:3245 for the Leave it out button. That button is now line 3246; 3245 is the confirmation text above it. Both lines were last written by 15ef0ba8c (T5). My audit, a diff-based line map over every Source: citation in docs/guide/*.md from 7b9a01e8 to HEAD, found these three: settings.md → 1969 (should be 1970) and 1349 (should be 1350), agents-and-models.md → 3245 (should be 3246).`
- `GAP: repo law CONTRIBUTING.md:52 — T5 removed the only citation for a specific claim. — docs/guide/settings.md:19 says "Escalation changes apply to builds started afterwards". At 7b9a01e8 its Source line cited viewer/pages/settings.js:1349, which was 'Applies to builds started afterwards.' and is now line 1350. docs/guide/settings.md:21 now cites only 1346–1349, the four escalation rows, so that sentence has no file:line (changed in 15ef0ba8c).`
- `GAP: repo law CONTRIBUTING.md:43 — Remediation 1 leaves guide citations pointing at shifted source lines. The escalation timing claim is now supported at viewer/pages/settings.js:1350, and the lesson scope claim at viewer/pages/settings.js:1970 — docs/guide/settings.md:21, docs/guide/settings.md:39.`

## Tasks

### R2-1: Fix the three remaining shifted `viewer/pages/settings.js` citations in `docs/guide/settings.md` and `docs/guide/agents-and-models.md`

- **Provider:** `gpt` (same provider that built T5 and R1-2)
- **Files:** `docs/guide/settings.md`, `docs/guide/agents-and-models.md`
- **Changes:**
  1. `docs/guide/settings.md:21`: append `` `viewer/pages/settings.js:1350` `` to the `Source:` line so "Escalation changes apply to builds started afterwards." is cited (`viewer/pages/settings.js:1350`: `h('p', { class: 'm-under', text: 'Applies to builds started afterwards.' })`), while keeping `1346`–`1349` for the four escalation rows.
  2. `docs/guide/settings.md:39`: update `` `viewer/pages/settings.js:1969` `` to `` `viewer/pages/settings.js:1970` `` (the Lessons learned hint line).
  3. `docs/guide/agents-and-models.md:15`: update `` `viewer/pages/settings.js:3245` `` to `` `viewer/pages/settings.js:3246` `` (the **Leave it out** button line).
- **Done when:**
  - All three citations in `docs/guide/settings.md` and `docs/guide/agents-and-models.md` point to their exact supporting lines in `viewer/pages/settings.js`.
  - A diff-based audit over every `Source:` citation in all `docs/guide/*.md` files (comparing `7b9a01e8` to `HEAD`, including files edited on this branch) confirms zero remaining unshifted branch citations, zero out-of-bounds citations, and zero broken `docs/guide/README.md` heading links.
  - Changes are committed cleanly and reported in `docs/plans/research-agent/reports/R2-1.md`.

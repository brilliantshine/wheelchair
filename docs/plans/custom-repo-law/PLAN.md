---
slug: custom-repo-law
status: planning
created: 2026-12-02
---

# Custom repo law file per project

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q1: What should happen if a configured custom repo law file does not exist in a checkout?
- **Context:** Today, when none of `CONTRIBUTING.md`, `.github/CONTRIBUTING.md`, or `docs/CONTRIBUTING.md` exists, repo law is silently inactive. With a custom path (such as `AGENTS.md` or `docs/rules.md`), the file could be missing because of a typo, a rename, or an older branch.
- **Options:**
  1. **Use only the custom path; if missing, skip repo law** — Do not fall back to `CONTRIBUTING.md`; agents treat the checkout as having no repo law (never blocked).
  2. **Check the custom path first, then fall back to `CONTRIBUTING.md`** — If the custom file is missing, look for `CONTRIBUTING.md`, `.github/CONTRIBUTING.md`, `docs/CONTRIBUTING.md`.
  3. **Use only the custom path; if missing, flag it instead of silently skipping** — Do not fall back to `CONTRIBUTING.md`; agents report that the configured repo law file is missing so a typo or rename is caught.
- **Recommendation:** Option 3 (flag when missing, no fallback) — if you explicitly configure a repo law file for a project, a typo or rename shouldn't silently turn off repo law or silently enforce a different file.

### Q2: How should custom repo law paths be scoped for multi-repo projects?
- **Context:** In a multi-repo project, each member repo already follows its own law at its merge-base (and plan files follow the primary repo's law). Each member repo also has its own normalized path and can be opened standalone.
- **Options:**
  1. **Per repository (shared with standalone)** — Each repository has its own repo law path (keyed by repo path). A multi-repo project's Settings tab lets you configure each member repo's path, staying in sync with that repo's standalone settings.
  2. **One path for the whole multi-repo group** — Set one relative path on the multi-repo project; every member repo looks for that same path in its own checkout.
- **Recommendation:** Option 1 (per repository) — different repos in a multi-repo project often keep rules in different files, and keying by repo path avoids duplicating settings when a repo is also used standalone.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan mode is `thorough`. | User chose Thorough on the plan mode card. | user |
| 2 | Skip mockups for the Projects → Settings card. | The UI adds a single settings card matching the existing Verification default and PR checks wait cards in `viewer/pages/projects.html`. | defaulted |
| 3 | Accept only clean relative paths inside the repository (normalize `\` to `/`, strip leading `./`, reject absolute paths, `..`, `~`, control chars/newlines, trailing `/`); clearing the value restores the default `CONTRIBUTING.md` lookup. | Matches IDEA.md's non-goal of never loading files outside the checkout and keeps settings portable across machines. | defaulted |
| 4 | Changes to a project's repo law path apply to sessions started after saving. | Matches existing `Settings → Agent behavior` and `Verification default` behavior; prompts are composed at session start. | defaulted |
| 5 | Deliver configured repo law path(s) from the hub to the machine in the session-start payload, inject them alongside `repo-law.md` for the 7 repo-law roles (`lead`, `sub-lead`, `worker`, `mapper`, `designer`, `reviewer`, `verifier`), and reflect them in Settings prompt preview. | Keeps prompt composition centralized in `machine/service.js` and keeps all 7 repo-law roles consistent. | defaulted |

## Spec

(In progress — will be completed once Open Questions are settled.)

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

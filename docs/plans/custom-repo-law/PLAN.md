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
| 6 | When a custom repo law file is configured, use only that path (no fallback to `CONTRIBUTING.md`); if the file is missing in the checkout, flag it as missing instead of silently skipping repo law. | Catches typos, renames, or missing rules files instead of silently disabling repo law or enforcing a different file. | user |

## Spec

(In progress — Q1 settled: configured path overrides the default `CONTRIBUTING.md` lookup with no fallback, and missing configured files are flagged. Will be completed once Q2 is settled.)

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

---
slug: projects-page
status: planning
created: 2026-11-28
---

# Rework Features into Projects

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q2: How should "All projects" behave on the Projects page?
- **Context:** Today Features has an "All projects" item at the top of the sidebar showing the combined Needs you list and six-column stage board across every project. Individual projects will now have **Work** and **Settings** tabs.
- **Options:**
  1. Keep "All projects" at the top of the sidebar showing the combined Work view (Needs you + stages across all projects, no Settings tab); selecting any specific project shows **Work** and **Settings** tabs.
  2. Remove "All projects" and open directly to a specific project (remembering the last selected project) with **Work** and **Settings** tabs.
- **Recommendation:** Option 1 — preserves the cross-project Needs you and stage overview while giving every individual project its own Work and Settings tabs.

### Q3: Which projects appear in the Projects sidebar, and how are machines handled?
- **Context:** Today Features collapses paths to folder basenames (merging same-named folders across machines), whereas Threads and Project tools identify projects by `(machine, exact path)`. Also, Project tools currently discovers repos and saved directories via `/new-thread` so you can configure a project before starting a thread.
- **Options:**
  1. List each `(machine, path)` from threads, saved directories, and discovered projects on reachable machines (disambiguating duplicate folder names with the machine name), so any repo can be configured immediately.
  2. List `(machine, path)` from threads and saved directories only, with an "Add project" control to pick another folder on a machine.
- **Recommendation:** Option 1 — matches `/new-thread` and Project tools so every project you can start a thread in can also be configured in Projects right away.

### Q4: Agree the mockups
- **Context:** Visual layout for the new Projects page (desktop and phone), covering the All projects view, a project's Work tab, and a project's Settings tab (verification default + Project tools).
- **Options:** Agree or request changes on the mockup cards.
- **Recommendation:** Agree once the desktop and phone layouts match Collin's expectations.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | 2026-11-28 | `viewer/app/API.md` omits `PUT /settings/project-verification` and `project_verification` in `GET /settings` | No | Fold into Spec API documentation update |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough plan mode | Collin chose Thorough on the mode question card | user |
| 2 | Give each project **Work** and **Settings** tabs | Collin chose tabbed Work / Settings structure over a combined single-page view or replacing the stage board | user |
| 3 | Serve the reworked page at `/wheelchair/app/projects`; redirect `/wheelchair/app/features` to `/wheelchair/app/projects` and `/wheelchair/app/settings#tools` to `/wheelchair/app/projects` | Preserves existing bookmarks and links per IDEA.md Constraints | defaulted |
| 4 | Rename the top-nav tab from `Features` to `Projects`, and point the brand link and Needs badge to `/wheelchair/app/projects` | Aligns navigation with the reworked Projects page | defaulted |
| 5 | Keep verification defaults path-keyed in `settings.json` and served via `PUT /settings/project-verification` | IDEA.md Not doing: do not change how verification levels work under the hood | defaulted |
| 6 | Remove **Verification defaults** from Settings → Threads and remove the **Project tools** category from Settings | IDEA.md: global Settings holds only app-wide preferences and defaults | defaulted |
| 7 | Each project's Settings tab holds **Verification default** and **Project tools** only; project-scoped behavior templates and lessons stay in Settings → Agent behavior | Keeps project Settings focused without splitting the behavior-template editor across two pages | user |

## Spec

(In progress — settling remaining Open Questions and Mockups.)

### Settled so far
- **Navigation & routes:** Rename top-level `Features` to `Projects` (`/wheelchair/app/projects`). Redirect `/wheelchair/app/features` and `/wheelchair/app/settings#tools` to `/wheelchair/app/projects`.
- **Per-project tabs:** Selecting a project displays **Work** (features/stages and Needs you) and **Settings** tabs.
- **Project Settings tab:** Contains **Verification default** (Full / Quick / Skip via `PUT /settings/project-verification`, path-keyed as before) and **Project tools** (mounted for the selected project's machine and path, without standalone machine/project pickers).
- **Global Settings cleanup:** Remove **Verification defaults** from Settings → Threads and remove the **Project tools** category from Settings. Project-scoped behavior templates and lessons stay in Settings → Agent behavior.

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

- 2026-11-28: Created PLAN.md after mapper completed `docs/plans/projects-page/MAP.md` (`5b085e49`) and Collin confirmed `IDEA.md` (`fa442ccc`).

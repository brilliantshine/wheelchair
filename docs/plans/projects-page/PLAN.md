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
| 8 | Keep **All projects** at the top of the sidebar showing the combined Work view (Needs you + stages across all projects, no Settings tab); selecting any individual project shows **Work** and **Settings** tabs | Preserves the cross-project Needs you and stage overview while giving every project its own tabbed view | user |
| 9 | List each `(machine, exact path)` from threads, saved directories, and discovered projects on reachable machines in the Projects sidebar (showing the machine name to disambiguate duplicate folder names) | Matches `/new-thread` and Project tools so any repo can be configured right away | user |

## Spec

(In progress — waiting to agree on Mockups, then will write the full Spec.)

### Settled so far
- **Navigation & routes:** Rename top-level `Features` to `Projects` (`/wheelchair/app/projects`). Redirect `/wheelchair/app/features` and `/wheelchair/app/settings#tools` to `/wheelchair/app/projects`.
- **All projects vs single project:** **All projects** sits at the top of the sidebar and shows the combined Work view (Needs you + six stage columns across all projects, no Settings tab). Selecting a specific project displays **Work** and **Settings** tabs.
- **Project identity & sidebar list:** Projects are keyed by `(machine, exact path)`, sourced from threads, saved directories, and discovered repos on reachable machines (via `/new-thread` data alongside `/features`, `/threads`, `/sessions`). Duplicate folder names are disambiguated with the machine name (and differing parent path when needed).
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

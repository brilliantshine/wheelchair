---
slug: feature-pipeline
status: verifying
created: 2026-12-05
---

# Rework the feature pipeline

**Idea:** [IDEA.md](IDEA.md)  
**Current behavior:** [MAP.md](MAP.md)

## Open Questions

None.

## Watch List

Empty. The Spec covers refresh, focus, and saved background behavior.

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Use Thorough planning. | The sparse and crowded versions both help decide the layout. | user |
| D2 | Use Show all with a horizontal desktop rail and a vertical phone rail. The seven reference screens in Mockups are agreed. | Busy stages have a short preview and the full list opens with one action. | user |
| D3 | Start each project's stages collapsed and remember expansions for that project during the page visit. Keep the existing empty message for projects with no feature threads. | A crowded stage in one project should not open a different project's list. A project with no work needs only the empty message. | defaulted |

## Spec

### Layout

- Scope the redesign to Features in Projects → Work, including All projects. Use the existing nine stage names, order, counts, visible-thread rules, item order, project filtering, thread destinations, titles, status and waiting cues, and relative project/slug metadata. Keep the status API, status resolution, Needs you, group repositories, and Board behavior as they are.
- At 900 CSS pixels and above, make the pipeline a single horizontal rail with a labeled stop and full count for every stage. A zero-count stop has no list or reserved card width. Place compact thread cards under each populated stop. Keep long titles and metadata readable by wrapping within cards. When the rail exceeds the panel width, give the Features region its own horizontal scroll with a visible overflow cue while more stages remain at its end. The page itself must fit the viewport. Ensure the scroll region can be operated with the keyboard, including when trailing offscreen stages have no thread links. Make the overflow cue near the stage headings operable so mouse users can scroll in either direction after expanding a long list without first reaching its bottom scrollbar.
- Below 900 CSS pixels, stack all labeled stops in order on a vertical rail, with compact empty stops and cards that fit within the Work panel. Use page scrolling for expanded lists at all viewport sizes.
- When the current scope has zero feature threads, show the existing empty message once Features data is loaded and, for a selected project, its thread index has loaded. Use app theme tokens for the rail, dots, cards, text, and controls. Keep text legible with saved background images and preserve the compact empty stops and overflow rules with backgrounds enabled. Use the reference screens for layout and visual hierarchy. Their illustrative subtitles and control annotations are mockup notes, so remove the obsolete column explanation and keep the working UI copy concise.

### Crowded stages

- Show the existing first three items in Done and Merged and the first four in other stages. A stage at or below its limit displays its full list without a toggle. A stage above its limit has a button below the preview labeled **Show all N**, with N equal to the stage's full count. Activating it displays all items in that stage's existing order. Provide **Show fewer** at the top and bottom of an expanded list so it can be closed from either end. Collapse restores the preview without changing any other stage. Expose the expanded state to assistive technology and distinguish the controls by stage in their accessible names.
- Keep expansion state per selected project or All projects, and per stage, for the current page visit. A poll that changes data uses the latest counts and rows and keeps the user's expansion choice for a stage. When the stage drops to or below the preview limit, all rows fit and the toggle disappears. The saved choice applies again if the stage grows past the limit.
- On expand, keep focus at the top of the expanded list on its **Show fewer** button. On collapse, return focus to that stage's **Show all N** button and keep it in view. If a poll rebuilds the list while it contains focus, keep the focused link or toggle when it is still present in the same stage. If that control disappears, move focus to the stage heading where available or the Features heading when the pipeline is empty. If an overflow control with focus disappears or becomes disabled while the rail is still visible, focus the remaining overflow control when available, or the scroll region. If the rail or a focused overflow control disappears with an empty pipeline, focus the Features heading. Avoid moving focus on updates when the user is elsewhere.

```mermaid
flowchart TD
  stage{Does every thread fit in the preview?}
  stage -- Yes --> fits[Show every thread]
  stage -- No --> preview[Show a short preview and Show all]
  preview -- Show all --> full[Show every thread and Show fewer]
  full -- Show fewer --> preview
```

### Mockups

| Path under this plan | Screen and state | Size |
|---|---|---|
| `artifacts/mockup-desktop-sparse.html` | Desktop with three threads | 1440 × 900 |
| `artifacts/mockup-desktop-crowded.html` | Desktop with crowded stages | 1440 × 900 |
| `artifacts/mockup-desktop-crowded-open.html` | Desktop with Building expanded | 1440 × 900 |
| `artifacts/mockup-desktop-overflow.html` | Narrow desktop with horizontal overflow | 1024 × 768 |
| `artifacts/mockup-phone-sparse.html` | Phone with three threads | 390 × 844 |
| `artifacts/mockup-phone-crowded.html` | Phone with crowded stages | 390 × 844 |
| `artifacts/mockup-phone-crowded-open.html` | Phone with Building expanded | 390 × 844 |

### Guide and validation

- Update the Projects Work guidance in `docs/guide/projects-and-tools.md` and its index entry in `docs/guide/README.md` for the new layout and controls. Check affected source references, including in `docs/guide/threads.md`.
- Run `npm --prefix viewer run test:browser -- app-views.spec.js app-ui.spec.js background-rendering.spec.js`. Update the existing assertions for the new layout and add coverage for the current stage order, compact empty stops, sparse and fully empty projects, crowded active and completed stages, opening and closing via keyboard, thread links, scope switching, live refresh while a list is open, narrow desktop scrolling without page overflow, keyboard scrolling to trailing empty stops and use of the overflow cue while a long list is expanded, phone stacking, and layout with a saved background. Delay the initial thread-index response for a selected populated project and assert the empty message stays hidden. While the rail itself is focused, poll a response removing the last thread and assert that focus moves to the Features heading. Verify that moving to the end of the rail with an overflow control keeps focus within Features. Keep this coverage on Chromium and Firefox.
- Run `npm --prefix viewer run test:browser -- browser.spec.js` for the plan artifacts.
- Run `node --test viewer/test/app-status.test.js viewer/test/app-hub.test.js` to confirm status resolution and feature data still have their existing behavior. Run `node --test machine/test/name-guard.test.js` for changes under `viewer/pages/`.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-05
**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 0:** n/a (first round, whole Spec in scope).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | minor | A populated project can briefly look empty if Features data arrives before the thread index. | upheld | Gate the empty state on both responses for a selected project. |
| Mechanics | minor | Focus can be lost when the focused scroll region disappears. | upheld | Restore focus to the Features heading. |
| Mechanics | minor | The bottom scrollbar is hard to reach after expanding a busy stage. | upheld | Make the overflow cue near the stage headings operable. |
| Mechanics | minor | Tests could miss that trailing empty stages are unreachable by keyboard. | upheld | Require a browser assertion for keyboard scrolling to those stages. |
| Mechanics | minor | The viewer page picker includes the name-guard test. | upheld | Add its targeted command. |
| Mechanics | minor | The guide's Projects page entry directly describes Work. | upheld | Update that entry and its index, and check references in the general navigation answer. |
| Intent | major | The original Spec scope missed the Projects Work guide entry required by repo law. | upheld | Fixed with the matching mechanics finding. The revised Spec names the Projects and tools answer and its index entry. |

### Round 2 — 2026-12-05
**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 1:** The Spec now defines when selected-project data is ready, focus recovery if the rail disappears, an operable overflow cue near stage headings, explicit keyboard overflow coverage, the name-guard check, and the direct Projects Work guide entry.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | minor | The artifact-specific browser check is missing. | upheld | Add the picker command. |
| Mechanics | minor | Keyboard focus can be lost when reaching the end of the rail. | upheld | Restore focus when an overflow control disappears or is disabled. |
| Mechanics | minor | The tests could skip delayed index loading and focus recovery when an empty pipeline replaces the rail. | upheld | Add explicit browser scenarios. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

| T1 | tricky — Build the responsive Features pipeline | viewer/pages/projects.html, projects.js, views.css, background.css | Standard · gemini-4-hydrogen | wc-f02f12e21c05-worker | Syntax, status/hub, name-guard, diff check | done |
| T2 | tricky — Cover pipeline behavior on Chromium and Firefox | viewer/test/app-views.spec.js, app-ui.spec.js, background-rendering.spec.js | Standard · gemini-4-hydrogen | wc-f02f12e21c05-worker-2 | Three browser specs and browser.spec.js | done |
| T3 | Update Projects Work guide and check source links | docs/guide/ | Standard · gemini-4-hydrogen | wc-f02f12e21c05-worker-3 | Compare guide references with feature and merge-base source, diff check | done |
| T4 | tricky — Preserve overflow focus at the phone breakpoint | viewer/pages/views.css | Light · gemini-4-hydrogen | wc-f02f12e21c05-worker-4 | Chromium/Firefox resize and collapse probe, diff check | done |
| T5 | tricky — Make the keyboard scroll assertion wait for native movement | viewer/test/app-views.spec.js | Standard · gemini-4-hydrogen | wc-f02f12e21c05-worker-5 | Repeated Chromium and Firefox narrow desktop checks | done |
| T6 | tricky — Continue the phone rail through stage dots | viewer/pages/views.css | Light · gemini-4-hydrogen | wc-f02f12e21c05-worker-6 | Isolated phone mockup comparisons, diff check | done |
| T7 | tricky — Restore the full waiting-card link area | viewer/pages/views.css, viewer/test/app-views.spec.js | Standard · gemini-4-hydrogen | wc-f02f12e21c05-worker-7 | Sparse desktop browser regression on both engines, name guard, diff check | done |

## Log
- 2026-12-05 — Choice: T1, overflow controls: Use two directional buttons with a step of 65% of the region width or 220 px, whichever is larger.
- 2026-12-05 — Choice: T1, layout markup: Share the same stage elements for desktop and phone.
- 2026-12-05 — Choice: T1, rail styling: Associate filled dots with populated stages and use the existing warning tokens for a stage with waiting entries. Add directional edge fades alongside the buttons.
- 2026-12-05 — Choice: T1, focus targets: Match rebuilt controls by stage and position and thread links by stage and thread ID.
- 2026-12-05 — T1 accepted (band: self): Reviewed the 302-line diff and report, checked all seven mockup states, and reran syntax, status/hub (158 passed), name guard (2 passed) and diff checks. The isolated browser probe passed expanded-list overflow focus and empty-poll focus in Chromium and Firefox.
- 2026-12-05 — Follow-up probe reproduced Chromium losing overflow control focus when crossing to the phone breakpoint. T4 owns the small CSS correction.
- 2026-12-05 — T4 accepted (band: self): Reviewed the one-line CSS change. The isolated Chromium and Firefox probe confirmed focus moved to the rail on resize and returned to a visible Show all after collapse. Diff check passed.
- 2026-12-05 — Choice: T3, navigation guide: Keep the concise navigation summary and update its shifted source references.
- 2026-12-05 — Choice: T3, guide index: Add a short description after the existing Projects page link.
- 2026-12-05 — T3 accepted (band: scout): Checked the Work answer and shifted source references. Polished the guide wording and trimmed whitespace from the pasted validation excerpt during integration. The committed diff check passed.
- 2026-12-05 — Choice: T2, browser fixtures: Use route fixtures and captured polling callbacks for changes to feature data and selected projects.
- 2026-12-05 — Choice: T2, keyboard scrolling test: Bound repeated ArrowRight input and stop when the trailing Merged stop enters the viewport.
- 2026-12-05 — Choice: T2, coverage layout: Keep desktop and poll scenarios together in app-views, phone scenarios in app-ui, and saved appearance scenarios in background-rendering.
- 2026-12-05 — T2 accepted (band: self): Reviewed the 554-line diff and test mapping. The exact worker command passed 202 cases with 28 existing viewport skips. Independent reruns covered the matrix in two invocations after the first runner was interrupted, and four repeated narrow desktop cases passed. Artifact checks passed all 122 cases.
- 2026-12-05 — Verification attempt 1 found two normal-use gaps. Both full targeted browser runs reproduced a timing-sensitive keyboard assertion, and the phone screenshots showed the background masking the rail near each dot.
- 2026-12-05 — T6 accepted (band: self): Reviewed the one-line phone wrapper change and reran the mockup capture. The rail meets the dots across all three phone states. Corrected the breakpoint cited in the worker report.
- 2026-12-05 — Choice: T5, keyboard assertion: Pace native input at 100 ms with a 10 s deadline and require rail focus as the trailing empty stop enters view.
- 2026-12-05 — T5 accepted (band: self): Reviewed the browser assertion diff. Three repeated narrow desktop runs per browser passed on the worker branch in both validation runs.
- 2026-12-05 — Verification attempt 2 passed both previous corrections and every targeted command. It found one new normal-use gap in the waiting card link area and text alignment.
- 2026-12-05 — Choice: T7, waiting card coverage: Check both the left inset and the full inner link width with a one-pixel tolerance.
- 2026-12-05 — T7 accepted (band: self): The new regression failed on the pre-fix CSS in Chromium and Firefox. Both browser cases passed with the fix in the independent rerun. Name guard passed both cases. Trimmed whitespace from pasted report output.

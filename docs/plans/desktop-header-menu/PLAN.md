---
slug: desktop-header-menu
status: verifying
created: 2026-12-08
---

# Less crowded thread header on wide screens

**Idea:** `IDEA.md` — read it first. Map: `MAP.md` and `docs/maps/thread-header-actions.md`.

## Open Questions

(none)

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan mode is thorough. | Collin picked it on the mode card. | user |
| 2 | This reverses thread-header-menu's "desktop unchanged" decision (its Decision 4 / Spec §1) for wide screens; the phone header keeps its current behaviour. | The point of this thread; IDEA.md Not doing excludes phone changes. | defaulted |
| 3 | `docs/guide/threads.md` (and `asides-diagrams-mockups.md` where it cites the header) is updated with the code. | `CONTRIBUTING.md:43` requires user docs to change with behaviour. | defaulted |
| 4 | On wide screens only Mockups stays in the bar; Group, the pull request link, Open in terminal, Verification, Agents, Export and Archive all move into a ⋯ menu. | Collin picked "Only Mockups" (Q1, card 1197629c) after seeing the mockups. | user |
| 5 | On wide screens the title and the info line each stay on one line: a long title ends in … with the full title on hover; the info line scrolls sideways, as on phones. Status badge and lead chip sit on the second line before the info (as in the mockups). | Collin picked "One line, cut with …" (Q2, card 3526a21f). | user |
| 6 | The mockups are agreed: `mockup-c-1280-closed-v2`, `mockup-c-1280-menu-open`, `mockup-c-1280-archive-confirm`, `mockup-c-900-closed`, `mockup-c-900-menu-open` (gallery version gv-b1c4f01b). Earlier option A/B/C files in `artifacts/` are history, not targets. | Collin pressed "Agree them" (card b6865241). | user |
| 7 | Wide reuses the phone menu's state and mechanics (`menuOpen`, `archiveAsk`, `exportAsk`, Escape, outside click, focus and scroll survival, amber dot, reopen after a failed save) by removing the width gates, rather than building a second menu. | One menu, one set of behaviours to test; MAP.md item 3 shows only the gates stop it working on wide. | defaulted |
| 8 | On wide, the Group picker goes inside ⋯ (top of the menu) and gets the same reopen-after-failed-save and redraw deferral as Verification; on phones Group keeps its own row. | Collin's pick puts every action but Mockups in ⋯; the phone is out of scope (IDEA.md Not doing). | defaulted |
| 9 | On wide, `stub`/`archived` badges move to the second line beside the status badge; the asides chip stays in the bar as today (appended after the controls). | Badges are state, not actions; the asides chip is its own dropdown and not in Collin's list. | defaulted |
| 10 | Verification options drop the `Verification: ` prefix on wide (phones never had it), because the menu shows its own Verification label. | Avoids repeating the label inside the menu (MAP.md). | defaulted |
| 11 | ⋯ on wide is at least 32px tall (mouse sizing, as in the mockups); phones keep 44px touch targets. | Matches the agreed mockups. | defaulted |

## Spec

```mermaid
flowchart TD
  A[Thread page, window 900px or wider] --> B[One-row bar: title, second line with status + info, Mockups, ⋯, asides chip]
  B --> C{What is clicked?}
  C -- "⋯" --> D[Close asides list if open; menu floats under ⋯]
  D --> E{Inside the menu}
  E -- "Group / Verification change, Export or Archive confirm" --> F[Menu stays open; failed save reopens it with the error]
  E -- "PR / terminal / Agents link, Escape, outside click" --> G[Menu closes, confirmations clear]
  C -- "asides chip" --> H[Close ⋯ if open; asides list opens]
  C -- "Mockups" --> I[Gallery opens as today]
  B -. "window narrowed below 900px" .-> J[Menu closes; phone header unchanged]
```

### Mockups

- `docs/plans/desktop-header-menu/artifacts/mockup-c-1280-closed-v2.html` — wide header, menu closed, Mockups and amber-dot ⋯ in the bar, 1280×800
- `docs/plans/desktop-header-menu/artifacts/mockup-c-1280-menu-open.html` — wide header with ⋯ open (Group, Pull request, Open in terminal, Verification, Agents, Export, Archive), 1280×800
- `docs/plans/desktop-header-menu/artifacts/mockup-c-1280-archive-confirm.html` — ⋯ open with the Archive confirmation, 1280×800
- `docs/plans/desktop-header-menu/artifacts/mockup-c-900-closed.html` — narrowest wide window, menu closed, 900×800
- `docs/plans/desktop-header-menu/artifacts/mockup-c-900-menu-open.html` — narrowest wide window, ⋯ open, 900×800

Code areas: `viewer/pages/aside.js` (asides list close hook, §3), `viewer/pages/thread.js` (`renderHead`, `menuToggle`, `setMenuOpen`, `setVerification`, `setGroup`, `doArchive`, outside-click handler, `wideScreen` change handler), `viewer/pages/thread.css`, docs under `docs/guide/`, tests under `viewer/test/`. Reference: `docs/maps/thread-header-actions.md`.

### 1. Scope

- Applies when `wideScreen` (`(min-width: 900px)`) matches. Phones (`max-width: 899px`) keep today's header, menu, Group row and Files sheet unchanged.
- Every action reachable from the header today stays reachable, with the same server calls, confirmations, disabled states and reasons. No new actions.
- Assistant and project-lead threads (`special(t)`) are unchanged: no ⋯, no actions, same title and meta.
- The Files sidebar, the thread list column, and their resize/hide tabs are unchanged.

### 2. Wide bar layout (closed)

Match `mockup-c-1280-closed-v2` and `mockup-c-900-closed` for the look. Where the mockups' CSS differs from the rules written here (they cut the meta text instead of scrolling it), the written rules win.

- One row: title block on the left (grows, `min-width: 0`), then on the right, not shrinking: Mockups (only when `data.gallery`), ⋯, then the asides chip when `aside.js` adds one. Back stays hidden on wide as today.
- Title block line 1: the `h1` alone, one line, `overflow: hidden; text-overflow: ellipsis; white-space: nowrap`, with `title` set to the full title so hovering shows it.
- Title block line 2, one line: status badge, lead chip, `Package` / `Part of …` chips, `stub` / `archived` badge, then the meta text. The line does not wrap; it scrolls sideways with a hidden scrollbar like the phone meta line. Chips do not shrink below their text; the meta text takes the rest.
- Multi-repo chips (`.mr-chips`) stay below line 2 as today (an accepted extra row for multi-repo threads only).
- Size: with default sidebars, a live lead, a 60-character title, Group set, a PR link and Mockups present, no asides and not multi-repo, the closed `#head` is at most 80px tall at window widths 900, 1100, 1280 and 1920, and has no horizontal overflow (`scrollWidth <= clientWidth`).
- `--head-h` keeps being measured by the existing ResizeObserver; pins and scroll offsets follow it as today.

### 3. ⋯ on wide

Match `mockup-c-1280-menu-open`, `mockup-c-1280-archive-confirm` and `mockup-c-900-menu-open` for the look. The written height cap and scrolling below win over the mockups' CSS (they drop the cap).

- ⋯ (`#head-menu-toggle`) shows on wide whenever the menu has at least one control, as on phones. It keeps its accessible name, `aria-controls="head-menu"`, `aria-expanded`, and the amber dot plus "Thread actions · Verification: Quick/Skip" label when the effective level is Quick or Skip. On wide it is at least 32px tall (mouse sizing, matching the mockups); phones keep 44px.
- Menu (`#head-menu`), in order: Group picker (when shown today: not archived, project has groups) with its label and any `group-error`; `Pull request #N` link (single-repo with `pr_url`); Open in terminal; Verification (label, select, helper line, any `verify-error`); Agents; Export (with its disabled reason line); Archive (or its confirmation). Separators as on phone.
- It floats below ⋯, right-aligned to the header's right edge, above the chat, with the phone menu's look (panel, border, shadow, full-width rows). Width 300px, never wider than the header column minus 24px; height capped like the phone menu with its own scrolling. Opening or closing it never changes `#head`'s height or moves the chat.
- Links (PR, Open in terminal, Agents) open as today; clicking terminal or Agents closes the menu after the click, as on phones. The PR link also closes it, and gets a `data-head-focus` key (via `headControl`) so a redraw keeps focus on it like the other menu controls.
- Behaviour shared with phones, now on every width: Escape closes and returns focus to ⋯; a click outside `#head-menu` and ⋯ closes it; closing clears pending Export/Archive confirmations; Export and Archive confirmations, and Verification and Group changes, keep it open; focus and menu scroll survive redraws; a failed Verification save reopens it and shows the error inside; the picker-focused and pointer-down redraw deferral applies.
- Group on wide: changing it keeps the menu open; a failed save reopens the menu with the `Group not changed: …` error inside, focus returns to the picker if it had focus. Phones keep Group in its own row (no change).
- Archive confirm: Confirm archive / Cancel inside the menu as on phones; a failed archive closes the menu and shows the page error, as phones do today (`thread.js:1436` gate removed). Export failure likewise uses the phone path.
- Verification save on wide parks focus on `#head-menu` while saving (the phone's menu-open path), then returns to the select.
- Opening ⋯ closes the asides list if it is open, and opening the asides list closes ⋯, so the two dropdowns never overlap. Wide only; phones keep today's behaviour. This needs a small hook in `viewer/pages/aside.js` (which owns the list's open state).
- Crossing 900px either way closes the menu (existing handler) and redraws; nothing stays open in the wrong form.

### 4. Verification label

- The select's options read `<project level> (default)` (the inherited option stays dynamic, e.g. `Quick (default)` when the project is Quick), `Full`, `Quick`, `Skip`, with no `Verification: ` prefix on any width (only wide changes; phones already read this way). Only the prefix is removed, because the menu shows its own `Verification` label. The `.menu-only` label, helper line and export reason show on wide inside the menu (the `display: none` at ≥900px rule no longer applies to them inside `#head-menu`).

### 5. Archived, stub, multi-repo, package threads

- Archived: ⋯ holds PR link, Verification (locked), Agents and disabled Export with its reason; `archived` badge on line 2.
- Unopened stub: `stub` badge on line 2; no terminal link; Archive confirmation omits the warning line as today.
- Multi-repo: no PR link; Export disabled with its reason; repo chips below line 2.
- Package parent / member: chips on line 2 as described in §2.

### 6. Docs

- `docs/guide/threads.md:80`: say ⋯ holds Group, Pull request, Open in terminal, Verification, Agents, Export and Archive on desktop as well; on phones Group keeps its own row and Files opens a sheet; Mockups stays in view on both. Update its `Source:` lines.
- Any guide `Source:` citation whose line numbers this change shifts is updated, even where the answer's wording still holds (e.g. `docs/guide/handoffs.md:15` cites code just below the header).
- `docs/guide/asides-diagrams-mockups.md` ("How do I get back to the mockups?"): keep the claim that Mockups shows in the header on desktop and phone; fix any `thread.js` line references this change moves.
- Every other guide answer that sends readers to the header's Group picker, Open in terminal, Verification, Agents, Export or Archive and says or implies they are inline on desktop (at least `docs/guide/projects-and-tools.md:47` and `docs/guide/agents-and-models.md:62`), and the matching `docs/guide/README.md` index entries, updated in the same change with their `Source:` lines.

### 7. Tests and validation

Update tests that assumed wide controls are inline (MAP.md "Tests": `app-thread-header-menu`, `app-chat-stability` (its 1280px Verification-save case must open ⋯ first), `app-ui`, `app-verification-options`, `app-threads`, `app-assistant`, `app-handoff`, and any other spec the targeted run shows failing because it clicks a header action directly on wide) to open ⋯ first. Add wide-screen cases to `viewer/test/app-thread-header-menu.spec.js` (it runs in Chromium and Firefox) covering:

1. Closed-header height ≤ 80px and no horizontal overflow at 900, 1100, 1280, 1920 under the §2 setup; Mockups and ⋯ visible; Group, PR, terminal, Verification, Agents, Export, Archive not visible until ⋯ is opened.
2. Long title is cut with an ellipsis and its `title` attribute holds the full text.
3. ⋯ opens the menu with the §3 order; opening does not change `#head` height.
4. Escape closes and focuses ⋯; outside click closes; terminal and Agents clicks close it.
5. Amber dot and label on ⋯ for Quick/Skip; none for Full.
6. Verification change keeps the menu open; a failed save (route returning 500) reopens it with the error.
7. Group change keeps it open; a failed save reopens it with the error.
8. Archive → Confirm archive / Cancel inside the menu; Cancel keeps the menu open with Archive restored.
9. Export confirmation inside the menu.
10. Resizing from 1280 to 800 and back with the menu open closes it each time.
11. Special (assistant) thread at 1280: no ⋯.
12. At 1280, with the asides list open, opening ⋯ closes it and the first menu row is clickable.
13. Focus on the wide menu's PR link survives a header redraw.
14. Phone header at 390 unchanged: existing phone cases still pass.

Validation commands:

```bash
npm --prefix viewer run test:browser -- app-thread-header-menu.spec.js app-ui.spec.js app-mockups.spec.js app-verification-options.spec.js app-threads.spec.js app-handoff.spec.js app-assistant.spec.js app-project-lead.spec.js app-multi-repo.spec.js app-packages.spec.js app-files.spec.js app-private-secret-card.spec.js app-chat-stability.spec.js
npm --prefix viewer test -- test/protocol-rules.test.js
```

### Non-goals

- Any phone header change (§4 only affects wide screens; phones never had the prefix).
- Reordering or restyling the Files sidebar, thread list or top navigation.
- Remembering whether the menu was open across page loads.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | At 1280 with the Archive confirmation open in ⋯, click the asides chip: the menu closes, the confirmation clears, and the asides list is visible and usable after the header redraw. | review-round-2 |

## Review Rounds

### Round 1 — 2026-12-08

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `2dfca60d7`. **Outcome:** unclean.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | §1 and Non-goals imply a phone change from §4; phones never had the prefix | upheld | Reworded §1, §4, Non-goals (89b553eb8) |
| mechanics | blocking | §4 hard-codes `Full (default)`; inherited option must stay dynamic | upheld | §4 now says `<project level> (default)`, only the prefix removed |
| mechanics | minor | Asides list can cover the open ⋯ menu | upheld | §3: opening either closes the other; test 12 |
| mechanics | minor | Mockup CSS cuts meta and drops the menu height cap | upheld | §2/§3: written rules win over mockup CSS |
| mechanics | minor | `app-chat-stability.spec.js` assumes inline Verification at 1280 | upheld | Added to §7 update list and command |
| mechanics | minor | Guide answers and index beyond the two named | upheld | §6 covers all matching answers and README index |
| mechanics | minor | Wide PR link lacks `data-head-focus`, focus lost on redraw | upheld | §3 gives it a key; test 13 |

### Round 2 — 2026-12-08

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `b7a15d64d`. **Outcome:** clean.

**Changed since Round 1:** (diff `2dfca60d7..b7a15d64d` on PLAN.md Spec) §1/Non-goals: phones see no change; §2/§3: written rules win over mockup CSS; §3: PR link gets a focus key, ⋯ and asides list close each other; §4: inherited option label stays dynamic, only the prefix removed; §6: all guide answers pointing at header actions plus README index; §7: `app-chat-stability.spec.js` added, tests 12–13.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | §3 asides/⋯ rule said "both widths", contradicting the phone non-goal; aside.js missing from code areas | upheld | Wide only; aside.js added |
| intent | minor | Broken sentence in §4 | upheld | Reworded |
| mechanics | minor | Same as intent finding 1 | upheld | Same fix |
| mechanics | minor | Asides chip clicked while Archive confirmation open | check-once-built | Check Once Built row 1 |
| mechanics | minor | §6 must refresh shifted Source citations in unchanged answers too | upheld | §6 bullet added |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Implement the wide header and shared menu (tricky) | viewer/pages/thread.js, thread.css, aside.js | Standard (Claude Sonnet 5.5) | wc-366fb96a39bc-worker-5 | Syntax, existing phone cases, five scoped mockup probes | done |
| T2 | Cover wide header behavior and Check Once Built row 1 (tricky) | viewer/test/app-thread-header-menu.spec.js | Standard (Claude Sonnet 5.5) | wc-366fb96a39bc-worker-2 | Header menu spec in Chromium and Firefox | done |
| T3 | Update existing browser specs for controls in the wide menu (tricky) | Affected viewer/test specs other than app-thread-header-menu.spec.js | Standard (Claude Sonnet 5.5) | wc-366fb96a39bc-worker-3 | Other browser specs in §7, plus any affected specs found | done |
| T4 | Update guide instructions and shifted source citations (tricky) | docs/guide/ | Standard (Claude Sonnet 5.5) | wc-366fb96a39bc-worker-4 | Protocol rules test and scripted source citation remap | done |
| T5 | Keep the wide header usable with resized sidebars (tricky) | viewer/pages/thread.css, viewer/test/app-ui.spec.js, docs/guide/ | Standard (Claude Sonnet 5.5) | wc-366fb96a39bc-worker-8 | Sidebar resize, header menu and protocol cases | done |
| T6 | Match the approved 900px spacing (tricky) | viewer/pages/thread.css, viewer/test/app-thread-header-menu.spec.js | Standard (Claude Sonnet 5.5) | wc-366fb96a39bc-worker-6 | Wide header geometry and mockup inset checks | done |
| T7 | Defer save redraws through an action click (tricky) | viewer/pages/thread.js, viewer/test/app-chat-stability.spec.js | Standard (Claude Sonnet 5.5) | wc-366fb96a39bc-worker-7 | Verification save and menu behavior browser cases | done |
| T8 | Keep the menu toggle clickable during saves (tricky) | viewer/pages/thread.js, viewer/test/app-chat-stability.spec.js | Standard (Claude Sonnet 5.5) | wc-366fb96a39bc-worker-9 | Held-save toggle and menu regression cases | done |

## Log

- 2026-12-08 — T1 acceptance found the stub/archived badge was appended after the info, and asides chip preservation changed phone redraws. The revised brief keeps the working header code and requires scoped corrections and evidence for both.
- 2026-12-08 — Choice: T4, threads.md: named the phone PR link location and the Mockups shortcut on both widths.
- 2026-12-08 — Choice: T4, threads.md Archive answer: retained wording that describes Archive without specifying a location.
- 2026-12-08 — Choice: T4, README.md: added notes to the three index entries about header actions.
- 2026-12-08 — Choice: T4, threads.md Sources: replaced stale header citations while remapping shifts.
- 2026-12-08 — T4 accepted (band: self): Guide and index edits checked. The source remap matches d79380724 and the isolated protocol run passed 65/65.
- 2026-12-08 — Choice: T1, thread.js and thread.css: scroll the full second information line.
- 2026-12-08 — Choice: T1, thread.js: separators above Pull request, Open in terminal and Agents on wide.
- 2026-12-08 — Choice: T1, thread.css: use the glyph size shown in the rendered mockups.
- 2026-12-08 — Choice: T1, thread.css: size Mockups to 32px to align with the menu toggle.
- 2026-12-08 — Choice: T1, aside.js: close the list through the hook and close the menu from chip clicks through the outside-click handler.
- 2026-12-08 — Choice: T1, thread.js: use the bar control container for the special-thread Mockups shortcut if present.
- 2026-12-08 — T1 accepted (band: self): Reviewed diff and revised badge order and wide-only asides preservation. Syntax checks, 56 existing browser cases, and both 70-check probes passed. Five mockup comparisons posted.
- 2026-12-08 — Choice: T2, app-thread-header-menu.spec.js: asserted the 24px right content inset from the mockups.
- 2026-12-08 — Choice: T2, app-thread-header-menu.spec.js: checked first-row click by focusing the Group picker.
- 2026-12-08 — Choice: T2, app-thread-header-menu.spec.js fixtures: stored mockups, live lead and asides and injected PR, Group, multi-repo and package fields in chat.
- 2026-12-08 — Choice: T2, app-thread-header-menu.spec.js: tested failures both with the menu open and after closing it while saving.
- 2026-12-08 — Choice: T2, app-thread-header-menu.spec.js: covered short-window scroll, redraw while focused and §5 states.
- 2026-12-08 — Choice: T2, validation: supplied scratch-only Git metadata for fixture startup.
- 2026-12-08 — T2 accepted (band: self): Reviewed all §7 cases and confirmed Check Once Built row 1. Rerun on revised T1 passed 146/146 in Chromium and Firefox.
- 2026-12-08 — Choice: T2, archived and stub assertions: compare each badge's right edge with the details' left edge to enforce the agreed ordering. The final commit added these assertions, and my narrow rerun passed all four cases across both browsers.
- 2026-12-08 — Choice: T3, app-ui.spec.js: checked clearance of both the toggle and the open Verification picker.
- 2026-12-08 — Choice: T3, app-ui.spec.js: exercised Archive after opening the menu at both scroll positions.
- 2026-12-08 — Choice: T3, app-threads.spec.js: scoped the status badge assertion to the header rather than a title row.
- 2026-12-08 — Choice: T3, validation: started the scratch run against the first committed implementation and supplied scratch-only Git metadata.
- 2026-12-08 — T3 accepted (band: self): Reviewed all five spec edits. The 12-spec worker run passed 615 tests with four existing skips. My 13-spec rerun on the revised header passed 761 with the same skips.
- 2026-12-08 — Choice: T6, thread.css: use the 900px spacing across 900–1099px.
- 2026-12-08 — Choice: T6, app-thread-header-menu.spec.js: also assert menu inset and gaps surrounding the controls.
- 2026-12-08 — T6 accepted (band: self): The 900px insets match both agreed mockups. Rerun passed 12 cases across Chromium and Firefox.
- 2026-12-08 — Choice: T7, thread.js: defer the redraw while a button or link within the menu is pressed.
- 2026-12-08 — Choice: T7, thread.js: keep the existing toggle behavior outside the menu.
- 2026-12-08 — Choice: T7, app-chat-stability.spec.js: exercise Group alongside Verification.
- 2026-12-08 — T7 accepted (band: self): Archive clicks survive both save paths. The regression fails on the previous candidate. My clean reruns passed 56 chat and 44 header cases across Chromium and Firefox.
- 2026-12-08 — Choice: T5, thread.css: use a narrow container threshold of 340px inside the header padding.
- 2026-12-08 — Choice: T5, thread.css: use a 14px title, 56px asides chip and 32px menu toggle in the constrained column.
- 2026-12-08 — Choice: T5, thread.css: cap the asides list to the constrained column.
- 2026-12-08 — Choice: T5, app-ui.spec.js: require at least 56px of title space.
- 2026-12-08 — Choice: T5, docs/guide: remap source lines while retaining user instructions.
- 2026-12-08 — T5 accepted (band: self): Resized 900px and 1100px layouts retain the title and every control. Composed T5 and T7 tree passed 208 browser tests and 65 protocol tests.
- 2026-12-08 — Choice: T8, app-chat-stability.spec.js: share a setup helper and options for the two saves.
- 2026-12-08 — Choice: T8, app-chat-stability.spec.js: exercise the title as the representative outside-click target.
- 2026-12-08 — T8 accepted (band: self): Verification and Group save completion preserves presses on the toggle, title and menu actions. My reruns passed 64 chat and 44 header cases across both browsers.

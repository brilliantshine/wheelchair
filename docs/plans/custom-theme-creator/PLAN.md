---
slug: custom-theme-creator
status: planning
created: 2026-11-29
---

# Custom theme creator

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q3: Where should the custom theme creator open inside Settings → You?
- **Context:** Settings → You already has the Theme card with Mode, 6 preset tiles, Accent row, and Save/Reset.
- **Options:**
  1. Inline inside the Theme card (saved custom themes appear below the presets with a "+ New theme" tile; creating or editing expands an inline editor inside the card with live page preview).
  2. Floating sheet / modal over Settings → You.
- **Recommendation:** Option 1 (Inline inside the Theme card) — matches existing Settings → You patterns and works smoothly on phones.

### Q4: Agree the mockups
- **Context:** Designer session started for desktop (`1280x900`) and phone (`390x844`) layouts of Settings → You with saved custom themes and the custom theme creator open.
- **Options:** Review and agree on the mockup files before leaving planning.
- **Recommendation:** Agree mockups once the layout matches Q1–Q3 decisions.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Store custom themes in `settings.json` under `theme.custom` (capped at 24 themes, names 1–40 chars, stable lowercase IDs) and raise `PUT /settings/theme` body limit from 4 KiB to 32 KiB. | Keeps all theme state under the existing atomic `settings.json` queue and single optimistic revision counter, while keeping `localStorage` cache small and fast. | defaulted |
| 2 | Maintain full backward compatibility: missing `theme.custom` normalizes to `[]`, built-in presets keep working unchanged, and a `preset` pointing to a missing/deleted custom theme falls back to `default`. | Existing hubs and cached browsers must upgrade without errors or broken themes. | defaulted |
| 3 | Deleting the currently active custom theme switches the active `preset` back to `default` in the same revision-checked save, with a confirmation prompt before deleting. | Prevents dangling active preset IDs and accidental deletion. | defaulted |
| 4 | Cache the active custom theme's palette in `localStorage` so pre-paint bootstrap renders custom themes synchronously with zero flash, and sync saved changes across tabs via storage events and hub polling just like built-in presets. | Preserves the existing pre-paint and cross-tab sync contract. | defaulted |
| 5 | Each custom theme defines a dark & light pair (`dark` and `light` palettes), pre-filled from the starting preset (or cloned custom theme), so System mode switches automatically just like built-in presets. | Matches built-in presets, keeps System mode seamless, and avoids forcing the user to edit both sides unless they want to. | user |
| 6 | Expose 5 core colors per polarity — Background (`bg`), Surface (`panel`), Text (`ink`), Border (`line`), and Accent (`accent`) — deriving all remaining tokens automatically, with a live non-blocking contrast warning when text contrast on Background or Surface drops below 4.5:1. | Fast to edit on desktop and phone while preventing accidental unreadable text combinations without blocking creative choices. | user |

## Spec

### Data Model & Storage (in progress)
- Custom themes are stored in `settings.json` under `theme.custom` (array of up to 24 custom theme objects), alongside `mode`, `preset`, `accent`, and `revision`.
- Each custom theme has `{ id, name, dark: { bg, panel, ink, line, accent }, light: { bg, panel, ink, line, accent } }` (all lowercase `#rrggbb`) so Dark, Light, and System modes work identically to built-in presets.
- New custom themes are pre-filled for both `dark` and `light` from the chosen starting preset (or an existing custom theme).
- Deleting the currently active custom theme resets `preset` to `"default"` in the same revision-checked save.
- `PUT /settings/theme` body limit is raised from 4 KiB to 32 KiB. Missing `theme.custom` normalizes to `[]`; an active `preset` referencing a missing custom theme falls back to `"default"`.

### Palette Derivation & Contrast Warning (in progress)
- From the 5 core colors (`bg`, `panel`, `ink`, `line`, `accent`) and polarity (`dark` or `light`), derive `--panel-2`, `--panel-3`, `--band`, `--line-2`, `--ink-2`, `--dim`, `--figure`, `--code-bg`, `--idle`, plus all accent, graph, and spinner tokens using deterministic color mixing and the existing WCAG accent contrast derivation.
- Compute WCAG 2.1 contrast ratios for `ink` vs `bg` and `ink` vs `panel` for the edited polarity; show a live non-blocking warning in the creator when either is below 4.5:1.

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

- 2026-11-29: IDEA.md confirmed (`thorough` mode). Overlap check (`wc.js session leads`) found no overlapping active threads. Designer started for Settings → You custom theme creator mockups.

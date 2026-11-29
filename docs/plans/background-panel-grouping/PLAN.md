---
slug: background-panel-grouping
status: ready-for-review
created: 2026-11-28
---

# Group background panels on Settings and New thread

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

(None — all planning questions settled.)

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|---|---|---|
| 1 | Plan mode set to `thorough`. | Collin picked Thorough on the mode question card. | user |
| 2 | Scope includes Settings (all 9 tabs), New thread, Agents, and Features. | Collin picked grouping all four pages so stacked floating headings are consistent across the app. | user |
| 3 | Settings uses one cohesive block per logical section (not one giant wall for the whole tab). | Collin picked per-section grouping so headings, descriptions, and controls stay grouped together while the background still peeks through between major sections. | user |
| 4 | Agreed all five mockups (`settings-ai-providers-desktop.html`, `new-thread-desktop.html`, `new-thread-phone.html`, `agents-desktop.html`, `features-desktop.html`), plus make the connector lines between agent nodes bolder/higher-contrast when a background image is active. | Collin approved the mockups (including the compact top-left Agents header and top-right zoom/Fit controls) and noted the lines between Agents nodes fade against a background image. | user |
| 5 | Cover `Shared tools` in `viewer/test/background-settings-surfaces.spec.js` and update the stale "eight categories" comment in `viewer/pages/settings.js:3` to nine. | Keeps test coverage and source comments accurate for all 9 Settings categories. | defaulted |
| 6 | Remove the dead `.background-active .settings .panel > :is(...)` selector in `viewer/pages/background.css:12` and consolidate duplicate Settings active-surface rules between `background.css` and `settings.css`. | Prevents cascade conflicts and dead CSS while keeping `.settings .panel` transparent so gutters show the background image. | defaulted |

## Spec

### Mockups

All five agreed mockups live under `docs/plans/background-panel-grouping/graphs/`:

| File | Screen / State | Size (CSS px) |
|---|---|---|
| `docs/plans/background-panel-grouping/graphs/settings-ai-providers-desktop.html` | Settings — AI providers with custom background active, per-section grouping | 1280 × 800 |
| `docs/plans/background-panel-grouping/graphs/new-thread-desktop.html` | New thread with custom background active, centered title inside form block, Saved directories separate | 1000 × 820 |
| `docs/plans/background-panel-grouping/graphs/new-thread-phone.html` | New thread on phone with custom background active | 390 × 844 |
| `docs/plans/background-panel-grouping/graphs/agents-desktop.html` | Agents with custom background active, compact floating header top-left and zoom/Fit controls top-right | 1280 × 800 |
| `docs/plans/background-panel-grouping/graphs/features-desktop.html` | Features with custom background active, grouped Needs you and Features panels | 1280 × 800 |

### 1. Settings (`viewer/pages/settings.js`, `viewer/pages/settings.css`, `viewer/pages/background.css`, `viewer/pages/project-tools.js`, `viewer/pages/theme-editor.js`)

Goal: When `html.background-active` is set, replace fragmented per-line/per-heading floating boxes with one cohesive opaque `--bg` surface (`padding: 14px 16px; border-radius: 14px;`) per logical section, while keeping `.settings .panel` itself transparent (`rgba(0, 0, 0, 0)`) so the custom background shows through the outer margins and between major sections. Without `html.background-active`, Settings keeps its existing layout and appearance.

- **Category header + first block grouping (`.cat-lead-group`):**
  - In `viewer/pages/settings.js` (category rendering around line 3499), whenever a category has a `.cat-head` (all categories except `tools`, which renders its own heading inside `.pt`) and at least one `.block`, wrap `.cat-head` and the **first** `.block` in a `<div class="cat-lead-group">` container inside `.catview`.
  - `.cat-head` remains a sibling of `.block` inside `.cat-lead-group` (never inside `.block`), so Settings live-refresh (`replaceChildren()` on `.block`) never wipes `.cat-head`.
  - Under `.background-active`, `.cat-lead-group` receives the single opaque panel surface (`background-color: var(--bg); padding: 14px 16px; border-radius: 14px;`), and inner `.cat-head` and the first `.block`'s own section/container do **not** get redundant nested `--bg` padding/radius boxes inside `.cat-lead-group` (avoiding double-padding or box-inside-box).
  - For **Agent behavior** (`behavior`), `.cat-lead-group` wraps `.cat-head` and `.block[data-block="templates"]` (`.tpl-list` and `.tpl-edit` sit cleanly inside that panel without redundant outer padding conflicts).
- **Per-section grouping for every Settings block (subsequent blocks and blocks inside `.cat-lead-group`):**
  - **You:**
    - `Name`: inside `.cat-lead-group` with `.cat-head` ("You").
    - `Diagrams` and `Enter`: each `.models > section` remains one panel.
    - `Writing` (`.block[data-block="writing"] > .writing`): becomes **one** cohesive panel under `.background-active` (header div, subsections, `.actions`, and non-empty error host all inside the single `.writing` panel; remove separate per-child boxes on `.writing > div:first-child`, `.writing > section`, `.writing > .actions`, `.writing > div:last-child`).
    - `Theme` (`.block[data-block="theme"] > .theme-editor`): `.theme-editor` becomes **one** cohesive panel containing `.theme-head` and `.box.theme-box` (remove standalone pill styling on `.theme-head`).
    - `Background` (`.block[data-block="background"] > .background-editor`): `.background-editor` becomes **one** cohesive panel containing its header `div` and `.box` (remove standalone pill styling on `.background-editor > div:first-child`). Keep `.block[data-block="background"] > .stale-banner` as a direct child of `.block[data-block="background"]` (with an opaque `--bg` surface if visible over a background) so existing stale-banner selectors continue to match.
  - **AI providers:**
    - `Harnesses`: inside `.cat-lead-group` with `.cat-head` ("AI providers"), so the category title, Harnesses heading/description, optional machine picker, optional `.h-notice` (keeps `var(--warn-bg)`), and `.box.h-rows` (or empty/error/offline state) all sit together in **one** panel (matching `settings-ai-providers-desktop.html`).
    - `Accounts` (`.block[data-block="accounts"] > .models.accounts`): `.models.accounts` becomes **one** cohesive panel containing the Accounts heading/description, `#signin-host`, and all `section.prov-group` provider groups (remove separate boxes on `.models.accounts > div:first-child` and individual `section.prov-group` inside `.models.accounts`, matching `settings-ai-providers-desktop.html`).
  - **Usage and balancing:**
    - `Usage`: inside `.cat-lead-group` with `.cat-head` ("Usage and balancing"), so the category title, Usage heading/description, and `section.usage-bars` sit in **one** panel.
    - `Balancing`: `.models.balance > section.balancing` remains **one** panel.
  - **Models:**
    - `Agents`: inside `.cat-lead-group` with `.cat-head` ("Models").
    - `Provider ladders`, `Tier models`, `Escalation`, `Assistants`: each `.models > section` remains **one** panel.
  - **Assistant and project leads:**
    - `Conversations`: inside `.cat-lead-group` with `.cat-head`.
  - **Threads:**
    - `thread-view`: inside `.cat-lead-group` with `.cat-head`.
    - `permission`, `lead-names`: each `.models > section` remains **one** panel.
  - **Project tools (`.pt`):**
    - `.pt` itself becomes **one** cohesive panel under `.background-active` (containing its header `div`, `.pt-picker`, non-empty `.pt-status`, and `.pt-view`), replacing the fragmented `.pt > *` rule.
  - **Shared tools (`.pt.pt-shared`):**
    - Inside `.cat-lead-group` with `.cat-head` ("Shared tools"), so the category title, project picker, hint, status message, machine picker, and `section.pt-keys` sit in **one** panel.
    - Hide empty `p.hint[role="status"]:empty` inside `.pt-shared` (`display: none`) so an empty status node takes no space.
- **Phone Settings root view (`.cat-root`):**
  - Under `.background-active`, style `.cat-root` as **one** cohesive panel (`background-color: var(--bg); padding: 14px 16px; border-radius: 14px;`) containing its `h1`, `.lede`, and `.category-list` (removing separate boxes on `.cat-root > h1` and `.cat-root > .lede`). Keep `.back` surfaced on phone category views.
- **CSS & comment cleanup:**
  - Remove the dead `.background-active .settings .panel > :is(.models, .writing, .background-editor) > div:first-child` rule from `viewer/pages/background.css:12`.
  - Remove duplicate/superseded Settings per-line active-surface rules in `viewer/pages/background.css` and `viewer/pages/settings.css`, keeping all active-background surface rules clean and non-conflicting.
  - Update the stale comment at `viewer/pages/settings.js:3` from eight categories to nine.

### 2. New thread (`viewer/pages/new.html`, `viewer/pages/new.css`, `viewer/pages/background.css`)

- Move `<h1>New thread</h1>` inside `<form id="new-form">` as its first child (matching `new-thread-desktop.html` and `new-thread-phone.html`).
- In `viewer/pages/new.css`, update `.new-screen > h1` to `#new-form > h1` with `font-size: 22px; font-weight: 600; text-align: center; margin: 0 0 4px;`.
- Under `.background-active` in `viewer/pages/background.css`:
  - Remove `.new-screen > h1` from the surface list and remove its fit-content pill rule (`background.css:15`).
  - Keep `#new-form` and `.new-screen .saved` as two separate opaque `--bg` blocks (`padding: 16px; border-radius: 12px;` or existing `padding: 12px`/`14px 16px` matching the mockups), with `New thread` centered at the top inside `#new-form` and `Saved directories` unchanged as its own block below.
- Verify no JS in `viewer/pages/new.js` depends on `h1` being a direct child of `.new-screen`.

### 3. Agents (`viewer/pages/agents.js`, `viewer/pages/views.css`, `viewer/pages/background.css`)

- **Grouped compact header + top-right zoom controls (matching `agents-desktop.html`):**
  - In `viewer/pages/agents.js`, wrap the top controls of `section.agents-main` into a `.agents-top` container containing:
    1. `.agents-header`: holds `.agents-heading`, `.agents-thread`, `.agents-count`, `.agents-finished-bar`, and `.agents-path-legend` (when `paths.length > 0`, placed inside `.agents-header` as in `agents-desktop.html`, rather than floating separately below the tree).
    2. `.agents-toolbar`: zoom `-`, percentage, `+`, and `Fit` controls.
  - On desktop (`>= 900px`), `.agents-top` lays out `.agents-header` on the left (compact, `width: fit-content; max-width: 100%;`) and `.agents-toolbar` on the right (`display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 12px;`).
  - On phone (`<= 899px`), `.agents-toolbar` stays `display: none` (unchanged), `.agents-back` stays above `.agents-top` and surfaced under `.background-active`, and `.agents-header` fits cleanly without horizontal overflow.
  - Keep `:empty { display: none; }` on `.agents-thread`, `.agents-count`, `.agents-finished-bar`, `.agents-path-legend` so empty rows take no space inside `.agents-header`.
  - Under `.background-active`:
    - Give `.agents-header` a single compact opaque surface (`background-color: var(--bg); padding: 10px 14px; border-radius: 12px; width: fit-content; max-width: 100%; box-sizing: border-box;`).
    - Give `.agents-toolbar` a compact opaque surface (`background-color: var(--bg); padding: 6px 10px; border-radius: 10px;`).
    - Remove the individual floating pill rules on `.agents-heading`, `.agents-thread`, `.agents-count`, `.agents-finished-bar`, and `.agents-path-legend` (so they do not double-box inside `.agents-header`).
    - Give `#empty.v-empty` padding and border-radius (`padding: 12px 14px; border-radius: 10px;`) when `.background-active` is on.
- **Bolder connector lines between nodes over a background:**
  - Under `.background-active` (in `viewer/pages/background.css`):
    - Desktop tree lines: `.agents-children:before` and `.agents-children > .agents-branch:before` use `border-left-width: 2px; border-left-color: var(--ink-2); filter: drop-shadow(0 0 2px var(--bg));`; `.agents-children > .agents-branch:after` uses `border-top-width: 2px; border-top-color: var(--ink-2); filter: drop-shadow(0 0 2px var(--bg));`.
    - Phone tree line (`<= 899px`): `.agents-children` uses `border-left-width: 2px; border-left-color: var(--ink-2);`, preserving `.agents-children.question-path-line { border-left-color: var(--warn); }`.
    - Question path overlay: `.agents-path-overlay path` uses `stroke-width: 3; filter: drop-shadow(0 0 2px var(--bg));`.

### 4. Features (`viewer/pages/features.html`, `viewer/pages/views.css`, `viewer/pages/background.css`)

- Give the Features `<section aria-label="Features">` in `viewer/pages/features.html` a class `.v-features` so CSS can target it cleanly.
- Under `.background-active` (matching `features-desktop.html`):
  - `#needs.v-needs` (when not `[hidden]`) becomes **one** cohesive opaque panel (`background-color: var(--bg); padding: 14px 16px; border-radius: 14px;`) containing its `.section-head` ("Needs you") and `#needs-list`.
  - `.v-features` becomes **one** cohesive opaque panel (`background-color: var(--bg); padding: 14px 16px; border-radius: 14px;`) containing its `.section-head` ("Features"), `.stages-scroll` (all stage columns, `.stage-head`, `.v-list`, and `.show-all` buttons), and `#empty` when shown.
  - Remove standalone floating pill styling on `.section-head` and `.stage-head` inside `#needs.v-needs` / `.v-features` (keep `.v-group.empty .stage-head { opacity: 1; }` under `.background-active` so empty stage headers remain clear without translucent fade).
  - Keep `.home-main` itself transparent so the background image shows in the margins and between the Needs you panel and Features panel.

### 5. Edge Cases & Constraints

- **Dark and light themes:** All panel backgrounds use `var(--bg)` and text/borders use theme tokens (`var(--ink-2)`, `var(--line)`, `var(--panel)`), never hardcoded dark colors.
- **No horizontal overflow:** At both `1280×800`/`1280×850` desktop and `390×844` phone viewports, `document.documentElement.scrollWidth <= window.innerWidth` on Settings (all 9 tabs), New thread, Agents, and Features.
- **Opaque content surfaces:** Every text/control container over a background image has an opaque `rgb(...)` computed background on itself or an ancestor within `body`, with `opacity === 1` on every ancestor up to `html`.
- **Transparent gutters:** `.settings .panel` remains `rgba(0, 0, 0, 0)` so the custom background (including animated GIFs) remains visible in the gutters and between sections.
- **No background image:** When `html.background-active` is absent, no extra background boxes or padding regressions appear; New thread's centered `<h1>New thread</h1>` inside `#new-form` and Agents' `.agents-top` row remain clean and natural.

### 6. Non-goals

- No changes to background upload, storage, dimming, preview, or server-side APIs (`viewer/app/background.js`, `viewer/pages/background.js` upload logic).
- No changes to Threads list, Thread chat bubbles, Doc, File, Picture, or Terminal pages.
- No merging of "Saved directories" into `#new-form`.

### 7. Browser Tests & Validation

Update and extend existing Playwright specs (all three are already on `viewer/test/firefox-specs.js`, so Chromium + Firefox both run them):
- `viewer/test/background-rendering.spec.js`:
  - Update New thread checks to `#new-form > h1` (centered, inside `#new-form`'s bounding box, and `.new-screen .saved` separate below `#new-form`).
  - Update Features checks to assert `#needs` (when visible) / `.v-features` grouped panel has opaque background, padding, and radius, and `.v-group.empty .stage-head` has `opacity === 1` and opaque ancestor.
  - Update Agents checks to assert `.agents-header` and desktop `.agents-toolbar` have opaque surfaces with padding/radius, `.agents-toolbar` sits to the right of `.agents-header` on desktop, and tree connector `.agents-children:before` has `2px` border width when `.background-active` is on.
- `viewer/test/background-settings-surfaces.spec.js`:
  - Include `shared` (`Shared tools`) so all 9 Settings categories are verified.
  - Assert grouped surfaces (`.cat-lead-group`, `.writing`, `.theme-editor`, `.background-editor`, `.models.accounts`, `.pt`, `.models > section`) are opaque, padded, rounded, with no horizontal overflow and transparent `.settings .panel`.
  - Assert that single-line headings inside grouped panels (e.g. `Harnesses`, `Accounts`, `Theme`, `Background`) share the same opaque group panel as their controls rather than separate ungrouped boxes.

Targeted validation commands:
```bash
npx --prefix viewer playwright test viewer/test/background-rendering.spec.js viewer/test/background-settings-surfaces.spec.js viewer/test/background-editor.spec.js
```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---|---|

## Review Rounds

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|---|---|---|---|---|---|

## Log

- 2026-11-28: IDEA.md confirmed, MAP.md completed, PLAN.md created.
- 2026-11-28: Q1 (4-page scope), Q2 (per-section Settings grouping), and Q3 (all 5 mockups + bolder Agents tree lines) settled; status set to `ready-for-review`.

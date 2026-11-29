---
slug: background-panel-grouping
status: verifying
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
| 5 | Cover `Shared tools` (`shared-tools`) in `viewer/test/background-settings-surfaces.spec.js` and update the stale "eight categories" comment in `viewer/pages/settings.js:3` to nine. | Keeps test coverage and source comments accurate for all 9 Settings categories. | defaulted |
| 6 | Remove the dead `.background-active .settings .panel > :is(...)` selector in `viewer/pages/background.css:12` and consolidate duplicate Settings active-surface rules between `background.css` and `settings.css`. | Prevents cascade conflicts and dead CSS while keeping `.settings .panel` transparent so gutters show the background image. | defaulted |
| 7 | On Project tools, group header + picker + non-empty status into `.pt-head-group` and give each logical section inside `.pt-view` its own panel rather than one panel for all of `.pt`. | Honors Decision #3 (per-section grouping with background peeking between sections) and eliminates nested box-inside-box on Shared tools. | review-round-1 |
| 8 | Scope `#new-form > h1` centering to `.background-active`, keeping plain-mode New thread left-aligned with familiar spacing. | Keeps the non-background page unchanged per IDEA.md while matching the agreed mockups when a background is active. | review-round-1 |

## Spec

```mermaid
flowchart TD
  BG["html.background-active toggled by background.js"]
  BG --> SET["Settings (9 tabs): .cat-lead-group + per-section surface owners; .settings .panel transparent"]
  BG --> NEW["New thread: centered h1 inside #new-form; .saved separate below"]
  BG --> AGT["Agents: .agents-top (.agents-header left, .agents-toolbar right) + 2px high-contrast tree connectors"]
  BG --> FEA["Features: #needs.v-needs and .v-features grouped panels; .home-main transparent"]
```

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
  - Give `.cat-lead-group` `display: flex; flex-direction: column; gap: 26px;` in `viewer/pages/settings.css` (alongside `.catview, .block`), so without a background image the 26px vertical spacing between `.cat-head` and the first block is preserved identically.
  - `.cat-head` remains a sibling of `.block` inside `.cat-lead-group` (never inside `.block`), so Settings live-refresh (`replaceChildren()` on `.block`) never wipes `.cat-head`.
  - **Preserve `holdPlace()` scroll-anchor fallback (`viewer/pages/settings.js:3453, 3466, 3479`):** when `host.nextElementSibling` is null and `host.parentElement?.classList.contains('cat-lead-group')`, fall back to `host.parentElement.nextElementSibling` so an above-viewport refresh of the first block (such as Harnesses or Usage) still anchors to the next block in both plain and background modes.
  - Under `.background-active`, `.cat-lead-group` receives the single opaque panel surface (`background-color: var(--bg); padding: 14px 16px; border-radius: 14px;`), and inner `.cat-head` and the first `.block`'s own section/container do **not** get redundant nested `--bg` padding/radius boxes inside `.cat-lead-group` (avoiding double-padding or box-inside-box).
  - **Agent behavior (`behavior`) `.tpl` reset under `.background-active`:** `.cat-lead-group` wraps `.cat-head` and `.block[data-block="templates"]`. Because `settings.css:73` and `:141` give `.tpl` negative margins (`margin: -24px -32px -48px` on desktop, `-48px` bottom on phone) and `background.css:13` gives `.tpl-list`/`.tpl-edit` independent `--bg` backgrounds, add an explicit `.background-active .cat-lead-group .tpl` reset (`margin: 0` on both desktop and phone) and remove the redundant outer `--bg` on `.tpl-list`/`.tpl-edit` inside `.cat-lead-group` so the template panes stay cleanly inside `.cat-lead-group` without overflowing or double-boxing.
- **Per-section surface owners for every Settings block:**
  - **You (`you`):**
    - `Name`: inside `.cat-lead-group` with `.cat-head` ("You") — surface owner is `.cat-lead-group`.
    - `Diagrams` and `Enter`: each standalone `.models > section` (outside `.cat-lead-group` and outside `.models.accounts`) is its own surface owner.
    - `Writing` (`.block[data-block="writing"] > .writing`): `.writing` itself is **one** surface owner under `.background-active` (header div, subsections, `.actions`, and non-empty error host all inside the single `.writing` panel; remove separate per-child boxes on `.writing > div:first-child`, `.writing > section`, `.writing > .actions`, `.writing > div:last-child`).
    - `Theme` (`.block[data-block="theme"] > .theme-editor`): `.theme-editor` is **one** surface owner containing `.theme-head` and `.box.theme-box` (remove standalone pill styling on `.theme-head`).
    - `Background` (`.block[data-block="background"] > .background-editor`): `.background-editor` is **one** surface owner containing its header `div` and `.box` (remove standalone pill styling on `.background-editor > div:first-child`). Keep `.block[data-block="background"] > .stale-banner` as a direct child of `.block[data-block="background"]` (with an opaque `--bg` surface if visible over a background) so existing stale-banner selectors continue to match.
  - **AI providers (`providers`):**
    - `Harnesses`: inside `.cat-lead-group` with `.cat-head` ("AI providers") — surface owner is `.cat-lead-group` (contains category title, Harnesses heading/description, optional machine picker, optional `.h-notice` keeping `var(--warn-bg)`, and `.box.h-rows` or empty/error/offline state, matching `settings-ai-providers-desktop.html`).
    - `Accounts` (`.block[data-block="accounts"] > .models.accounts`): `.models.accounts` itself is **one** surface owner containing the Accounts heading/description, `#signin-host`, and all `section.prov-group` provider groups (no nested boxes on `.models.accounts > div:first-child` or `section.prov-group`, matching `settings-ai-providers-desktop.html`).
  - **Usage and balancing (`usage`):**
    - `Usage`: inside `.cat-lead-group` with `.cat-head` ("Usage and balancing") — surface owner is `.cat-lead-group` (contains category title, Usage heading/description, and `section.usage-bars`).
    - `Balancing`: standalone `.models.balance > section.balancing` is **one** surface owner.
  - **Models (`models`):**
    - `Agents`: inside `.cat-lead-group` with `.cat-head` ("Models") — surface owner is `.cat-lead-group`.
    - `Provider ladders`, `Tier models`, `Escalation`, `Assistants`: each standalone `.models > section` is **one** surface owner.
  - **Assistant and project leads (`leads`):**
    - `Conversations`: inside `.cat-lead-group` with `.cat-head` — surface owner is `.cat-lead-group`.
  - **Threads (`threads`):**
    - `thread-view`: inside `.cat-lead-group` with `.cat-head` — surface owner is `.cat-lead-group`.
    - `permission`, `lead-names`: each standalone `.models > section` is **one** surface owner.
  - **Project tools (`tools`, no `.cat-head`):**
    - In `viewer/pages/project-tools.js` (around lines 146–157), wrap the header `div` (`h1` + `p.lede`), `.pt-picker`, and `.pt-status` (still hidden when `:empty`) in `<div class="pt-head-group">` inside `.pt`, keeping `.pt-view` as its sibling. Give `.pt-head-group` `display: flex; flex-direction: column; gap: 18px;` (matching `.pt` at `settings.css:229`) so plain-mode vertical spacing is preserved.
    - Under `.background-active`, keep `.pt` and `.pt-view` transparent (per Decision #3) and make `.pt-head-group` and every non-empty direct child of `.pt-view` (`.pt-view > :not(:empty)`, which covers the "Reading the project…" loading hint, `p.pt-notice`, `section.pt-folder-tools`, `div.pt-box`, `p.pt-warn`, `els.waiting`, the Tools `section`, `section.pt-keys`, and `div.pt-notes`) its own cohesive opaque `--bg` panel (`padding: 14px 16px; border-radius: 14px;`), removing the old `.pt > *` rule.
  - **Shared tools (`shared-tools`):**
    - Inside `.cat-lead-group` with `.cat-head` ("Shared tools") — surface owner is `.cat-lead-group` (contains category title, project picker, hint, status message, machine picker, and `section.pt-keys`, with no nested box on `.pt.pt-shared`).
    - Hide empty `p.hint[role="status"]:empty` inside `.pt-shared` (`display: none`) so an empty status node takes no space.
- **Phone Settings root view (`.cat-root`):**
  - Under `.background-active`, style `.cat-root` as **one** cohesive panel (`background-color: var(--bg); padding: 14px 16px; border-radius: 14px;`) containing its `h1`, `.lede`, and `.category-list` (removing separate boxes on `.cat-root > h1` and `.cat-root > .lede`). Keep `.back` surfaced on phone category views.
- **CSS & comment cleanup:**
  - Remove the dead `.background-active .settings .panel > :is(.models, .writing, .background-editor) > div:first-child` rule from `viewer/pages/background.css:12`.
  - Remove duplicate/superseded Settings per-line active-surface rules in `viewer/pages/background.css` and `viewer/pages/settings.css`, keeping all active-background surface rules clean and non-conflicting.
  - Update the stale comment at `viewer/pages/settings.js:3` from eight categories to nine.

### 2. New thread (`viewer/pages/new.html`, `viewer/pages/new.css`, `viewer/pages/background.css`)

- Move `<h1>New thread</h1>` inside `<form id="new-form">` as its first child (matching `new-thread-desktop.html` and `new-thread-phone.html`).
- In `viewer/pages/new.css`, update `.new-screen > h1` to `#new-form > h1` with `font-size: 22px; font-weight: 600; margin: 0 0 10px;` (keeping plain-mode New thread left-aligned with familiar spacing per IDEA.md).
- Under `.background-active` in `viewer/pages/background.css`:
  - Remove `.new-screen > h1` from the surface list and remove its fit-content pill rule (`background.css:15`).
  - Style `#new-form > h1` with `text-align: center; margin: 0 0 4px;` so it sits centered at the top inside `#new-form`.
  - Style `#new-form` and `.new-screen .saved` as two separate opaque `--bg` blocks with exact mockup metrics: `padding: 14px 16px; border-radius: 14px;` on desktop, and `padding: 12px;` at `@media (max-width: 899px)`.
- Verify no JS in `viewer/pages/new.js` depends on `h1` being a direct child of `.new-screen`.

### 3. Agents (`viewer/pages/agents.js`, `viewer/pages/views.css`, `viewer/pages/background.css`)

- **Grouped compact header + top-right zoom controls (matching `agents-desktop.html`):**
  - In `viewer/pages/agents.js`, wrap the top controls of `section.agents-main` into a `.agents-top` container containing:
    1. `.agents-header`: holds `.agents-heading`, `.agents-thread`, `.agents-count`, `.agents-finished-bar`, and `.agents-path-legend` (when `paths.length > 0`, placed inside `.agents-header` as in `agents-desktop.html`, rather than floating separately below the tree).
    2. `.agents-toolbar`: moved **unchanged** with all four existing controls (`-`, `100%` Full size button, `+`, and `Fit` — never drop the Full size button).
  - Without `.background-active`, `.agents-top` stacks cleanly as a column (`display: flex; flex-direction: column;`) so plain-mode Agents stays familiar (header above right-aligned `.agents-toolbar`).
  - Under `.background-active` on desktop (`>= 900px`), `.agents-top` lays out `.agents-header` on the left (compact, `width: fit-content; max-width: 100%;`) and `.agents-toolbar` on the right (`display: flex; flex-direction: row; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 12px;`).
  - On phone (`<= 899px`), `.agents-toolbar` stays `display: none` (unchanged), `.agents-back` stays above `.agents-top` and surfaced under `.background-active`, and `.agents-header` fits cleanly without horizontal overflow.
  - Keep `:empty { display: none; }` on `.agents-thread`, `.agents-count`, `.agents-finished-bar`, `.agents-path-legend` so empty rows take no space inside `.agents-header`.
  - Under `.background-active` (matching `agents-desktop.html` exact metrics):
    - Give `.agents-header` a single compact opaque surface (`background-color: var(--bg); padding: 14px 16px; border-radius: 14px; width: fit-content; max-width: 100%; box-sizing: border-box;`).
    - Give `.agents-toolbar` a compact opaque surface (`background-color: var(--bg); padding: 6px; border-radius: 10px;`).
    - Remove the individual floating pill rules on `.agents-heading`, `.agents-thread`, `.agents-count`, `.agents-finished-bar`, and `.agents-path-legend` (so they do not double-box inside `.agents-header`).
    - Give `#empty.v-empty` and `.agent-unreachable` opaque `--bg` surfaces with padding and border-radius (`padding: 10px 14px; border-radius: 10px;`, hidden when `:empty`) when `.background-active` is on, so empty states and unreachable-machine errors stay readable over a background image.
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
- **No horizontal overflow:** At both `1280×800`/`1280×850` desktop and `390×844` phone viewports, `document.documentElement.scrollWidth <= window.innerWidth` on Settings (all 9 tabs + phone `.cat-root`), New thread, Agents, and Features.
- **Opaque grouped surfaces:** Every grouped surface owner has an opaque `rgb(...)` computed background, and every ancestor from the surface owner up to `html` has `opacity === 1` (deliberately dimmed individual controls such as disabled buttons or offline sidebar rows are not affected).
- **Transparent gutters:** `.settings .panel`, `.pt`, `.pt-view`, and `.home-main` remain `rgba(0, 0, 0, 0)` so the custom background (including animated GIFs) remains visible in the gutters and between sections.
- **No background image / image removal:** Removing the background image removes `html.background-active`, restoring plain-mode layout (left-aligned New thread heading, 26px `.cat-lead-group` gap, 18px `.pt-head-group` gap, stacked `.agents-top`, normal 1px Agents tree lines, no extra boxes).

### 6. Non-goals

- No changes to background upload, storage, dimming, preview, or server-side APIs (`viewer/app/background.js`, `viewer/pages/background.js` upload logic).
- No changes to Threads list, Thread chat bubbles, Doc, File, Picture, or Terminal pages.
- No merging of "Saved directories" into `#new-form`.

### 7. Browser Tests & Validation

Update and extend existing Playwright specs (all three background specs are on `viewer/test/firefox-specs.js`, so running via `npm --prefix viewer run test:browser -- <specs>` runs both Chromium and Firefox):
- `viewer/test/background-rendering.spec.js`:
  - **New thread** (desktop `1280` and phone `390`, plus light theme and image removal): assert `#new-form > h1` is centered under `.background-active` and lies inside `#new-form`'s bounding box, `.new-screen .saved` remains a separate block below `#new-form`, and removing the image restores left-aligned non-boxed plain layout.
  - **Features** (desktop `1280` and phone `390`): seed an open `question` card (as in `app-views.spec.js:44`) so `#needs` is visible; assert `#needs.v-needs` and `.v-features` are opaque padded rounded panels, `#needs` hides when no open needs items exist or are filtered out, `.v-group.empty .stage-head` has `opacity === 1` and opaque ancestor on desktop (`1280`), and `.v-group.empty` stays hidden on phone (`390`).
  - **Agents** (desktop `1280` and phone `390`): seed a visible child session under the lead (as in `app-views.spec.js:60`) so `.agents-children` renders; assert `.agents-header` and desktop `.agents-toolbar` (with its `100%` Full size button intact) have opaque padded rounded surfaces, `.agents-toolbar` sits to the right of `.agents-header` on desktop, `.agents-children:before` has `2px` border-left width on desktop (`1280`), and `.agents-children` has `2px` border-left width on phone (`390`) under `.background-active`.
  - **Phone Settings root (`390`):** assert `.cat-root` is one opaque padded rounded panel with no horizontal overflow.
- `viewer/test/background-settings-surfaces.spec.js`:
  - Add `'shared-tools'` (exact category key from `viewer/pages/settings.js:20`) so all 9 Settings categories are verified on both desktop (`1280×850`) and phone (`390×844`, navigating through `.cat-root` / `.cat-link`).
  - Assert opaque coverage on visible content across all 9 categories (including exercising a Project tools read/loading state), transparent `.settings .panel`, and no horizontal overflow at both desktop and phone widths.
  - Assert padding and border-radius specifically on the actual **surface owners** (`.cat-lead-group`, `.writing`, `.theme-editor`, `.background-editor`, `.models.accounts`, `.pt-head-group`, standalone `.models > section` outside `.cat-lead-group` and `.models.accounts`) — not on nested children that inherit coverage from their group panel — and verify single-line headings inside grouped panels (`Harnesses`, `Accounts`, `Theme`, `Background`) share their group panel's bounding box rather than floating in separate boxes.
- `viewer/test/app-settings-hold.spec.js`:
  - Add a regression check that an above-viewport refresh of the first block inside `.cat-lead-group` with no focused/hovered/pressed anchor still anchors to the next block via the `.cat-lead-group` fallback.

Targeted validation commands (run from checkout root):
```bash
npm --prefix viewer run test:browser -- background-rendering.spec.js background-settings-surfaces.spec.js background-editor.spec.js app-settings-hold.spec.js app-settings.spec.js app-views.spec.js app-new-thread.spec.js app-project-tools.spec.js app-harnesses.spec.js app-accounts.spec.js
node --test machine/test/name-guard.test.js
```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---|---|
| 1 | Open Agents with a long thread title and a question path near the desktop breakpoint (`900px`), use Fit, and let a poll redraw the tree; confirm `.agents-header` wraps cleanly, `.agents-toolbar` remains usable, and the question-path SVG overlay stays aligned after the redraw. | review-round-1 |

## Review Rounds

### Round 1 — 2026-11-28

**Lanes:** `claude` / `claude-opus-5-5` (intent); `gpt` / `gpt-6.2-sol` (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| mechanics | blocking | `npx --prefix viewer playwright test` from checkout root misses `viewer/playwright.config.js` and Firefox. | upheld | Switched to `npm --prefix viewer run test:browser -- <specs>`. |
| mechanics | blocking | Category key is `shared-tools`, not `shared`. | upheld | Fixed key to `shared-tools` in Spec §1 & §7. |
| mechanics | blocking | Agents rendering fixture is lead-only, so `.agents-children` never renders for the `2px` connector assertion. | upheld | Specified seeding a visible child session in `background-rendering.spec.js`. |
| mechanics | major | `holdPlace()` scroll-anchor fallback uses `host.nextElementSibling`, which is null after wrapping the first block in `.cat-lead-group`. | upheld | Added `.cat-lead-group` parent fallback in Spec §1 and regression test in `app-settings-hold.spec.js`. |
| mechanics | major | Agent behavior `.tpl` negative margins (`-24px -32px -48px`, phone `-48px`) and `.tpl-list`/`.tpl-edit` rules bleed outside `.cat-lead-group`. | upheld | Added explicit `.background-active .cat-lead-group .tpl` `margin: 0` reset and removed redundant inner `--bg` in Spec §1. |
| mechanics | major | Keep existing Agents `Full size` (`100%`) button in `.agents-toolbar`. | upheld | Specified moving `.agents-toolbar` unchanged with all 4 controls including `100%` Full size. |
| mechanics | minor | Test matrix should assert padding/radius on actual surface owners, not nested `.pt`/`.models > section` inside group panels. | upheld | Named exact surface owners in Spec §1 & §7. |
| mechanics | minor | Seed open Needs you item in `background-rendering.spec.js` and assert both visible and hidden `#needs` states. | upheld | Added open `question` card seeding and both-state assertions in Spec §7. |
| mechanics | minor | Add phone states (New thread, Features, Settings `.cat-root`), light theme, image removal, existing affected specs, and `name-guard.test.js`. | upheld | Added all missing test states and targeted validation commands in Spec §7. |
| mechanics | minor | Scope opacity criterion to grouped surfaces/ancestors and specify `.agent-unreachable` surface. | upheld | Scoped opacity rule in Spec §5 and added `.agent-unreachable` surface in Spec §3. |
| mechanics | minor | Check once built: Agents long thread title + question path near desktop breakpoint + Fit + poll redraw. | check-once-built | Added to Check Once Built #1. |
| intent | major | Project tools `.pt` as one panel violates Decision #3 (per-section grouping). | upheld | Split Project tools into `.pt-head-group` + per-section panels inside `.pt-view` (Decision #7, Spec §1). |
| intent | minor | Shared tools `.pt.pt-shared` would double-box under `.pt` rule. | upheld | Resolved by removing blanket `.pt` rule; `.cat-lead-group` owns Shared tools' surface. |
| intent | minor | Centering New thread `h1` without `.background-active` changes plain page look. | upheld | Scoped centering to `.background-active` (Decision #8, Spec §2). |
| intent | minor | Agents toolbar omitted `100%` Full size button. | upheld | Specified keeping `.agents-toolbar` unchanged (same as mechanics #6). |
| intent | minor | `.cat-lead-group` needs `display: flex; flex-direction: column; gap: 26px;` to keep plain-mode spacing. | upheld | Added flex/gap rule for `.cat-lead-group` in Spec §1. |
| intent | minor | Shared tools key is `shared-tools`, not `shared`. | upheld | Fixed to `shared-tools` (same as mechanics #2). |
| intent | minor | State concrete New thread padding/radius values from mockups. | upheld | Specified `14px 16px` / `14px` desktop, `12px` at `<= 899px` in Spec §2. |
| intent | minor | Include affected existing specs in targeted validation list. | upheld | Added affected Playwright specs and `name-guard.test.js` in Spec §7. |

### Round 2 — 2026-11-28

**Lanes:** `claude` / `claude-opus-5-5` (intent); `gpt` / `gpt-6.2-sol` (mechanics); cross-family: yes.

**Changed since Round 1:**
- Spec §1: Added flex/26px gap on `.cat-lead-group` for plain mode; added `holdPlace()` next-sibling fallback through `.cat-lead-group`; added `.background-active .cat-lead-group .tpl` `margin: 0` reset; split Project tools into `.pt-head-group` + per-section panels inside `.pt-view` (keeping `.pt` and `.pt-view` transparent and fixing Shared tools double-boxing); named exact surface owners for every Settings category.
- Spec §2: Scoped `#new-form > h1` centering to `.background-active` and specified exact mockup padding/radius (`14px 16px` / `14px` desktop, `12px` phone).
- Spec §3: Explicitly kept `.agents-toolbar` unchanged (including `100%` Full size button) and added `.agent-unreachable` opaque surface.
- Spec §5: Scoped `opacity === 1` requirement to grouped surfaces and their ancestors.
- Spec §7: Fixed Playwright command to `npm --prefix viewer run test:browser -- <specs>`, fixed `shared-tools` key, added child-session and Needs-you seeding, added phone/light-theme/image-removal coverage, named surface-owner assertions, added `app-settings-hold.spec.js` regression test, and added all affected existing specs + `machine/test/name-guard.test.js`.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| mechanics | blocking | §5 wording ("Every grouped surface owner (and its ancestors up to `html`) has an opaque `rgb(...)` computed background and `opacity === 1`") could be read as requiring opaque backgrounds on transparent containers (`.settings .panel`, `.pt-view`, `.home-main`). | downgraded (minor) | Wording a careful reader reconciles from the very next bullet keeping `.settings .panel` transparent (`lead.md` severity rule). Reworded §5 so opaque background applies to each surface owner and `opacity === 1` applies to its ancestor chain. |
| mechanics | minor | Project tools surface list omitted the "Reading the project…" loading hint (`project-tools.js:252–260`). | upheld | Covered all non-empty direct children via `.pt-view > :not(:empty)` in Spec §1 and added read-state coverage in §7. |
| mechanics | minor | `.pt-head-group` needs `display: flex; flex-direction: column; gap: 18px;` to preserve plain-mode `.pt` spacing. | upheld | Added flex/18px gap rule for `.pt-head-group` in Spec §1. |
| mechanics | minor | Agents test should check `.agents-children:before` on desktop and `.agents-children` left border on phone. | upheld | Split desktop/phone connector assertions in Spec §7. |
| mechanics | minor | Features empty-stage check should assert readability on desktop and continued hiding on phone. | upheld | Split desktop/phone empty-stage assertions in Spec §7. |
| mechanics | minor | Settings surface spec should exercise all 9 categories at 390px phone width as well as desktop. | upheld | Added 390px phone loop across all 9 categories in Spec §7. |
| intent | minor | Scope Agents side-by-side `.agents-top` layout to `.background-active` so plain-mode Agents stays unchanged. | upheld | Scoped `.agents-top` row layout to `.background-active` at `>= 900px` in Spec §3. |
| intent | minor | Match `agents-desktop.html` exact metrics (`padding: 14px 16px; border-radius: 14px;` on `.agents-header`; `padding: 6px;` on `.agents-toolbar`). | upheld | Updated `.agents-header` and `.agents-toolbar` metrics in Spec §3. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|---|---|---|---|---|---|
| T1 | Group Settings background panels across all 9 tabs, phone `.cat-root`, `holdPlace()` fallback, `.tpl` reset, Project tools `.pt-head-group` + `.pt-view > :not(:empty)`, CSS/comment cleanup, and Settings tests | `viewer/pages/settings.js`, `viewer/pages/settings.css`, `viewer/pages/project-tools.js`, `viewer/pages/theme-editor.js`, `viewer/pages/background.css` (Settings rules), `viewer/test/background-settings-surfaces.spec.js`, `viewer/test/app-settings-hold.spec.js`, `docs/plans/background-panel-grouping/reports/T1.md` | standard / claude-sonnet-5-5 | `wc-0a59ff683569-worker` | `npm --prefix viewer run test:browser -- background-settings-surfaces.spec.js background-editor.spec.js app-settings-hold.spec.js app-settings.spec.js app-project-tools.spec.js app-harnesses.spec.js app-accounts.spec.js` + `node --test machine/test/name-guard.test.js` | done |
| T2 | Group New thread (`#new-form > h1` centered under `.background-active`, Saved directories separate), Agents (`.agents-top`, 2px connectors, Check Once Built #1), Features (`#needs.v-needs`, `.v-features`), and `background-rendering.spec.js` | `viewer/pages/new.html`, `viewer/pages/new.css`, `viewer/pages/agents.js`, `viewer/pages/features.html`, `viewer/pages/views.css`, `viewer/pages/background.css` (New/Agents/Features rules), `viewer/test/background-rendering.spec.js`, `docs/plans/background-panel-grouping/reports/T2.md` | standard / claude-sonnet-5-5 | `wc-0a59ff683569-worker-2` | `npm --prefix viewer run test:browser -- background-rendering.spec.js background-settings-surfaces.spec.js background-editor.spec.js app-settings-hold.spec.js app-settings.spec.js app-views.spec.js app-new-thread.spec.js app-project-tools.spec.js app-harnesses.spec.js app-accounts.spec.js` + `node --test machine/test/name-guard.test.js` | done |

## Log

- 2026-11-28: IDEA.md confirmed, MAP.md completed, PLAN.md created.
- 2026-11-28: Q1 (4-page scope), Q2 (per-section Settings grouping), and Q3 (all 5 mockups + bolder Agents tree lines) settled; status set to `ready-for-review`.
- 2026-11-28: Triaged Round 1 (18 findings upheld and fixed, 1 check-once-built recorded); starting Round 2.
- 2026-11-28: Round 2 clean (0 upheld blocking/major; 1 blocking wording finding downgraded to minor and fixed, 7 minor findings fixed). Added Spec Mermaid diagram, passed Ready check, set status: `approved`.
- 2026-11-28 — Choice: T1, `settings.css`: all Settings active-background panel rules live in `settings.css` rather than `background.css` to avoid T2 overlap.
- 2026-11-28 — Choice: T1, `settings.css`: over a background, `.cat-lead-group` uses an 18px gap and a subtle bottom rule under `.cat-head` matching the mockup; plain mode keeps 26px.
- 2026-11-28 — Choice: T1, `settings.css`: `.cat-lead-group .tpl` drops its top border inside the panel so it does not double the `.cat-head` rule.
- 2026-11-28 — Choice: T1, `settings.css`: `.stale-banner` keeps its opaque `--warn-bg` fill rather than switching to `--bg`.
- 2026-11-28 — Choice: T1, `settings.css`: empty `.pt-shared > p.hint[role="status"]:empty` is hidden in both plain and background modes.
- 2026-11-28 — Choice: T1, `background.css`: `.settings .sections` sidebar rules left unchanged (mockup's solid sidebar is not in Spec §1).
- 2026-11-28 — T1 accepted (band: bigger-scout): merged `wc-0a59ff683569-w1` (`59648395`), re-ran all 7 Settings browser specs (619 passed, 3 skipped) and `name-guard.test.js` (2 passed), posted build screenshot vs `settings-ai-providers-desktop`.
- 2026-11-28 — Choice: T2, `background.css` (Agents): `.agents-top` wraps (`flex-wrap: wrap`) and `.agents-header` uses `flex: 1 1 220px; max-width: max-content` (with `.agents-heading h2 { min-width: 0 }` and `.agents-toolbar` wrapping) because a strict single row overflowed the ~250px Agents column near 900px.
- 2026-11-28 — Choice: T2, `background.css` (Features): desktop background mode boxes `.v-group` stage columns with `var(--panel-3)`, `minmax(125px)` grid, 24px `.home-main` gap, and 14px `.section-head` margin to match `features-desktop.html`.
- 2026-11-28 — Choice: T2, `background.css` (Agents): header inner margins follow `agents-desktop.html`; `#empty.v-empty` is scoped to `.agents-view #empty.v-empty` to avoid double-boxing Features `#empty`, and `:empty { display: none; }` applies to `.agent-unreachable`.
- 2026-11-28 — Choice: T2, `views.css`: plain-mode `.agents-header > .agents-path-legend` sits inside the header above the toolbar with `-5px 0 12px` margin.
- 2026-11-28 — Choice: T2, `background-rendering.spec.js`: added an automated 900px/1280px long-title + question-path + Fit + redraw test covering Check Once Built #1.
- 2026-11-28 — T2 accepted (band: bigger-scout): merged `wc-0a59ff683569-w2` (`5885f457`), re-ran all 10 browser specs (739 passed, 31 skipped) and `name-guard.test.js` (2 passed), posted 4 build screenshots vs mockups (`new-thread-desktop`, `new-thread-phone`, `agents-desktop`, `features-desktop`).
- 2026-11-28 — Verification attempt 1 (`gpt-6.2-sol`, `84dfc821`): Check Once Built #1 and all tests passed (`full-run.sh` 8/8 suites exit 0); 1 Spec gap remediated (`.stale-banner` `--bg` under `.background-active`), 5 pre-existing mockup-placeholder layout diffs confirmed out-of-scope by lead.
- 2026-11-28 — Choice: R1, `viewer/test/background-editor.spec.js`: placed the stale-banner `--bg` assertion inside the existing two-tab stale-draft test.
- 2026-11-28 — Choice: R1, `viewer/pages/settings.css`: scoped the `.stale-banner` `--bg` rule under `.background-active .settings` to match neighboring rules.
- 2026-11-28 — R1 accepted (band: scout): merged `wc-0a59ff683569-w3` (`f1d16c09`), re-ran `background-settings-surfaces.spec.js`, `background-editor.spec.js` (28 passed), and `name-guard.test.js` (2 passed).
- 2026-11-28 — Verification attempt 2 (`gpt-6.2-sol`, `49e0f59d`): VERDICT PASS (0 gaps, 0 rare paths accepted); `full-run.sh` passed 8/8 suites on `49e0f59d`.

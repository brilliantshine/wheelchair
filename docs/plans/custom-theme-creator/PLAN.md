---
slug: custom-theme-creator
status: ready-for-review
created: 2026-11-29
---

# Custom theme creator

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

*(None — all planning questions settled.)*

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Store custom themes in `settings.json` under `theme.custom` (capped at 24 themes, names 1–40 chars, stable lowercase IDs) and raise `PUT /settings/theme` body limit from 4 KiB to 32 KiB. | Keeps all theme state under the existing atomic `settings.json` queue and single optimistic revision counter, while keeping `localStorage` cache small and fast. | defaulted |
| 2 | Maintain full backward compatibility: missing `theme.custom` normalizes to `[]`, built-in presets keep working unchanged, and a `preset` pointing to a missing/deleted custom theme falls back to `default`. | Existing hubs and cached browsers must upgrade without errors or broken themes. | defaulted |
| 3 | Deleting the currently active custom theme switches the active `preset` back to `default` in the same revision-checked save, with an inline confirmation prompt before deleting. | Prevents dangling active preset IDs and accidental deletion without native browser dialogs. | defaulted |
| 4 | Cache the active custom theme's palette in `localStorage` (`wc-theme-v1`) so pre-paint bootstrap renders custom themes synchronously with zero flash, and sync saved changes across tabs via storage events and hub polling just like built-in presets. | Preserves the existing pre-paint and cross-tab sync contract. | defaulted |
| 5 | Each custom theme defines a dark & light pair (`dark` and `light` palettes), pre-filled from the starting preset (or cloned custom theme), so System mode switches automatically just like built-in presets. | Matches built-in presets, keeps System mode seamless, and avoids forcing the user to edit both sides unless they want to. | user |
| 6 | Expose 5 core colors per polarity — Background (`bg`), Surface (`panel`), Text (`ink`), Border (`line`), and Accent (`accent`) — deriving all remaining tokens automatically, with a live non-blocking contrast warning when text contrast on Background or Surface drops below 4.5:1. | Fast to edit on desktop and phone while preventing accidental unreadable text combinations without blocking creative choices. | user |
| 7 | Place saved custom themes and the inline Custom Theme Creator directly inside the Settings → You Theme card below the built-in presets. | Matches existing Settings → You layout and avoids nested scrolling modals on phones while live-previewing on the page. | user |
| 8 | Agreed mockups: `docs/plans/custom-theme-creator/artifacts/theme-creator-desktop.html` (1280×900) and `docs/plans/custom-theme-creator/artifacts/theme-creator-phone.html` (390×844), initial version. | Both mockups match the settled inline layout, dark/light variant toggle, 5 core colors, contrast indicators, and preview strip on desktop and phone. | user |

## Spec

### Mockups

- `docs/plans/custom-theme-creator/artifacts/theme-creator-desktop.html` — Settings → You, Theme card with built-in presets, saved custom themes, and inline Custom Theme Creator open (`1280 × 900`).
- `docs/plans/custom-theme-creator/artifacts/theme-creator-phone.html` — Settings → You, Theme card with inline Custom Theme Creator stacked for mobile (`390 × 844`).

### 1. Hub Storage, Validation & API (`viewer/app/theme.js`, `viewer/app/settings.js`, `viewer/app/API.md`)

#### Data shape
Theme settings in `settings.json` under `theme`:
```json
{
  "mode": "dark",
  "preset": "default",
  "accent": null,
  "custom": [
    {
      "id": "custom-ocean-dusk",
      "name": "Ocean dusk",
      "dark": { "bg": "#14161a", "panel": "#1c1f25", "ink": "#e6e8ec", "line": "#3a3f48", "accent": "#5b9dd9" },
      "light": { "bg": "#f6f7f9", "panel": "#ffffff", "ink": "#18212c", "line": "#cfd6e0", "accent": "#3b7ec2" }
    }
  ],
  "revision": 0
}
```

- `DEFAULT` in `viewer/app/theme.js`: `{ mode: 'dark', preset: 'default', accent: null, custom: [], revision: 0 }` (deeply frozen; `normalizeTheme` returns fresh cloned arrays/objects so callers cannot mutate `DEFAULT`).
- `viewer/app/settings.js` `defaults()` initializes `theme` with `custom: []`.
- Constants exported by `viewer/app/theme.js`: `DEFAULT`, `MODES`, `PRESETS`, `MAX_CUSTOM_THEMES` (`24`), `CUSTOM_ID_RE` (`/^custom-[a-z0-9][a-z0-9-]{0,24}$/`), `normalizeTheme`, `handle`.

#### Custom theme validation rules
Each item in `custom` must be a plain non-array object with exact keys `dark,id,light,name`:
- `id`: string matching `CUSTOM_ID_RE` (max 32 chars, prefixed `custom-` so it never collides with built-in `PRESETS`). Every `id` in `custom` must be unique.
- `name`: string without ASCII control characters (`/[\u0000-\u001f\u007f]/`). On `PUT`, trim leading/trailing whitespace before storing; trimmed length must be `1..40`. In stored `normalizeTheme`, must already be trimmed with length `1..40`.
- `dark` and `light`: each a plain non-array object with exact 5 keys `accent,bg,ink,line,panel`. Each value is a 6-digit hex color: `/^#[0-9a-f]{6}$/` for stored `normalizeTheme`; `/^#[0-9a-fA-F]{6}$/` accepted on `PUT` and lowercased before storage.
- `custom` array length: `0..24`.

#### `normalizeTheme(raw)` (reading `settings.json`)
- If `raw` is not a plain object, or `mode`, `accent`, or `revision` is invalid, return a fresh clone of `DEFAULT`.
- If `raw.custom === undefined`, treat `custom` as `[]` (backward compatibility for existing `settings.json` files).
- If `raw.custom` is present but invalid (not an array, >24 entries, duplicate IDs, or any invalid entry), return a fresh clone of `DEFAULT`.
- For `raw.preset`:
  - If in `PRESETS` or matches an `id` in `custom`, keep it.
  - If it matches `CUSTOM_ID_RE` but is not in `custom` (e.g., deleted/missing custom theme), fall back `preset` to `'default'` while preserving `mode`, `accent`, `custom`, and `revision`.
  - Otherwise (unknown non-custom preset string), return a fresh clone of `DEFAULT`.
- Always return `{ mode, preset, accent, custom, revision }` with cloned `custom` entries.

#### `GET /wheelchair/api/settings/theme`
- Unchanged status codes and headers (`X-Content-Type-Options: nosniff`, `Cache-Control: no-store`).
- Returns `200` with `normalizeTheme(raw?.theme)` (always includes `custom: []` or the saved custom array).

#### `PUT /wheelchair/api/settings/theme`
- Raise `readBody` limit in `viewer/app/theme.js` from `4096` to `32768` bytes (32 KiB) on both `content-length` header and streaming byte count; exceeding it still returns `413 { error: 'Request body too large' }`.
- Accept exact 4-key legacy payloads (`accent,mode,preset,revision`) OR exact 5-key payloads (`accent,custom,mode,preset,revision`). Reject any extra or missing keys with `400 { error: 'Invalid theme metadata' }`.
- When `custom` is omitted (4-key legacy payload), preserve `current.custom` inside the settings queue transaction, and verify `body.preset` is either in `PRESETS` or matches an `id` in `current.custom` (otherwise `400 { error: 'Invalid theme metadata' }`).
- When `custom` is provided (5-key payload), validate every entry (trimming `name` and lowercasing hex values) and verify `body.preset` is either in `PRESETS` or matches an `id` in `body.custom` (otherwise `400 { error: 'Invalid theme metadata' }`).
- Revision check inside `hub.state.queued(hub.state.settingsPath, ...)`:
  - If `body.revision !== current.revision`, return `409 { error: 'Theme changed elsewhere', ...current }`.
  - Deep-equality check on `mode`, `preset`, `accent`, and `custom` (length, order, and every `{ id, name, dark, light }` field): if unchanged, return `200 current` without writing or incrementing `revision`.
  - If `current.revision === Number.MAX_SAFE_INTEGER`, return `400 { error: 'Revision limit reached' }`.
  - Otherwise persist `settings.theme = { mode, preset, accent, custom, revision: current.revision + 1 }` via `atomicWrite` and return `200 settings.theme`.
- Update `viewer/app/API.md` to document `custom`, the 32 KiB limit, and both 4-key and 5-key `PUT` payloads.

---

### 2. Palette Derivation & Contrast Helpers (`viewer/pages/theme-palette.js`)

Expose on `window.wcThemePalette` / `module.exports` (in addition to existing exports):
- `MAX_CUSTOM_THEMES` (`24`) and `CUSTOM_ID_RE` (`/^custom-[a-z0-9][a-z0-9-]{0,24}$/`).
- `deriveSurfaces(core, resolvedMode)`:
  Pure function taking `{ bg, panel, ink, line }` (lowercase `#rrggbb`) and `resolvedMode` (`'dark' | 'light'`) and returning all 13 surface tokens using the existing `mix(a, b, t)` helper:
  - `--bg`: `core.bg`
  - `--panel`: `core.panel`
  - `--panel-2`: `mix(core.panel, core.ink, resolvedMode === 'dark' ? 0.05 : 0.04)`
  - `--panel-3`: `mix(core.panel, core.ink, resolvedMode === 'dark' ? 0.10 : 0.08)`
  - `--band`: `mix(core.bg, core.panel, 0.55)`
  - `--line`: `core.line`
  - `--line-2`: `mix(core.line, core.ink, resolvedMode === 'dark' ? 0.16 : 0.18)`
  - `--ink`: `core.ink`
  - `--ink-2`: `mix(core.ink, core.bg, resolvedMode === 'dark' ? 0.28 : 0.30)`
  - `--dim`: `mix(core.ink, core.bg, resolvedMode === 'dark' ? 0.46 : 0.48)`
  - `--figure`: `resolvedMode === 'dark' ? mix(core.bg, '#000000', 0.25) : mix(core.bg, '#000000', 0.04)`
  - `--code-bg`: `resolvedMode === 'dark' ? mix(core.bg, '#000000', 0.32) : mix(core.panel, core.ink, 0.06)`
  - `--idle`: `mix(core.ink, core.bg, resolvedMode === 'dark' ? 0.58 : 0.56)`
- `extractCoreColors(presetId, customThemes, resolvedMode)`:
  Returns `{ bg, panel, ink, line, accent }` for:
  - A custom theme matching `presetId` in `customThemes`: clone of `found[resolvedMode]`.
  - A built-in preset matching `presetId` in `PRESETS` (or `'default'` fallback): `{ bg: p[resolvedMode]['--bg'], panel: p[resolvedMode]['--panel'], ink: p[resolvedMode]['--ink'], line: p[resolvedMode]['--line'], accent: p.defaultAccent }`.
- `evaluateCustomContrast(core)`:
  Pure function taking `{ bg, panel, ink, line, accent }` (valid hex strings) and returning:
  ```js
  {
    bgInk,     // contrast(core.bg, core.ink)
    panelInk,  // contrast(core.panel, core.ink)
    lineBg,    // Math.max(contrast(core.line, core.bg), contrast(core.line, core.panel))
    warnings: {
      bg: bgInk < 4.5,
      panel: panelInk < 4.5,
      ink: bgInk < 4.5 || panelInk < 4.5,
      line: lineBg < 1.3
    }
  }
  ```
- `resolveTheme(theme, prefersLight)`:
  - Accepts optional `theme.custom` array.
  - If `theme.preset` matches a built-in preset, resolve identically to today (preserving the literal Default Dark fast-path).
  - If `theme.preset` matches an entry in `theme.custom` with valid `dark` and `light` 5-color objects:
    - Select `core = customEntry[resolvedMode]`.
    - Compute `surfaces = deriveSurfaces(core, resolvedMode)`.
    - Compute `effectiveAccent = validHex(theme.accent) ? theme.accent : core.accent`.
    - Compute `semantic` (same dark/light `statusKeys`, with light `--term-bg` falling back to `surfaces['--figure']`), `derived = deriveAccent(resolvedMode, surfaces, effectiveAccent)`, `graphVars = buildGraphVars(resolvedMode, surfaces, semantic, derived, customEntry.id)`, and `spinnerVars = buildSpinnerUrls(surfaces['--ink'], surfaces['--idle'], derived['--accent-vis'])`.
    - Return `{ mode, preset: customEntry.id, accent, resolvedMode, effectiveAccent, vars }` (all 68 CSS variables populated).
  - If `theme.preset` matches neither a built-in preset nor an entry in `theme.custom`, fall back to built-in `'default'`.

---

### 3. Client Theme Controller & Pre-Paint Sync (`viewer/pages/theme.js`)

- Keep `localStorage` key `'wc-theme-v1'`.
- Extend `valid(value)` / normalization in `theme.js`:
  - Accept `value` with absent `custom` (treat as `[]`) or valid `custom` array (0..24 entries, unique `CUSTOM_ID_RE` ids, valid trimmed names 1..40 chars, valid `dark` and `light` 5-hex objects).
  - Accept `preset` in `PRESETS` or matching an `id` in `custom`. If `preset` matches `CUSTOM_ID_RE` but is absent from `custom`, normalize `preset` to `'default'`.
- `acceptMetadata(next, source)`:
  - Normalize `next` (ensuring `custom` is an array).
  - Treat `next` as unchanged at `next.revision === acceptedRevision` only when `mode`, `preset`, `accent`, AND deep-equal `custom` all match.
  - Persist full normalized `{ mode, preset, accent, custom, revision }` to `localStorage` under `'wc-theme-v1'` when `source !== 'storage'`.
  - When `!owner`, call `apply(metadata)` so pre-paint bootstrap, `storage` events, `focus`, `pageshow`, and 10s polling all apply and sync custom themes across tabs, graph iframes, and standalone docs.
- `preview(token, value)`:
  - Accepts `{ mode, preset, accent, custom }` (where `custom` may contain an unsaved draft theme or edited theme). Applies synchronously to `document.documentElement` without writing to `localStorage` or mutating `metadata`.
  - `release(token)` clears `owner` and `draft` and re-applies saved `metadata`.

---

### 4. Settings → You UI (`viewer/pages/theme-editor.js`, `viewer/pages/settings.css`)

Follow the agreed desktop (`1280×900`) and phone (`390×844`) mockups:

#### Custom themes row (inside `.box.theme-box`, below Accent color row and above `.theme-actions`)
- Label `Custom themes` with hint `Your saved palettes.`
- Responsive grid (`.theme-customs`) containing one tile per saved custom theme in `v.draft.custom` (using `textContent` for names to prevent HTML injection) plus a `+ New theme` button/tile at the end:
  - Each saved tile shows:
    - 3-color preview bar (`bg`, `accent`, `panel` for the currently resolved polarity of the draft).
    - Theme name and selected checkmark when `v.draft.preset === item.id`.
    - `Edit` and `Delete` action buttons (stop click propagation so clicking them does not also trigger tile selection).
  - Clicking a saved tile selects it (`v.draft.preset = item.id`, `v.draft.accent = null`), marks the outer visit dirty, acquires a preview token if not held, and live-previews it.
  - Clicking `+ New theme` opens the inline Custom Theme Creator in `create` mode (disabled when `custom.length >= 24`, with hint `Maximum of 24 custom themes reached.`).
  - Clicking `Edit` on a saved tile opens the inline Custom Theme Creator in `edit` mode pre-loaded with a clone of that theme's `name`, `dark`, and `light` palettes.
  - Clicking `Delete` on a saved tile opens an inline confirmation bar (`Delete "<name>"?` with `Confirm delete` and `Cancel` buttons):
    - `Cancel` closes the confirmation bar without changes.
    - `Confirm delete` submits `PUT /settings/theme` with that theme removed from `custom`, using `v.baseRevision`. If the deleted theme was the active `preset`, set `preset: 'default'` and `accent: null` in the same payload. If the creator was open for that same theme ID, close the creator on success. Handle `200`, `409` conflict, and error identically to `save()`.

#### Inline Custom Theme Creator panel (`.theme-creator`, inside `.box.theme-box` below Custom themes row)
Shown when `v.creator` is active (`{ mode: 'create' | 'edit', editingId: string | null, name: string, basePreset: string, variant: 'dark' | 'light', dark: CoreColors, light: CoreColors, hexText: { dark: {...}, light: {...} }, hexError: { dark: {...}, light: {...} } }`):
- **Header**: `New custom theme` (`create`) or `Edit custom theme` (`edit`), with hint `Previewing on this page`.
- **Top fields**:
  - `Theme name` `<input type="text" maxlength="40">` (live validation: trimmed length `1..40`, no control chars; shows inline error if empty after user edits or on attempted save).
  - `Start from preset` `<select>` (shown in `create` mode; lists all 6 built-in presets plus any existing saved custom themes). Changing it replaces `v.creator.dark` and `v.creator.light` via `extractCoreColors(...)` for both polarities, resets hex text/errors, and updates the live preview.
- **Palette variant toggle**:
  - `Dark` and `Light` toggle buttons (initialized to the currently resolved polarity when opening the creator).
  - Switching `variant` swaps the 5 color pickers to that polarity AND passes `mode: v.creator.variant` to `wcTheme.preview(...)` so Collin immediately sees the exact variant being edited on the page!
- **5 Core Color pickers** (`Background` / `bg`, `Surface` / `panel`, `Text` / `ink`, `Border` / `line`, `Accent` / `accent`):
  - Each picker has `<input type="color">` + `<input type="text">` hex input (accepts 3- or 6-digit hex with optional `#` via `parseHexColor`; invalid hex sets that field's inline error and disables `Save theme` without breaking the last valid preview color).
  - Live status line below each picker driven by `evaluateCustomContrast(activeVariant)`:
    - `Background` & `Surface`: `✓ Good contrast` when `>= 4.5:1`, else `△ Low contrast (<ratio>:1)` (warning style, non-blocking).
    - `Text`: `✓ Readable` when both `bgInk >= 4.5` and `panelInk >= 4.5`, else `△ Low contrast` (warning style, non-blocking).
    - `Border`: `✓ Good contrast` when `lineBg >= 1.3`, else `△ Subtle border` (warning style, non-blocking).
    - `Accent`: `✓ Readable`.
- **Live preview strip**:
  - Compact preview container inside the creator styled with the creator's resolved `vars` for the active variant (`--bg`, `--panel`, `--line`, `--ink`, `--dim`, `--accent`, `--accent-ink`), showing a `Preview card` (`Muted text and border`) and an `Accent button`.
- **Creator actions**:
  - Hint: `Other colors are derived automatically.`
  - `Cancel`: closes `v.creator`. If the outer Theme card has no other unsaved changes, releases the preview token and restores saved state; if the outer Theme card was already dirty before opening the creator, re-applies the outer `v.draft` preview.
  - `Save theme` (primary button):
    - Disabled when `v.saving`, `v.conflict`, trimmed `name` is invalid, or any color in `dark` or `light` has a hex error.
    - For `create`: derives a unique ID from trimmed `name`: slugify lowercase ASCII `[a-z0-9]+` joined by `-`, trim to max 22 chars (fallback `theme` if empty), prefix `custom-`; if that ID already exists in `custom`, append `-2`, `-3`, ... (truncating base slug if needed so total length stays `<= 32` and matches `CUSTOM_ID_RE`).
    - For `edit`: preserves `editingId` and updates that entry in place in `custom`.
    - Sends `PUT /settings/theme` with `{ mode: v.draft.mode, preset: targetId, accent: null, custom: nextCustom, revision: v.baseRevision }` (atomically saves the theme AND activates it).
    - On `200`: calls `theme.applySaved(body)`, releases preview token, closes `v.creator`, clears dirty state, sets status `'Saved'`.
    - On `409`: calls `theme.applySaved(body)`, sets `v.conflict = true`, keeps `v.creator` open with its unsaved draft so work is not lost, shows `'Theme changed elsewhere. Click Reset to load the latest settings.'`, disables Save buttons until Reset.
    - On other error: keeps `v.creator` open and displays inline error.
- **Outer Theme card controls while creator is open**:
  - Disable outer `Save` button while `v.creator` is open so there is only one active save button (`Save theme`). Keep `Reset` enabled so Collin can always discard/recover from `409`.
  - `discard()` (on leaving Settings → You or `pagehide`) clears `v.creator`, `v.deleteConfirmId`, and releases `v.token`.
- **Responsive styling (`viewer/pages/settings.css`)**:
  - Desktop (`>= 720px`): custom theme tiles in a clean grid matching preset tiles; creator fields in 2 columns; 5 pickers in a responsive grid (`repeat(auto-fit, minmax(150px, 1fr))` or 3/2 grid matching mockup).
  - Phone (`<= 640px`, tested at `390×844`): custom tiles, fields, pickers, preview strip, and actions stack cleanly with zero horizontal overflow and touch-friendly tap targets.

---

### 5. Non-goals (from IDEA.md)

- No raw editing of individual derived CSS tokens or semantic status colors (`--good`, `--warn`, `--bad`).
- No import/export or sharing of themes between separate hubs.
- No changes to terminal xterm hardcoded dark colors or the background-image feature.

---

### 6. Router & Documentation Updates

- Update `viewer/app/API.md` for `GET`/`PUT /wheelchair/api/settings/theme`.
- Update `viewer/AGENTS.md` file-role entries for `app/theme.js`, `pages/theme-palette.js`, `pages/theme.js`, and `pages/theme-editor.js` to reflect custom theme support.

---

### 7. Validation Commands

1. `node --test viewer/test/theme.test.js`
   Covers: `theme.js` normalization (missing `custom` -> `[]`, missing custom preset -> `'default'`, invalid custom entries -> default), `PUT` validation (32 KiB limit / 413, 24-theme cap, duplicate IDs, trimmed/invalid names, uppercase hex lowercasing, 4-key legacy `PUT` preserving `custom`, 5-key `PUT`, unchanged-save no-op, 409 conflict), and `theme-palette.js` (`deriveSurfaces`, `extractCoreColors`, `evaluateCustomContrast`, custom `resolveTheme` producing all 68 CSS vars and fallback on missing ID).
2. `npm --prefix viewer run test:browser -- theme-editor.spec.js theme-rendering.spec.js`
   Runs in both Chromium and Firefox (`viewer/test/firefox-specs.js`). Covers: creating a custom theme from a preset, switching Dark/Light variants in the creator with live preview, low-contrast non-blocking warning, saving/reloading with pre-paint custom theme application, editing/renaming/switching/deleting (including deleting active theme -> `default`), 409 conflict recovery while editing a custom theme, leaving You discarding creator preview, cross-tab sync, graph viewer (`index.html`) custom theme application, and mobile (`390×844`) layout with no horizontal overflow.
3. `node --test machine/test/name-guard.test.js`
   Additive check required by `test-support/test-map.json` for `viewer/app/**` and `viewer/pages/**`.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-11-29

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-11-29: IDEA.md confirmed (`thorough` mode). Overlap check (`wc.js session leads`) found no overlapping active threads. Designer started for Settings → You custom theme creator mockups.
- 2026-11-29: Q1–Q3 settled and mockups agreed (`theme-creator-desktop.html`, `theme-creator-phone.html`). Designer stopped. Second overlap check (`wc.js session leads`) found no overlapping active threads. Spec finalized and set to `ready-for-review`.

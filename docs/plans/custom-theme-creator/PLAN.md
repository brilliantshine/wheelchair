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
| 9 | Supersedes #4 on cache payload shape: `localStorage['wc-theme-v1']` stores the full normalized theme object `{ mode, preset, accent, custom, revision }` (up to 24 themes is <6 KiB). | Avoids a separate cache schema and gives instant pre-paint rendering, cross-tab sync, and Settings hydration. | review-round-1 |

## Spec

### Mockups

- `docs/plans/custom-theme-creator/artifacts/theme-creator-desktop.html` — Settings → You, Theme card with built-in presets, saved custom themes, and inline Custom Theme Creator open (`1280 × 900`).
- `docs/plans/custom-theme-creator/artifacts/theme-creator-phone.html` — Settings → You, Theme card with inline Custom Theme Creator moved to the top (`order: -1` at `<= 700px`) and stacked for mobile (`390 × 844`).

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
  Pure function taking `{ bg, panel, ink, line }` (lowercase `#rrggbb`) and `resolvedMode` (`'dark' | 'light'`) and returning all 13 surface tokens.
  **Note on `mix(a, b, weight)` in `viewer/pages/theme-palette.js:266`**: `mix(a, b, w)` computes `a * w + b * (1 - w)` (the first argument gets `w`). Use these exact calls:
  - `--bg`: `core.bg`
  - `--panel`: `core.panel`
  - `--panel-2`: `mix(core.ink, core.panel, resolvedMode === 'dark' ? 0.05 : 0.04)`
  - `--panel-3`: `mix(core.ink, core.panel, resolvedMode === 'dark' ? 0.10 : 0.08)`
  - `--band`: `mix(core.panel, core.bg, 0.55)`
  - `--line`: `core.line`
  - `--line-2`: `mix(core.ink, core.line, resolvedMode === 'dark' ? 0.16 : 0.18)`
  - `--ink`: `core.ink`
  - `--ink-2`: `mix(core.bg, core.ink, resolvedMode === 'dark' ? 0.20 : 0.25)`
  - `--dim`: `mix(core.bg, core.ink, resolvedMode === 'dark' ? 0.40 : 0.36)`
  - `--figure`: `resolvedMode === 'dark' ? mix('#000000', core.bg, 0.25) : mix('#000000', core.bg, 0.04)`
  - `--code-bg`: `resolvedMode === 'dark' ? mix('#000000', core.bg, 0.32) : mix(core.ink, core.panel, 0.06)`
  - `--idle`: `mix(core.bg, core.ink, resolvedMode === 'dark' ? 0.52 : 0.50)`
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
    lineBg,    // Math.min(contrast(core.line, core.bg), contrast(core.line, core.panel))
    warnings: {
      bg: bgInk < 4.5,
      panel: panelInk < 4.5,
      ink: bgInk < 4.5 || panelInk < 4.5,
      line: lineBg < 1.3
    }
  }
  ```
  Using `Math.min` for `lineBg` flags borders that are subtle against either Background or Surface (matching the agreed mockups where `#3a3f48` against `#14161a`/`#1c1f25` yields 1.23:1 -> `△ Subtle border`).
- `resolveTheme(theme, prefersLight)`:
  - Accepts optional `theme.custom` array.
  - If `theme.preset` matches a built-in preset, resolve identically to today (preserving the literal Default Dark fast-path).
  - If `theme.preset` matches an entry in `theme.custom` with valid `dark` and `light` 5-color objects:
    - Select `core = customEntry[resolvedMode]`.
    - Compute `surfaces = deriveSurfaces(core, resolvedMode)`.
    - Compute `effectiveAccent = validHex(theme.accent) ? theme.accent : core.accent`.
    - Compute `semantic` (same dark/light `statusKeys`, with light `--term-bg` falling back to `surfaces['--figure']`).
    - Call `deriveAccent` and `buildGraphVars` with their exact existing signatures (`viewer/pages/theme-palette.js:272,285`):
      - `derived = deriveAccent(effectiveAccent, resolvedMode, surfaces, customEntry.id)`
      - `graphVars = buildGraphVars(customEntry.id, resolvedMode, effectiveAccent, surfaces, semantic, derived)`
    - Compute `spinnerVars = buildSpinnerUrls(surfaces['--ink'], surfaces['--idle'], derived['--accent-vis'])`.
    - Return `{ mode, preset: customEntry.id, accent, resolvedMode, effectiveAccent, vars }` (all 68 CSS variables populated).
  - If `theme.preset` matches neither a built-in preset nor an entry in `theme.custom`, fall back to built-in `'default'`.

---

### 3. Client Theme Controller & Pre-Paint Sync (`viewer/pages/theme.js`)

- Keep `localStorage` key `'wc-theme-v1'`, storing the full normalized `{ mode, preset, accent, custom, revision }` object (Decision #9).
- Extend `valid(value)` / normalization in `theme.js`:
  - Accept `value` with absent `custom` (treat as `[]`) or valid `custom` array (0..24 entries, unique `CUSTOM_ID_RE` ids, valid trimmed names 1..40 chars, valid `dark` and `light` 5-hex objects).
  - Accept `preset` in `PRESETS` or matching an `id` in `custom`. If `preset` matches `CUSTOM_ID_RE` but is absent from `custom`, normalize `preset` to `'default'`.
- `acceptMetadata(next, source)`:
  - Normalize `next` (ensuring `custom` is an array).
  - Treat `next` as unchanged at `next.revision === acceptedRevision` only when `mode`, `preset`, `accent`, AND deep-equal `custom` all match.
  - Persist full normalized `{ mode, preset, accent, custom, revision }` to `localStorage` under `'wc-theme-v1'` when `source !== 'storage'`.
  - When `!owner`, call `apply(metadata)` so pre-paint bootstrap, `storage` events, `focus`, `pageshow`, and 10s polling all apply and sync custom themes across tabs, graph iframes, and standalone docs.
- OS `prefers-color-scheme: light` media `change` listener:
  - When `active` (`owner ? draft : metadata`) has `mode === 'system'`, call `apply(active)` AND call `notify()` so subscribers (such as Settings → You's Theme editor) refresh their polarity-dependent accent display and custom theme preview bars.
- `preview(token, value)`:
  - Accepts `{ mode, preset, accent, custom }` (where `custom` may contain an unsaved draft theme or edited theme). Applies synchronously to `document.documentElement` without writing to `localStorage` or mutating `metadata`.
  - `release(token)` clears `owner` and `draft` and re-applies saved `metadata`.

---

### 4. Settings → You UI (`viewer/pages/theme-editor.js`, `viewer/pages/settings.css`)

Follow the agreed desktop (`1280×900`) and phone (`390×844`) mockups:

#### Polarity-aware Accent row & outer state
- Compute the active theme's default accent via `palette.extractCoreColors(presetId, custom, resolvedMode).accent` (works for both built-in presets and custom themes across Dark, Light, and System modes).
- The outer `Accent color` row acts as an optional quick override on top of any selected theme (built-in or custom). Its hint reads `Fine-tune the active theme's accent.` and `Reset to preset` clears `v.draft.accent` to `null` (restoring the selected built-in or custom theme's own accent).
- Track `v.baseSaved` (a snapshot clone of `{ mode, preset, accent, custom }` paired with `v.baseRevision`) whenever `adopt(v)` runs while clean (`!v.dirty`).

#### Custom themes row (inside `.box.theme-box`, below Accent color row and above `.theme-actions`)
- Label `Custom themes` with hint `Your saved palettes.`
- Responsive grid (`.theme-customs`) containing one tile per saved custom theme in `v.draft.custom` (using `textContent` for names to prevent HTML injection) plus a `+ New theme` button/tile at the end:
  - Each saved tile shows:
    - 3-color preview bar (`bg`, `accent`, `panel` for the currently resolved polarity `resolvedMode`).
    - Theme name and selected checkmark when `v.draft.preset === item.id`.
    - `Edit` and `Delete` action buttons (stop click propagation so clicking them does not also trigger tile selection).
  - Clicking a saved tile selects it (`v.draft.preset = item.id`, `v.draft.accent = null` so the custom theme's own accent shows immediately), marks `v.dirty = true`, acquires a preview token if not held, and live-previews it.
  - Clicking `+ New theme` opens the inline Custom Theme Creator in `create` mode (disabled when `custom.length >= 24`, with hint `Maximum of 24 custom themes reached.`).
  - Clicking `Edit` on a saved tile opens the inline Custom Theme Creator in `edit` mode pre-loaded with a clone of that theme's `name`, `dark`, and `light` palettes.
  - Clicking `Delete` on a saved tile pins `v.baseRevision` and `v.baseSaved` (if not already pinned) and opens an inline confirmation bar (`Delete "<name>"?` with `Confirm delete` and `Cancel` buttons):
    - `Cancel` closes the confirmation bar without changes (and if no outer draft edits exist, leaves the visit clean).
    - `Confirm delete` submits `PUT /settings/theme` using the **saved** selection (`v.baseSaved.mode`, `v.baseSaved.preset === deletedId ? 'default' : v.baseSaved.preset`, `v.baseSaved.preset === deletedId ? null : v.baseSaved.accent`, `custom: v.baseSaved.custom.filter(t => t.id !== deletedId)`, `revision: v.baseRevision`) so deleting a theme never accidentally commits an unrelated previewed preset.
    - On `200`: calls `theme.applySaved(body)` and clears `v.deleteConfirmId`. If the outer visit had an unrelated unsaved preview (`v.dirty && v.draft.preset !== deletedId`), preserve that outer preview while updating `v.baseRevision = body.revision`, `v.baseSaved = clone(body)`, and `v.draft.custom = clone(body.custom)`. Otherwise (clean visit or outer preview was the deleted theme), release `v.token`, clear `v.dirty`, adopt `body`, and set status `'Deleted'`.
    - On `409`: calls `theme.applySaved(body)`, sets `v.conflict = true`, keeps status `'Theme changed elsewhere. Click Reset to load the latest settings.'`, disables Save/Confirm controls until Reset.

#### Inline Custom Theme Creator panel (`.theme-creator`, inside `.box.theme-box` below Custom themes row)
Opening the creator (`+ New theme` or `Edit`) immediately:
1. Snapshots `v.baseRevision` and `v.baseSaved` if not already pinned, marks `v.dirty = true`, clears any open `v.deleteConfirmId`, and acquires `v.token` if not already held (so background hub refreshes cannot advance `v.baseRevision` or mutate `custom` while the creator is open).
2. Records `v.hadOuterDirty` (whether the outer Theme card already had unsaved mode/preset/accent edits before opening the creator) so `Cancel` knows whether to restore the outer preview or release the preview token cleanly.
3. Initializes `v.creator` (`{ mode: 'create' | 'edit', editingId: string | null, name: string, basePreset: string, variant: 'dark' | 'light', dark: CoreColors, light: CoreColors, hexText: { dark: {...}, light: {...} }, hexError: { dark: {...}, light: {...} } }`), with `variant` initialized to the currently resolved polarity.

While `v.creator` is open, **disable all outer Theme card controls** that could clobber the creator draft or cause ambiguous saves: outer Mode buttons, built-in preset tiles, outer Accent inputs/swatches/reset links, saved custom theme tiles (`select`, `Edit`, `Delete`), `+ New theme`, and outer `Save`. Keep ONLY the creator's own controls (`Theme name`, `Start from preset`, `Dark`/`Light` variant toggle, color/hex inputs, `Cancel`, `Save theme`) AND the outer `Reset` button enabled (so `409` recovery via Reset always works).

Creator contents:
- **Header**: `New custom theme` (`create`) or `Edit custom theme` (`edit`), with hint `Previewing on this page`.
- **Top fields**:
  - `Theme name` `<input type="text" maxlength="40">` (live validation: trimmed length `1..40`, no control chars; shows inline error if empty after user edits or on attempted save).
  - `Start from preset` `<select>` (shown in `create` mode; lists all 6 built-in presets plus any existing saved custom themes). Changing it replaces `v.creator.dark` and `v.creator.light` via `extractCoreColors(...)` for both polarities, resets hex text/errors, and updates the live preview.
- **Palette variant toggle**:
  - `Dark` and `Light` toggle buttons.
  - Switching `variant` swaps the 5 color pickers to that polarity AND passes `mode: v.creator.variant` to `wcTheme.preview(...)` so Collin immediately sees the exact variant being edited on the page.
- **5 Core Color pickers** (`Background` / `bg`, `Surface` / `panel`, `Text` / `ink`, `Border` / `line`, `Accent` / `accent`):
  - Each picker has `<input type="color">` + `<input type="text">` hex input (accepts 3- or 6-digit hex with optional `#` via `parseHexColor`; invalid hex sets that field's inline error and disables `Save theme` without breaking the last valid preview color).
  - Live status line below each picker driven by `evaluateCustomContrast(activeVariant)`:
    - `Background` & `Surface`: `✓ Good contrast` when `>= 4.5:1`, else `△ Low contrast (<ratio>:1)` (warning style, non-blocking).
    - `Text`: `✓ Readable` when both `bgInk >= 4.5` and `panelInk >= 4.5`, else `△ Low contrast` (warning style, non-blocking).
    - `Border`: `✓ Good contrast` when `lineBg >= 1.3`, else `△ Subtle border` (warning style, non-blocking).
    - `Accent`: `✓ Readable`.
- **Live preview strip** (`.theme-creator-preview`):
  - Compact preview container inside the creator styled with inline CSS custom properties from the creator's resolved `vars` for the active variant (`--bg`, `--panel`, `--line`, `--ink`, `--dim`, `--accent`, `--accent-ink`), showing a `Preview card` (`Muted text and border`) and an `Accent button`.
- **Low-contrast legibility safeguard**:
  - Whenever the active rendered theme (either during creator preview OR after saving/reloading a low-contrast custom theme) has `contrast(bg, ink) < 3 || contrast(panel, ink) < 3`, add class `.theme-low-contrast` to `.theme-box` (matched to the resolved polarity via `data-theme-mode`).
  - `.theme-box.theme-low-contrast` overrides `--bg`, `--panel`, `--panel-2`, `--panel-3`, `--line`, `--line-2`, `--ink`, `--ink-2`, `--dim` locally on `.theme-box` (using safe Default Dark / Default Light fallback values) EXCEPT inside `.theme-creator-preview` (which keeps its explicit inline custom vars). This guarantees that contrast warnings, inputs, `Cancel`, `Save theme`, `Reset`, and `Reset to default` remain 100% legible and usable even if the user sets Text equal to Background, while the rest of the page and the preview strip still show the exact custom colors.
- **Creator actions**:
  - Hint: `Other colors are derived automatically.`
  - `Cancel`: closes `v.creator`. If `v.hadOuterDirty` is true, re-applies the outer `v.draft` preview; otherwise releases `v.token`, clears `v.dirty`, and restores saved state.
  - `Save theme` (primary button):
    - Disabled when `v.saving`, `v.conflict`, trimmed `name` is invalid, or any color in `dark` or `light` has a hex error.
    - For `create`: derives a unique ID from trimmed `name` (slugify lowercase ASCII `[a-z0-9]+` joined by `-`, trim to max 22 chars, fallback `theme` if empty, prefix `custom-`; append `-2`, `-3`, ... on collision, truncating base slug if needed so total length stays `<= 32` and matches `CUSTOM_ID_RE`), appends the new theme to `v.baseSaved.custom`, and sends `PUT /settings/theme` with `{ mode: v.baseSaved.mode, preset: targetId, accent: null, custom: nextCustom, revision: v.baseRevision }` (atomically creates and activates the new theme).
    - For `edit`: updates the entry with `editingId` in place in `v.baseSaved.custom`, preserving `v.baseSaved.mode` and `v.baseSaved.preset` (does NOT silently switch the active theme when editing an inactive theme!). Sets `accent: v.baseSaved.preset === editingId ? null : v.baseSaved.accent` (clears an accent override only if editing the currently active theme so its edited accent shows immediately), and sends `PUT /settings/theme` at `v.baseRevision`.
    - On `200`: calls `theme.applySaved(body)`, closes `v.creator`, releases `v.token`, clears `v.dirty` and `v.hadOuterDirty`, adopts `body`, sets status `'Saved'`.
    - On `409`: calls `theme.applySaved(body)`, sets `v.conflict = true`, keeps `v.creator` open with its unsaved draft so work is not lost, shows `'Theme changed elsewhere. Click Reset to load the latest settings.'`, disables Save buttons until Reset.
    - On other error: keeps `v.creator` open and displays inline error.
- `discard()` (on leaving Settings → You or `pagehide`) clears `v.creator`, `v.deleteConfirmId`, and releases `v.token`.

#### Responsive styling (`viewer/pages/settings.css`)
- Desktop (`> 700px`): custom theme tiles in a clean grid matching preset tiles; creator fields in 2 columns; 5 pickers in a responsive grid (`repeat(auto-fit, minmax(150px, 1fr))`).
- Phone (`<= 700px`, tested at `390×844`, matching the agreed phone mockup): `.theme-box` uses `display: flex; flex-direction: column`, and the open creator row gets `order: -1` so the creator appears at the top of the Theme card; custom tiles, fields, pickers, preview strip, and actions stack cleanly with zero horizontal overflow and touch-friendly tap targets.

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
   Covers: `theme.js` normalization (missing `custom` -> `[]`, missing custom preset -> `'default'`, invalid custom entries -> default), `PUT` validation (32 KiB limit / 413, 24-theme cap, duplicate IDs, trimmed/invalid names, uppercase hex lowercasing, 4-key legacy `PUT` preserving `custom`, 5-key `PUT`, unchanged-save no-op, 409 conflict), and `theme-palette.js` (`deriveSurfaces` with exact expected hex values for both dark and light Default cores, `extractCoreColors`, `evaluateCustomContrast` including `Math.min` border check, custom `resolveTheme` producing all 68 CSS vars via exact `deriveAccent`/`buildGraphVars` signatures, and fallback on missing ID).
2. `npm --prefix viewer run test:browser -- theme-editor.spec.js theme-rendering.spec.js`
   Runs in both Chromium and Firefox (`viewer/test/firefox-specs.js`). Covers:
   - Creating a custom theme from a preset, switching Dark/Light variants in the creator with live preview, low-contrast non-blocking warning and `.theme-low-contrast` legibility safeguard (`Cancel`/`Reset` stay readable even when `ink === bg`), saving and activating.
   - Editing an inactive theme without switching the active theme, editing/renaming an active theme, outer controls disabled while creator is open, deleting a custom theme (both inactive without committing an unrelated outer preview, and active falling back to `default`).
   - 409 conflict recovery while creating/editing a custom theme (with `baseRevision` pinned at creator open), and tab-away `discard()` releasing the preview.
   - Pre-paint test priming `localStorage['wc-theme-v1']` with a custom theme and holding `GET /wheelchair/api/settings/theme` while verifying CSS vars on a signed-in app page, standalone doc (`doc.html`), and graph (`index.html`).
   - OS `prefers-color-scheme` flip on a saved `system`-mode custom theme with different dark/light accents, verifying both rendered colors and Settings → You accent/swatch updates, plus cross-tab sync.
   - Desktop (`1280×900`) and phone (`390×844`) layout checks (creator at top on phone, no horizontal overflow).
3. `npm --prefix viewer run test:browser -- browser.spec.js`
   Targeted check mapped by `test-support/test-map.json` for `docs/plans/*/artifacts/`.
4. `node --test machine/test/name-guard.test.js`
   Additive check required by `test-support/test-map.json` for `viewer/app/**` and `viewer/pages/**`.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-11-29

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | blocking | `deriveSurfaces` `mix(a, b, w)` weights were inverted (`mix` weights first arg by `w`), producing unreadable derived shades. | upheld | Fixed all `deriveSurfaces` `mix` argument orders in Spec §2 and verified derived colors/contrast against Default Dark & Light. |
| intent | minor | Edit-mode `Save theme` silently switched active `preset` to `targetId` and cleared `accent`. | upheld | Updated Spec §4 so `edit` preserves saved `mode`/`preset` and clears `accent` only when editing the active theme. |
| intent | minor | Spec §3 stored full `custom` array in `localStorage` while Decision #4 said active palette only. | upheld | Added superseding Decision #9 (`review-round-1`) aligning Log and Spec on storing full normalized object in `wc-theme-v1`. |
| intent | minor | Overlap between outer Accent row and custom theme Accent picker was unspecified. | upheld | Clarified outer Accent row hint and `Reset to preset` behavior in Spec §4. |
| intent | minor | Phone mockup moves open creator to top (`order: -1` at `max-width: 700px`), omitted from Spec §4. | upheld | Added `700px` breakpoint and `order: -1` top placement for phone in Spec §4. |
| mechanics | blocking | `deriveSurfaces` `mix` weights inverted (same as intent #1). | upheld | Fixed `mix` weights in Spec §2 and added exact dark/light derived hex assertions to Spec §7. |
| mechanics | blocking | `deriveAccent` and `buildGraphVars` called with wrong argument order in Spec §2 `resolveTheme`. | upheld | Fixed exact parameter order matching `viewer/pages/theme-palette.js:272,285`. |
| mechanics | major | Creator must pin `baseRevision` and `custom` collection on open even when outer card was clean. | upheld | Added `v.baseSaved` + `v.baseRevision` pinning and `v.dirty = true` on creator open and delete confirmation in Spec §4. |
| mechanics | major | Outer controls/tiles could clobber unsaved creator palettes if left enabled. | upheld | Disabled all outer controls except `Reset` while `v.creator` is open in Spec §4. |
| mechanics | major | `Confirm delete` did not specify saved selection vs outer preview or preserving unrelated outer drafts. | upheld | Specified `Confirm delete` submits `v.baseSaved` and preserves unrelated outer preview on `200` in Spec §4. |
| mechanics | major | Unreadable custom colors (`ink === bg`) could hide contrast warnings, `Cancel`, `Reset`, and `Reset to default`. | upheld | Added `.theme-low-contrast` local fallback on `.theme-box` (excluding `.theme-creator-preview`) whenever `bgInk < 3 || panelInk < 3`. |
| mechanics | major | Outer accent input and custom swatches did not refresh on OS `prefers-color-scheme` change for custom themes. | upheld | Added `notify()` on media `change` in Spec §3 and `extractCoreColors` polarity-aware display in Spec §4. |
| mechanics | minor | `Math.max` for `lineBg` disagreed with mockups (`#3a3f48` -> `△ Subtle border`). | upheld | Switched `lineBg` to `Math.min` in Spec §2. |
| mechanics | minor | Missing `browser.spec.js` check for `docs/plans/*/artifacts/`. | upheld | Added `npm --prefix viewer run test:browser -- browser.spec.js` to Spec §7. |
| mechanics | minor | Pre-paint test should hold hub `GET` and cover standalone doc + graph, plus OS scheme flip on System custom theme. | upheld | Added explicit pre-paint GET-hold (app, `doc.html`, `index.html`) and OS scheme flip tests to Spec §7. |

### Round 2 — 2026-11-29

**Changed since Round 1:**
- Spec §2: fixed `deriveSurfaces` `mix(a, b, w)` argument order, fixed `deriveAccent`/`buildGraphVars` call signatures in `resolveTheme`, switched `evaluateCustomContrast` `lineBg` to `Math.min`.
- Decision Log #9 & Spec §3: aligned `localStorage['wc-theme-v1']` storage shape and added `notify()` on OS `prefers-color-scheme` `change`.
- Spec §4: pinned `v.baseSaved` + `v.baseRevision` on creator open / delete confirm; disabled outer controls (except `Reset`) while creator is open; made `edit` save preserve active `mode`/`preset`; made `Confirm delete` submit `v.baseSaved` and preserve unrelated outer preview; added `.theme-low-contrast` legibility safeguard on `.theme-box`; clarified outer Accent row; added `700px` phone `order: -1` creator placement.
- Spec §7: added exact derived hex assertions, `browser.spec.js`, pre-paint GET-hold across app/`doc.html`/`index.html`, and OS scheme flip tests.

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
- 2026-11-29: Round 1 review complete (15 findings: 3 blocking, 5 major, 7 minor). All 15 upheld and fixed in Spec. Starting Round 2.

---
slug: custom-theme-creator
status: done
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
| 9 | Supersedes #4 on cache payload shape: `localStorage['wc-theme-v1']` stores the full normalized theme object `{ mode, preset, accent, custom, revision }` (up to ~8.8 KiB UTF-8 for 24 max-length themes, well within `localStorage` and the 32 KiB `PUT` limit). | Avoids a separate cache schema and gives instant pre-paint rendering, cross-tab sync, and Settings hydration. | review-round-1 |
| 10 | Disable `+ New theme`, `Edit`, and `Delete` while the outer Theme card has an unsaved preview (`Save or reset your preview first.`). | Eliminates cross-draft state rebasing between outer previews and the creator or delete confirmation without losing any user decision. | review-round-3 |
| 11 | Confirmed by Collin: keep the simple single-flow editor (save/reset outer preview before creating/editing/deleting), the automatic readability floor for derived muted text, and the `.theme-low-contrast` control safeguard. | Settled review check-in; resets review budget and confirms all three Round 3 fixes. | user |
| 12 | Supersedes Spec §2 `semanticMode` threshold (`< 0.5`) with WCAG relative luminance midpoint (`luminance(core.bg) <= 0.179 ? 'dark' : 'light'`) plus `accessibleText(..., 4.5)` floor on custom `--good-text`, `--warn`, and `--bad-text`. | Verification Attempt 1 found `#b0b0b0` (`L ≈ 0.434`) selected dark status colors at 1.01:1 / 1.27:1; WCAG midpoint + `accessibleText` floor ensures >= 4.5:1 readable status colors on mid-tone custom backgrounds without altering built-in presets. | verification-1 |

## Spec

### Mockups

- `docs/plans/custom-theme-creator/artifacts/theme-creator-desktop.html` — Settings → You, Theme card with built-in presets, saved custom themes, and inline Custom Theme Creator open (`1280 × 900`).
- `docs/plans/custom-theme-creator/artifacts/theme-creator-phone.html` — Settings → You, Theme card with inline Custom Theme Creator moved to the top (`order: -1` at `<= 700px`) and stacked for mobile (`390 × 844`).

### Flow

```mermaid
flowchart LR
  UI["Settings -> You Theme card"] -->|"New / Edit (clean state)"| Creator["Inline Creator (Dark & Light 5-color draft)"]
  Creator -->|"Live preview (token-owned)"| Palette["theme-palette.js (deriveSurfaces + bidirectional accessible)"]
  Palette -->|"68 CSS vars + low-contrast safeguard"| Page["Current page + preview strip"]
  Creator -->|"Save theme (PUT + revision)"| Hub["viewer/app/theme.js (32 KiB limit, queued atomic write)"]
  Hub -->|"409 conflict"| Retry["Load latest & retry / Reset"]
  Hub -->|"200 saved"| Cache["localStorage wc-theme-v1"]
  Cache -->|"Pre-paint + storage/poll sync"| AllPages["App pages, doc.html, index.html"]
```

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
      "dark": { "bg": "#14161a", "panel": "#1c1f25", "ink": "#e6e8ec", "line": "#2a2f38", "accent": "#5b9dd9" },
      "light": { "bg": "#f6f7f9", "panel": "#ffffff", "ink": "#161b22", "line": "#d8dee6", "accent": "#5b9dd9" }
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
  **Note on `mix(a, b, weight)` in `viewer/pages/theme-palette.js:266`**: `mix(a, b, w)` computes `a * w + b * (1 - w)` (the first argument gets `w`). Use a bidirectional readability helper `accessibleText(color, surfaces, floor, bg, fallback)` that returns `color` if all `surfaces` already meet `floor`, otherwise walks lightness first in the primary direction `luminance(bg) < 0.5 ? +1 : -1` (1000 steps of `1/1000`), then in the opposite direction if needed, and falls back to `fallback` (`core.ink`) only if neither direction satisfies `floor`. Use these exact formulas:
  ```js
  const dark = resolvedMode === 'dark';
  const panel2 = dark ? mix(core.ink, core.panel, 0.04) : mix(core.line, core.bg, 0.35);
  const textSurfaces = [core.bg, core.panel, panel2];
  return {
    '--bg': core.bg,
    '--panel': core.panel,
    '--panel-2': panel2,
    '--panel-3': dark ? mix(core.bg, core.panel, 0.50) : mix(core.line, core.bg, 0.20),
    '--band': dark ? mix(core.panel, core.bg, 0.40) : mix(core.line, core.bg, 0.30),
    '--line': core.line,
    '--line-2': mix(core.ink, core.line, dark ? 0.08 : 0.10),
    '--ink': core.ink,
    '--ink-2': accessibleText(mix(core.bg, core.ink, dark ? 0.16 : 0.22), textSurfaces, 4.5, core.bg, core.ink),
    '--dim': accessibleText(mix(core.bg, core.ink, dark ? 0.42 : 0.36), textSurfaces, 4.5, core.bg, core.ink),
    '--figure': dark ? mix('#000000', core.bg, 0.16) : mix(core.line, core.bg, 0.50),
    '--code-bg': panel2,
    '--idle': accessibleText(mix(core.bg, core.ink, dark ? 0.54 : 0.44), textSurfaces, 3.0, core.bg, core.ink),
  };
  ```
  Reference outputs for Default core colors:
  - Dark (`bg:#14161a, panel:#1c1f25, ink:#e6e8ec, line:#2a2f38`): `--panel-2:#24272d`, `--panel-3:#181b20`, `--band:#171a1e`, `--line-2:#393e46`, `--ink-2:#c4c6ca`, `--dim:#8e9094`, `--figure:#111216`, `--code-bg:#24272d`, `--idle:#75777b`.
  - Light (`bg:#f6f7f9, panel:#ffffff, ink:#161b22, line:#d8dee6`): `--panel-2:#eceef2`, `--panel-3:#f0f2f5`, `--band:#edeff3`, `--line-2:#c5cbd2`, `--ink-2:#474b51`, `--dim:#676a6f`, `--figure:#e7ebf0`, `--code-bg:#eceef2`, `--idle:#797c81`.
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
  Using `Math.min` for `lineBg` flags borders that are subtle against either Background or Surface (e.g. Default Dark's `--line` `#2a2f38` against `#14161a`/`#1c1f25` yields `1.23:1` -> `△ Subtle border`).
- `resolveTheme(theme, prefersLight)`:
  - Accepts optional `theme.custom` array.
  - If `theme.preset` matches a built-in preset, resolve identically to today (preserving the literal Default Dark fast-path).
  - If `theme.preset` matches an entry in `theme.custom` with valid `dark` and `light` 5-color objects:
    - Select `core = customEntry[resolvedMode]`.
    - Compute `surfaces = deriveSurfaces(core, resolvedMode)`.
    - Compute `effectiveAccent = validHex(theme.accent) ? theme.accent : core.accent`.
    - Compute `semanticMode = luminance(core.bg) < 0.5 ? 'dark' : 'light'` and `semantic` from `status[semanticMode]` (with light `--term-bg` falling back to `surfaces['--figure']`), so status colors (`--good-text`, `--warn`, `--bad-text`) stay readable even when a user puts a light background in a Dark variant.
    - Call `deriveAccent` and `buildGraphVars` with their existing signatures (`viewer/pages/theme-palette.js:272,285`), enabling bidirectional lightness search in `accessible(color, surfaces, floor, mode, fallback, bidirectional)` when `presetId` is a custom theme (i.e., `CUSTOM_ID_RE.test(presetId)` — built-in presets keep `bidirectional = false` so existing preset outputs are unchanged):
      - `derived = deriveAccent(effectiveAccent, resolvedMode, surfaces, customEntry.id)`
      - `graphVars = buildGraphVars(customEntry.id, resolvedMode, effectiveAccent, surfaces, semantic, derived)`
      Inside `accessible`, when `bidirectional` is true and the primary direction (`mode === 'dark' ? +1 : -1`) does not reach `floor`, walk the opposite direction (`-direction`, 1000 steps of `1/1000`) before falling back to `fallback`.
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
- `current()` and OS `prefers-color-scheme: light` media `change` listener:
  - Include `prefersLight: Boolean(media.matches)` (and `resolvedMode`: `'light' | 'dark'` for the currently painted theme) in `current()` and subscriber snapshots.
  - When `media` fires `change`, if `active` (`owner ? draft : metadata`) has `mode === 'system'`, call `apply(active)` AND call `notify()` so subscribers update polarity-dependent UI (outer accent default and custom tile swatches) for both saved and previewed System mode.
- `preview(token, value)`:
  - Accepts `{ mode, preset, accent, custom }` (where `custom` may contain an unsaved draft theme or edited theme). Applies synchronously to `document.documentElement` without writing to `localStorage` or mutating `metadata`.
  - `release(token)` clears `owner` and `draft` and re-applies saved `metadata`.

---

### 4. Settings → You UI (`viewer/pages/theme-editor.js`, `viewer/pages/settings.css`)

Follow the agreed desktop (`1280×900`) and phone (`390×844`) mockups:

#### Polarity-aware Accent row, subscriber refresh & outer state
- Compute the active theme's default accent via `palette.extractCoreColors(presetId, custom, resolvedMode).accent` (works for both built-in presets and custom themes across Dark, Light, and System modes).
- The outer `Accent color` row acts as an optional quick override on top of any selected theme (built-in or custom). Its hint reads `Fine-tune the active theme's accent.` and `Reset to preset` clears `v.draft.accent` to `null` (restoring the selected built-in or custom theme's own accent).
- Track `v.baseSaved` (a snapshot clone of `{ mode, preset, accent, custom }` paired with `v.baseRevision`) whenever `adopt(v)` runs while clean (`!v.dirty && !v.deleteConfirm && !v.conflict`).
- Outer `Reset` button is enabled whenever `v.dirty || v.conflict || Boolean(v.deleteConfirm)` (and not `v.saving`), so a conflict from any action (outer save, creator save, or clean-visit delete) is always recoverable via Reset.
- On `theme.subscribe` when `view?.root.isConnected`:
  - If `!visit.dirty && !visit.deleteConfirm && !visit.conflict`: call `adopt(visit)` and `update()`.
  - Otherwise, if `!visit.creator && visit.draft?.mode === 'system'` and `prefersLight` changed since the last render: call `update()` **without** calling `adopt(visit)` or overwriting `visit.hexText` / `visit.hexError`, so the outer default-accent display and custom tile preview bars refresh live on OS scheme flip while preserving the user's draft and typed hex input.

#### Custom themes row (inside `.box.theme-box`, below Accent color row and above `.theme-actions`)
- Label `Custom themes` with hint `Your saved palettes.`
- Responsive grid (`.theme-customs`) containing one tile per saved custom theme in `v.draft.custom` (using `textContent` for names to prevent HTML injection) plus a `+ New theme` button/tile at the end:
  - Each saved tile shows:
    - 3-color preview bar (`bg`, `accent`, `panel` for the currently resolved polarity `resolvedMode`).
    - Theme name and selected checkmark when `v.draft.preset === item.id`.
    - `Edit` and `Delete` action buttons (stop click propagation so clicking them does not also trigger tile selection).
  - Clicking a saved tile selects it (`v.draft.preset = item.id`, `v.draft.accent = null` so the custom theme's own accent shows immediately), marks `v.dirty = true`, acquires a preview token if not held, and live-previews it.
  - **Single-flow rule (Decision #10)**: while the outer Theme card has an unsaved preview (`v.dirty && !v.creator`), disable `+ New theme`, `Edit`, and `Delete` with a hint `Save or reset your preview first.` This guarantees the creator and delete confirmation always start from a clean saved state with zero cross-draft state rebasing.
  - Clicking `+ New theme` (when clean) opens the inline Custom Theme Creator in `create` mode (disabled when `custom.length >= 24`, with hint `Maximum of 24 custom themes reached.`).
  - Clicking `Edit` on a saved tile (when clean) opens the inline Custom Theme Creator in `edit` mode pre-loaded with a clone of that theme's `name`, `dark`, and `light` palettes.
  - Clicking `Delete` on a saved tile (when clean) captures an immutable confirmation snapshot `v.deleteConfirm = { id, name, baseRevision, baseSaved }` (cloned from the current saved metadata) and opens an inline confirmation bar (`Delete "<name>"?` with `Confirm delete` and `Cancel` buttons):
    - While `v.deleteConfirm` is non-null, `theme.subscribe` does NOT overwrite it via `adopt()`, and **all outer Theme card controls** (`Mode`, built-in preset tiles, outer Accent inputs/swatches/reset links, saved custom theme tiles, `Edit`, `Delete`, `+ New theme`, and outer `Save`) are disabled until confirmation closes — keeping ONLY `Confirm delete`, `Cancel`, and outer `Reset` enabled (except during `v.saving`, when every control is disabled).
    - `Cancel` clears `v.deleteConfirm = null`, calls `adopt(v)`, and repaints cleanly.
    - `Confirm delete` submits `PUT /settings/theme` using the confirmation snapshot (`v.deleteConfirm.baseSaved.mode`, `v.deleteConfirm.baseSaved.preset === deletedId ? 'default' : v.deleteConfirm.baseSaved.preset`, `v.deleteConfirm.baseSaved.preset === deletedId ? null : v.deleteConfirm.baseSaved.accent`, `custom: v.deleteConfirm.baseSaved.custom.filter(t => t.id !== deletedId)`, `revision: v.deleteConfirm.baseRevision`).
    - On `200`: calls `theme.applySaved(body)`, clears `v.deleteConfirm = null`, adopts `body`, and sets status `'Deleted'`.
    - On `409`: calls `theme.applySaved(body)`, clears `v.deleteConfirm = null`, sets `v.conflict = true`, shows `'Theme changed elsewhere. Click Reset to load the latest settings.'` (with `Reset` enabled).
    - On other error: keeps `v.deleteConfirm` open, clears `v.saving` so `Confirm delete`, `Cancel`, and `Reset` re-enable for retry or cancel, and shows the inline error.

#### Inline Custom Theme Creator panel (`.theme-creator`, inside `.box.theme-box` below Custom themes row)
Opening the creator (`+ New theme` or `Edit`, always from a clean visit) immediately:
1. Snapshots `v.baseRevision` and `v.baseSaved` from current saved metadata, marks `v.dirty = true`, clears `v.deleteConfirm = null`, and acquires `v.token` (so background hub refreshes cannot advance `v.baseRevision` or mutate `custom` while the creator is open).
2. Initializes `v.creator` (`{ mode: 'create' | 'edit', editingId: string | null, name: string, basePreset: string, variant: 'dark' | 'light', dark: CoreColors, light: CoreColors, hexText: { dark: {...}, light: {...} }, hexError: { dark: {...}, light: {...} }, conflictNotice: string }`), with `variant` initialized to the currently resolved polarity.
3. Immediately calls `wcTheme.preview(v.token, ...)` with the creator's initial `variant` and palette so `"Previewing on this page"` applies right away (including when opening `Edit` on an inactive theme before any color is changed).

While `v.creator` is open, **disable all outer Theme card controls** (`Mode`, built-in preset tiles, outer Accent inputs/swatches/reset links, saved custom theme tiles, `Edit`, `Delete`, `+ New theme`, and outer `Save`). Keep ONLY the creator's own controls (`Theme name`, `Start from preset`, `Dark`/`Light` variant toggle, color/hex inputs, `Cancel`, `Load latest & retry` when conflicted, `Save theme`) AND the outer `Reset` button enabled. While `v.saving` is true (during any pending `PUT /settings/theme`), disable **every** control inside `.theme-box` (including all creator inputs, variant toggle, `Cancel`, `Load latest & retry`, `Save theme`, `Confirm delete`, and `Reset`) so in-flight saves cannot race with subsequent edits or cancellations.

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
  - Compact preview container inside the creator styled with inline CSS custom properties from the creator's resolved `vars` for the active variant (`--bg`, `--panel`, `--line`, `--ink`, `--dim`, `--accent`, `--accent-ink`) plus explicit `color: var(--ink); background: var(--bg);`, showing a `Preview card` (`Muted text and border`) and an `Accent button`.
- **Low-contrast legibility safeguard**:
  - Whenever the active rendered theme (either during creator preview OR after saving/reloading a low-contrast custom theme) has `contrast(bg, ink) < 3 || contrast(panel, ink) < 3`, add class `.theme-low-contrast` to `.theme-box` (matched to the resolved polarity via `data-theme-mode`).
  - `.theme-box.theme-low-contrast` overrides ALL control tokens locally on `.theme-box` (`--bg`, `--panel`, `--panel-2`, `--panel-3`, `--band`, `--line`, `--line-2`, `--ink`, `--ink-2`, `--dim`, `--accent`, `--accent-ink`, `--accent-hover`, `--accent-hover-ink`, `--accent-vis`, `--accent-text`, `--accent-line`, `--accent-soft`) to safe polarity-matched Default Dark or Default Light values AND explicitly sets `color: var(--ink);` on `.theme-box.theme-low-contrast` so inherited labels and headings do not inherit `body`'s unreadable computed `color`, while `.theme-creator-preview` keeps its explicit inline custom vars and `color: var(--ink); background: var(--bg);`. This guarantees that labels, contrast warnings, inputs, links, focus rings, `.theme-actions` (`--band`), `Cancel`, `Save theme`, `Reset`, and `Reset to default` maintain >= 4.5:1 text contrast on both all-white AND all-black palettes.
- **Creator actions**:
  - Hint: `Other colors are derived automatically.`
  - `Cancel`: closes `v.creator`, releases `v.token`, clears `v.dirty`, and restores saved state.
  - **`Load latest & retry`** (shown inside creator actions only when `v.conflict` is true while `v.creator` is open):
    - Re-bases `v.baseRevision` and `v.baseSaved` from the latest `theme.current().metadata` (already updated by `theme.applySaved(body)` on `409`), updates `v.draft.custom = clone(v.baseSaved.custom)`, clears `v.conflict = false`, and keeps `v.creator`'s unsaved `name`, `dark`, and `light` palettes intact so Collin can immediately click `Save theme` again against the fresh revision.
    - If `v.creator.mode === 'edit'` and `v.creator.editingId` no longer exists in the latest `v.baseSaved.custom`, switches `v.creator.mode = 'create'`, `v.creator.editingId = null`, and sets `v.creator.conflictNotice = 'This theme was deleted elsewhere; saving will create a new copy.'`
    - Otherwise, if `v.creator.mode === 'edit'` and the latest entry for `v.creator.editingId` differs from the snapshot the creator opened with (another tab edited the same theme), sets `v.creator.conflictNotice = 'This theme was also edited elsewhere; saving will replace it with your draft.'` so replacement is explicit before Collin clicks `Save theme`.
  - `Save theme` (primary button):
    - Disabled when `v.saving`, `v.conflict`, trimmed `name` is invalid, or any color in `dark` or `light` has a hex error.
    - For `create`: derives a unique ID from trimmed `name` (slugify lowercase ASCII `[a-z0-9]+` joined by `-`, trim to max 22 chars, fallback `theme` if empty, prefix `custom-`; append `-2`, `-3`, ... on collision, truncating base slug if needed so total length stays `<= 32` and matches `CUSTOM_ID_RE`), appends the new theme to `v.baseSaved.custom`, and sends `PUT /settings/theme` with `{ mode: v.baseSaved.mode, preset: targetId, accent: null, custom: nextCustom, revision: v.baseRevision }` (atomically creates and activates the new theme).
    - For `edit`: updates the entry with `editingId` in place in `v.baseSaved.custom`, preserving `v.baseSaved.mode` and `v.baseSaved.preset` (does NOT silently switch the active theme when editing an inactive theme). Sets `accent: null` ONLY if `v.baseSaved.preset === editingId` AND either `dark.accent` or `light.accent` changed from the original saved entry; otherwise preserves `v.baseSaved.accent`. Sends `PUT /settings/theme` at `v.baseRevision`.
    - On `200`: calls `theme.applySaved(body)`, closes `v.creator`, releases `v.token`, clears `v.dirty`, adopts `body`, and sets status `'Saved'`.
    - On `409`: calls `theme.applySaved(body)`, sets `v.conflict = true`, keeps `v.creator` open with its unsaved draft, shows `'Theme changed elsewhere. Click Load latest & retry to keep your draft, or Reset to discard.'`, disables `Save theme` until `Load latest & retry` or `Reset`.
    - On other error: keeps `v.creator` open and displays inline error.
- `discard()` (on leaving Settings → You or `pagehide`) clears `v.creator`, `v.deleteConfirm`, and releases `v.token`.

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
   Covers: `theme.js` normalization (missing `custom` -> `[]`, missing custom preset -> `'default'`, invalid custom entries -> default), `PUT` validation (32 KiB limit / 413, 24-theme cap, duplicate IDs, trimmed/invalid names, uppercase hex lowercasing, 4-key legacy `PUT` preserving `custom`, 5-key `PUT`, unchanged-save no-op, 409 conflict), and `theme-palette.js` (`deriveSurfaces` asserting the exact reference hex values for Default Dark & Default Light, verifying all 12 built-in preset/polarity pairs, a light-background custom palette in Dark mode (`bg: '#ffffff', panel: '#ffffff', ink: '#767676', line: '#cccccc', accent: '#7aa8d9'`), AND a reverse-pass fixture in Dark mode (`bg: '#b0b0b0', panel: '#b0b0b0', ink: '#454545', line: '#cccccc'`) satisfy `contrast(--ink-2, s) >= 4.5`, `contrast(--dim, s) >= 4.5`, and `contrast(--idle, s) >= 3.0` for `s` in `[--bg, --panel, --panel-2]`, plus verifying bidirectional custom accent/graph derivation on the white-Dark chromatic fixture gives `--accent-text` >= 4.5:1 against `--bg`/`--panel`/`--accent-chip`, `--graph-child-stroke` >= 3.0:1 and different from `--ink`, and `semantic` uses light status tokens on light `core.bg`, `extractCoreColors`, `evaluateCustomContrast` including `Math.min` border check on `#2a2f38`, custom `resolveTheme` producing all 68 CSS vars, and fallback on missing ID).
2. `npm --prefix viewer run test:browser -- theme-editor.spec.js theme-rendering.spec.js`
   Runs in both Chromium and Firefox (`viewer/test/firefox-specs.js`). Covers:
   - Creating a custom theme from a preset, switching Dark/Light variants in the creator with live preview, low-contrast non-blocking warning and `.theme-low-contrast` legibility safeguard (asserting computed text contrast >= 4.5:1 on labels, `Cancel`, `Reset`, and the contrast warning on BOTH all-white `#ffffff` AND all-black `#000000` Dark palettes), saving and activating (with all creator controls and `Cancel` disabled while the save request is in flight).
   - Opening `Edit` on an inactive theme immediately previews that theme before any color change, saving an inactive edit does not switch the active theme, editing an active theme without changing Accent preserves its accent override, outer controls are disabled while creator is open, and `+ New theme`/`Edit`/`Delete` are disabled with hint while outer preview is dirty.
   - Deleting a custom theme (pinned confirmation snapshot with outer controls disabled while confirmation is open, held delete `PUT` locking `Confirm delete`/`Cancel`/`Reset` until completion and re-enabling them on non-409 failure, clean-visit `409` delete conflict enabling `Reset`, active delete falling back to `default`).
   - 409 conflict recovery while creating/editing a custom theme (`Load latest & retry` preserving the draft, showing explicit replacement notice if another tab edited the same theme, and succeeding on retry, plus `Reset` discarding), and tab-away `discard()` releasing the preview.
   - Pre-paint bootstrap test priming `localStorage['wc-theme-v1']` with a custom theme, holding `GET /wheelchair/api/settings/theme`, and using the existing first-body observation (`theme-rendering.spec.js:446-462, 756-770`) on a signed-in app page, standalone doc (`doc.html`), and graph (`index.html`).
   - OS `prefers-color-scheme` flip on a saved and previewed `system`-mode custom theme with different dark/light accents, verifying both rendered colors and Settings → You accent/swatch updates without clobbering typed draft input, plus cross-tab sync.
   - Desktop (`1280×900`) and phone (`390×844`) layout checks (creator at top on phone, no horizontal overflow).
3. `npm --prefix viewer run test:browser -- browser.spec.js`
   Targeted check mapped by `test-support/test-map.json` for `docs/plans/*/artifacts/`.
4. `node --test machine/test/name-guard.test.js`
   Additive check required by `test-support/test-map.json` for `viewer/app/**` and `viewer/pages/**`.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Unpaired UTF-16 surrogates in 24 max-length custom theme names could serialize to ~11.7 KiB JSON instead of ~8.8 KiB. | Rare path (`realism.md`): ordinary keyboard input never produces unpaired surrogates, and ~11.7 KiB is still well below the 32 KiB `PUT` limit and `localStorage` limits. | review-round-3 |
| Derived muted text tokens (`--ink-2`, `--dim`, `--idle`) mix `bg` and `ink`, so starting from a built-in preset and saving unchanged shifts those muted hues 8–30 RGB units toward neutral compared to hand-tuned preset muted shades. | Intentional continuous derivation from the 5 core colors with readability floors (`>= 4.5:1` / `>= 3.0:1`), avoiding a discontinuous snap when a user tweaks a single core color. | review-round-4 |
| `Load latest & retry` on a `create` draft when another tab concurrently filled the custom list to 24 themes gets a `400` on retry until a slot is freed. | Rare path (`realism.md`): requires 23 existing custom themes plus a simultaneous 24th-theme save in a second tab; the draft stays open with the inline error and no work is lost. | review-round-6 |
| After `409` + `Load latest & retry` in `edit` mode, if another tab concurrently edited the exact same theme's accent AND set a newer outer accent override while this tab only edited another color, comparing against `v.baseSaved` may clear the outer override. | Rare path (`realism.md`): requires two tabs concurrently editing different fields of the exact same theme plus an outer accent override; worst outcome is re-selecting the accent override. | review-round-6 |
| A tampered `localStorage['wc-theme-v1']` entry containing a literal comma key (e.g. `"accent,bg"`) could pass `exactKeys` in `viewer/pages/theme.js:8`. | Rare path (`realism.md`): malformed input the source never writes; requires local tampering with `localStorage`, and `resolveTheme` still falls back safely to Default. | verification-1 |
| A paradoxical Light custom palette (`bg: #858585`, `panel: #d0d0d0`, `ink: #101010`, `line: #101010`) produces `--panel-2: #5c5c5c` where no single status color can simultaneously reach 4.5:1 against both `#d0d0d0` (`L=0.63`) and `#5c5c5c` (`L=0.11`). | Rare path (`realism.md`): requires combining a bright surface with a near-black border on mid-gray in Light mode so `--panel` and `--panel-2` straddle opposite ends of the luminance scale where 4.5:1 simultaneous contrast is mathematically impossible. | verification-2 |
| Pre-existing Settings → You Theme card layout (`System \| Light \| Dark` mode order, built-in preset swatch order, and phone Accent swatch row) differs slightly from the custom-theme-creator mockups. | Pre-existing untouched controls preserved intentionally per IDEA.md Constraints; Spec §4 did not ask to reorder `MODES`, built-in preset swatches, or phone Accent swatches. | verification-2 |
| Creator `Cancel` button uses wheelchair's standard secondary `<button>` style (transparent background, 73 px width) instead of the mockup's `#14161a` fill and 65 px width. | Cosmetic/pre-existing app button styling (`app.css:68`) matching sibling `Reset` and other Settings buttons; predates merge and does not affect usability or contrast. | lead-check |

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

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:** Spec §2 formulas/signatures/contrast; Decision #9 & Spec §3 cache + OS scheme notify; Spec §4 pinning, disabled controls, edit save, delete confirm, low-contrast safeguard, phone order; Spec §7 tests.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | `deriveSurfaces` did not closely reproduce built-in preset supporting shades (`--panel-3`, `--code-bg`, light `--band`/`--panel-2`). | upheld | Re-fitted `deriveSurfaces` formulas in Spec §2 to match Default Dark/Light within ~1–2 RGB units and added exact reference hex + all-preset check in Spec §7. |
| intent | minor | `edit` save cleared active theme's `accent` override even when Accent picker was untouched. | upheld | Updated Spec §4 so `edit` clears `accent` only when editing the active theme AND its `dark.accent` or `light.accent` changed. |
| intent | minor | `edit` save discarded unrelated outer preview while `Confirm delete` preserved it. | upheld | Updated Spec §4 so `edit` save preserves and rebases `v.hadOuterDirty` outer previews onto `body.revision`/`body.custom`. |
| mechanics | major | Opening Delete confirmation on a clean visit left `adopt()` free to overwrite the pinned snapshot. | upheld | Stored immutable `v.deleteConfirm = { id, name, baseRevision, baseSaved }` and skipped `adopt()` while confirmation is open in Spec §4. |
| mechanics | major | Saving an edit to an inactive theme dropped unrelated outer mode/preset/accent edits. | upheld | Preserved and rebased unrelated outer preview on `edit` save `200` in Spec §4. |
| mechanics | major | Creator `409` conflict left no way to save the preserved creator draft without Reset discarding it. | upheld | Added `Load latest & retry` recovery button in creator actions bar (rebasing `baseRevision`/`baseSaved` while keeping creator draft, switching to `create` if deleted elsewhere) in Spec §4. |
| mechanics | major | `.theme-low-contrast` omitted `--band`, accent/link, and focus tokens used by recovery controls. | upheld | Expanded `.theme-box.theme-low-contrast` fallback to cover `--band` and all accent/link/focus tokens in Spec §4 and added >= 4.5:1 computed contrast assertions in Spec §7. |
| mechanics | minor | Editor subscriber skipped dirty visits and lacked `prefersLight` / `resolvedMode` in snapshot for OS scheme flips. | upheld | Exposed `prefersLight`/`resolvedMode` in `theme.current()`/`subscribe` (Spec §3) and refreshed polarity-dependent accent/swatches on System scheme flip without overwriting `hexText` (Spec §4). |
| mechanics | minor | Spec §2 example cited `#3a3f48` instead of Default Dark's `--line` `#2a2f38` (1.23:1). | upheld | Aligned Spec §1, §2, and §7 test fixture on Default Dark's `--line` `#2a2f38`. |
| mechanics | minor | Pre-paint test needed explicit first-body observation across all three pages. | upheld | Required existing first-body observation (`theme-rendering.spec.js:446-462, 756-770`) across app, `doc.html`, and `index.html` in Spec §7. |
| mechanics | minor | Decision #9 understated max 24-theme payload size (<6 KiB vs ~8.8 KiB UTF-8 for CJK). | upheld | Updated Decision #9 rationale to `up to ~8.8 KiB UTF-8`. |

### Round 3 — 2026-11-29

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 2:** Spec §2 re-fitted formulas & `#2a2f38`; Spec §3/§4 OS scheme refresh; Spec §4 immutable delete confirm, outer-preview rebase on edit, `Load latest & retry` on 409, expanded `.theme-low-contrast`; Spec §7 tests.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Derived muted shades (`--dim`, `--ink-2`, `--idle`) lacked a readability floor (Forest Light `--dim` 4.48:1 on `--panel-2`). | upheld | Added `accessible()` floors (4.5:1 for `--ink-2`/`--dim`, 3.0:1 for `--idle` against `[bg, panel, panel2]`) in Spec §2; verified all 12 preset/polarity pairs pass. |
| intent | minor | Spec §7 "close to that preset" lacked objective pass criteria. | upheld | Replaced with explicit contrast thresholds (`>= 4.5` / `>= 3.0`) across all 12 preset/polarity pairs plus exact Default Dark/Light hex assertions in Spec §7. |
| intent | minor | Disabling `+ New theme`, `Edit`, and `Delete` while outer preview is dirty removes `v.hadOuterDirty` and all cross-draft rebase branches. | upheld | Adopted simplification (Decision #10) in Spec §4: disable `+ New theme`, `Edit`, `Delete` with hint `Save or reset your preview first.` while outer card is dirty. |
| mechanics | major | Clean-visit delete `409` conflict left `Reset` disabled (`!v.dirty`). | upheld | Enabled outer `Reset` whenever `v.dirty || v.conflict || Boolean(v.deleteConfirm)` in Spec §4 and added test in Spec §7. |
| mechanics | major | Active-theme edit save with outer Mode draft left stale `v.draft.accent`. | upheld | Eliminated by Decision #10 (creator only opens from a clean saved state). |
| mechanics | major | `Load latest & retry` could leave outer draft pointing to a deleted theme. | upheld | Eliminated by Decision #10 (no unsaved outer draft exists while creator is open). |
| mechanics | major | `.theme-low-contrast` swapped `--ink` but labels still inherited `body`'s unreadable computed `color` on all-black Dark palette. | upheld | Added explicit `color: var(--ink);` on `.theme-box.theme-low-contrast` and explicit `color`/`background` on `.theme-creator-preview` in Spec §4; added all-black + all-white tests in Spec §7. |
| mechanics | minor | All-preset check lacked pass threshold (Forest Light `--dim` 4.48:1). | upheld | Fixed with `accessible()` floors in Spec §2 and explicit thresholds in Spec §7. |
| mechanics | minor | Opening `Edit` on an inactive theme must paint its preview immediately before the first edit. | upheld | Required immediate `wcTheme.preview()` on creator open in Spec §4 and test in Spec §7. |
| mechanics | minor | Rare path: unpaired UTF-16 surrogates in 24 max-length names reach ~11.7 KiB (still under 32 KiB). | accepted-risk | Recorded in Accepted Risks (`review-round-3`). |

### Round 4 — 2026-11-29

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 3:**
- Spec §2: added `accessible()` readability floors (4.5:1 for `--ink-2`/`--dim`, 3.0:1 for `--idle`) in `deriveSurfaces`.
- Decision #10/#11 & Spec §4: simplified outer-preview interaction by disabling `+ New theme`, `Edit`, and `Delete` while the outer Theme card has an unsaved preview (`Save or reset your preview first.`), removing `v.hadOuterDirty` and cross-draft rebasing; enabled outer `Reset` whenever `v.dirty || v.conflict || Boolean(v.deleteConfirm)`; required immediate `wcTheme.preview()` when opening creator; added explicit `color: var(--ink);` on `.theme-box.theme-low-contrast` and explicit `color`/`background` on `.theme-creator-preview`.
- Spec §7: replaced vague preset-closeness wording with explicit 4.5:1 / 3.0:1 contrast checks across all 12 built-in preset/polarity pairs, added all-black + all-white Dark low-contrast tests, clean-visit delete `409` + `Reset` test, and immediate inactive-Edit preview test.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Starting from a built-in preset and saving unchanged shifts muted text hues (`--dim`, `--ink-2`, `--idle`) 8–30 RGB units toward neutral. | accepted-risk | Recorded in Accepted Risks (`review-round-4`): continuous derivation from 5 core colors with readability floors avoids discontinuous snaps on edits. |
| mechanics | major | `accessible()` searched lightness in one direction only (`dark ? +1 : -1`), failing on a light background in Dark mode (`bg:#fff, panel:#fff, ink:#767676`). | upheld | Replaced with bidirectional `accessibleText(color, surfaces, floor, bg, fallback)` in Spec §2 and added the light-in-dark unit test in Spec §7. |
| mechanics | major | Outer Mode/preset/Accent controls remained enabled while `v.deleteConfirm` was open. | upheld | Disabled all outer Theme card controls while `v.deleteConfirm` is open (keeping only `Confirm delete`, `Cancel`, and `Reset` enabled) in Spec §4 and added test in Spec §7. |
| mechanics | major | Creator fields and `Cancel` remained enabled while a `PUT /settings/theme` save was pending (`v.saving`). | upheld | Disabled every control inside `.theme-box` (including creator inputs and `Cancel`) while `v.saving` is true in Spec §4 and added test in Spec §7. |

### Round 5 — 2026-11-29

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 4:**
- Spec §2 & §7: replaced single-direction `accessible()` in `deriveSurfaces` with bidirectional `accessibleText(color, surfaces, floor, bg, fallback)` and added a light-in-dark custom palette unit test.
- Spec §4 & §7: disabled all outer Theme card controls while `v.deleteConfirm` is open; disabled every control inside `.theme-box` (including creator inputs and `Cancel`) while `v.saving` is true; added tests for both.
- Accepted Risks: recorded muted-text hue drift from hand-tuned built-in preset muted shades (`review-round-4`).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Custom accent/graph tokens still used one-direction `accessible()`, falling back to plain `--ink` on light-in-dark custom themes. | upheld | Enabled bidirectional search in `accessible(..., bidirectional)` when `CUSTOM_ID_RE.test(presetId)` (preserving built-in presets unchanged) in Spec §2 and added accent/graph checks to Spec §7. |
| mechanics | major | Custom accent/graph text failed 4.5:1 on white-Dark fixture with `#aaaaaa` accent due to one-direction `accessible()`. | upheld | Fixed together with intent major via bidirectional `accessible()` for custom themes in Spec §2 and verified in Spec §7. |
| mechanics | major | `Load latest & retry` could silently replace an edit to the same theme from another tab. | upheld | Added explicit `conflictNotice` in `Load latest & retry` when the target entry changed in another tab before Collin clicks `Save theme` in Spec §4 and added test in Spec §7. |
| mechanics | minor | White-Dark fixture passed on primary direction; needed reverse-pass fixture (`bg:#b0b0b0, panel:#b0b0b0, ink:#454545, line:#cccccc` in Dark mode). | upheld | Added reverse-pass fixture to Spec §7. |
| mechanics | minor | Held delete `PUT` pending lock and non-409 failure unlock were unspecified/untested. | upheld | Added non-409 delete failure recovery in Spec §4 and held-delete-PUT lock/failure test in Spec §7. |

### Round 6 — 2026-11-29

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 5:**
- Spec §2 & §7: enabled bidirectional `accessible()` search for custom themes in `deriveAccent`/`buildGraphVars` (preserving built-in presets unchanged), added reverse-pass fixture (`bg:#b0b0b0, panel:#b0b0b0, ink:#454545, line:#cccccc` in Dark mode) and white-Dark accent/graph contrast checks.
- Spec §4 & §7: added explicit `conflictNotice` in `Load latest & retry` when another tab edited the same theme; specified non-409 delete failure re-enables confirmation controls; added tests for both and for held delete `PUT` lock.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Custom light-in-dark palette used dark `status[resolvedMode]` tokens on white bg (`--bad-text` 2.27:1). | upheld | Computed `semanticMode = luminance(core.bg) < 0.5 ? 'dark' : 'light'` for custom themes in Spec §2 and added check in Spec §7. |
| mechanics | major | `Load latest & retry` on `create` when another tab simultaneously filled the 24-theme cap gets `400`. | accepted-risk | Rare path (`realism.md`): recorded in Accepted Risks (`review-round-6`); draft stays open with inline error. |
| mechanics | major | After `409` + `Load latest & retry` in `edit` mode, concurrent same-theme accent + outer-override edit across two tabs may clear outer override. | accepted-risk | Rare path (`realism.md`): recorded in Accepted Risks (`review-round-6`). |
| mechanics | minor | White-Dark fixture used grayscale `#aaaaaa` accent and checked `--graph-child-text` instead of `--graph-child-stroke`. | upheld | Switched fixture accent to chromatic `#7aa8d9` and asserted `--graph-child-stroke` >= 3.0:1 and distinct from `--ink` in Spec §7. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Hub storage, validation & API (Spec §1, API.md) | `viewer/app/theme.js`, `viewer/app/settings.js`, `viewer/app/API.md` | standard / gpt-6.1-terra | `wc-d94ac9388a7b-worker` | `node --test viewer/test/theme.test.js && node --test machine/test/name-guard.test.js` | done |
| T2 | Palette derivation & client theme controller (Spec §2, §3) | `viewer/pages/theme-palette.js`, `viewer/pages/theme.js` | standard / gpt-6.1-terra | `wc-d94ac9388a7b-worker-2` | `node --test viewer/test/theme.test.js && node --test machine/test/name-guard.test.js` | done |
| T3 | Settings → You UI, styles & router update (Spec §4, §6) | `viewer/pages/theme-editor.js`, `viewer/pages/settings.css`, `viewer/AGENTS.md` | standard / claude-sonnet-5-5 | `wc-d94ac9388a7b-worker-3` | `npm --prefix viewer run test:browser -- theme-editor.spec.js theme-rendering.spec.js && node --test machine/test/name-guard.test.js` | done |
| T4 | Node unit tests for hub API & palette derivation (Spec §7.1) | `viewer/test/theme.test.js` | standard / gpt-6.1-terra | `wc-d94ac9388a7b-worker-4` | `node --test viewer/test/theme.test.js` | done |
| T5 | Browser tests for creator UI & pre-paint/sync rendering (Spec §7.2, §7.3) | `viewer/test/theme-editor.spec.js`, `viewer/test/theme-rendering.spec.js` | standard / gpt-6.1-terra | `wc-d94ac9388a7b-worker-6` | `npm --prefix viewer run test:browser -- theme-editor.spec.js theme-rendering.spec.js && npm --prefix viewer run test:browser -- browser.spec.js` | done |

## Log

- 2026-11-29: IDEA.md confirmed (`thorough` mode). Overlap check (`wc.js session leads`) found no overlapping active threads. Designer started for Settings → You custom theme creator mockups.
- 2026-11-29: Q1–Q3 settled and mockups agreed (`theme-creator-desktop.html`, `theme-creator-phone.html`). Designer stopped. Second overlap check (`wc.js session leads`) found no overlapping active threads. Spec finalized and set to `ready-for-review`.
- 2026-11-29: Round 1 review complete (15 findings: 3 blocking, 5 major, 7 minor). All 15 upheld and fixed in Spec. Starting Round 2.
- 2026-11-29: Round 2 review complete (11 findings: 0 blocking, 5 major, 6 minor). All 11 upheld and fixed in Spec. Starting Round 3.
- 2026-11-29: Round 3 review complete (9 counted findings: 0 blocking, 5 major, 4 minor; 1 rare-path accepted risk). All 9 upheld and fixed in Spec (including Decision #10 simplification). Review budget (3 rounds) reached; posting `needs` card before starting Round 4.
- 2026-11-29: Collin confirmed Decision #11 (simple flow + readability safeguards), resetting review budget. Round 4 review complete (4 findings: 0 blocking, 3 major upheld and fixed, 1 minor recorded as accepted risk). Starting Round 5.
- 2026-11-29: Round 5 review complete (5 findings: 0 blocking, 3 major, 2 minor). All 5 upheld and fixed in Spec. Starting Round 6.
- 2026-11-29: Round 6 review CLEAN (0 blocking, 0 upheld majors; 2 rare-path accepted risks recorded; 2 minor findings upheld and fixed). Added Mermaid flow diagram, ran Ready check (`wc.js session list` ok, `codex/preflight.sh` fresh with 109h remaining), set `status: approved`, and posting approval card.
- 2026-11-29 — Choice: T1, viewer/app/theme.js: used `JSON.stringify` for `custom` array deep-equality check and a `keysAre` helper for exact key validation.
- 2026-11-29 — T1 accepted (band: scout): Hub storage, validation, 32 KiB PUT limit, 4/5-key payloads, and API.md updated; `name-guard.test.js` passed (legacy `theme.test.js:80` assertion without `custom` will be updated in T4).
- 2026-11-29 — T2 accepted (band: scout): Custom palette derivation, bidirectional accessibility, contrast helpers, `localStorage` full-metadata cache, OS scheme notify, and preview support; both `theme.test.js` and `name-guard.test.js` passed.
- 2026-11-29 — Choice: T4, viewer/test/theme.test.js: split new custom-theme API tests into a separate test block while updating legacy test assertions for `custom: []` and 32 KiB limit.
- 2026-11-29 — T4 accepted (band: scout): Expanded `viewer/test/theme.test.js` to 11 passing tests covering normalization, 32 KiB / 413, 24-theme cap, 4/5-key PUTs, deriveSurfaces exact refs & contrast matrices, bidirectional custom accent/graph derivation, extractCoreColors, evaluateCustomContrast, and custom resolveTheme.
- 2026-11-29 — Choice: T3, viewer/pages/theme-editor.js & settings.css: outer Save button reads `Save` while creator is open and `Save theme` otherwise; outer save sends 4-key payload; clicking already-saved unoverridden custom tile is a no-op; tile select and Edit/Delete are sibling buttons; `+ New theme`/`Edit`/`Delete` stay disabled after delete 409 conflict until Reset; new theme starts from saved preset with empty name; `Load latest & retry` rebases outer draft and shows `Keep current colors` after deleted-elsewhere retry; Enter in name field saves; opening creator scrolls into view; `.theme-low-contrast` also overrides `--good-text`/`--warn`/`--bad`/`--bad-text`; preview strip Accent button is a non-button `<span>`; color inputs fill their swatch; hidden-variant hex errors disable `Save theme` without an extra visible-variant hint; synthetic `custom-preview` single-entry payload used for creator live preview; contrast ratios floor-rounded to 1 decimal; edit-mode accent-change comparison uses latest saved revision at retry.
- 2026-11-29 — T3 accepted (band: bigger-scout): Implemented Settings → You custom theme creator, saved tiles, delete confirmation, `.theme-low-contrast` safeguard, responsive desktop/phone layout, and `viewer/AGENTS.md` updates. Desktop (`1280×900`) and phone (`390×844`) screenshots posted as `image` cards; `theme-rendering.spec.js` (46/46) and `name-guard.test.js` passed (stale `theme-editor.spec.js` assertions owned by T5).
- 2026-11-29 — T5 attempt 1 (`wc-d94ac9388a7b-worker-5`) stopped under fails-twice guardrail on strict-mode locator collisions (`Dark` and `Edit` without `{ exact: true }`); sharpened brief with exact locator guidance and create-mode 409 coverage and dispatched fresh attempt 2 (`wc-d94ac9388a7b-worker-6`).
- 2026-11-29 — Choice: T5, viewer/test/theme-editor.spec.js & theme-rendering.spec.js: seeded a `sample` custom palette for edit/delete/conflict/system tests; combined create/variant/low-contrast/held-save into one test; scoped low-contrast computed contrast check to `.theme-field-label`, `.theme-contrast`, `Cancel`, and `Reset`; spot-checked outer control locking (`Dark` mode + `+ New theme`); exercised creator `Reset` on a second edit after conflict retry; tested creator layout in `create` mode using `scrollWidth <= clientWidth`; tested `system` OS flip from a saved `system` custom theme dirtied with `'#12'`; drove cross-tab sync via settings API + `refresh()` in a same-context second tab.
- 2026-11-29 — T5 accepted (band: bigger-scout): Expanded `viewer/test/theme-editor.spec.js` and `viewer/test/theme-rendering.spec.js`; all 106 Chromium & Firefox tests pass (`theme-editor.spec.js` + `theme-rendering.spec.js`), plus `browser.spec.js` (122/122) passed. Moving to `status: verifying`.
- 2026-11-29 — Verification attempt 1: Claude verifier (`claude-opus-5-5`) PASS; GPT verifier (`gpt-6.2-sol`) FAIL with 5 GAP lines. 1 rare path (tampered `localStorage` comma key) recorded in Accepted Risks (`verification-1`); 3 distinct gaps routed to `REMEDIATION-1.md` (`R1-1` API 409-before-400 check, `R1-2` WCAG luminance midpoint for `semanticMode`, `R1-3` desktop/phone creator vertical spacing polish).
- 2026-11-29 — R1-1 accepted (band: scout): Checked `body.revision !== current.revision` (409) before 4-key preset membership (400) in `viewer/app/theme.js` with regression test in `viewer/test/theme.test.js` (12/12 pass).
- 2026-11-29 — Choice: R1-3, viewer/pages/settings.css: tightened desktop `.theme-row` padding (`12px` -> `7px`) and scoped shorter `.theme-resets` links above `700px` to preserve phone touch targets; reduced phone `.theme-variants` to `136px` and `.theme-palette-head .hint` to `11px` while leaving phone picker gaps unchanged.
- 2026-11-29 — R1-3 accepted (band: scout): Desktop Cancel/Save sit 50px higher (within 1px of desktop mockup) and phone Palette hint fits on one line with preview strip within 3px of phone mockup; 56/56 `theme-editor.spec.js` pass and before/after screenshots posted.
- 2026-11-29 — R1-2 accepted (band: scout): Updated custom `semanticMode` in `viewer/pages/theme-palette.js` to use WCAG midpoint (`<= 0.179`) plus `accessibleText` 4.5:1 floor on custom `--good-text`, `--warn`, and `--bad-text`, with regression test in `viewer/test/theme.test.js` (13/13 pass). Starting verification attempt 2.
- 2026-11-29 — Verification attempt 2 (`744b6925`): Claude verifier (`claude-opus-5-5`) PASS; GPT verifier (`gpt-6.2-sol`) confirmed all 3 Remediation 1 fixes and all 4 validation suites passed, raising 1 rare-path paradoxical Light palette and 3 pre-existing untouched Theme card layout differences (all recorded in Accepted Risks `verification-2`). Added Decision #12 for R1-2 `semanticMode` threshold. Merged gap list is empty -> PASS.

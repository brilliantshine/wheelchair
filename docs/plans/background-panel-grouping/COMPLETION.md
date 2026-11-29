---
slug: background-panel-grouping
date: 2026-11-28
implemented-by: standard / claude-sonnet-5-5 (T1, T2, R1)
verified-by:
  - round: 1
    lane: gpt / gpt-6.2-sol
    checks: standard / claude-sonnet-5-5
  - round: 2
    lane: gpt / gpt-6.2-sol
    checks: standard / claude-sonnet-5-5
---

# Completion Report — Group background panels on Settings and New thread

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| §1 Settings `.cat-lead-group` wrapping `.cat-head` + first `.block` (leaving `.cat-head` outside `.block`) | this run | `viewer/pages/settings.js:3500-3507`, `viewer/pages/settings.css:10,314-322` | `viewer/test/background-settings-surfaces.spec.js` (desktop & phone, Chromium & Firefox) |
| §1 `holdPlace()` scroll-anchor fallback through `.cat-lead-group` | this run | `viewer/pages/settings.js:3467` | `viewer/test/app-settings-hold.spec.js:223-247` |
| §1 Agent behavior `.tpl` negative-margin reset & removal of nested `.tpl-list`/`.tpl-edit` outer `--bg` | this run | `viewer/pages/settings.css:324`, `viewer/pages/background.css` (removed old rule) | `viewer/test/background-settings-surfaces.spec.js:190-200` |
| §1 Per-section surface owners across all 9 Settings tabs (You, AI providers, Usage & balancing, Models, Assistant & project leads, Threads, Agent behavior, Project tools, Shared tools) with transparent `.settings .panel`, `.pt`, `.pt-view` | this run | `viewer/pages/settings.css:314-326`, `viewer/pages/project-tools.js:147-155`, `viewer/pages/settings.css:230,263` | `viewer/test/background-settings-surfaces.spec.js:44-204` |
| §1 Project tools `.pt-head-group` + `.pt-view > :not(:empty)` and Shared tools empty status hidden | this run | `viewer/pages/project-tools.js:147-155`, `viewer/pages/settings.css:230,263,314-319` | `viewer/test/background-settings-surfaces.spec.js:142-151`, `viewer/test/app-project-tools.spec.js` |
| §1 Phone Settings `.cat-root` single panel + `.back` surfaced | this run | `viewer/pages/settings.css:314-319,325-326` | `viewer/test/background-settings-surfaces.spec.js:154-204`, `viewer/test/background-rendering.spec.js:451-466` |
| §1 CSS & comment cleanup (remove dead `.panel > :is(...)`, consolidate duplicate Settings rules, update 8->9 categories comment) | this run | `viewer/pages/background.css` (removed dead & duplicate Settings blocks), `viewer/pages/settings.js:3` | `viewer/test/background-settings-surfaces.spec.js`, `viewer/test/app-settings.spec.js` |
| §2 New thread `#new-form > h1` inside `#new-form`, centered under `.background-active`, `#new-form` and `.saved` separate opaque blocks (`14px 16px`/`14px` desktop, `12px` phone), plain mode left-aligned | this run | `viewer/pages/new.html:16-17`, `viewer/pages/new.css:3`, `viewer/pages/background.css:5-7,13-15` | `viewer/test/background-rendering.spec.js:253-284`, `viewer/test/app-new-thread.spec.js` |
| §3 Agents `.agents-top` (`.agents-header` + unchanged `.agents-toolbar` with all 4 controls including `100%` Full size), empty/unreachable surfaces, 2px high-contrast desktop & phone tree connectors + 3px question path | this run | `viewer/pages/agents.js:164,170,204-207`, `viewer/pages/views.css:129-136`, `viewer/pages/background.css:28-52` | `viewer/test/background-rendering.spec.js:329-449`, `viewer/test/app-views.spec.js` |
| §4 Features `.v-features` class, `#needs.v-needs` and `.v-features` grouped panels, transparent `.home-main`, `.v-group.empty .stage-head` opaque on desktop and hidden on phone | this run | `viewer/pages/features.html:29`, `viewer/pages/background.css:19-25,68-69` | `viewer/test/background-rendering.spec.js:286-327`, `viewer/test/app-views.spec.js` |
| §5 Edge cases: dark & light themes, `scrollWidth <= innerWidth` at desktop and phone, opaque surface owners & `opacity === 1` ancestors, transparent gutters, image removal restoring plain layout | this run | All CSS uses theme tokens (`var(--bg)`, `var(--ink-2)`, `var(--line)`, `var(--panel-3)`) | `viewer/test/background-rendering.spec.js`, `viewer/test/background-settings-surfaces.spec.js`, `viewer/test/background-editor.spec.js` |
| §7 Updated Playwright specs (`background-rendering.spec.js`, `background-settings-surfaces.spec.js`, `app-settings-hold.spec.js`) + `name-guard.test.js` | this run | `viewer/test/background-rendering.spec.js`, `viewer/test/background-settings-surfaces.spec.js`, `viewer/test/app-settings-hold.spec.js` | All 10 targeted Playwright specs (Chromium + Firefox) & `machine/test/name-guard.test.js` |

## Deviations from plan

1. **Agents `.agents-top` wrapping near 900px (`viewer/pages/background.css:34-39`):** Spec §3 described a side-by-side row with `width: fit-content` on `.agents-header`. Testing Check Once Built #1 near the 900px desktop breakpoint showed the Agents center column is ~250px wide (between the 270px sidebar and 380px detail panel), so a strict non-wrapping row overflowed horizontally (toolbar right edge 591px vs column 520px). `.agents-top` now wraps (`flex-wrap: wrap`) with `.agents-header` using `flex: 1 1 220px; width: auto; max-width: max-content;` and `.agents-toolbar` wrapping when narrow, so header and toolbar sit side-by-side at 1280px and wrap cleanly without overflow at 900px.
2. **Features desktop stage-column boxes (`viewer/pages/background.css:20-25`):** Under `.background-active` on desktop (`>= 900px`), `.v-group` columns also receive `var(--panel-3)` bordered rounded surfaces (`minmax(125px)` grid, 24px `.home-main` gap, 14px `.section-head` margin) to match the agreed `features-desktop.html` mockup.
3. **Settings sidebar (`viewer/pages/background.css:8-10`):** Left on per-link `--panel` / `--panel-2` backgrounds rather than converting to the mockup's full-height solid sidebar, because Spec §1 does not specify changing the sidebar.

## Routers

None — this change moved no ownership and no router named a file it touched.

## Validation evidence

Targeted validation re-run independently by sub-lead on merged T1+T2 code:

`node --test machine/test/name-guard.test.js`
```text
✔ detector recognizes name checks across lines (5.019899ms)
✔ tool names do not dispatch outside connectors (197.997729ms)
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 252.642681
```

`npm --prefix viewer run test:browser -- background-rendering.spec.js background-settings-surfaces.spec.js background-editor.spec.js app-settings-hold.spec.js app-settings.spec.js app-views.spec.js app-new-thread.spec.js app-project-tools.spec.js app-harnesses.spec.js app-accounts.spec.js`
```text
Running 770 tests using 2 workers
...
  31 skipped
  739 passed (10.4m)
```

Build screenshots posted as `image` cards comparing against all 5 agreed mockups:
- `t1-settings-ai-providers.png` vs `settings-ai-providers-desktop` (1280×800)
- `t2-new-thread-desktop.png` vs `new-thread-desktop` (1000×820)
- `t2-new-thread-phone.png` vs `new-thread-phone` (390×844)
- `t2-agents-desktop.png` vs `agents-desktop` (1280×800)
- `t2-features-desktop.png` vs `features-desktop` (1280×800)

## Known gaps / residual risks

- At 900px desktop width, the Agents tree itself is narrow and clipped inside the existing three-column layout (270px sidebar + 380px side panel); pre-existing layout behavior, untouched by this change.

## Remediation rounds

### Remediation 1 (after Verification Attempt 1 on `84dfc821`)

- **Verifier:** `gpt-6.2-sol` (`wc-0a59ff683569-verifier`). Check Once Built #1 passed (900px & 920px, Chromium & Firefox); all 739 targeted browser tests and 2 `name-guard.test.js` tests passed; starter `full-run.sh` passed 8/8 suites on `84dfc821`.
- **Remediated gap (R1, `claude-sonnet-5-5`, commit `f1d16c09`):**
  - `viewer/pages/settings.css:327-328`: added `.background-active .settings .block[data-block="background"] > .stale-banner { background-color: var(--bg); }` so the Background stale banner uses `var(--bg)` over a custom background image (matching Spec §1), while keeping plain-mode `--warn-bg` untouched and keeping `.stale-banner` a direct child of `.block[data-block="background"]`.
  - `viewer/test/background-editor.spec.js:74-85`: added regression assertion checking that the visible stale banner over a custom background has computed `backgroundColor` equal to the resolved opaque `--bg` token (verified to fail without the CSS line, then pass with it).
- **Out-of-scope mockup-placeholder differences ruled not gaps by lead:** Settings sidebar per-link `--panel` rules (Spec §1 intentionally left sidebar unchanged), Accounts y-offset (5 real harness rows + update notice), New thread desktop/phone height (existing Verification/Attach fields & hints), Agents 380px detail pane, and Features 952px Needs you card width.
- **Validation re-run by sub-lead on `f1d16c09`:**
  - `node --test machine/test/name-guard.test.js`: exit 0 (`2 pass, 0 fail`)
  - `npm --prefix viewer run test:browser -- background-settings-surfaces.spec.js background-editor.spec.js`: exit 0 (`28 passed (19.5s)`)

### Verification Attempt 2 (PASS on `49e0f59d077a7b6a2a93eb60d9f8d08e793c3a54`)

- **Verifier:** `gpt-6.2-sol` (`wc-0a59ff683569-verifier-2`), `VERDICT: PASS`.
- Confirmed Remediation 1 (two-tab `.stale-banner` uses opaque `--bg` in both themes over a background, `--warn-bg` in plain mode, direct child of `.block[data-block="background"]`).
- Confirmed Check Once Built #1 at 900px and 920px in Chromium and Firefox (SVG path segments aligned within 0.01px after Fit and poll redraw).
- All 5 mockup comparisons passed for the agreed scope; all 10 targeted browser specs (739 passed, 31 skipped) and `name-guard.test.js` (2 passed) passed.
- **Full run (`bash test-support/full-run.sh` on `49e0f59d077a7b6a2a93eb60d9f8d08e793c3a54`, `summary.txt`):**

```text
commit 49e0f59d077a7b6a2a93eb60d9f8d08e793c3a54
suite viewer-browser exit 0 seconds 592
suite viewer-node exit 0 seconds 143
suite machine exit 0 seconds 141
suite test-support exit 0 seconds 28
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 25
suite install exit 0 seconds 65
suite sudo-helper exit 0 seconds 11
```

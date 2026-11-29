---
slug: projects-page
date: 2026-11-28
implemented-by: claude / standard (claude-sonnet-5-5), gpt / light (gpt-6-luna), gpt / standard (gpt-6.1-terra)
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: claude / standard (claude-sonnet-5-5), gpt / light (gpt-6-luna), gpt / standard (gpt-6.1-terra)
  - round: 1
    lane: gpt / gpt-6.2-sol
    checks: claude / standard (claude-sonnet-5-5), gpt / light (gpt-6-luna), gpt / standard (gpt-6.1-terra)
  - round: 2
    lane: gpt / gpt-6.2-sol
    checks: claude / standard (claude-sonnet-5-5), gpt / light (gpt-6-luna), gpt / standard (gpt-6.1-terra)
---

# Completion Report — Rework Features into Projects

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| §1.1 Server routing: add `'projects'` to `APP_PAGES`, keep `'features'` with 302 redirect preserving `url.search` & `cache-control: no-store` after auth check, remove `features.html`/`features.js` | this run | `viewer/server.js:9,1710,1778`; deleted `viewer/pages/features.html`, `viewer/pages/features.js` | `viewer/test/app-views.spec.js:626-641` (401 unauthenticated, 302 + Location + `no-store` + browser navigation) |
| §1.2 Top navigation: rename Features to Projects, point brand and Needs badge to `/wheelchair/app/projects`, keep `GET /features` backend endpoint | this run | `viewer/pages/nav.js:31,52,94` | `viewer/test/app-ui.spec.js`, `viewer/test/app-settings.spec.js`, `viewer/test/app-features.test.js` |
| §1.3 Settings `#tools` redirect to `/wheelchair/app/projects?from=tools` on initial load and `hashchange` | this run | `viewer/pages/settings.js:3465` | `viewer/test/app-settings.spec.js:2233` |
| §1.4 New thread verification link (`Project verification settings` → `/wheelchair/app/projects?machine=...&project=...&tab=settings` or `/wheelchair/app/projects`) and copy (`on Projects`) | this run | `viewer/pages/new.html:35,42`, `viewer/pages/new.js:81-84` | `viewer/test/app-new-thread.spec.js:369` |
| §2.1 Projects page shell (`projects.html`): title `Projects`, `data-current="projects"`, theme/background/app/views/settings CSS + nav/project-tools/projects JS | this run | `viewer/pages/projects.html:1-80` | `viewer/test/app-views.spec.js`, `viewer/test/theme-rendering.spec.js`, `viewer/test/background-rendering.spec.js` |
| §2.2 Canonical `'hub'` machine key vs friendly display name; exact path preservation without trailing-slash trimming | this run | `viewer/pages/projects.js:29,64-65,104,108-113,512-514,541-545` | `viewer/test/app-views.spec.js:654`, `viewer/test/app-verification-options.spec.js:52` |
| §2.2 Live 5s poll via `wcPoller`, `/settings/revision` check, per-endpoint sequence counters (`features`, `threads`, `sessions`), failed `/sessions` retention, `settings_revision` ordering, authoritative `/settings.saved_dirs` | this run | `viewer/pages/projects.js:483-582,625-631,661` | `viewer/test/app-views.spec.js:726` |
| §2.2 Reachable-only discovery (`GET /new-thread?machine=...`), empty-list `'hub'` fallback only, per-machine `discoverySeq`, replace `found`/`previous`, disconnect cache clear, `default_project_folder` refresh, 60s refresh, 30s failure/`found_error` backoff | this run | `viewer/pages/projects.js:18-19,586-623,630` | `viewer/test/app-views.spec.js:654,670,690` |
| §2.2 Catalog deduplication, active/needs counts (unmatched `/features` visible in All projects), desktop + phone disambiguation (machine name across machines, full exact path on same-machine collisions), deterministic sorting, All projects needs warning, Machines section | this run | `viewer/pages/projects.js:106-165,178-239` | `viewer/test/app-views.spec.js:654`, `viewer/test/app-ui.spec.js:240-241` |
| §2.3 URL state (`?machine=&project=&tab=`, `?from=tools` dismissible notice + strip), alias resolution before mounting Project tools, never auto-fallback to All projects | this run | `viewer/pages/projects.js:50-95,127-128,524-533,653-655` | `viewer/test/app-views.spec.js:654,670`, `viewer/test/app-settings.spec.js:2233` |
| §2.4 All projects view (no tab bar, combined Needs you + 6 stage columns with `DONE_SHOWN = 3`) | this run | `viewer/pages/projects.js:259-364` | `viewer/test/app-views.spec.js:27,44` |
| §2.5 Selected project header, Work / Settings tabs (`tablist`/`tab`/`tabpanel`), Work tab filtering & empty state | this run | `viewer/pages/projects.html:36-55`, `viewer/pages/projects.js:259-364` | `viewer/test/app-views.spec.js:670`, `viewer/test/app-project-tools.spec.js:1603` |
| §2.5 Settings tab — Verification default (authoritative copy, 3-line legend, shared-scope hint, serialized per-path save queue, rollback on failure, `inFlightVerificationWrites` + `writeGen` poll guard) | this run | `viewer/pages/projects.html:56-76`, `viewer/pages/projects.js:368-432,565-576` | `viewer/test/app-verification-options.spec.js:52,329,347` |
| §2.5 Settings tab — Project tools mount (`onBusyChange` save lock disabling sidebar + phone selector while allowing Work ↔ Settings, preserving mounted host across tabs and polls, `destroy()` on project switch / All projects) | this run | `viewer/pages/projects.js:78-95,189,217,438-461,635-641` | `viewer/test/app-project-tools.spec.js:1592-1645`, `viewer/test/app-views.spec.js:670` |
| §2.6 Responsive layout: 601–899px stacked sidebar preserved; `<= 600px` hidden sidebar + compact phone selector with no horizontal overflow | this run | `viewer/pages/projects.html:26-30`, `viewer/pages/views.css:89-96,143-170` | `viewer/test/app-views.spec.js:643`, `viewer/test/app-project-tools.spec.js` (Chromium + Firefox) |
| §3 Bound mode in `viewer/pages/project-tools.js` (`{ machine, path, onBusyChange }`, `h2` + short lede, no `.pt-picker`, immediate `readProject()`, Retry on failed initial read, `onBusyChange` transitions, per-tool `Runs on Windows` preserved, `{ destroy() }` cleanup + `!destroyed` + scoped `.pt` root, unbound fallback) | this run | `viewer/pages/project-tools.js:3-7,127-186,236-279,315-379,492,560,913,933-941,1074,1131-1149` | `viewer/test/app-project-tools.test.js`, `viewer/test/app-project-tools-card.test.js`, `viewer/test/app-project-tools.spec.js:1592-1645` (including Check Once Built #1) |
| §4 Global Settings cleanup: remove Verification defaults from Threads and Project tools category + script tag from Settings; keep Tool steps, auto-merge, delete branch, default folder, Shared tools | this run | `viewer/pages/settings.js`, `viewer/pages/settings.html` | `viewer/test/app-settings.spec.js:28,78`, `viewer/test/app-settings.test.js`, `viewer/test/app-shared-tools-setting.test.js` |
| §6 Documentation, protocol, and router updates (`API.md`, `viewer/AGENTS.md`, `protocol/app/assistant.md`, `README.md`) | this run | `viewer/app/API.md`, `viewer/AGENTS.md`, `protocol/app/assistant.md`, `README.md` | `machine/test/name-guard.test.js` |
| §7 Test updates, `app-project-tools.spec.js` in `viewer/test/firefox-specs.js`, targeted Node + Playwright validation | this run | `viewer/test/firefox-specs.js:5`, `viewer/test/app-*.spec.js`, `viewer/test/theme-rendering.spec.js`, `viewer/test/background-rendering.spec.js` | Targeted Node (72 pass) + Playwright (669 pass, 36 skipped, 0 fail across Chromium & Firefox) |

## Deviations from plan

None.

## Routers

- `viewer/AGENTS.md`: updated `pages/project-tools.js` (owned by the Projects page's Settings tab rather than Settings) and `pages/` (`projects.html`/`projects.js` replace `features.html`/`features.js`, noting `/wheelchair/app/features` redirects to `/wheelchair/app/projects`). No other routers needed changes.

## Validation evidence

### Targeted Node tests (re-run by sub-lead)
```text
$ node --test machine/test/name-guard.test.js viewer/test/app-features.test.js viewer/test/app-settings.test.js viewer/test/app-verification-options.test.js viewer/test/app-project-tools.test.js viewer/test/app-project-tools-card.test.js viewer/test/app-shared-tools-setting.test.js
ℹ tests 72
ℹ suites 0
ℹ pass 72
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 18323.283953
```

### Targeted Playwright browser tests (Chromium + Firefox, Spec §7)
```text
$ npx --prefix viewer playwright test --config=viewer/playwright.config.js viewer/test/app-views.spec.js viewer/test/app-verification-options.spec.js viewer/test/app-project-tools.spec.js viewer/test/app-settings.spec.js viewer/test/app-ui.spec.js viewer/test/pages.spec.js viewer/test/theme-rendering.spec.js viewer/test/background-rendering.spec.js viewer/test/app-new-thread.spec.js
  36 skipped
  669 passed (8.2m)
```
(Spot-checked new `app-views.spec.js` cases independently by sub-lead: `12 passed (17.2s)` across Chromium and Firefox.)

### Built-vs-Mockup screenshots posted as `image` cards
- `/tmp/projects-page-t5/built-settings-desktop.png` vs `mockup-projects-settings-desktop` (1280×800)
- `/tmp/projects-page-t5/built-work-desktop.png` vs `mockup-projects-work-desktop` (1280×800)
- `/tmp/projects-page-t5/built-settings-phone.png` vs `mockup-projects-settings-phone` (390×844)

## Known gaps / residual risks

Accepted Risks from `PLAN.md`:
1. A mistyped or stale hand-edited deep-link URL (`?machine=X&project=/nonexistent`) synthesizes a catalog entry showing a Project tools read error with Retry until the user switches away (rare path, `review-round-5`).
2. A hand-constructed hub-hostname deep link whose initial `/sessions` request fails before a user opens a Project tools draft and `/sessions` later recovers could remount under `'hub'` (rare path, `review-round-6`).
3. Another tab updating `project_verification` whose poll snapshot arrives during a sub-second window of a failing local verification save could advance `lastSettingsRev` while skipping verification reconciliation until the next settings change or reload (rare path, `review-round-6`).

## Remediation rounds

### Remediation 1 (after verification attempt 1 on `8068bc5a`)

- **R1** (`claude / standard`, `claude-sonnet-5-5`, commit `8d5cb50f`):
  - Styled bound Project tools `.lede` as a 12px dim hint matching the approved Settings mockups (`viewer/pages/views.css:84`).
  - Normalized raw-hostname `selection.machine` to `'hub'` upon `/sessions` recovery when `!busy` (`viewer/pages/projects.js:524-533`).
  - Avoided advancing `lastSettingsRev` when `verification` reconciliation is skipped during an active/spanning write, and cleared `lastSettingsRev` on failed save so the next poll reconciles (`viewer/pages/projects.js:420,571-575`).
- **R2** (`gpt / standard`, `gpt-6.1-terra`, commit `e02b9da8`):
  - Replaced removed `tools` category with `shared-tools` in `viewer/test/background-settings-surfaces.spec.js`.
  - Added regression tests for raw-hostname sidebar selection recovery (`viewer/test/app-views.spec.js:755`) and dropped committed verification save reconciliation (`viewer/test/app-verification-options.spec.js`).
  - Validation: `npx --prefix viewer playwright test --config=viewer/playwright.config.js viewer/test/background-settings-surfaces.spec.js viewer/test/app-views.spec.js viewer/test/app-verification-options.spec.js` — `128 passed, 32 skipped, 0 failed` (Chromium + Firefox).

### Full run (`test-support/full-run.sh` on `ccfd97052a87c3fe088bafb221d6a2128e285ef0`)

```text
commit ccfd97052a87c3fe088bafb221d6a2128e285ef0
suite viewer-browser exit 1 seconds 502
suite viewer-node exit 1 seconds 107
suite machine exit 1 seconds 122
suite test-support exit 0 seconds 28
suite sensitivity exit 0 seconds 5
suite codex exit 0 seconds 21
suite install exit 0 seconds 67
suite sudo-helper exit 1 seconds 9
```

All non-zero suite exits were confirmed unrelated to this change:
- **Pre-existing on `origin/main` (`5d097be234b7ed2f93ef31c4885a56813f217434`), reproduced with the exact same test and error (reported to lead):**
  - `sudo-helper/test/install-test.sh` (exit 1 on `5d097be2`)
  - `machine/test/aside-turns.test.js:153` (`'failed' !== 'ok'`)
  - `machine/test/harness-install.test.js:13` (`1 !== 22`)
  - `machine/test/kimi.test.js:166` (`Error: Kimi Code is not installed`, status 409)
  - `viewer/test/app-slug.test.js:44` and `:66` (`[] !== ['new-thing']`)
- **Unrelated Firefox parallel-load flake in `viewer/test/app-settings.spec.js` (reported to lead):**
  - `viewer-browser` passed 1759 tests and timed out only on `app-settings.spec.js:1730` (`Models: tiers, ladders and notices`); re-running that block standalone in Firefox passed 11/11 in 15.0s (`exit 0`). Verifier 1 also confirmed this area flakes on `5d097be2` (`app-settings.spec.js:2039`), and Verifier 3's isolated retries of `:2045` and `:2057` passed (`exit 0`).

### Accepted risks added during verification attempt 2

- Selecting a hostname-keyed hub project from the sidebar during an initial `/sessions` outage and typing an unsaved Project tools draft before `/sessions` recovers remounts under `'hub'` (rare path, `verification-2`).
- Server-committed Quick verification save whose response drops on the wire coinciding with a queued Full click inside the same sub-second window skips the Full write (rare path, `verification-2`).
- Bound-mode Project tools lede keeps Spec §3's `.mcp.json` sentence with 12px dim styling, wrapping to two lines at 390px with 0px horizontal overflow (`verification-2`).

---
slug: project-tools-list
date: 2026-12-01
implemented-by: standard (gpt / gpt-6.1-terra: T1, T2, T3)
verified-by:
  - attempt 1: claude / claude-opus-5-5 (commit 39ab60eb49a8f21e9075b24c3df3ac21c06b8a08, PASS, 0 gaps)
---

# Completion Report — Project tools list in settings

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| §1 Built-in tools registry (`listBuiltinTools`, `getBuiltinTool`, `prepareBuiltinTool`, `unity` descriptor & `prepare` adapter with `fetch.message`) | this run | `machine/lib/builtin-tools.js:3-47` | `node --test machine/test/builtin-tools.test.js` (4/4 pass) |
| §2 `readProjectTools` returns `builtin_tools` in all modes (`tools`, `keys-only`, `unreachable`) and updates `keys-only` notice wording | this run | `machine/lib/project-tools.js:8, 189` | `node --test machine/test/project-tools.test.js` (pass) |
| §2 `machine/service.js` shared `getUnityPrep()`, `POST /v1/project-tools/builtin-prep`, backwards-compatible `POST /v1/project-tools/unity-prep` | this run | `machine/service.js:363-366, 2707-2716` | `node --test machine/test/project-tools-service.test.js` (pass) |
| §2 Hub pass-through allowlist adds `builtin-prep` | this run | `viewer/app/routes.js:86-87` | `node --test viewer/test/app-project-tools.test.js` (pass) |
| §3 Remove one-off Unity button/hint/literals and separate `.pt-folder-tools` section | this run | `viewer/pages/project-tools.js:328-475`, `viewer/pages/settings.css:349-350` | `npm --prefix viewer run test:browser -- app-project-tools.spec.js` (238 pass) |
| §3 Unified `Tools` section (`tools` ok/missing, `unreadable`, `keys-only`, `unreachable`), Actions bar (`Add custom tool`, `Browse wheelchair tools`), Save bar above `Keys on this machine` | this run | `viewer/pages/project-tools.js:328-365, 404-433` | `npm --prefix viewer run test:browser -- app-project-tools.spec.js` |
| §3 Built-in catalog panel (`.pt-catalog`), `matchBuiltin` (`kind`, `args_include`, `command`, `url`), `allocateBuiltinName` (reserving `.mcp.json` keys + folder tool names), `addBuiltin` (busy lock, concurrent custom-form dedupe, repaint without `fetch`, `handleFetch` polling + terminal error fallback, per-item cancellation on `clearView`/`readProject`/`destroy`/`Remove`/`Edit`) | this run | `viewer/pages/project-tools.js:255, 268, 381-475, 699, 832, 889, 1193` | `npm --prefix viewer run test:browser -- app-project-tools.spec.js` |
| §3 Unified active tools list (`paintActiveTools`, folder cards with `This project`/`Shared` badges, Kimi/Pi server warning, `key_missing` suppression, `.mcp.json` cards with `Wheelchair`/`This project` badges, optional `setup` link, loopback-HTTP-only `Runs on Windows`, key-status refresh preserving drafts) | this run | `viewer/pages/project-tools.js:401-418, 621-680, 1029-1046` | `npm --prefix viewer run test:browser -- app-project-tools.spec.js` |
| §3 Responsive catalog and badge styling matching desktop (`1100x900`) and phone (`390x844`) mockups | this run | `viewer/pages/settings.css:677-691` | `npm --prefix viewer run test:browser -- app-project-tools.spec.js` + desktop/phone screenshots |
| §4 Routers (`viewer/AGENTS.md`, `machine/AGENTS.md`) and user guide (`docs/guide/projects-and-tools.md`, `docs/guide/README.md`, plus script-remapped `Source:` lines across `docs/guide/*.md`) | this run | `viewer/AGENTS.md:62`, `machine/AGENTS.md:54-55`, `docs/guide/projects-and-tools.md:17-37`, `docs/guide/README.md:61-62` | `Source:` citation & anchor verification script (219/219 pass, 0 bad) |
| §5 Compatibility (`win-prompt.js`, `folder-tools.js`, `unity-prep` route, existing Unity `.mcp.json` matching) | pre-existing & this run | `machine/lib/win-prompt.js:8`, `machine/lib/builtin-tools.js:14, 24`, `machine/service.js:2707-2710` | `machine/test/unity-prep.test.js`, `machine/test/project-tools-service.test.js`, `viewer/test/app-project-tools.spec.js` |

## Deviations from plan

None.

## Routers

- `viewer/AGENTS.md`: updated `pages/project-tools.js` (line 62) to describe the unified active list of folder tools and `.mcp.json` servers and the browseable built-in wheelchair tools catalog, replacing "the Add MCP for Unity button".
- `machine/AGENTS.md`: added `lib/builtin-tools.js` (line 54) describing the built-in wheelchair tools catalog and `POST /v1/project-tools/builtin-prep` dispatch, and updated `lib/project-tools.js` (line 55) to note `builtin_tools`.

## Validation evidence

### Machine targeted suite (T1)
`node --test machine/test/builtin-tools.test.js machine/test/unity-prep.test.js machine/test/project-tools.test.js machine/test/project-tools-service.test.js machine/test/name-guard.test.js`
```text
exit 0
tests 65, pass 65, fail 0, skipped 0
```

### Viewer unit suite (T1 & T2)
`node --test viewer/test/app-project-tools.test.js viewer/test/app-project-tools-card.test.js`
```text
exit 0
tests 28, pass 28, fail 0, skipped 0
```

### Viewer browser suite (T2, Chromium + Firefox via `viewer/playwright.config.js`)
`npm --prefix viewer run test:browser -- app-project-tools.spec.js`
```text
exit 0
4 skipped (screenshot-only specs gated by WHEELCHAIR_SCREENSHOTS)
238 passed (3.5m)
```
Integration polish re-check after T2 merge:
`npm --prefix viewer run test:browser -- app-project-tools.spec.js -g "prep locks save and repeat add|catalog prepares a preset"`
```text
exit 0
4 passed (12.0s)
```

### Guide `Source:` citations and `README.md` anchors (T3)
Python verification script across `docs/guide/handoffs.md`, `multi-repo.md`, `projects-and-tools.md`, `recipes.md`, `threads.md`, and `README.md`:
```text
exit 0
checked=219 bad=0
```

### Pre-push full run (`bash test-support/full-run.sh /tmp/wc-e40f975e56fb-fullrun-1`)
`summary.txt`:
```text
commit 39ab60eb49a8f21e9075b24c3df3ac21c06b8a08
suite viewer-browser exit 1 seconds 614
suite viewer-node exit 0 seconds 137
suite machine exit 0 seconds 182
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 21
suite install exit 0 seconds 50
suite sudo-helper exit 0 seconds 9
```

`viewer-browser` had 2144 passed, 45 skipped, and 2 Chromium failures, both confirmed pre-existing on `origin/main` at comparison commit `3a10d276493a66dbb81f0eee7b4492fb48aaf7f3` (re-ran `npm --prefix viewer run test:browser -- app-asides.spec.js app-hidden-tabs.spec.js` on both the branch and a detached checkout of `3a10d276493a66dbb81f0eee7b4492fb48aaf7f3`; identical 2 failures / 8 passed with identical errors):
1. `[chromium] › test/app-asides.spec.js:51:1 › archiving makes all aside controls read-only and hides creation controls` — `Test timeout of 30000ms exceeded.` (`Error: page.unrouteAll: Target page, context or browser has been closed` at `app-asides.spec.js:87:15`).
2. `[chromium] › test/app-hidden-tabs.spec.js:79:1 › an aside poll pauses while hidden, and a closed aside is not polled on show` — `Test timeout of 30000ms exceeded.` (`<nav class="col-list" aria-label="Threads">…</nav> intercepts pointer events` clicking `Aside 1 ·` at `app-hidden-tabs.spec.js:94:57`).

## Known gaps / residual risks

- Accepted Risk (Round 1): During a version skew where the viewer updates before a remote machine updates, `builtin_tools` is absent from `/project-tools/read` and the catalog shows "No built-in tools available on this machine." until that machine updates.

## Remediation rounds

(None yet.)

---
slug: remove-project
date: 2026-11-29
implemented-by: standard / gpt-6.1-terra (T1, T1b); standard / claude-sonnet-5-5 (T2)
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra (T1, T1b); standard / claude-sonnet-5-5 (T2)
  - round: 1
    lane: gpt / gpt-6.2-sol
    checks: standard / gpt-6.1-terra (T1, T1b); standard / claude-sonnet-5-5 (T2)
  - round: 2
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra (T1, T1b, R1-1); standard / claude-sonnet-5-5 (T2, R1-2)
  - round: 2
    lane: gpt / gpt-6.2-sol
    checks: standard / gpt-6.1-terra (T1, T1b, R1-1); standard / claude-sonnet-5-5 (T2, R1-2)
---

# Completion Report — Remove a project from Wheelchair

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| §1 Project identity & canonicalization (`canonicalMachine`, `projectKey`, `isDisconnected`, `normalizeProjectPath`) | this run | `viewer/app/settings.js:456-477` | `viewer/test/app-remove-project.test.js` (`canonical identity and normalized disconnected settings`) |
| §2 Persistence (`disconnected_projects` in `defaults()`, `normalize()`, `publicSettings` / `GET /settings`; `projects.json` untouched) | this run | `viewer/app/settings.js:67,372-380,594` | `viewer/test/app-remove-project.test.js` (`canonical identity...`, `settings admission...`, `HTTP removal validates...`) |
| §3 Per-project serialization (`hub.withProject`, `hub.removingProjects`) | this run | `viewer/app/hub.js:49-50,170-176`; `viewer/app/settings.js:467-478` | `viewer/test/app-remove-project.test.js` (`in-flight removal...`, `real Hub removal lock...`) |
| §3 `POST /projects/remove` route, input validation, freshness check (`expected_active_thread_ids`, `expected_live_sessions`, `projectLead.isOn`), Step 1–3, `API.md` | this run | `viewer/app/routes.js:134-137,201-244`; `viewer/app/API.md:37,47,54` | `viewer/test/app-remove-project.test.js` (`removal validates...`, `live count excludes hidden leads...`, `HTTP removal validates...`, `removal stops every matching lead...`, `real Hub removal lock and archive failures...`) |
| §3 Step 1 Project lead stop export, `machineSeen` retry on disconnected, `change(hub, true)` preserving `stop_pending`, `guard`/`ensure`/`message` gates | this run | `viewer/app/project-lead.js:47-56,85-86,118-139,142-175` | `viewer/test/app-remove-project.test.js` (`removal stops every matching lead...`, `real Hub admission gates...`); `viewer/test/project-lead.test.js` |
| §3 & §5 Admission & session-start gates (`createThread`, `createStub`, `restartLead`, `startSession`, `importHandoff`, `undo`) | this run | `viewer/app/threads.js:86-90,122-126,153`; `viewer/app/sessions.js:309`; `viewer/app/handoff-import.js:19-26`; `viewer/app/handoff-ops.js:152-166` | `viewer/test/app-remove-project.test.js` (`real Hub admission gates...`); `viewer/test/app-handoff-import.test.js`; `viewer/test/app-handoff-ops.test.js` |
| §4 `GET /new-thread` filtering (`found` and `previous` by canonical machine) | this run | `viewer/app/routes.js:272-275` | `viewer/test/app-remove-project.test.js` (`HTTP filtering and saved directory reconnect...`); `viewer/test/app-new-thread.test.js` |
| §4 `assistant.visible()` excluding disconnected `project_lead` threads | this run | `viewer/app/assistant.js:9-19` | `viewer/test/app-remove-project.test.js` (`assistant visibility hides only disconnected project leads`) |
| §4 Projects page catalog filtering & cross-tab poll drop | this run | `viewer/pages/projects.js:114-141,598` | `viewer/test/app-remove-project.spec.js` (`a removal made elsewhere drops the open project on the next poll`) |
| §5 Reconnecting via `POST /settings/saved-dirs` (`addSavedDir`) | this run | `viewer/app/routes.js:298-302` | `viewer/test/app-remove-project.test.js` (`HTTP filtering and saved directory reconnect...`); `viewer/test/app-remove-project.spec.js` |
| §6 Dormant data preserved (`projects.json`, `project_verification`, templates, archived threads; no global Settings Disconnected list) | this run | `viewer/app/routes.js:236-241` (only `saved_dirs` and `disconnected_projects` updated) | `viewer/test/app-remove-project.test.js` (`HTTP removal validates, checks freshness, archives and preserves project data`) |
| §7 Projects → Settings Remove section, inline confirmation, accurate Spec §7 copy, in-flight lock, `removeGen`/`writeGen` poll fencing, error handling, desktop & 390×844 phone layout | this run | `viewer/pages/projects.html:78-100`; `viewer/pages/projects.js:65-69,467-566,703-707,796-806`; `viewer/pages/views.css:83-100,118` | `viewer/test/app-remove-project.spec.js` (8 tests × Chromium & Firefox); screenshots compared against `mockup-settings-desktop.html`, `mockup-confirm-desktop.html`, `mockup-confirm-phone.html` |
| §8 Validation & `firefox-specs.js` entry | this run | `viewer/test/firefox-specs.js:30`; `viewer/test/app-remove-project.test.js`; `viewer/test/app-remove-project.spec.js` | All targeted Node, Playwright, and `playwright-projects.test.js` suites pass |

## Deviations from plan

- `viewer/test/firefox-specs.js:30` lists `'app-remove-project.spec.js'` (bare filename) rather than `'test/app-remove-project.spec.js'` as phrased in Spec §8, because `viewer/test/playwright-projects.test.js` enforces bare spec filenames matching every other entry in `firefox-specs.js`.
- The three UI mockups (`mockup-settings-desktop.html`, `mockup-confirm-desktop.html`, `mockup-confirm-phone.html`) used a compact single-line placeholder for existing `#project-tools` (and hid it on phone) to fit the Remove section into one screenshot frame. In the real app, `#project-tools` is an existing out-of-scope component (~900 px tall with Tools, Unity, Save, and Keys on this machine), so placing Remove project below `#project-tools` per Spec §7 requires scrolling to reach it on 1280×800 and 390×844 viewports. `#project-tools` itself was intentionally left unchanged.

## Routers

None — this change moved no ownership and no router named a file it touched (`viewer/AGENTS.md` already covers `app/*.js`, `pages/`, and `test/`).

## Validation evidence

### 1. Targeted Node & machine tests

Command:
```bash
node --test viewer/test/app-remove-project.test.js viewer/test/app-new-thread.test.js viewer/test/project-lead.test.js viewer/test/app-settings.test.js viewer/test/app-handoff-import.test.js viewer/test/app-handoff-ops.test.js machine/test/name-guard.test.js
```

Output:
```text
exit 0
ℹ tests 146
ℹ suites 0
ℹ pass 146
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 19669.691281
```

Standalone `viewer/test/app-remove-project.test.js`:
```text
✔ canonical identity and normalized disconnected settings (2.659073ms)
✔ removal validates and checks freshness without changing state (1.044434ms)
✔ removal archives matching threads and preserves other machines (1.827433ms)
✔ archive failures leave settings untouched (0.383239ms)
✔ live count excludes hidden leads and includes them when enabled (0.672816ms)
✔ pending and rebase archives report conflicts without disconnecting (0.685296ms)
✔ in-flight removal and disconnected project gates refuse admission (0.595364ms)
✔ assistant visibility hides only disconnected project leads (0.485451ms)
✔ HTTP removal validates, checks freshness, archives and preserves project data (607.88911ms)
✔ HTTP filtering and saved directory reconnect are scoped to a machine (399.702935ms)
✔ real Hub admission gates and existing lead return updated state (83.568006ms)
✔ settings admission accepts minimal state and HTTP normalizes disconnected projects (116.967487ms)
✔ removal stops every matching lead and retries pending stops after reconnect (554.353821ms)
✔ real Hub removal lock and archive failures leave settings intact (315.211979ms)
ℹ tests 14
ℹ pass 14
ℹ fail 0
```

### 2. Targeted Playwright tests (Chromium + Firefox)

Command:
```bash
npm --prefix viewer run test:browser -- test/app-remove-project.spec.js test/app-views.spec.js test/app-new-thread.spec.js test/app-project-tools.spec.js
```

Output:
```text
exit 0
Running 375 tests using 2 workers
...
  30 skipped
  345 passed (4.3m)
```

### 3. Additional compatibility checks

Command:
```bash
node --test viewer/test/playwright-projects.test.js viewer/test/app-pages.test.js
```

Output:
```text
exit 0
ℹ tests 12
ℹ pass 12
ℹ fail 0
```

### 4. Full run (`bash test-support/full-run.sh` on `dd5d1b1b85a9d4624f8046385be74c102f2902b2`)

`summary.txt`:
```text
commit dd5d1b1b85a9d4624f8046385be74c102f2902b2
suite viewer-browser exit 0 seconds 441
suite viewer-node exit 1 seconds 105
suite machine exit 1 seconds 162
suite test-support exit 0 seconds 40
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 18
suite install exit 0 seconds 52
suite sudo-helper exit 1 seconds 8
```

Failures confirmed already on `main` (reproduced identically in `/home/gleam/Projects/wheelchair` on `main`, none in files touched by this change):
- `viewer-node` (1,146/1,148 passed; 2 failed): `viewer/test/app-slug.test.js:44` (`a plan directory committed on the thread branch is found against its upstream`) and `viewer/test/app-slug.test.js:66` (`a file committed into an existing plan directory does not claim that plan`) — both fail identically with `actual: [], expected: ['new-thing']`.
- `machine` (3 failed): `machine/test/aside-turns.test.js:153` (`'failed' !== 'ok'`), `machine/test/harness-install.test.js:13` (`1 !== 22`), and `machine/test/kimi.test.js:166` (`Error: Kimi Code is not installed`, status 409) — all three fail identically on `main`.
- `sudo-helper`: `python3 -m unittest discover -s sudo-helper/test` passed 9/9 (`OK`); `bash sudo-helper/test/install-test.sh` exited 1 identically on `main`.

## Known gaps / residual risks

- All 8 accepted rare-path risks in `docs/plans/remove-project/PLAN.md` ("Accepted Risks") apply unchanged.
- Whole-suite verification (`bash test-support/full-run.sh`) will run after verifiers pass per root `AGENTS.md` ("Test picker and full run").

## Remediation rounds

### Remediation 1 (2026-11-29)

- **Attempt 1 verdicts (`8c8bdd96`):** `claude / claude-opus-5-5` PASS; `gpt / gpt-6.2-sol` FAIL.
- **Accepted Risk (`verification-1` in `PLAN.md`):** Rare-path lock-order race between a stub card (`hub.js:247` → `threads.js:122`) and a concurrent handoff import (`handoff-import.js:19`) for the exact same thread.
- **R1-1 (`standard / gpt-6.1-terra`, `viewer/app/routes.js:233`, `viewer/test/app-remove-project.test.js:234-253`):** Classified `404 'unknown machine: ...'` archive failures as machine-unreachable (`502`) alongside `502`/`504`, leaving `saved_dirs` and `disconnected_projects` untouched. Verified: `node --test viewer/test/app-remove-project.test.js ... machine/test/name-guard.test.js` → 147/147 passed.
- **R1-2 (`standard / claude-sonnet-5-5`, `viewer/pages/projects.js:543-548`, `viewer/test/app-remove-project.spec.js:168-180`):** Appended `<title || id>: <reason>` entries from `body.failed` to the inline `role="alert"` error message on non-OK remove responses. Verified: `npm --prefix viewer run test:browser -- test/app-remove-project.spec.js` → 18/18 passed (Chromium + Firefox).

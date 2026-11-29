# Map: faster local tests

Checked against `5d097be234b7ed2f93ef31c4885a56813f217434` (origin/main). The runner, load and temporary-directory flows are in `docs/maps/full-test-runs.md`, `docs/maps/load-sensitive-tests.md` and `docs/maps/test-temp-dirs.md`.

## Flow

A full run checks for tracked changes, records HEAD, starts Playwright, then runs viewer Node, machine and the other suites serially beside it; the browser and suite results are joined into a summary (`test-support/full-run.sh:26-33,72-127`). Every browser spec runs in Chromium, with a named Firefox subset (`viewer/playwright.config.js:12-19`; `viewer/test/firefox-specs.js:3-28`). App fixtures create a fake machine, isolated state and a viewer server, seed or mutate that world, sign the page in, and usually stop the world after each test (`viewer/test/helpers/app.js:9-30`; `viewer/test/helpers/app-threads-world.js:44-76`).

```text
full run -> browser workers -> spec fixture -> server + fake machine -> test -> cleanup
         -> node suites ---------------------------------------------> summary
```

## Runner boundaries

- There is no admission queue in `full-run.sh`. TERM/HUP traps are installed after the dirty check and before child launch; they kill both process groups, wait up to 45 seconds and escalate (`test-support/full-run.sh:26-65`). A queue must cover the waiting phase and release on interruption as well as completion; browser PID registration alone is not a lock: count and register are separate, a stale PID is removed on the next count, and the exit handler runs only on process exit (`test-support/browser-workers.js:15-34,48-59`). Inherited `WHEELCHAIR_BROWSER_WORKERS` skips registration and retains the decision (`test-support/browser-workers.js:48-59`).
- The viewer Node and test-support globs and machine runner have no test-concurrency setting (`test-support/full-run.sh:104-106`; `machine/test/run.sh:12-13`). The standalone viewer `npm test` and picker's targeted Node commands also use unbounded `node --test` (`viewer/package.json:7`; `test-support/pick-tests.js:120-124`). Machine's wrapper hashes the real Gemini hooks file before and after; a failed Node command exits immediately under `set -e` (`machine/test/run.sh:2-17`). Some machine cases have explicit deadlines and spawn processes or change process environment (`machine/test/connectors-model-roundtrip-invalid-extra-effort.test.js:7`; `machine/test/char-lib-screen.test.js:61-69`; `machine/test/switch-http.test.js:136-159`). No claim that all tests tolerate a particular cap is established without running them.
- Full verification starts the run on the commit alongside verifiers and treats its failure as a gap (`protocol/app/sub-lead.md:275-307`); the lead waits for a passing or covered run before push (`protocol/app/lead.md:121-135,205`). The inspected full-run instructions specify no queue-wait deadline; the 11-minute shell timeout elsewhere applies to PR readiness, not this run (`protocol/app/lead.md:734`). A queue changes elapsed wait and needs an observable waiting state and cancellation semantics to be specified.

## Fixture and state boundaries

`startServer` allocates a cache root and state root, passes both explicitly, reads the generated token, retries recognized port collisions and tracks the child; it only permits explicit state-dir reuse for sequential restarts (`viewer/test/helpers/server.js:70-111`; `viewer/AGENTS.md:106`). The token redirect sets a remember cookie; helper API writes use token and Origin or machine secret (`viewer/test/helpers/app-threads-world.js:74-76`; `viewer/test/helpers/app.js:33-50`; `viewer/server.js:1246-1264`). A fresh page alone does not clear the server or machine.

The cache root contains token, lock and registration files (`viewer/server.js:987-991`); the server retains watched entries, its own registration and a lazily initialized hub (`viewer/server.js:2079-2086,2106-2119`). Hub state stores thread JSON, sent history, settings, projects and machines on disk, with in-process write queues and thread cache (`viewer/app/state.js:69-78,95-110,120-148,238-253`). The hub also retains transcript caches, locks, handoff and upload maps, revision counters and recurring timers (`viewer/app/hub.js:20-26,42-60,72-115`). Removing or replacing files alone therefore does not establish a clean live world. The fake machine keeps sessions, calls, uploads, scripted responses and toggles in memory (`viewer/test/helpers/app-machine.js:24-58,180-219`); `startWorld` separately closes over lead lookup and writes transcripts and patches thread records (`viewer/test/helpers/app-threads-world.js:31-71`). `setupViews` seeds six threads, plans and cards with two live fake machines and one dead entry (`viewer/test/helpers/app-views-setup.js:10-65,68-89`). Tests also mutate preferences, graph/plan files and registrations, or supply different startup environment (`viewer/test/app-new-thread.spec.js:13-21`; `viewer/test/background-rendering.spec.js:11-28`; `viewer/test/app-settings.spec.js:1314-1330,1473-1481`).

## Browser lifecycle inventory

The following is a source inventory of explicit setup calls and hooks, not a proof that every test can share a server. Scoped `beforeAll` is per Playwright worker/describe invocation, not a global singleton. Tests may create extra worlds within a file.
- `viewer/test/app-accounts.spec.js`: viewer/test/app-accounts.spec.js:94.
- `viewer/test/app-agents-account.spec.js`: viewer/test/app-agents-account.spec.js:8.
- `viewer/test/app-agents-decks.spec.js`: viewer/test/app-agents-decks.spec.js:9.
- `viewer/test/app-asides.spec.js`: viewer/test/app-asides.spec.js:6, viewer/test/app-asides.spec.js:48, viewer/test/app-asides.spec.js:88, viewer/test/app-asides.spec.js:108.
- `viewer/test/app-assistant-phone.spec.js`: viewer/test/app-assistant-phone.spec.js:28, viewer/test/app-assistant-phone.spec.js:73.
- `viewer/test/app-assistant-popup.spec.js`: viewer/test/app-assistant-popup.spec.js:14, viewer/test/app-assistant-popup.spec.js:397, viewer/test/app-assistant-popup.spec.js:423.
- `viewer/test/app-assistant.spec.js`: viewer/test/app-assistant.spec.js:18, viewer/test/app-assistant.spec.js:50, viewer/test/app-assistant.spec.js:89, viewer/test/app-assistant.spec.js:106, viewer/test/app-assistant.spec.js:138, viewer/test/app-assistant.spec.js:178, viewer/test/app-assistant.spec.js:201, viewer/test/app-assistant.spec.js:228, viewer/test/app-assistant.spec.js:240, viewer/test/app-assistant.spec.js:251, viewer/test/app-assistant.spec.js:271.
- `viewer/test/app-chat-stability.spec.js`: viewer/test/app-chat-stability.spec.js:12.
- `viewer/test/app-check-card.spec.js`: viewer/test/app-check-card.spec.js:38, viewer/test/app-check-card.spec.js:44.
- `viewer/test/app-diagram-sensitivity.spec.js`: viewer/test/app-diagram-sensitivity.spec.js:12, viewer/test/app-diagram-sensitivity.spec.js:16.
- `viewer/test/app-diagrams-uploads.spec.js`: viewer/test/app-diagrams-uploads.spec.js:12.
- `viewer/test/app-doc.spec.js`: viewer/test/app-doc.spec.js:38.
- `viewer/test/app-file-preview.spec.js`: viewer/test/app-file-preview.spec.js:9.
- `viewer/test/app-files-followup.spec.js`: viewer/test/app-files-followup.spec.js:13.
- `viewer/test/app-files.spec.js`: viewer/test/app-files.spec.js:11.
- `viewer/test/app-fonts.spec.js`: viewer/test/app-fonts.spec.js:10.
- `viewer/test/app-handoff.spec.js`: viewer/test/app-handoff.spec.js:7.
- `viewer/test/app-harnesses.spec.js`: viewer/test/app-harnesses.spec.js:13, viewer/test/app-harnesses.spec.js:18.
- `viewer/test/app-hidden-tabs.spec.js`: viewer/test/app-hidden-tabs.spec.js:10, viewer/test/app-hidden-tabs.spec.js:11.
- `viewer/test/app-lessons.spec.js`: viewer/test/app-lessons.spec.js:35, viewer/test/app-lessons.spec.js:37.
- `viewer/test/app-merged.spec.js`: viewer/test/app-merged.spec.js:8, viewer/test/app-merged.spec.js:55.
- `viewer/test/app-mockup-png.spec.js`: viewer/test/app-mockup-png.spec.js:10.
- `viewer/test/app-mockups.spec.js`: viewer/test/app-mockups.spec.js:12.
- `viewer/test/app-needs.spec.js`: viewer/test/app-needs.spec.js:11.
- `viewer/test/app-new-thread.spec.js`: viewer/test/app-new-thread.spec.js:13.
- `viewer/test/app-openrouter-spend.spec.js`: viewer/test/app-openrouter-spend.spec.js:11, viewer/test/app-openrouter-spend.spec.js:16.
- `viewer/test/app-peer-lines.spec.js`: viewer/test/app-peer-lines.spec.js:9.
- `viewer/test/app-permit.spec.js`: viewer/test/app-permit.spec.js:17.
- `viewer/test/app-picture-download.spec.js`: viewer/test/app-picture-download.spec.js:10.
- `viewer/test/app-pictures.spec.js`: viewer/test/app-pictures.spec.js:10.
- `viewer/test/app-project-lead.spec.js`: viewer/test/app-project-lead.spec.js:15.
- `viewer/test/app-project-tools.spec.js`: viewer/test/app-project-tools.spec.js:13, viewer/test/app-project-tools.spec.js:16.
- `viewer/test/app-reach.spec.js`: viewer/test/app-reach.spec.js:19.
- `viewer/test/app-screenshot-view.spec.js`: viewer/test/app-screenshot-view.spec.js:11.
- `viewer/test/app-send-now.spec.js`: viewer/test/app-send-now.spec.js:12.
- `viewer/test/app-settings-hold.spec.js`: viewer/test/app-settings-hold.spec.js:88.
- `viewer/test/app-settings.spec.js`: viewer/test/app-settings.spec.js:16, viewer/test/app-settings.spec.js:22, viewer/test/app-settings.spec.js:1314, viewer/test/app-settings.spec.js:1327, viewer/test/app-settings.spec.js:1473, viewer/test/app-settings.spec.js:1478, viewer/test/app-settings.spec.js:1752, viewer/test/app-settings.spec.js:1757.
- `viewer/test/app-spot-comment.spec.js`: viewer/test/app-spot-comment.spec.js:10.
- `viewer/test/app-sudo.spec.js`: viewer/test/app-sudo.spec.js:28.
- `viewer/test/app-threads.spec.js`: viewer/test/app-threads.spec.js:25, viewer/test/app-threads.spec.js:29, viewer/test/app-threads.spec.js:1001.
- `viewer/test/app-try.spec.js`: viewer/test/app-try.spec.js:7.
- `viewer/test/app-ui.spec.js`: viewer/test/app-ui.spec.js:39, viewer/test/app-ui.spec.js:206, viewer/test/app-ui.spec.js:234.
- `viewer/test/app-verification-options.spec.js`: viewer/test/app-verification-options.spec.js:19, viewer/test/app-verification-options.spec.js:25, viewer/test/app-verification-options.spec.js:112.
- `viewer/test/app-views.spec.js`: viewer/test/app-views.spec.js:15.
- `viewer/test/background-editor.spec.js`: viewer/test/background-editor.spec.js:8.
- `viewer/test/background-network.spec.js`: viewer/test/background-network.spec.js:7.
- `viewer/test/background-readiness.spec.js`: viewer/test/background-readiness.spec.js:7.
- `viewer/test/background-rendering.spec.js`: viewer/test/background-rendering.spec.js:11, viewer/test/background-rendering.spec.js:12.
- `viewer/test/background-settings-surfaces.spec.js`: viewer/test/background-settings-surfaces.spec.js:7.
- `viewer/test/browser.spec.js`: viewer/test/browser.spec.js:32, viewer/test/browser.spec.js:48, viewer/test/browser.spec.js:59, viewer/test/browser.spec.js:313, viewer/test/browser.spec.js:714, viewer/test/browser.spec.js:751, viewer/test/browser.spec.js:1406, viewer/test/browser.spec.js:1451, viewer/test/browser.spec.js:1666, viewer/test/browser.spec.js:2178.
- `viewer/test/pages.spec.js`: viewer/test/pages.spec.js:148, viewer/test/pages.spec.js:221, viewer/test/pages.spec.js:285, viewer/test/pages.spec.js:305, viewer/test/pages.spec.js:346.
- `viewer/test/run.spec.js`: viewer/test/run.spec.js:27.
- `viewer/test/theme-editor.spec.js`: viewer/test/theme-editor.spec.js:11.
- `viewer/test/theme-rendering.spec.js`: viewer/test/theme-rendering.spec.js:18, viewer/test/theme-rendering.spec.js:19.
- `viewer/test/touch.spec.js`: viewer/test/touch.spec.js:33.

Not checked: each individual test assertion and mutation, Playwright internals or execution times, every machine test under a cap, all hub modules or all signal/platform edge cases, and any performance or isolation experiment.

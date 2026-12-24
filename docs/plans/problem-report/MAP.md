# Problem report: partial current-behavior map

Checked against worktree source at `139331af3762565989ed4680872eb8e8ac65652c`; fetched origin/main supplied by lead: `405968fb6dfb8680f20f5574e6f8cfd9f1ed59b2`. This is incomplete and must not be treated as a complete privacy inventory.

```text
service activity -> stdout / stderr -> systemd journal or macOS service log
                 -> state files / event and card spools -> hub
browser -> authenticated hub routes -> machine client -> machine API
new thread -> create -> upload attachments -> send message
```

## Evidence and privacy boundaries

- Linux installer creates user units for viewer and machine (`install.sh:449-479`). The hook timing contract identifies their user-journal queries and the separate Linux hook logger (`machine/API.md:234-248`). On macOS, launchd sends both streams for each service to `~/Library/Logs/wheelchair/{viewer,machine}.log` (`install.sh:375-403`). Rotation and size policy were not established.
- Viewer emits lifecycle and error messages and can print a viewer URL including a token in some command paths (`viewer/server.js:2262`, `viewer/server.js:2355-2369`); machine emits errors, session/tool diagnostics and its listening host and port (`machine/service.js:1557`, `machine/service.js:3016-3129`, `machine/service.js:8978`). These streams can contain paths, identifiers, error text and tokens. Other producers were not exhaustively inventoried.
- Successful session start best-effort appends a JSON line with ISO time, name, role, provider, model, account directory, CLI session and thread identifiers to `session-ledger.jsonl` (`machine/service.js:2644-2645`; `machine/API.md:13`). The API describes it as append-only. Account paths and identifiers are private. Size and rotation were not established.
- The update runner appends command stdout and stderr to `auto-update.log`, replacing only token query parameters matching its expression (`machine/update-runner.js:8-16`, `machine/service.js:8069`). Other private command output can remain; timestamping and rotation were not established. Structured Stop intake failure appends a fixed line to `structured-hook-errors.log` with mode 0600 (`machine/lib/hook-in.js:27`).
- Native runner journals use `events.jsonl` (`machine/lib/native/journal.js:21`); the contract limits provider JSON lines to 1 MiB and pending journal records to 4,096, preserves fault and exit records, and says raw stderr is not retained (`machine/API.md:457`). Journal payload privacy and disk retention need further inspection.
- Machine creates event and card spool directories and defaults to a five-second spool interval (`machine/service.js:644`, `machine/service.js:1223-1245`). Hook timing records include sanitized timing fields and JSON formatting (`machine/lib/hook-timing.js:112-139`); transport and retention details need rechecking. Harness update state is stored in `harness-updates.json` (`viewer/app/harness-update.js:9`).

## Existing projections and filters

- Polling projects thread records and session liveness (`viewer/app/polling.js:22-53`); status computes working, needs and completion state (`viewer/app/status.js:82-119`); delivery status has a dedicated public projection (`viewer/app/delivery-status.js:336-341`). Follow-through publication also provides public text and record projections (`viewer/app/follow-through-publication.js:203-252`). These are candidate starting points, not established complete diagnostic privacy allowlists; their individual fields need review.
- Browser `wcCredentialGuard.containsCredential(text)` and `stripCredentials(text)` use named high-confidence credential patterns, PEM blocks, JWT and bearer forms, excluding dummy-looking matches (`viewer/pages/credential-guard.js:1-54`, `viewer/pages/credential-guard.js:85-103`). This is pattern detection, not a general filter for paths, names, chat or unrecognized credentials.
- Machine `redactCapture(buffer, values, options)` matches supplied key values, including escaped spellings, and handles cut boundaries and work-budget exhaustion conservatively (`machine/lib/key-redact.js:1-8`, `machine/lib/key-redact.js:53-96`; `machine/lib/key-spell.js:470-488`). The relay calls it for captured stderr (`machine/lib/server-relay.js:69-70`). It depends on supplied values and is not a general personal-data filter.
- Handoff export applies `redactTokens` to history and also calls `publicText` on a selected user reply (`viewer/app/handoff.js:124-128`, `viewer/app/handoff.js:143`). The export includes thread title, repository and history (`viewer/app/handoff.js:128`); it is not evidence that the result contains no personal data.

## Transport and surfaces

- Hub machine calls use the configured machine secret header, default to five-second timeouts, and surface non-success responses; a native request receiving 404 becomes a specific unsupported-machine error (`viewer/app/machine-client.js:10-53`, `viewer/app/machine-client.js:73-105`). The machine API distinguishes hub secret from agent credentials (`machine/API.md:1-6`). Status supplies the machine boot commit, CLI observations and account inventory (`machine/API.md:65`); the boot commit comes from Git (`machine/service.js:648`). Version matching is in `viewer/app/ready.js:11-15`.
- Handoff export is a POST route (`viewer/app/routes.js:1365-1367`); other routes download mockups and files (`viewer/app/routes.js:1291-1303`, `viewer/app/routes.js:1418-1420`). Thread has a Files sheet dialog (`viewer/pages/thread.html:155`); Settings has its own page and script (`viewer/pages/settings.html:12-23`).
- New thread attachments are limited to 25 MiB each in the browser; the thread is created before attachments are uploaded and their paths sent in a message (`viewer/pages/new.js:795-834`, `viewer/pages/new.js:903-916`, `viewer/pages/new.js:935-941`). Saved stubs use a separate attachment finalization flow (`viewer/pages/new.js:968-1001`). Machine upload resolution allows up to 100 files of 25 MiB each (`machine/API.md:19`).
- App page HTML files inspected refer to shared `nav.js`, including thread, new and settings (`viewer/pages/thread.html:16`, `viewer/pages/new.html:12`, `viewer/pages/settings.html:14`). A search of `viewer/pages` found no global `unhandledrejection` or `window.onerror` handler; this does not establish absence of other error capture outside that directory.

## Existing maps and remaining work

The checked commits of `macos-runtime`, `machine-hub-delivery-spools`, `new-thread-stub-flow`, `thread-handoffs`, and `auto-update-runtime` differ from origin/main in their relevant source files; their historical claims need revalidation before reuse. The same caution is recorded in `settings-page.md`, `thread-header-actions.md`, `viewer-polling-index.md`, `viewer-serving.md`, and `app-cards-security.md`.

Not examined sufficiently: full log producer inventory, exact retention and rotation of every source, native journal and spool contents, delivery and launch timing detail, complete thread field classification, all filter call sites and limits, remote file routes and older/offline behavior, UI menus and phone layout, route authentication, connector version detail, owning tests and applicable CONTRIBUTING rules. These are necessary to complete the requested map.

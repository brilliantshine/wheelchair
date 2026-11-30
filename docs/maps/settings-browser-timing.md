# Map: Settings browser timing

Checked against `fca9c01d935a1fc986273730f990c23e46f1d59d` (origin/main). Files covered: `viewer/test/app-settings.spec.js`, `viewer/pages/settings.js`, `viewer/pages/nav.js`, `viewer/app/settings.js`, `viewer/test/helpers/app-views-setup.js`, `viewer/test/helpers/server.js`, `viewer/test/helpers/app.js`, `viewer/playwright.config.js`, `viewer/test/firefox-specs.js`, `test-support/browser-workers.js`.

## Open and render

```text
make state + isolated server -> token navigation -> Settings navigation
 -> GET settings + GET revision -> render category and provider tabs -> start poller
```

The model and live-refresh describes each make a new state and models cache and start their own server per test (`viewer/test/app-settings.spec.js:1470-1482,1749-1761`). The server chooses a free port and cache root, passes `--port`, `--cache-root`, and `--state-dir`, waits at most 5 seconds for its URL and retries only identified port collisions (`viewer/test/helpers/server.js:42-59,70-102`). Unlike `helpers/app.js` setup, these describes do not create a fake machine (`viewer/test/helpers/app.js:9-24`). `openPage` navigates first to the token URL to get the cookie, then to the requested page; it has no application-ready wait (`viewer/test/helpers/app-views-setup.js:91-97`).

Settings waits for both `/settings` and `/settings/revision` (revision failure is tolerated), removes loading, renders the category and starts its poller (`viewer/pages/settings.js:3523-3543`). Models includes tiers; provider definitions come from `TOOLS`, default harnesses are on, and `renderTiers` creates one role=tab button per enabled provider (`viewer/pages/settings.js:14,32-33,1293-1316,2879`; `viewer/app/settings.js:67`). The phone test sets 390×844, opens Models, waits for five tabs, opens and edits the lead ladder, checks overflow and stacking, then changes two tabs (`viewer/test/app-settings.spec.js:1730-1743`). The config sets neither test nor expect nor navigation timeouts, so Playwright defaults apply; setup and the test share the test deadline. Config uses Chromium for all specs and Firefox for the listed Settings spec; worker count is selected at startup (`viewer/playwright.config.js:5-19`, `viewer/test/firefox-specs.js:3-6`, `test-support/browser-workers.js:48-61`).

## Upload and queued saves

```text
reset preferences -> reload -> Custom -> upload PUT held -> Nato -> Custom
 -> release upload -> queued Nato PUT -> corrective Custom PUT -> settled selection
```

The shared server is started once for this serial spec (`viewer/test/app-settings.spec.js:13-25`). The test resets with `PUT /settings/preferences` containing empty names and Greek, reloads, picks Custom, and routes preference requests. A body with `lead_names` signals `sent`, then waits on a gate before `route.continue()`; other requests continue (`viewer/test/app-settings.spec.js:556-577`). With no names, selecting Custom changes the local choice without a PUT; the upload reads the file asynchronously, parses names and queues a preferences PUT with names and Custom. Nato queues another PUT; choosing Custom again while data still lacks names does not queue one immediately (`viewer/pages/settings.js:781-807,834-852`). After each response the queue updates data; the newest ticket calls `settleLeadChoice`, which queues a corrective Custom PUT if needed (`viewer/pages/settings.js:834-863`). The test releases, polls `settings(page)` for Custom, sleeps 300 ms, checks UI and reads settings once (`viewer/test/app-settings.spec.js:577-582`). The upload response itself can produce the polled value before Nato and the corrective save complete; neither the poll nor fixed delay identifies completion of the last PUT.

## Reads, writes and rollback

```text
startup / poll / reserved / model / notice / test helper -> GET settings
 -> route fetches response -> gate -> fulfill -> JSON and promise continuations
newer write -> generation changes -> stale snapshot rejected (or model read retries)
```

`api` wraps non-GET Settings mutations in `withMutationRequest`; `request` awaits fetch, maps fetch rejection to a reachability error, awaits `res.json().catch(() => ({}))`, then throws a structured HTTP error or returns the body (`viewer/pages/settings.js:100-120`). JSON failure alone is swallowed, including on a successful response. Promise/`await` continuations and `.catch` reactions are microtasks once their awaited operations settle; network delivery and body parsing can themselves complete later. Each nested async `withMutationRequest`/`withLocalWrite`, caller `await`, and any caller `.catch` must settle before its subsequent state or DOM update; there is no source guarantee that `route.fulfill()` completion, a response event, or one arbitrary timer proves those continuations have run (`viewer/pages/settings.js:107-135,657-676,1034-1055`). `withLocalWrite` counts the whole wrapped handler; each mutation increments generation at start and end, including errors (`viewer/pages/settings.js:122-135`). Per-key preference saves optimistically update UI, serialize through a promise queue, and restore last accepted state on latest failure (`viewer/pages/settings.js:1032-1055`). These paths use specific `/settings/preferences` and `/settings/models` PUT endpoints, not a single generic PUT `/settings` (`viewer/pages/settings.js:663,1071-1077,840`).

After successful startup, the 5-second visible-tab poller also runs on visibility change and resets its interval (`viewer/pages/settings.js:3526-3538`; `viewer/pages/nav.js:3-14`). It skips while a write is in flight; otherwise it reads `/settings/revision`, and only on a changed settings revision starts GET `/settings`; it rejects a response if a write started or remains in flight (`viewer/pages/settings.js:195-212`). Every full snapshot application also rejects a changed generation or older same-boot revision (`viewer/pages/settings.js:153-165`). A model write's `refreshModels` uses `readSettingsAfterWrite`, which reissues GET after an intervening write up to two retries; even its final result still goes through the generation guard (`viewer/pages/settings.js:185-193,608-630,657-676`). Entering Usage starts `readReserved`, which issues GET and applies only the latest read with generation guard (`viewer/pages/settings.js:2206-2216,2585-2594`). With a visible legacy notice, a successful tier preference save calls `refreshDiffs`, which issues a guarded GET; the notice's separate Use button also performs a model PUT and `readSettingsAfterWrite` (`viewer/pages/settings.js:1063-1077,1236-1253`). The test helper `settings(page)` independently fetches the same URL in the page (`viewer/test/app-settings.spec.js:29`).

`holdNextRead` intercepts the first matching GET, obtains an already answered snapshot with `route.fetch`, sets `seen`, waits for its gate, fulfills it, then sets `delivered`; subsequent matching requests fall back. `held()` polls `seen` for 15 seconds; `release()` polls `delivered` with the default expect timeout and sleeps 400 ms (`viewer/test/app-settings.spec.js:1772,1790-1807`). Because it matches URL and method alone, any page or test helper GET reaching it first can take the gate; the 5-second poller and other reads make the identity timing-dependent. The four callers are exhaustive (`viewer/test/app-settings.spec.js:2024-2065,2188-2202`):

- Poll: outside tool-steps PUT, install gate, tick, wait held, save name and wait Saved, blur, release, immediately check name and no banner (`viewer/test/app-settings.spec.js:2024-2037`).
- Reserved: install gate in Models, enter Usage, wait held, save leave=44 and wait Saved, blur, release, immediately check value and no banner (`viewer/test/app-settings.spec.js:2040-2051`).
- Model: gate, select Claude standard none, wait held, save Checker Light and wait Saved and helper GET showing persisted Light, release, immediately check tier and model plus no banner (`viewer/test/app-settings.spec.js:2054-2065`).
- Legacy: seed models file, open and wait for notice, gate, save Checker Light, wait held, save escalation Model and wait for persisted value and checked UI, blur, release and immediately check UI (`viewer/test/app-settings.spec.js:2188-2202`).

The single-shot checks intentionally avoid a later poll repairing a rollback (`viewer/test/app-settings.spec.js:2035-2036`). The guards support the intended behavior, but static inspection alone neither proves a production bug nor attributes the observed failures conclusively to test synchronization.

Unchecked: failure logs and actual load reproduction, the browser's scheduling implementation, all other Settings requests and error paths, and server persistence internals.

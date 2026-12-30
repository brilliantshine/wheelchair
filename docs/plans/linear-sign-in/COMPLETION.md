---
slug: linear-sign-in
date: 2026-12-29
implemented-by: standard and heavy GPT workers (gpt-6.1-terra; gpt-6.2-sol for the write queue); sub-lead claude (small test, API and guide corrections)
verified-by:
  - round: 1
    lane: gemini-4-neon
    checks: gpt-6.1-terra, gpt-6.2-sol
  - round: 2
    lane: gemini-4-neon
    checks: gpt-6.1-terra, gpt-6.2-sol, gpt-6-luna
---

# Completion Report — Sign in to Linear from Settings

Written for a hostile reviewer: every claim checkable, no claim without evidence.

## Spec coverage

Section 8 (noticing changes) is out of scope: it was split into its own thread after review round 3, and nothing of it is built.

Short paths: `L/` = `viewer/app/linear/`, `P/` = `viewer/pages/`, `T/` = `viewer/test/`, `PR` = `viewer/app/problem-report.js`. Bold text marks a limit of the evidence or a difference, explained under Deviations or Known gaps.

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| 0 One folder in the hub, entered only through `index.js`; `hub.linear` and the files are the whole outside surface | this run | `L/index.js:10-21`, `viewer/app/hub.js:80`, `PR:178`. **Differs: `viewer/app/routes.js:152` requires `L/routes.js` directly, not through `index.js`** | **No test of the boundary** |
| Mockups: Setup, phone 390x844 | this run | `P/linear-settings.js:54-63`, `P/linear-settings.css:1-7`. **Differs: page adds a "Return addresses:" list (`:61`) that the mockup lacks** | `T/linear-settings.spec.js:173` (fit only). Compared by eye by the sub-lead beside the mockup at its size; built screen published in the thread. No automated picture comparison |
| Mockups: Ready to sign in, phone | this run | `P/linear-settings.js:68-76` | `T/linear-settings.spec.js:158` (Sign in button only). Compared by eye by the sub-lead beside the mockup at its size; built screen published in the thread. No automated picture comparison |
| Mockups: Sign-in refused, phone | this run | `P/linear-settings.js:48,52,69` | `T/linear-settings.spec.js:49` (text). Compared by eye by the sub-lead beside the mockup at its size; built screen published in the thread. No automated picture comparison |
| Mockups: Waiting for approval, phone (text differs as section 2 says) | this run | `P/linear-settings.js:46,69` | `T/linear-settings.spec.js:196` (text). Compared by eye by the sub-lead beside the mockup at its size; built screen published in the thread. No automated picture comparison |
| Mockups: Connected, phone | this run | `P/linear-settings.js:65-77` | `T/linear-settings.spec.js:173` (name, fit). Compared by eye by the sub-lead beside the mockup at its size; built screen published in the thread. No automated picture comparison |
| Mockups: Linear unreachable, phone | this run | `P/linear-settings.js:67,73` | `T/linear-settings.spec.js:273` (status line). Compared by eye by the sub-lead beside the mockup at its size; built screen published in the thread. No automated picture comparison |
| Mockups: Sign-in ended, phone | this run | `P/linear-settings.js:67-77`. **Differs: also shows a "Change client ID" button (`:76`) absent from the mockup (the section 4 table asks for it)** | `T/linear-settings.spec.js:284`, `T/linear-settings.spec.js:84`. Compared by eye by the sub-lead beside the mockup at its size; built screen published in the thread. No automated picture comparison |
| Mockups: Sign-out confirmation, phone | this run | `P/linear-settings.js:77,79` | `T/linear-settings.spec.js:210`; `T/linear-settings.spec.js:173`. Compared by eye by the sub-lead beside the mockup at its size; built screen published in the thread. No automated picture comparison |
| Mockups: Setup, desktop 1280x800 | this run | `P/linear-settings.js:54-63`, `P/linear-settings.css:1`. **Same extra address list as the phone row**. Compared by eye by the sub-lead beside the mockup at its size; built screen published in the thread. No automated picture comparison |
| Mockups: Connected, desktop 1280x800 | this run | `P/linear-settings.js:65-77`, `P/linear-settings.css:1,10-13`. Compared by eye by the sub-lead beside the mockup at its size; built screen published in the thread. No automated picture comparison |
| Mockups: states without a mockup use the refused notice box or a plain line | this run | `P/linear-settings.js:43-53` (different-account, start-again, cancelled), `:93` (address changed), `:94` (revoke failed, plain line) | `T/linear-settings.spec.js:49`, `T/linear-settings.spec.js:238`, `T/linear-settings.spec.js:266`, `T/linear-settings.spec.js:158` (text only) |
| Mockups: reconnect while signed in but ended uses the "Sign-in ended" screen | this run | `P/linear-settings.js:67-77` | `T/linear-settings.spec.js:238` (presses Reconnect) |
| Mockups: "1 post is still waiting"; line absent at none | this run | `P/linear-settings.js:42,79` | `T/linear-settings.spec.js:210`; `T/linear-settings.spec.js:300` (absent at 0) |
| Files: `index.js` is the only entrance (`hub.linear`; status, tick, close) | this run | `L/index.js:25-31,41-56`, `viewer/app/hub.js:80` | `T/linear-signin.test.js:255`, `T/linear-signin.test.js:259` |
| Files: `registration`, `signin`, `client`, `reads`, `writes`, `routes`; pages | this run | `L/*.js`, `P/linear-settings.js`, `P/linear-return.html`, `P/linear-return.js`; also `P/linear-settings.css` and `P/settings-categories.js` | `T/app-pages.test.js:132` (return page and script served) |
| Files: state folder 0700, files 0600, `atomicWrite` through `state.queued` | this run | `L/index.js:23`, `L/registration.js:38`, `L/signin.js:26`, `L/writes.js:88` (`atomicWrite` defaults in `viewer/app/state.js:41-49`, pre-existing) | "5 complete flow … stores private files", `T/linear-signin.test.js:353`. **File mode asserted only for `signin.json`, not `registration.json` or `writes.json`** |
| Files: a missing file means empty | this run | `L/registration.js:16`, `L/signin.js:20`, `L/writes.js:65-67` | `T/linear-signin.test.js:264` |
| Files: unreadable file never stops start; `ended`/`unreadable`; kept until reconnect or sign-out | this run | `L/index.js:23,27-29`, `L/registration.js:19,41-45`, `L/signin.js:23,36,102,187`, `L/writes.js:81,93` | `T/linear-signin.test.js:241`, `T/linear-signin.test.js:311`, `T/linear-signin.test.js:371`, `T/linear-signin.test.js:433` |
| 1 Return addresses (served HTTPS when serving, loopback); `server.js` passes both to `new Hub` | this run | `L/registration.js:10`, `viewer/server.js:2185` (served origin read at `:2135`, pre-existing), `viewer/app/hub.js:80` | `T/linear-signin.test.js:50`; `T/linear-settings.spec.js:128` |
| 1 Prefilled link and its parameters; private distribution | this run | `L/registration.js:21-26` (no distribution parameter, no `client_uri`) | `T/linear-signin.test.js:50` (name, developer, grant, addresses). **No test that distribution is left unset** |
| 1 Client ID trimmed and pattern-checked; `lin_` refused, not stored or echoed | this run | `L/registration.js:27-31`, `P/linear-settings.js:36` | `T/linear-signin.test.js:57`; `T/linear-settings.spec.js:42` |
| 1 First sign-in is the real check | this run | `L/signin.js:92-94` | `T/linear-client.test.js:353` (fake refuses a wrong ID). **No service-level test of a wrong client ID** |
| 1 Saving stores the client ID and current addresses | this run | `L/registration.js:31,37-40` | `T/linear-signin.test.js:73` |
| 1 Changeable only with no working sign-in; else 409 "Sign out first" | this run | `L/signin.js:41-45` | `T/linear-signin.test.js:64` (status 409; message not asserted) |
| 1 Changing it closes the open attempt and keeps waiting writes | this run | `L/signin.js:44-46` | `T/linear-signin.test.js:64` |
| 1 `address_changed` with missing address; explanation and "I added it" | this run | `L/registration.js:46-49`, `L/registration.js:33-36`, `L/routes.js:19-21`, `P/linear-settings.js:93` | `T/linear-signin.test.js:73`; `T/linear-settings.spec.js:158` |
| 1 Existing sign-in keeps working (renewal sends no return address) | this run | `L/signin.js:133`, `L/client.js:169-173` | **No test renews a connected sign-in after the address changed** |
| 2.1 `POST sign-in` passes the cookie and origin check | pre-existing check, reused | `viewer/server.js:1332-1340`; route `L/routes.js:22-26` | `T/linear-privacy.test.js:66` (unauthenticated GET gets 401). **No test of a wrong or missing Origin on a Linear POST** |
| 2.1 Offered only when signed out or ended; 409 while connected | this run | `L/signin.js:53`, `P/linear-settings.js:75` | `T/linear-hub.test.js:104` |
| 2.1 Request `Origin` picks the return address | this run | `L/routes.js:25`, `L/signin.js:56-57` | `T/linear-signin.test.js:89` |
| 2.2 Attempt: random state (hash kept), PKCE verifier, address, client ID, 10 min; one at a time; `unfinished` | this run | `L/signin.js:58-61` | `T/linear-signin.test.js:95`, `T/linear-signin.test.js:115`, `T/linear-signin.test.js:141` |
| 2.3 Authorize URL parameters including `prompt=consent`; same tab | this run | `L/signin.js:62`, `L/client.js:89-94`, `P/linear-settings.js:75` | `T/linear-signin.test.js:80`; `T/linear-settings.spec.js:27` |
| 2.4 `linear-return` added to `APP_PAGES`; SameSite=Lax cookie arrives | this run (cookie pre-existing) | `viewer/server.js:1753`, `:1304` | `T/app-pages.test.js:132`; `T/linear-settings.spec.js:27` |
| 2.5 First script reads values, cleans the address, sends once | this run | `P/linear-return.html:4`, `P/linear-return.js:3-5,8-16` | `T/linear-settings.spec.js:27`, `T/linear-settings.spec.js:113` |
| 2.6 Match state and origin, mark used | this run | `L/signin.js:68-78` | `T/linear-hub.test.js:121`; `T/linear-signin.test.js:95`, `T/linear-signin.test.js:108` |
| 2.6 Exchange, read viewer and organization, save, then answer | this run | `L/signin.js:85-105` | `T/linear-signin.test.js:80`, `T/linear-signin.test.js:108` |
| 2.6 Re-check the attempt before saving; replaced or closed saves nothing, reports `start-again` | this run | `L/signin.js:96,110` | `T/linear-signin.test.js:115`; `T/linear-hub.test.js:61` |
| 2 Why page plus POST: no request addresses logged, errors record only the path, values never in an error | this run (`browser-errors.js:18` pre-existing) | `P/linear-return.js:5,12`, `L/routes.js:28-30,36-39` | `T/linear-privacy.test.js:66` (hub output and error answers). **No test of browser error capture on the return page** |
| 2 table: browser not remembered: 401, attempt stays open | pre-existing 401 page | `viewer/server.js:1332-1335` | `T/app-pages.test.js:132` (401). **No test that the attempt stays open** |
| 2 table: cancel gives `cancelled`; earlier sign-in untouched | this run | `L/signin.js:86-88` | `T/linear-hub.test.js:110` (earlier ended sign-in kept byte for byte); `T/linear-signin.test.js:95`; `T/linear-settings.spec.js:49` |
| 2 table: other error gives `refused`; fixed text, description hidden | this run | `L/signin.js:87`, `P/linear-return.js:4,8`, `P/linear-settings.js:48` | `T/linear-signin.test.js:95`; `T/linear-settings.spec.js:49` |
| 2 table: approval pending: `unfinished` notice, stated text, outlives 10 min | this run | `L/signin.js:61`, `L/index.js:46`, `P/linear-settings.js:46` | `T/linear-signin.test.js:141`; `T/linear-settings.spec.js:196` |
| 2 table: unknown or expired state, or restart: `start-again` | this run | `L/signin.js:74-76,96` | `T/linear-signin.test.js:95` (outcome value; see the notice row for what Settings shows) |
| 2 table: same return twice repeats the outcome for 10 min | this run | `L/signin.js:69-72,81-82` (capped at 32 entries) | `T/linear-signin.test.js:108`. **The 10-minute lifetime itself is not tested** |
| 2 table: two tabs: newer counts, older gets `start-again` | this run | `L/signin.js:60,74-76,96` | `T/linear-signin.test.js:115`; `T/linear-hub.test.js:61` |
| 2 table: exchange fails or times out: `start-again`, code not retried | this run | `L/signin.js:109-110` | `T/linear-signin.test.js:95` (503); `T/linear-settings.spec.js:266`. **Time-out of the exchange not tested at service level** |
| 2 table: same person and workspace: replaced, writes kept | this run | `L/signin.js:98-104` | `T/linear-signin.test.js:126` |
| 2 table: different, nothing waiting: replaced | this run | `L/signin.js:98,103-104` | `T/linear-signin.test.js:126` (third-person case) |
| 2 table: different with writes waiting: revoked, not saved; earlier one untouched | this run | `L/signin.js:98-101,107` | `T/linear-signin.test.js:126`, `T/linear-signin.test.js:333` |
| 2 table: Settings names both people, workspaces, count and what to do | this run | `P/linear-settings.js:50` | `T/linear-settings.spec.js:238` |
| 2 Latest of the five notices kept until next outcome, attempt, success or sign-out; shown on signed-out or ended screen | this run | `L/signin.js:61,65-67,104,175,188`, `P/linear-settings.js:69`. **Differs: a `start-again` for a replaced attempt (two tabs, or unknown state while another attempt is live) is returned but not stored as the notice, so Settings shows `unfinished` instead (`L/signin.js:75,96,110`)** | `T/linear-signin.test.js:141`; spec notice tests. **No test of the notice after a two-tab `start-again`** |
| 2 Every outcome goes on to Settings; unreachable hub says so, Try again without values in the address | this run | `P/linear-return.js:6,14-19`, `P/linear-return.html:12` | `T/linear-settings.spec.js:113`, `T/linear-settings.spec.js:128` |
| 3 `signin.json` fields | this run | `L/signin.js:103,131` | `T/linear-signin.test.js:80`, `T/linear-signin.test.js:154`. **No test asserts the whole field list** |
| 3 Only `signin.js` reads it | this run | `L/signin.js:20` (only file read; `L/index.js:26-29,47` and `L/writes.js:107` read non-token fields of the in-memory record) | **No test (structure)** |
| 3 Access token only to `client.js`; both tokens to report removal via `secretsToRedact()` | this run | `L/signin.js:35,161-167`, `L/client.js:147,152`, `L/index.js:34`, `PR:178` | `T/linear-signin.test.js:449` |
| 3 Status from a named field list; not in `GET /settings` | this run (projection pre-existing) | `L/index.js:9,29-30`, `viewer/app/settings.js:887` | `T/linear-signin.test.js:255`; `T/linear-privacy.test.js:66` |
| 3 Errors from a kind and fixed sentence; no bodies, headers or causes | this run | `L/client.js:3-19`, `L/routes.js:36-39` | `T/linear-client.test.js:24`, `T/linear-client.test.js:293`; `T/linear-signin.test.js:325` |
| 3 Nothing Linear in threads, cards, prompts, session environments or `/api/machine/*` | this run | no such code; `hub.linear` is used only at `viewer/app/hub.js`, `PR:178` and `L/routes.js` | `T/linear-privacy.test.js:66` (chat, state files, machine requests) |
| 3 Report texts cleaned in the hub before machine filtering; added to known secrets | this run | `PR:77,112,178-181,184,197-198,211` | `T/problem-report.test.js:892,903,913,933,951`; `T/linear-privacy.test.js:66` |
| 3 `credential-guard.js` gains `lin_oauth_`, `lin_refresh_` | this run | `P/credential-guard.js:35` | `T/report-filter.test.js:761` |
| 3 Privacy test: distinct markers, real output of every listed surface, fake echoes tokens | this run | `T/linear-privacy.test.js:13-166`, `T/helpers/linear.js:111-112,178` | `T/linear-privacy.test.js:66` (each route's failures included) |
| 4 Renew under 2 h left, on the tick and before any call; idle install stays signed in | this run | `L/signin.js:125`, `L/index.js:53`, `L/client.js:147` | `T/linear-signin.test.js:147`; `T/linear-hub.test.js:48` |
| 4 Page posts `check` on opening and each minute while open and visible | this run | `P/linear-settings.js:102-105` | `T/linear-settings.spec.js:84`, `T/linear-settings.spec.js:99`, `T/linear-settings.spec.js:185` |
| 4 Signed in: one background `viewer` read unless one started under 30 s ago; GET never starts one | this run | `L/index.js:19,35-40`, `L/routes.js:12,24` | `T/linear-signin.test.js:190` |
| 4 In `trouble` the tick repeats the check on backoff | this run | `L/index.js:54`, `L/signin.js:115` | `T/linear-signin.test.js:190`; `T/linear-hub.test.js:71` |
| 4 Any successful answer clears `trouble` | this run | `L/index.js:14`, `L/client.js:159-160,171`, `L/signin.js:114` | `T/linear-hub.test.js:92` |
| 4 Result reaches the page through the live refresh | this run | `L/index.js:32`, `viewer/app/hub.js:27`, `P/settings.js:226` | `T/linear-settings.spec.js:353` |
| 4 One renewal shared; sign-in, renewal, sign-out use one queue | this run | `L/signin.js:17,95,122,169` | `T/linear-signin.test.js:147`, `T/linear-signin.test.js:318`, `T/linear-signin.test.js:219` |
| 4 Order: save `renewing_since`, send, save pair, then use; failed save retries old token | this run | `L/signin.js:131-137` | `T/linear-signin.test.js:284` |
| 4 Lost reply, crash or restart: renew at once with old token | this run | `L/signin.js:125`, `viewer/app/hub.js:215` | `T/linear-signin.test.js:154`; `T/linear-client.test.js:171` |
| 4 Sleep: compare with the clock | this run | `L/signin.js:125-126` | `T/linear-signin.test.js:186` |
| 4 Temporary: keep sign-in, retry 5 s doubling to 5 min | this run | `L/signin.js:138-143` | `T/linear-signin.test.js:166` (503 only) |
| 4 `invalid_grant` ends `expired`; `invalid_client` ends `registration` | this run | `L/signin.js:139` | `T/linear-signin.test.js:175` |
| 4 401: one renewal and retry; second 401 ends `revoked` | this run | `L/client.js:149-157`, `L/signin.js:162-166` | `T/linear-signin.test.js:175`; `T/linear-client.test.js:93` |
| 4 table `setup` | this run | `L/index.js:28`, `P/linear-settings.js:54-63` | `T/linear-settings.spec.js:128` (Set up heading) |
| 4 table `signed-out` | this run | `L/index.js:28`, `P/linear-settings.js:68-76` | `T/linear-settings.spec.js:158`, `T/linear-settings.spec.js:319` |
| 4 table `connected` | this run | `L/index.js:28-29`, `P/linear-settings.js:67-77` | `T/linear-settings.spec.js:27`, `T/linear-settings.spec.js:210` |
| 4 table `trouble` (`since`, `retry_at`) | this run | `L/index.js:28-29`, `L/signin.js:115,140`, `P/linear-settings.js:73,77` | `T/linear-signin.test.js:166`, `T/linear-signin.test.js:190`; `T/linear-settings.spec.js:273` |
| 4 table `ended` (reason; reconnect, sign out, change client ID) | this run | `L/index.js:28-29`, `P/linear-settings.js:74-77,92` | `T/linear-signin.test.js:175`; `T/linear-settings.spec.js:238`. **No test of "Change client ID" in the ended state through the page** |
| 5.1 Settings shows the waiting count and sends it back | this run | `P/linear-settings.js:77,79` | `T/linear-settings.spec.js:210` |
| 5.2 Compare in one queue step; 409 with new count; else save `signing_out` | this run | `L/signin.js:170-173`, `L/routes.js:32-34` | `T/linear-signin.test.js:203`, `T/linear-signin.test.js:271`; `T/linear-writes.test.js:216` |
| 5.2 From then `add` throws, sender stops, attempt closed, only revoke uses the sign-in | this run | `L/writes.js:107,191,247`, `L/signin.js:37,175` | `T/linear-writes.test.js:216,178`; `T/linear-signin.test.js:115` |
| 5.2 Restart finding `signing_out` finishes from step 4 | this run | `L/index.js:47-50` | `T/linear-signin.test.js:227`, `T/linear-signin.test.js:425` |
| 5.3 Give a write in progress 10 s; wait for a sent renewal; drop a waiting one | this run | `L/signin.js:174,181`, `L/writes.js:86`, `L/signin.js:122-123` | `T/linear-signin.test.js:219`; `T/linear-writes.test.js:178,245`. **The 10 s limit itself is not tested (tests shorten it)** |
| 5.4 Revoke, 5 s limit, one try, ignores limit pause | this run | `L/client.js:96,104,174`, `L/signin.js:183-184` (no revoke is sent for an ended sign-in, which holds no token) | `T/linear-signin.test.js:219`; `T/linear-hub.test.js:79`; `T/linear-client.test.js:40`. **The 5 s limit is not tested** |
| 5.5 Clear waiting writes and delete `signin.json` last whether or not Linear answered; keep registration and settled keys | this run | `L/signin.js:186-188`, `L/writes.js:92-96` | `T/linear-signin.test.js:203`, `T/linear-signin.test.js:227`, `T/linear-signin.test.js:299` |
| 5.6 If revoke failed, say so and how to remove the app | this run | `L/routes.js:33`, `P/linear-settings.js:79`. **Differs: a sign-out finished after a restart or by the tick discards the revoke result, so the user is never told (`L/index.js:48`)** | `T/linear-settings.spec.js:60`. **Restart case not tested** |
| 5 A write in progress at sign-out may still land | this run | `L/signin.js:181`, `L/writes.js:210` | `T/linear-writes.test.js:361` |
| 6 `status()`, `identity()` returns `{workspace, person}` or null | this run | `L/index.js:25-31,33`, `L/signin.js:34` | `T/linear-signin.test.js:255`, `T/linear-signin.test.js:126`. **No test that `identity()` is null when signed out** |
| 6 Reads `issue`, `issues`, `comment`, `comments`, `people`, `teams`, `projects`, `labels`, `workflowStates` | this run | `L/index.js:20`, `L/reads.js:81-124` | `T/linear-client.test.js:103`, `T/linear-client.test.js:251`, `T/linear-client.test.js:196` |
| 6 `writes.add`, `writes.get`, `writes.onSettled` | this run | `L/writes.js:97,126,133` | `T/linear-writes.test.js:67,149,229` |
| 6 Lists `{items,next}`, 50 per page, `after` | this run | `L/reads.js:9-17,83,94,106,119` | `T/linear-client.test.js:103` (issues, comments), `T/linear-client.test.js:196`. **Paging of the other lists not tested** |
| 6 Named issue filters; no caller GraphQL | this run | `L/reads.js:37-46,81-82` | `T/linear-client.test.js:103` |
| 6 Plain records with UUIDs; comments have `parent_id`, `author`, `agent_written` | this run | `L/reads.js:78,80` | `T/linear-client.test.js:103`, `T/linear-client.test.js:338` |
| 6 One error class with the eight kinds | this run | `L/client.js:3-19,30-41` (writes also settle `conflict`, `parent-failed`) | `T/linear-client.test.js:24`; `T/linear-writes.test.js:135,344` |
| 6 Later parts excluded; reading comments and threaded reply included | this run | `L/reads.js:91-101`, `L/writes.js:16,255` | `T/linear-writes.test.js:111`; `T/linear-client.test.js:103` |
| 7 `createIssue`, `updateIssue` (labels), `createComment`, `updateComment` | this run | `L/writes.js:13-35`, `L/reads.js:137-140` | `T/linear-writes.test.js:40,292` |
| 7 `add` saves before returning; same key and owner returns same entry | this run | `L/writes.js:110-124` | `T/linear-writes.test.js:67,164` |
| 7 Create UUID chosen at add; a comment can target a waiting issue | this run | `L/writes.js:116,120` | `T/linear-writes.test.js:77,111` |
| 7 Owner stored and checked before each send; ended accepts; signed out throws | this run | `L/writes.js:109,120,196,247,250` | `T/linear-writes.test.js:143,207,318,353` |
| 7 One sender, ordered within an issue; offline or limited holds all | this run | `L/writes.js:155-163,190-208,299` | `T/linear-writes.test.js:111,127,311,332` |
| 7 Saved `sending` before request; lost reply, 5xx or restart gives `uncertain` | this run | `L/writes.js:72,246-249,279-281` | `T/linear-writes.test.js:77,543,576,589` |
| 7 Create settle: look up including archived; resend same id; after refusal look again | this run | `L/writes.js:261-276`, `L/reads.js:87,98` | `T/linear-writes.test.js:84,255,325,395,603` |
| 7 Update settle: save `updatedAt` first; match = done; unchanged = resend; else `conflict` | this run | `L/writes.js:235-245,266-271`, `L/writes.js:36-47` | `T/linear-writes.test.js:94,292` |
| 7 Temporary: wait, 5 s doubling to 5 min | this run | `L/writes.js:283-315` | `T/linear-writes.test.js:332,530,701` (doubling and the 5-minute cap) |
| 7 5xx for 24 h while other calls work settles `linear-error` | this run | `L/writes.js:223-226,286-293`. **Differs: broader than 5xx; any answered failure (for example a refused lookup) counts toward the 24 h** | `T/linear-writes.test.js:191,423,443,455` |
| 7 Permanent `invalid`, `not-allowed`, `not-found`, `conflict`; dependents `parent-failed` | this run | `L/writes.js:12,197-202,240,269,275-277` | `T/linear-writes.test.js:94,111,135,344,487` |
| 7 `onSettled` `{key,id,ok,record\|kind}` at least once, again after restart until handler finishes | this run | `L/writes.js:133-154` | `T/linear-writes.test.js:149,229,511,621` |
| 7 Receipt kept 30 days; another owner using the key gets a new entry | this run | `L/writes.js:10,52-56,111-112,176` | `T/linear-writes.test.js:67,207,511` |
| 7 `get` and `onSettled` cover only the signed-in owner; other results wait, or drop after 30 days | this run | `L/writes.js:126-129,140-142,176` | `T/linear-writes.test.js:207,353,675,689` |
| 7 Agent line added only by `writes.js`, at save, once, on comment bodies and descriptions | this run | `L/writes.js:6-8,117-119` | `T/linear-writes.test.js:40`; `T/linear-signin.test.js:305` |
| 7 Sets `agent_written` on reads | this run | `L/writes.js:7`, `L/index.js:15`, `L/reads.js:78,80` | `T/linear-client.test.js:338` |
| 9 `client.js` is the only sender | this run | `L/client.js:107` (only `fetch` in `L/`) | **No test (structure)** |
| 9 At most four at once, 15 s each, redirects refused | this run | `L/client.js:44,66-75,104,107,110` (revoke does not take one of the four places, `:96-101`) | `T/linear-client.test.js:40`, `T/linear-client.test.js:73`. **The 15 s default is not tested** |
| 9 On 429 or `RATELIMITED` all but revoke wait `Retry-After`, else 60 s | this run | `L/client.js:61-65,80-87,96-101,108,121` | `T/linear-client.test.js:56`, `T/linear-client.test.js:155` |
| 9 Wait never held in a state queue; limited write is not `uncertain` | this run | `L/signin.js:126-128`, `L/writes.js:279,296-301` | `T/linear-signin.test.js:219`; `T/linear-writes.test.js:127,640`; `T/linear-hub.test.js:79` |
| 9 Fixed documents; nested lists at most 20; under 10,000 points | this run | `L/reads.js:5-22,113` | `T/linear-client.test.js:196` (20, 20, 10). **Query complexity under 10,000 points is not tested** |
| 10 Routes under the existing `/api` authentication | this run | `viewer/app/routes.js:152-153`, `L/routes.js:10-16` | `T/linear-privacy.test.js:66` (401) |
| 10 `GET /settings/linear` gives status | this run | `L/routes.js:12` | `T/linear-privacy.test.js:66` |
| 10 `PUT registration` `{client_id}` or `{addresses_added:true}` | this run | `L/routes.js:18-21` | `T/linear-signin.test.js:271`; `T/linear-settings.spec.js:158` |
| 10 `POST check` gives status | this run | `L/routes.js:22-24` | `T/linear-hub.test.js:71`; `T/linear-privacy.test.js:66` |
| 10 `POST sign-in` gives `{url}` | this run | `L/routes.js:22-25` | `T/linear-privacy.test.js:66` |
| 10 `POST return` `{state,code}` or `{state,error}` gives `{outcome,status}` | this run | `L/routes.js:27-31` | `T/linear-privacy.test.js:66`; `T/linear-signin.test.js:271` |
| 10 `POST sign-out` `{waiting}` gives `{status,revoked}` | this run | `L/routes.js:32-34` | `T/linear-signin.test.js:271`; `T/linear-hub.test.js:79` |
| 10 Status fields | this run | `L/index.js:9,29-30` | `T/linear-signin.test.js:255` |
| 10 `routes.js`: theme and background lines replaced by a lookup of three literal `require`s | this run | `viewer/app/routes.js:152-153` | `T/linear-privacy.test.js:66` (linear branch); theme and background rely on their existing suites |
| 10 `settings.js`: `CATEGORIES`, `ALIASES` moved; `linear` category, `BLOCKS` entry, constant repaint key | this run | `P/settings-categories.js:3-16`, `P/settings.js:9,257,3982`, `P/settings.html:16,22-23` (also one refresh line at `:226`) | spec (section renders); `T/app-settings.spec.js:27` |
| 10 Live refresh: `linear` domain bumped on every status change | this run | `viewer/app/hub.js:27`, `L/index.js:32` | `T/linear-signin.test.js:250`; `T/app-settings.test.js:734` |
| 10 One `run('linear')` line on the existing poll, guarded; repaint keeps a half-typed ID; no second status poll | this run | `P/settings.js:226`, `P/linear-settings.js:21-28,81-101` | `T/linear-settings.spec.js:73`, `T/linear-settings.spec.js:387` |
| 10 Hub 10 s tick through `launch`, cleared in `close()` | this run | `viewer/app/hub.js:81,207,215,241,245-246` (test override `WHEELCHAIR_LINEAR_TICK_MS`) | `T/linear-signin.test.js:345`; `T/linear-hub.test.js:48`. **The 10 s default is not tested** |
| 10 `docs/guide/linear.md`: set up, sign in, approval, reconnect, sign out, what is kept, agent can open it | this run | `docs/guide/linear.md:3-31` | Read against the code by the sub-lead and a scout |
| 10 Guide index line | this run | `docs/guide/README.md:248` | Read |
| 10 `viewer/app/API.md` | this run | `viewer/app/API.md:408-439` | Read against `L/routes.js` by the sub-lead and a scout |
| 10 `viewer/AGENTS.md` rows | this run | `viewer/AGENTS.md:166-167,185,247` | Read |
| 10 Guide `Source:` lines remapped by script | this run | `docs/guide/settings.md:9,14,20,32,38` and the other guide files in the diff | Independent script comparing every cited line with the merge-base: 1,772 references, all right except two that moved on purpose to `settings-categories.js` |
| 11 `registration.js`; callers `routes.js`, `signin.js` | this run | `L/registration.js`. **Differs: callers are `index.js:13,23-31` and `signin.js`; `routes.js` reaches it only through `signin`** | **No test (ownership)** |
| 11 `signin.js`; callers `routes`, `client`, `writes`, `problem-report` | this run | `L/signin.js`; `L/routes.js:20-33`, `L/client.js:147`, `L/writes.js:107-109`, `PR:178` via `L/index.js:34` | **No test (ownership)** |
| 11 `client.js`; callers `signin`, `reads`, `writes` | this run | `L/signin.js:92,133,184`, `L/reads.js:57`, `L/writes.js:71,224` | **No test (ownership)** |
| 11 `reads.js`; callers `index`, `writes` | this run | `L/index.js:15,20,38`, `L/writes.js:222,257`. **Differs: `signin.js:94` also calls it** | **No test (ownership)** |
| 11 `writes.js`; callers through `index.js` | this run | `L/writes.js`; `L/index.js:13,18`. **Differs: `signin.js:97-102,170-186` calls the queue directly** | **No test (ownership)** |
| 11 `index.js`; callers `hub.js`, `routes.js` | this run | `viewer/app/hub.js:80,121,207,245`, `L/routes.js:11` | `T/linear-hub.test.js:48` |
| 11 `linear-settings.js`, `linear-return.js` own the section and return page | this run | `P/linear-settings.js:109`, `P/linear-return.js:2-21` | spec |
| 12 Error codes for refused/pending: non-`access_denied` is `refused`; no return leaves `unfinished` | this run | `L/signin.js:87,61` | `T/linear-signin.test.js:95`, `T/linear-signin.test.js:141` |
| 12 Unrecognised codes become `linear-error` with fixed text | this run | `L/client.js:30-41` | `T/linear-client.test.js:24` |
| 12 Repeated create id: looked up first and again after refusal | this run | `L/writes.js:261-276` | `T/linear-writes.test.js:255` |
| 12 Replaced same-person sign-in not revoked; `different-account` one revoked | this run | `L/signin.js:107` | `T/linear-signin.test.js:126` (one revoke in total) |
| 12 Non-admin: Settings says ask an admin for the client ID | this run | `P/linear-settings.js:60` | **No test asserts this text** |
| V Fake with authorize, token, revoke, GraphQL; drop, delay, limit, rotate, move clock | this run | `T/helpers/linear.js:32-181` | `T/linear-client.test.js:293` |
| V Node tests build the service with a fake address and clock | this run | `T/linear-writes.test.js:13-26` and `setup` in signin and client tests | those suites |
| V `WHEELCHAIR_LINEAR_TEST_URL` accepted only for `http://127.0.0.1` | this run | `L/client.js:21-28`, `L/index.js:14` | `T/linear-client.test.js:142` |
| V New test files instead of growing suites over 1,000 lines; listed commands | this run | the four Node files and browser spec, plus extended `app-pages`, `problem-report`, `report-filter`; extra `T/linear-hub.test.js` | the files themselves (results below) |
| V Builder confirms the path form after `--` | this run | `docs/plans/linear-sign-in/reports/` show `npm --prefix viewer test -- test/linear-client.test.js` | recorded command only |
| V Restart tests at each saved step, including between clearing writes and deleting `signin.json` | this run | `L/index.js:47-50`, `L/writes.js:72` | `T/linear-signin.test.js:227`, `T/linear-signin.test.js:299`; `T/linear-writes.test.js:543,576,589,603,621` |
| V Real-hub test: open section moves connected to ended after revoke | this run | `P/linear-settings.js:102-104`, `P/settings.js:226` | `T/linear-settings.spec.js:84` |
| V Test map: `linear/**` to the Node files; pages to the browser spec, plus `app-settings.spec` for categories | this run | `test-support/test-map.json:2-4` (also maps `linear-hub.test.js`) | **No test asserts these three rows** |

### Check Once Built

| # | Result | Evidence |
|---|--------|----------|
| 1 | pass | `T/linear-settings.spec.js:27` (loopback), `:128` (served HTTPS origin): real browser and viewer, clean address, one exchange |
| 2 | pass | `T/linear-hub.test.js:48`: real hub timer renews with no page open, a later read uses the new pair, a renewal held during close writes nothing afterwards |
| 3 | pass | `T/linear-hub.test.js:61` |
| 4 | pass | `T/linear-settings.spec.js:84` (also repeated 15 times) |
| 5 | pass | `T/linear-hub.test.js:71` |
| 6 | pass | `T/linear-hub.test.js:79` |

All six are part of the integrated runs below.

## Deviations from plan

Each is also a Choice or Clarification in PLAN.md's Log.

- **Return address list on the setup page.** The page lists the addresses to allow, which the Setup mockups lack: without them a person filling the form by hand cannot know what to enter.
- **"Change client ID" on the ended screen.** The mockup lacks it; the section 4 table asks for it.
- **Older of two tabs.** Its return answers `start-again`, but Settings keeps showing the notice of the newer attempt, which is still open.
- **24-hour limit on a post.** Section 7 names 5xx. Any failure Linear answers with counts, so no post is retried forever.
- **Callers in section 11.** `signin.js` calls `reads.js` (who signed in) and the write queue (waiting count, stop, clear) directly; `viewer/app/routes.js` requires `linear/routes.js`, as section 10 asks, which itself uses only `hub.linear`. No rule moved from its owner.
- **Two more test files than the Spec lists:** `T/linear-hub.test.js` for the real-hub checks; the browser file also covers page races found in review.
- **Clarified by the lead during the build:** blank descriptions and comments (section 7); where `state` and the verifier may appear and how reports are tested (section 3); the form link leaves out `oauth.client_uri` on purpose (section 1).

## Routers

- `viewer/AGENTS.md`: rows for the Linear service files, the settings and return pages, and the Linear tests.
- `test-support/test-map.json`: Linear service files run the five Linear Node suites; Linear pages run the browser spec; the categories file also runs `app-settings.spec.js`.
- Root `AGENTS.md`: no change; no directory was added at its level.

## Validation evidence

On the integrated build, commit `22d03c666f6153e687c3169136d4e117b9f39c6e` (the next commit adds two failing calls to `T/linear-privacy.test.js`, re-run below, and corrects one citation in `docs/guide/assistant-and-project-lead.md`):

```text
$ npm --prefix viewer test -- test/linear-*.test.js test/problem-report.test.js test/report-filter.test.js test/app-pages.test.js test/app-settings.test.js
# pass 886
# fail 0
$ npm --prefix viewer run test:browser -- test/linear-settings.spec.js test/app-settings.spec.js
  178 passed (1.4m)
$ npm --prefix viewer run test:browser -- test/linear-settings.spec.js -g "checks again after a minute" --repeat-each=15
  15 passed (11.4s)
$ node test-support/code-checks.js
code checks: passed
$ node test-support/supervised-run.js --timeout-ms 600000 --label test-support -- node --test test-support/test/*.test.js
# pass 192
# fail 0
```

After the privacy test additions:

```text
$ npm --prefix viewer test -- test/linear-privacy.test.js
# pass 1
# fail 0
$ node test-support/code-checks.js
code checks: passed
```

Size limits: `viewer/server.js`, `viewer/app/routes.js` and `viewer/pages/settings.js` are no longer than on main (`git diff --stat f63585fce HEAD`), and no limit was raised.

### Full run and later checks

- First full run, on `90873401db44d129af3eb5692f5dcb7fe4dccfb4`: failed; see Remediation 1.
- Passing full run, on `3b6b109ea7eee2b908b8e4db7220265e5d88041c`, the commit verification 2 passed:

```text
commit 3b6b109ea7eee2b908b8e4db7220265e5d88041c
suite viewer-browser exit 1 seconds 110
suite viewer-node exit 0 seconds 52
suite machine exit 0 seconds 60
suite test-support exit 0 seconds 61
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 0
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 1
suite code-checks exit 0 seconds 26
```

  The one failure, `viewer-browser`, is `viewer/test/app-mockup-split.spec.js:573` ("modified and middle comparison picture presses reach their picture pages", `browserContext.waitForEvent: Test timeout of 30000ms exceeded`). It is also on main:

```text
viewer/test/app-mockup-split.spec.js, on the comparison commit f63585fceff42cbc8bdc005a70a43f35cd5438aa
Run: WHEELCHAIR_FULL_RUN=1 npm --prefix viewer run test:browser -- test/app-mockup-split.spec.js -g "modified and middle comparison|legacy image card pictures open" --repeat-each=30
with 32 busy loops on 16 cores.
main:   15 failed, 45 passed. :573 failed 6 times, :588 failed 9 times
branch:  7 failed, 53 passed. :573 failed 3 times, :588 failed 4 times
Errors on both: "browserContext.waitForEvent: Test timeout of 30000ms exceeded." and "page.waitForURL: Test timeout of 30000ms exceeded."
```

  The main copy was a plain export of that commit in a scratch folder. The branch did not change this test or the pages it opens.

Focused checks on later commits: None. Later commits change plan files only.

## Known gaps / residual risks

- Nobody has signed in to the real Linear. The tests use a local fake built from Linear's public documents; the user does the first real sign-in.
- Not confirmed against the real service: which error code Linear gives for a missing issue (an unknown code becomes `linear-error`, as section 12 allows); whether it rewrites Markdown on saving, in which case an update whose reply was lost could settle as `conflict` instead of done (never posted twice).
- Linear answers 400 when revoking an already revoked token, so signing out after removing the app in Linear says it could not tell Linear. The sign-in is still removed here.
- A sign-out finished after a restart does not say whether Linear was told.
- Limits asserted only through shortened times or by reading: the 10 s wait at sign-out, the 5 s revoke limit, the 15 s request limit, the 10 s tick, and the 10,000-point query limit.

## Remediation rounds

### Remediation 1

Verification 1 (gemini-4-neon, checking the GPT builders) passed `90873401db44d129af3eb5692f5dcb7fe4dccfb4` with no gaps. The full run on that commit then failed:

```text
commit 90873401db44d129af3eb5692f5dcb7fe4dccfb4
suite viewer-browser exit 1 seconds 963
suite viewer-node exit 1 seconds 479
suite machine exit 1 seconds 555
suite test-support exit 0 seconds 61
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 0
suite install exit 0 seconds 1
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 0
suite code-checks exit 0 seconds 27
```

- One real gap, `settings-count`: `T/app-updates.spec.js` and `T/background-settings-surfaces.spec.js` expected nine Settings categories. Fixed by T12 (gpt-6-luna): both know the tenth, and the panel, opaque-content and sideways-scroll checks now cover the Linear section on desktop and phone. Re-run by the sub-lead: 22 passed; code checks passed.
- Six files failed only under the full run's load and passed alone on the same commit; the list is in `REMEDIATION-1.md`.

Verification 2 (gemini-4-neon) passed `3b6b109ea7eee2b908b8e4db7220265e5d88041c` with no gaps, and the full run on that commit is above. Five of the six files that had failed under load passed in it; the sixth is the one also failing on main.

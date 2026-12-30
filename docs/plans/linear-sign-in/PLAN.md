---
slug: linear-sign-in
status: done
created: 2026-12-29
---

# Sign in to Linear from Settings

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first.

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | Hub state is owner-only, but agents run as the same OS user and could open the file | Where the sign-in is kept, and what "kept from agents" can honestly promise on Linux, Mac and WSL | yes | promoted: Q4 |
| 2 | Linear documents a 30-minute window for retrying a refresh with the old token | Renewal must save the replacement safely and retry within that window | no | settled: Spec sections 2 and 4 |
| 3 | Create inputs for issues, comments, labels and attachments accept a client-supplied UUID v4 (public SDK schema); behaviour on a duplicate id is not documented | How a lost reply is reconciled: resend with the same id, or read by id first | no | settled: Decision 8 |
| 4 | Linear lists up to 32 absolute http or https return addresses per registration; any-port and exact-match rules are not documented | Treat matching as exact | no | settled: Decision 4 |
| 5 | The map's list of outside calls is representative, not complete | Only matters if the Spec relies on a shared HTTP client existing; none was found | no | settled: this work brings its own small client |
| 6 | Paid workspaces can require admin approval before a member connects an outside app | Settings must explain a refused or pending sign-in | no | settled: Spec sections 2 and 4 |
| 7 | The browser returns from another site, so the remembered-browser cookie may not be sent on that request | How the return page proves the sign-in was started here | no | settled: the cookie is SameSite=Lax (`viewer/server.js:1304`), so a top-level return carries it; the return also needs a matching single-use state value |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan thoroughly | Teammates see everything this writes | user |
| 2 | Posts come from the signed-in user, with a short line saying an agent wrote them; no separate app actor | One sign-in, no workspace admin install, and teammates can still tell who wrote it | user |
| 3 | Each workspace registers wheelchair once through Linear's prefilled page and the user pastes the client id (not secret) into Settings; no registration ships with wheelchair | The phone address is unique to each install and only its own registration can list it | user |
| 4 | The prefilled registration lists every address this install answers on (its served HTTPS address when serving is on, and its loopback address); sign-in returns to the one the browser is already using | Works from phone and computer with no further choice | defaulted |
| 5 | One Linear workspace and person per wheelchair install, held by the hub | Matches one user per install; the package names one workspace | defaulted |
| 6 | Sign-in asks for `read` and `write` only; `admin` is left to the part that sets up workspaces | Least access that covers issues, people, teams, labels and comments | defaulted |
| 7 | The sign-in is kept in an owner-only file held by the hub; no route, card, log, agent instruction, error or export ever carries it. An agent reading the user's files directly could still open it | Same footing as the agent CLIs' own logins, works on Linux, Mac and WSL with nothing extra to install, and signing out ends it | user |
| 8 | Every create carries an id wheelchair chose and saved before sending; after a lost reply it looks that id up before sending again | Linear's create inputs accept a UUID v4, and its behaviour on a repeat is undocumented | defaulted |
| 9 | Writes wait through an outage and belong to the person and workspace they were made for; signing out drops them after the confirmation says how many are waiting, and signing in as someone else never sends them | Nothing is posted under the wrong name | defaulted |
| 10 | Changes are checked about once a minute, asking only for what changed since the last check, and only when a later part has asked to be told | Well inside 5,000 requests an hour, and idle installs ask nothing | defaulted |
| 11 | The ten Linear Settings mockups are agreed (question ccb2ab5a-d954-8517-d71f-4466efe5e98a, group ga-ba2b195c-b264-4e74-96f7-0cd148cd678f), in this order: eaabd5f9-f29d-4841-b9d3-01805b3c519c `docs/plans/linear-sign-in/artifacts/mockup-linear-setup-phone.html` Setup · phone 390x844; f6edbdcd-c978-4b24-b462-d30050556cf7 `docs/plans/linear-sign-in/artifacts/mockup-linear-registered-phone-v2.html` Ready to sign in · phone 390x844; 1f6610f9-3665-45bb-add1-854b15dba095 `docs/plans/linear-sign-in/artifacts/mockup-linear-refused-phone-v2.html` Sign-in refused · phone 390x844; e2c5a5e5-2a61-4555-b5cc-72e451f65967 `docs/plans/linear-sign-in/artifacts/mockup-linear-pending-phone-v2.html` Waiting for approval · phone 390x844; 65db3dbe-24bd-4a87-9b45-4fe740a4d96a `docs/plans/linear-sign-in/artifacts/mockup-linear-connected-phone.html` Connected · phone 390x844; d4701509-5ea3-4cf4-9756-3ed5c76369f3 `docs/plans/linear-sign-in/artifacts/mockup-linear-unreachable-phone.html` Linear unreachable · phone 390x844; aaccc5a0-8d72-43e9-b5bd-9b1faabdb745 `docs/plans/linear-sign-in/artifacts/mockup-linear-ended-phone.html` Sign-in ended · phone 390x844; b4a36e0a-3db9-42f9-892e-35cb8662fa73 `docs/plans/linear-sign-in/artifacts/mockup-linear-signout-phone-v2.html` Sign-out confirmation · phone 390x844; e7f00b97-0808-448f-a722-91aa19e1fc70 `docs/plans/linear-sign-in/artifacts/mockup-linear-setup-desktop.html` Setup · desktop 1280x800; dd65089c-f217-4d0b-9517-e61f62a50282 `docs/plans/linear-sign-in/artifacts/mockup-linear-connected-desktop.html` Connected · desktop 1280x800 | They match the rest of Settings and separate a sign-in that ended from Linear being down | user |
| 12 | The shared Linear service lives in `viewer/app/linear/`, inside the hub, with one entrance. The alternative was a new top-level home for outside-service connectors | One hub owns the account, and boards, threads, cards and handoffs already live there, so later parts call it directly. A top-level home would split each rule in two and pays off only with a second outside service or machines calling Linear themselves, neither planned. Moving it later is simple while callers use only the entrance. `connectors/` is for agent CLIs by contract (`connectors/contract.js:24`) | defaulted |
| 13 | Signing in as a different person or workspace while writes wait is turned away with an explanation; signing out first is the way to drop them | Refines Decision 9 without an extra screen or a held second sign-in | defaulted |
| 14 | The agent line reads "Written by an agent in Wheelchair." | Short, and says who and where | defaulted |
| 15 | The "Waiting for approval" screen keeps its look, but its text is conditional | Wheelchair cannot tell a pending approval from a half-finished sign-in | defaulted |
| 16 | This part writes only issues (with existing labels) and comments, and reads people, teams, projects, labels and states. Creating labels goes to the project lead part; IDEA.md reworded | The user: "creating labels would be good to have but that might be a project lead thing ... let's go with A". The coordinator was told | idea-change |
| 17 | The prefilled registration link works as designed: the user opened it on 2026-12-29, the name and both return addresses (served HTTPS and `http://127.0.0.1:7373`) were filled in, and Linear saved it with Public, Client credentials and Webhooks off | Settles the return address and grant type questions on the real form. Developer name was blank, so the link also fills it in | user |
| 18 | While the Linear section is open, wheelchair checks the connection on opening and once a minute | Otherwise a removed sign-in could read Connected for most of a day; refines Decision 10 | review-round-1, review-round-2 |
| 19 | One sign-in attempt at a time, and "Waiting for approval" is a lasting notice rather than a state | Simpler, and an admin's approval usually takes longer than ten minutes | review-round-1 |
| 20 | One allowance threshold (checks pause) and one wait on 429; no per-operation limits | Normal checking uses about 120 of 5,000 requests an hour | review-round-1 |
| 21 | Subscribers resume by saved name, issues and comments keep separate positions, and `reset` is worked out from the saved file | Restarts and sign-outs would otherwise skip teammates' changes silently | review-round-1, review-round-2 |
| 22 | Noticing changes made in Linear moves to its own thread, "Notice changes made in Linear" (question bf243f25-722e-6057-926b-8d6ff3fafee0, **Split it off**). Decisions 10 and 21 and the checks half of Decision 20 go with it; the last full draft is section 8 of this file at commit 8caa8e479 | It kept drawing findings while the rest settled, and nothing the user sees in this part needs it | idea-change |

## Spec

The service is one folder inside the hub, entered only through `index.js`. The names `hub.linear` and the files below are its whole outside surface; later package parts call it directly.

### How it flows

```mermaid
flowchart TD
  A[Paste the client ID in Settings] --> B[Press Sign in]
  B --> C[Allow wheelchair in Linear]
  C --> D{Did Linear send you back?}
  D -- allowed --> E[Save the sign-in, show person and workspace]
  D -- refused, cancelled or not finished --> F[Say what happened] --> B
  E --> G[Renew once a day]
  G -- Linear is down --> H[Keep trying by itself] --> G
  G -- sign-in ended --> I[Ask you to reconnect] --> B
  E --> J[Later parts read and write issues and comments]
  J --> K[Save each write first, then send it]
  K -- reply lost --> L[Look in Linear before sending again] --> K
  E --> M[Sign out: tell Linear, drop waiting posts, delete the sign-in]
```

### Mockups

| Path | Screen / state | Size |
|---|---|---|
| `docs/plans/linear-sign-in/artifacts/mockup-linear-setup-phone.html` | Setup · phone | 390x844 |
| `docs/plans/linear-sign-in/artifacts/mockup-linear-registered-phone-v2.html` | Ready to sign in · phone | 390x844 |
| `docs/plans/linear-sign-in/artifacts/mockup-linear-refused-phone-v2.html` | Sign-in refused · phone | 390x844 |
| `docs/plans/linear-sign-in/artifacts/mockup-linear-pending-phone-v2.html` | Waiting for approval · phone | 390x844 |
| `docs/plans/linear-sign-in/artifacts/mockup-linear-connected-phone.html` | Connected · phone | 390x844 |
| `docs/plans/linear-sign-in/artifacts/mockup-linear-unreachable-phone.html` | Linear unreachable · phone | 390x844 |
| `docs/plans/linear-sign-in/artifacts/mockup-linear-ended-phone.html` | Sign-in ended · phone | 390x844 |
| `docs/plans/linear-sign-in/artifacts/mockup-linear-signout-phone-v2.html` | Sign-out confirmation · phone | 390x844 |
| `docs/plans/linear-sign-in/artifacts/mockup-linear-setup-desktop.html` | Setup · desktop | 1280x800 |
| `docs/plans/linear-sign-in/artifacts/mockup-linear-connected-desktop.html` | Connected · desktop | 1280x800 |

These settle the look. Where a state has no mockup of its own (`different-account`, `start-again`, `cancelled`, `address_changed`), it uses the notice box of the refused screen or a plain line in the same card. Reconnect while signed in but ended uses the "Sign-in ended" screen. The approval text differs from its mockup as section 2 says. A pending count of one reads "1 post is still waiting"; with none, that line is absent.

### Files

`viewer/app/linear/`:
- `index.js`: the only entrance, `hub.linear`; status, timer tick, close.
- `registration.js`, `signin.js`, `client.js` (HTTP, limits, error kinds), `reads.js`, `writes.js`, `routes.js`.

Pages: `viewer/pages/linear-settings.js`, `linear-return.html`, `linear-return.js`.

State, in `<hub state>/linear/` (folder 0700, files 0600, written with `atomicWrite` through `state.queued`): `registration.json`, `signin.json`, `writes.json`. A missing file means empty. An unreadable file never stops the hub from starting: status becomes `ended`, reason `unreadable`, and the file is kept until the user reconnects or signs out.

### 1. Registration

- Return addresses are `<origin>/wheelchair/app/linear-return` for the served HTTPS origin, when serving is on, and `http://127.0.0.1:<port>`. `server.js` passes both origins to `new Hub({...})` on the existing line. It already reads the served origin at start (`viewer/server.js:2135`).
- The link is `https://linear.app/settings/api/applications/new` with `oauth.client_name=Wheelchair` (Linear refuses names containing "Linear"), `developer.name=Wheelchair`, `oauth.grant_types=authorization_code`, and `oauth.redirect_uris` repeated once per address. Distribution stays at Linear's default, private.
- The client ID is trimmed and must match `[A-Za-z0-9_-]{8,128}`. Values starting `lin_` are refused with "That is a key, not a client ID", and are neither stored nor echoed. The first sign-in is the real check.
- Saving stores the client ID and the addresses listed at that moment.
- It can be changed whenever there is no working sign-in (signed out or ended). Otherwise the answer is 409, "Sign out first". Changing it closes the open attempt. Changing it keeps waiting writes, which belong to the person and workspace.
- **Served address changed:** status carries `address_changed` and the missing address. Settings explains adding it in Linear, with a button that records it as done. An existing sign-in keeps working, because renewal sends no return address.

### 2. Sign-in

1. `POST /settings/linear/sign-in` passes the existing cookie and origin check (`viewer/server.js:1334`). It is offered only when signed out or ended; while connected it answers 409. The request's `Origin` picks the return address, so the user returns to the address they are using.
2. The hub makes an attempt in memory: random 32-byte state (only its hash kept), PKCE verifier, return address, client ID, 10-minute expiry. There is one attempt at a time; a new one replaces the old. Opening it sets the `unfinished` notice.
3. It answers with `https://linear.app/oauth/authorize` carrying `response_type=code`, client ID, return address, `scope=read,write`, state, `code_challenge`, `code_challenge_method=S256` and `prompt=consent`, so the user always sees which account and workspace they are allowing. The page opens it in the same tab.
4. Linear returns to `/wheelchair/app/linear-return`, a normal app page: add the name to `APP_PAGES` (`viewer/server.js:1753`), no new line. The remembered-browser cookie is `SameSite=Lax` (`:1304`), so it arrives.
5. `linear-return.js` is the page's first script. It reads the values, immediately replaces the address with the clean path, then sends them once to `POST /settings/linear/return`.
6. The hub matches the state, checks that the request origin equals the attempt's, marks the attempt used, exchanges the code, reads `viewer` and `organization`, saves, then answers. Just before saving it checks the attempt is still the current one, so an attempt replaced or closed during the exchange (by a new Sign in, a changed client ID or a sign-out) saves nothing and reports `start-again`.

**Why a page plus a POST rather than a GET that signs in:** it reuses the existing cookie and origin rules, a reload or link preview cannot use up the code, and `server.js` does not grow. The server logs no request addresses today, and browser error capture records only the path (`viewer/pages/browser-errors.js`). Keep both true, and never put the values in an error.

| Case | Result |
|---|---|
| Browser not remembered | Existing 401 page; the attempt stays open. The code is useless without the hub's verifier |
| User cancels (`access_denied`) | `cancelled`; any earlier sign-in is untouched |
| Any other `error` | `refused`, fixed text; Linear's description is not shown |
| Workspace approval pending | Linear shows its own request screen and may never return, so wheelchair cannot tell this from a sign-in left half done. The `unfinished` notice covers both: the "Waiting for approval" screen with the text "Sign-in isn't finished. If Linear says a workspace admin has to approve the app, ask one, then sign in again." It outlives the 10-minute attempt |
| Unknown or expired state, or hub restarted meanwhile | `start-again` |
| Same return sent twice | The recorded outcome is repeated for 10 minutes; no second exchange |
| Two tabs | The newer attempt counts; the older tab gets `start-again` |
| Exchange fails or times out | `start-again`; the code is never retried |
| Same person and workspace | Sign-in replaced; writes kept |
| Different person or workspace, nothing waiting | Replaced |
| Different person or workspace, with writes waiting | `different-account`: the new sign-in is revoked and not saved, the earlier one and its writes are untouched. Settings names both people and workspaces and the count, and says to sign in as the earlier person, or sign out first to drop the writes |

The latest of `unfinished`, `cancelled`, `refused`, `start-again` and `different-account` is kept in memory as the status `notice` until the next outcome, attempt, successful sign-in or sign-out, and is shown on the signed-out or ended screen the user returns to. Every outcome sends the return page on to the Linear section in Settings; a return page that cannot reach the hub says so and offers Try again without putting the values back in the address.

### 3. The stored sign-in

`signin.json` holds access token, refresh token, expiry, scope, client ID, workspace `{id,name,url_key}`, person `{id,name}`, `renewing_since`, `signing_out` and `ended {reason, at}`. Only `signin.js` reads it. It hands an access token only to `client.js`, and through `secretsToRedact()` gives both tokens to `problem-report.js` for removal.

- Status is built from a named list of fields and never by copying the record. It stays out of `GET /settings`, whose projection already names its fields (`viewer/app/settings.js:887`).
- Errors are created from a kind and a fixed sentence. Raw response bodies, headers and causes are never attached, because route errors can reach the browser (`viewer/server.js:2228`).
- Nothing Linear-related goes into threads, cards, prompts, session environments or `/api/machine/*`.
- Problem reports remove both tokens from every text in the hub before any text goes to a machine for filtering (`viewer/app/problem-report.js:177`, `filterWithContext`), and also add them to the known secrets (`:111`). `credential-guard.js` gains `lin_oauth_` and `lin_refresh_` beside `lin_api_` (`viewer/pages/credential-guard.js:34`).

**Privacy test:** plant distinct marker tokens, then search the real output of each surface: every `/settings/linear` route including failures, `GET /settings`, `/settings/revision`, a thread's chat, a problem report whose log contains a marker, a handoff export, an archived thread's files, the launch and report-filter requests sent to the fake machine, and hub stdout and stderr. The fake Linear service also echoes tokens in error bodies.

### 4. Renewal

- Access lasts 24 hours. Renew when under 2 hours remain, on the hub tick and before any call. This runs about once a day even when nothing else uses Linear, so an idle install stays signed in.
- **Status is checked while looked at.** `linear-settings.js` sends `POST /settings/linear/check` when the section opens and once a minute while it stays open and visible. When signed in, the hub then starts one small `viewer` read in the background, unless a check started less than 30 s ago. `GET /settings/linear` never starts one. In `trouble` the hub tick repeats the check on the backoff below, page open or not. Any successful answer clears `trouble`. The result reaches the page through the live refresh.
- One renewal runs at a time and all callers share it. Sign-in, renewal and sign-out use one queue.
- Order: save `renewing_since`; send; save the new pair atomically; only then use it. If the save fails, the new pair is not used, and the renewal is retried with the old refresh token.
- **Lost reply, crash or restart:** `renewing_since` is still set, so the next tick or start renews at once with the old refresh token, which Linear accepts for 30 minutes.
- **Sleep:** times are compared with the clock, not counted by timers, so the first tick after waking renews if due.
- Temporary (network, timeout, 5xx, 429): keep the sign-in, retry after 5 s, doubling to 5 min.
- Ended: `invalid_grant` (reason `expired`), or `invalid_client` (reason `registration`).
- A 401 on a call triggers one renewal and one retry. A second 401 ends the sign-in (reason `revoked`).

| `state` | Meaning | Offers |
|---|---|---|
| `setup` | No client ID | Registration link, client ID entry |
| `signed-out` | Client ID saved; `notice` says how the last attempt went | Sign in, change client ID |
| `connected` | Working; shows person and workspace | Sign out |
| `trouble` | Signed in, but Linear unreachable or limiting; `since`, `retry_at` | Nothing needed; sign out |
| `ended` | Needs the user; `reason` | Reconnect, sign out, change client ID |

### 5. Sign-out

1. Settings shows the waiting count, and the request sends it back.
2. In one step on the write queue: compare the count with what is waiting now; if more are waiting, answer 409 with the new count and change nothing; otherwise save `signing_out` in `signin.json`. From that save on, `writes.add` throws `signed-out`, the sender starts nothing new, any open attempt is closed, and nothing may use the sign-in except the revoke. A restart that finds `signing_out` finishes the job from step 4.
3. Give a write already in progress up to 10 s to settle. Wait for a renewal request already sent; drop one that is only waiting.
4. Revoke at `https://api.linear.app/oauth/revoke`, 5 s limit, one try. It does not wait for a limit pause (section 9).
5. **Whether or not Linear answered**, clear the waiting writes, and delete `signin.json` last, so the marker survives until everything else is done. Keep the registration and the settled keys.
6. If revoking failed, say wheelchair no longer has access but Linear could not be told, and that the user can remove Wheelchair in Linear's settings.

A write in progress when sign-out starts may still land.

### 6. Service interface

`hub.linear`:
- `status()`, `identity()` → `{workspace, person}` or null.
- Reads: `issue(id)`, `issues({filter, after})`, `comment(id)`, `comments({issueId, after})`, and `people`, `teams`, `projects`, `labels`, `workflowStates`, each `({teamId?, after})`.
- Writes: `writes.add(...)`, `writes.get(key)`, `writes.onSettled(prefix, handler)`.

Lists return `{items, next}`, 50 per page; callers pass `next` back as `after`. Issue filters are a small named set: ids, team, project, assignee, state, updated since. Callers never send GraphQL. Records are plain objects with UUIDs; comments include `parent_id`, `author` and `agent_written`.

Failures throw one class with `kind`: `signed-out`, `ended`, `offline`, `busy` (with `retry_at`), `not-found`, `not-allowed`, `invalid`, `linear-error`.

Later parts add: noticing changes made in Linear (its own thread, section 8); label and status creation (workspace setup); attachment and file upload operations (handoff files; the schema has `attachmentCreate` and `fileUpload`); reply decisions (comments). Reading comments and posting a threaded reply are included now.

### 7. Writes

Operations: `createIssue`, `updateIssue` (including adding and removing labels), `createComment`, `updateComment`.

- `writes.add({key, op, issueId, input})` saves before returning `{key, id}`. `key` is the caller's own stable name for the action. Keys are matched together with the entry's owner. Adding the same key again for the same owner returns the same entry, so a caller that crashes and repeats itself does not post twice.
- A create's UUID v4 is chosen here (Decision 8), so a comment can target an issue still waiting to be created.
- Each entry stores its owner (workspace and person), checked before every send. While `ended`, new writes are accepted for that same owner. While signed out, `add` throws `signed-out`.
- One sender handles one write at a time, in order within each issue. A waiting entry holds only its own issue; being offline or limited (section 9) holds all.
- The entry is saved as `sending` before the request. After a lost reply, a 5xx, or a restart that finds `sending`, it is `uncertain` and settled first:
  - **Create:** look the id up, including archived items. Found means done. Not found means send again with the same id. If that is refused, look up once more before failing.
  - **Update:** `updatedAt` is read and saved before the first send. Afterwards read the item again. All sent fields match: done. `updatedAt` unchanged: send again. Otherwise settle as `conflict`, so a teammate's later edit is not overwritten; the caller re-reads and decides.
- Temporary (offline, 429, 5xx, renewal): keep waiting, 5 s doubling to 5 min. An entry Linear keeps answering with 5xx for 24 hours while other calls work settles as `linear-error`.
- Permanent: `invalid`, `not-allowed`, `not-found`, `conflict`. Writes depending on a failed create settle as `parent-failed`.
- **What the caller learns:** `onSettled` receives `{key, id, ok, record | kind}` at least once, and again after a restart until its handler finishes. The key, owner and id are then kept 30 days to recognise repeats; another person or workspace using the same key gets a new entry. `writes.get` and `onSettled` also cover only the signed-in owner's entries; a result not yet delivered for someone else waits until they sign in again, or is dropped with its key after 30 days.
- **Agent line:** the text is "Written by an agent in Wheelchair." `writes.js` alone adds it, when the entry is saved, as a final paragraph on comment bodies and on any issue description it sends. If the text already ends with the line, it is not added again. Changes to status, labels or assignee have no text to carry it. The same module sets `agent_written` on reads, so the comment part can ignore wheelchair's own posts even though they share the user's name.

### 8. Noticing changes: not in this part

Moved to its own thread (Decision 22). Nothing here polls Linear for changes.

### 9. Limits

- `client.js` is the only sender, so one limit covers every caller. At most four calls run at once, each with a 15 s limit and redirects refused.
- On 429 or `RATELIMITED`, all calls except the sign-out revoke wait for `Retry-After`, else 60 s. That wait is never held inside a state queue, so sign-out can always go ahead. A limited write was refused, so it is not `uncertain`.
- Queries are fixed documents; every nested list names its own small page size (at most 20), which keeps each query well under 10,000 points.

### 10. Settings, live refresh, documents

Routes, all under the existing `/api` authentication:

| Route | Body | Answer |
|---|---|---|
| `GET /settings/linear` | | status |
| `PUT /settings/linear/registration` | `{client_id}` or `{addresses_added:true}` | status |
| `POST /settings/linear/check` | | status |
| `POST /settings/linear/sign-in` | | `{url}` |
| `POST /settings/linear/return` | `{state, code}` or `{state, error}` | `{outcome, status}` |
| `POST /settings/linear/sign-out` | `{waiting}` | `{status, revoked}` |

Status fields: `state, reason, notice, since, retry_at, person{name}, workspace{name}, waiting_writes, client_id, registration_url, addresses, address_changed`.

Changes to frozen files:
- `routes.js:152-153`: replace the theme and background lines with one small lookup of three literal `require`s.
- `settings.js`: first move `CATEGORIES` and `ALIASES` (from `:10`) to `viewer/pages/settings-categories.js`, then add the `linear` category, its `BLOCKS` entry (`:3983`) and a constant repaint key. All other behaviour is in `linear-settings.js`.
- **Live refresh:** add a `linear` domain to `settingsRevs` (`viewer/app/hub.js:27`), bumped on every status change. The page's existing poll (`viewer/pages/settings.js:210`) gains one `run('linear', ...)` line, guarded by the open section like its neighbours, that calls `linear-settings.js`, which reads the status and repaints without disturbing a half-typed client ID. No second poll.
- **Hub timer:** a 10 s tick through `launch`, added to the timer list in `close()`.

Documents, in the same change: new `docs/guide/linear.md` (set up, sign in, approval, reconnect, sign out, what is kept and that an agent reading the user's files could open it) plus its index line; `viewer/app/API.md`; `viewer/AGENTS.md` rows. Remap guide `Source:` lines into `settings.js`, `routes.js` and `hub.js` by script.

### 11. Owners

- Registration, addresses, link: `registration.js`; callers `routes.js`, `signin.js`.
- Attempts, stored sign-in, renewal, revoke, `secretsToRedact()`: `signin.js`; callers `routes.js`, `client.js`, `writes.js` (owner and sign-out fence), `problem-report.js`.
- HTTP, limits, error kinds: `client.js`; callers `signin.js`, `reads.js`, `writes.js`.
- Queries and record shapes: `reads.js`; callers `index.js`, `writes.js`.
- Queue, ids, lost replies, agent line: `writes.js`; callers through `index.js`.
- Status, tick, close: `index.js`; callers `hub.js`, `routes.js`, later parts.
- Settings section: `linear-settings.js`. Return page: `linear-return.js`.

### Linear behaviour not confirmed, and what the design does about it

No agent signs in to the real Linear; the user does that after the build.

- Error codes for a refused or pending approval: any `error` other than `access_denied` is `refused`; no return at all leaves the `unfinished` notice.
- Error codes beyond `RATELIMITED`: anything unrecognised becomes `linear-error` with fixed text.
- What a repeated create id returns: the id is looked up first and again after a refusal.
- Whether revoking one sign-in ends the person's other Wheelchair sign-ins: a replaced sign-in for the same person is therefore not revoked. A turned-away `different-account` sign-in belongs to someone else, so revoking it cannot end the kept one.
- Whether a non-admin can register: Settings tells them to ask an admin for the client ID.

### Validation

`viewer/test/helpers/linear.js` is a local fake with authorize, token, revoke and GraphQL. It can drop a reply after applying it, delay, limit, rotate tokens and move its clock. Node tests construct the service with a fake address and clock. Full-server tests use `WHEELCHAIR_LINEAR_TEST_URL`, **accepted only for `http://127.0.0.1`**.

New files, because the matching suites (`app-settings`, `app-handoff`, `app-archive-confirmed`, `app-hub-runtime`, `app-settings.spec`) are over 1,000 lines:

```bash
npm --prefix viewer test -- test/linear-signin.test.js    # sections 1, 2, 4, 5
npm --prefix viewer test -- test/linear-client.test.js    # sections 6, 9
npm --prefix viewer test -- test/linear-writes.test.js    # section 7
npm --prefix viewer test -- test/linear-privacy.test.js   # section 3, full server
npm --prefix viewer test -- test/app-pages.test.js test/problem-report.test.js test/report-filter.test.js   # extended
npm --prefix viewer run test:browser -- test/linear-settings.spec.js   # states, clean address, live refresh, phone width
node test-support/code-checks.js
```

The builder should confirm the path form after `--`. Restart tests close and rebuild the service on the same folder at each saved step, including after sign-out clears the waiting writes and before `signin.json` is deleted: cleanup finishes and the settled keys survive. A real-hub test shows an open Linear section move from connected to ended after the fake revokes access.

Test map: `viewer/app/linear/**` to the four Node files; `viewer/pages/{linear-*,settings-categories}*` to the browser spec, plus `app-settings.spec.js` for the categories file.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| A renewal reply is lost and the computer then sleeps past 30 minutes | Two unlikely things together; the user reconnects | planning |
| Someone deletes a wheelchair comment before its lost reply is checked, so it is posted again | Needs a lost reply and a deletion within seconds | planning |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | Follow the fake Linear's redirect through a real browser and viewer, on loopback and on a served HTTPS origin. The remembered browser lands in Linear Settings showing the fake identity, the return values are gone from the address, and the fake saw exactly one exchange | review-round-1 |
| 2 | Start the real hub with a sign-in due for renewal and no Linear page open. The timer's renewal reaches the fake Linear and a later read uses the newly saved pair. Hold a renewal during shutdown: nothing is written after close returns | review-round-1 |
| 3 | Hold one tab's exchange at the fake Linear, start a second attempt through the real hub, then release the first. The first reports `start-again` and saves nothing; the second connects | review-round-2 |
| 4 | Let the opening check succeed, then revoke at the fake Linear and advance the page clock one minute with the section still open. A second check is sent and the section shows the sign-in ended | review-round-3 |
| 5 | Make a check fail, close the section, restore the fake Linear and advance the hub clock to the retry. The hub reaches Linear by itself and the status returns to connected | review-round-3 |
| 6 | Put the real client into a `Retry-After` pause with a renewal waiting in it, then sign out. The fake receives one revoke before the pause ends and sign-out finishes in time | review-round-3 |

## Review Rounds

### Round 1 — 2026-12-29

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `d2e84ae620cc77aba7d792c405374461d75f5a08`. **Outcome:** unclean

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| both | major | A restarted subscriber is treated as new and loses changes | upheld | Section 8: saved names resume; D21 |
| intent | major | Removed access or an outage can read Connected for most of a day | upheld | Section 4: status checked when looked at; D18 |
| intent | major | Signing out and in again leaves subscribers stale with no signal | upheld | Section 8 `reset`; D21 |
| mechanics | blocking | One shared position can skip comments after an issue page is saved | upheld | Section 8: separate positions |
| mechanics | major | The sign-out marker is in the first file deleted | upheld | Section 5 step 5: deleted last |
| mechanics | major | An open attempt can sign back in after a sign-out | upheld | Section 2 step 6, section 5 step 2 |
| mechanics | major | A post added during sign-out is dropped uncounted | upheld | Section 5 step 2 |
| mechanics | major | Report texts reach machines before tokens are removed | upheld | Section 3; checked at `problem-report.js:173-212` |
| mechanics | major | A kept key can suppress a write in another workspace | upheld | Section 7: keys matched with owner |
| intent | minor | The approval screen vanishes after ten minutes | upheld | `unfinished` notice; D19 |
| intent | minor | Five open attempts is more than needed | upheld | One attempt; D19 |
| intent | minor | Limits heavier than the load | upheld | Section 9 cut; D20 |
| both | minor | A second five-second poll | upheld | Section 10: existing poll |
| intent | minor | Token owner contradicts the problem report rule | upheld | `secretsToRedact()` |
| mechanics | minor | Limited writes: all, or one operation | upheld | All wait; section 9 |
| mechanics | minor | Real redirect through a browser | check-once-built | Row 1 |
| mechanics | minor | Timer renewal and shutdown in the real hub | check-once-built | Row 2 |

### Round 2 — 2026-12-29

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `f1656d158d18d3461c9edc2ef7f6dd707cba2671`. **Outcome:** unclean

**Changed since Round 1:** (diff `d2e84ae62..f1656d158`)

- Section 2: one attempt at a time, checked again before saving; lasting `unfinished` notice; the `waiting` state is gone.
- Section 3: `secretsToRedact()`; report texts cleaned in the hub before machines see them.
- Section 4: the connection is checked when the Linear section is opened.
- Section 5: sign-out counts and closes in one step; `signin.json` deleted last.
- Section 7: kept keys matched with their owner.
- Section 8: separate positions for issues and comments; saved subscriber names; `reset` rule.
- Section 9: one threshold, one wait on 429.
- Section 10: the page's existing poll. Section 11 and Validation follow these.
- Check Once Built rows 1 and 2; Decisions 18 to 21.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | `subscribe` undefined for a new name while signed out | upheld | Section 8: saved at once; `reset` is the one start signal |
| mechanics | major | A restart between sign-in and reset loses the reset | upheld | Section 8: decided from the saved file, one save |
| mechanics + intent (minor) | major | Old workspace's undelivered changes survive sign-out | upheld | Section 5 step 5, section 8 owner |
| mechanics | major | `writes.get` and `onSettled` have no owner rule | upheld | Section 7 |
| mechanics | major | An open section can stay Connected after access is removed | upheld | Section 4: once a minute while open |
| mechanics | major | A limit pause can hold up the revoke | upheld | Section 5 step 4 |
| intent | minor | Status reads restart checks, and nothing retries in an outage | upheld | Section 4: separate check route, tick retries |
| intent | minor | No position when a workspace has no comments | upheld | Section 8: explicit empty position |
| mechanics | minor | Attempt replaced during an exchange | check-once-built | Row 3 |

### Round 3 — 2026-12-29

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `a2ecfce11f40d39ad086c0ffcb44bce16ec6a224`. **Outcome:** unclean

**Changed since Round 2:** (diff `f1656d158..a2ecfce11`)

- Section 4: a separate check route, on opening and once a minute while open; the tick retries in `trouble`.
- Section 5: sign-out clears `changes.json` except names; the revoke ignores limit pauses.
- Section 7: lookups and results cover only the signed-in owner.
- Section 8: `subscribe` always saves and resolves; `reset` decided from the saved file and its owner; explicit empty positions.
- Section 10: `check` route; section guard. Validation and Check Once Built row 3.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | major | A repeated `reset` key can hide a later reset | upheld | Section 8: fresh key each time |
| mechanics | major | Old workspace's queued changes can be delivered before the first tick | downgraded | Minor: needs a stuck delivery and a workspace switch within one 10 s tick, and the `reset` that follows reloads everything. Fixed anyway in one sentence, section 8 |
| intent | minor | `reset` step runs with no subscribers | upheld | Section 8: only with a saved name |
| intent | minor | Sign-out can wait on a paused renewal | upheld | Section 5 step 3 |
| mechanics | minor | Second check while the section stays open | check-once-built | Row 4 |
| mechanics | minor | Recovery without the page open | check-once-built | Row 5 |
| mechanics | minor | Sign-out during a limit pause | check-once-built | Row 6 |

### Round 4 — 2026-12-29

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `e1d25f6ae304ea4757d31121130da88aee92d90b`. **Outcome:** clean

**Changed since Round 3:** (diff `a2ecfce11..e1d25f6ae`)

- Section 8 (noticing changes) removed to its own thread, with `changes.js`, `changes.json`, their owners, tests and risk; IDEA.md follows (Decision 22).
- Section 5: sign-out waits only for a renewal already sent; clears writes, then `signin.json`.
- Section 9: no allowance threshold; one wait on 429.
- Check Once Built rows 4 to 6; row 2 reworded.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| both | minor | Section 8 summary contradicts the outage retry | upheld | Summary cut; section 4 owns it |
| intent | minor | "Reset header" no longer named | upheld | Section 9: `Retry-After`, else 60 s |
| mechanics | minor | A paused renewal could hold the queue sign-out needs | upheld | Section 9: the wait is outside the queues; Check Once Built row 6 |
| mechanics | minor | Restart test names deletes that no longer exist | upheld | Validation reworded |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Talk to Linear: client, reads and a local fake Linear | `viewer/app/linear/{client,reads}.js`, `viewer/test/helpers/linear.js`, `viewer/test/linear-client.test.js` | standard | `wc-890cef43787e-worker-2` (gpt-6.1-terra, effort xhigh) | `linear-client.test.js`, code checks | done |
| T2 | Sign in, stay signed in and sign out (tricky) | `viewer/app/linear/{index,registration,signin,routes,writes}.js`, `viewer/app/hub.js`, `viewer/server.js`, `viewer/app/routes.js`, `viewer/test/linear-signin.test.js` | standard, effort xhigh | `wc-890cef43787e-worker-4` (gpt-6.1-terra) | `linear-signin.test.js`, neighbours, code checks | done |
| T3 | Posts that survive an outage and never go out twice (tricky) | `viewer/app/linear/{writes,index}.js`, `viewer/test/linear-writes.test.js` | heavy (escalated from standard, effort xhigh) | `wc-890cef43787e-worker-10` (gpt-6.2-sol) | `linear-writes.test.js`, neighbours, code checks | done |
| T4 | The Linear section in Settings and the return page; Check Once Built 1, 4 | `viewer/pages/{linear-*,settings*}`, `viewer/test/linear-settings.spec.js`, `viewer/test/app-pages.test.js` | standard | `wc-890cef43787e-worker-11` (gpt-6.1-terra, effort xhigh) | `linear-settings.spec.js`, `app-settings.spec.js`, `app-pages.test.js`, code checks | done |
| T5 | Keep the sign-in out of every output; Check Once Built 2, 3, 5, 6 | `viewer/app/problem-report.js`, `viewer/pages/credential-guard.js`, `viewer/test/{linear-privacy,linear-hub,problem-report,report-filter}.test.js` | standard | `wc-890cef43787e-worker-9` (gpt-6.1-terra, effort xhigh) | `linear-privacy.test.js`, `linear-hub.test.js`, `problem-report.test.js`, `report-filter.test.js`, code checks | done |
| T6 | Guide, reference pages and test selection | `docs/guide/**`, `viewer/app/API.md`, `viewer/AGENTS.md`, `test-support/test-map.json` | standard | `wc-890cef43787e-worker-14` | test-support suite, picker output, code checks | done |
| T7 | Fit the privacy tests to the finished queue and tidy the report removal | `viewer/app/problem-report.js`, `viewer/test/{linear-privacy,linear-hub,problem-report}.test.js` | standard | `wc-890cef43787e-worker-12` (gpt-6.1-terra) | `linear-privacy.test.js`, `linear-hub.test.js`, `problem-report.test.js`, code checks | done |
| T8 | Small fixes to the Linear Settings page | `viewer/pages/linear-settings.{js,css}`, `viewer/test/linear-settings.spec.js` | standard | `wc-890cef43787e-worker-13` (gpt-6.1-terra) | `linear-settings.spec.js`, code checks | done |
| T9 | Make the test data match the real queue and Linear's documented answers | `viewer/test/helpers/linear.js`, `viewer/test/linear-{signin,client}.test.js`, `viewer/test/linear-settings.spec.js` | standard | `wc-890cef43787e-worker-15` | the five Linear Node suites, `linear-settings.spec.js`, code checks | done |
| T10 | Complete the Linear guide and reference pages | `docs/guide/{linear,README}.md`, `viewer/app/API.md`, `viewer/AGENTS.md` | standard | `wc-890cef43787e-worker-16` | citations opened, code checks | done |
| T11 | Any successful answer from Linear clears the trouble state; fill test gaps | `viewer/app/linear/index.js`, `viewer/test/{linear-hub,linear-writes}.test.js` | standard | `wc-890cef43787e-worker-17` | `linear-hub.test.js`, `linear-writes.test.js`, neighbours, code checks | done |
| T12 | Two older Settings browser tests must know the Linear category (remediation 1) | `viewer/test/app-updates.spec.js`, `viewer/test/background-settings-surfaces.spec.js` | light | `wc-890cef43787e-worker-18` (gpt-6-luna) | the two browser specs, code checks | done |

## Log

- Linear facts checked 2026-12-29 (linear.app/developers and the public SDK schema): PKCE exchange and refresh need no client secret; access lasts 24 hours; refresh tokens rotate and last 30 days from issue, with a 30-minute retry window; revoke at `POST https://api.linear.app/oauth/revoke`; OAuth limits are 5,000 requests and 2,000,000 complexity points per hour per user, 10,000 points per query; limited responses are HTTP 429 with code `RATELIMITED` and `Retry-After`; `createAsUser` works only with `actor=app`.
- Overlap look on 2026-12-29: no running thread touches this work apart from the package coordinator.
- MAP.md's Not checked items: Linear's contracts are settled by the docs, the schema and Decision 17 or tolerated as the Spec lists; platform sleep is handled by comparing clock times; the outside-call inventory is not relied on.
- Second overlap look on 2026-12-29: nothing new.
- Split after round 3 (card bf243f25-722e-6057-926b-8d6ff3fafee0). Stub handoff: complete (stub card ab8a41d1-e097-d91a-f336-3029e19e7c0b); the package coordinator was told.
- Ready check on 2026-12-29: the app and machine service answer, Claude Code 2.1.358 and Codex 0.180.0 are installed, and the Codex preflight passed. Nothing missing.
- The coordinator proposed making the change check a package part in place of the split stub; that is the user's to decide and does not alter this plan.
- 2026-12-29 — Build started. Order: T1, T2, then T3, T4 and T5 side by side, then T6. The "strong workers" asked for T2 and T3 are Standard at effort xhigh, with their diffs read by the sub-lead.
- 2026-12-29 — Choice (sub-lead): status `notice` is `{kind, person, workspace}` and `address_changed` is `{missing: [...]}`, so `different-account` can name both people and Settings can name the missing address.
- 2026-12-29 — Choice (sub-lead): during a limit pause nothing is sent and callers get `busy` with `retry_at` at once instead of a held promise; renewal and the write sender wait until then themselves (sections 6 and 9).
- 2026-12-29 — Choice (sub-lead): the real-hub tests for Check Once Built rows 2, 3, 5 and 6 get their own file, `viewer/test/linear-hub.test.js`.
- 2026-12-29 — T1 first attempt sent back after a bigger-scout review: lost replies misreported, `invalid_client` lost on a 401, untested reads. Second attempt starts from ed4a4bf09 with a rewritten brief; effort raised to xhigh after one failed try.
- 2026-12-29 — T1 accepted (band: self): 19 tests and code checks re-run by the sub-lead. Six small corrections to its files (C1 to C6: shared error objects, label paging after a write, malformed nested answers, update ids, a closing race, the fake's arguments) are part of T2.
- 2026-12-29 — Choice: T1, client.js: an authentication failure is a marker on the error; the sign-in module decides whether the sign-in ended.
- 2026-12-29 — Choice: T1, client.js: when an answer holds both a rate limit and an authentication error, the rate limit wins; an empty successful revoke answer is accepted; a 429 on the revoke also pauses other calls.
- 2026-12-29 — Choice: T1, reads.js: people of a team are read through the team's members in pages of 20 up to 50; `label_ids` is always complete, so there is no `labels_complete` field.
- 2026-12-29 — Choice (sub-lead): labels for a team include workspace-wide labels, since both can be used on its issues.
- 2026-12-29 — Choice: T1, test helper: the fake exposes `url`, `data` and `grant()`, models separate sign-ins as token families, counts renewals under `token` too, and returns only the fields a document selects.
- 2026-12-29 — Choice: T1, linear-client.test.js: related numbered checks share tests.
- 2026-12-29 — T2 first attempt read in full (band: self, tricky). It reported blocked on one assertion outside its boundary. Sent back with eight items, chiefly: an unreadable file left no way to reconnect, start-up waited on the network, and errors lacked the flag the write queue needs. Second attempt starts from c3daac21d, same tier and effort.
- 2026-12-29 — T2 accepted (band: self): 149 tests in its suite and neighbours, and code checks, re-run by the sub-lead. The frozen files did not grow. The lead allowed the revision-domain assertions in `app-settings.test.js` to include linear.
- 2026-12-29 — Choice: T2, signin.js: at most 32 recorded sign-in outcomes are remembered for repeats.
- 2026-12-29 — Choice: T2, signin.js: an unreadable waiting-writes file is dropped on a successful reconnect, since nobody can tell whose posts it held.
- 2026-12-29 — Choice: T2, signin.js: changing the client ID while a file is unreadable ends the old sign-in, so it cannot come back to life by itself.
- 2026-12-29 — Choice: T2, signin.js: renewal retries and connection checks back off separately.
- 2026-12-29 — Choice: T2, index.js: a Linear folder whose permissions cannot be repaired reads as unreadable and is tried again on the timer.
- 2026-12-29 — Choice: T2, writes.js: the agent line counts only when it is the whole last paragraph.
- 2026-12-30 — Clarification of section 7 (lead): an issue description that is null, empty or only whitespace is sent as given, with no agent line; one with real text gets the line. An empty comment body is refused as `invalid` at `writes.add`.
- 2026-12-30 — Clarification of section 3 (lead): the state may appear only in the `url` of the sign-in answer, and the verifier nowhere. Problem reports must remove both tokens, tested with planted markers. The code, state and verifier are not planted in logs; tests prove that real sign-in, refused and failed-exchange runs never put them in hub output, logs, error answers or a report.
- 2026-12-29 — T5 first attempt stopped on two questions before the answers reached it. Its code and real-hub tests read well; the second attempt starts from 536c6da9a with the answers in the brief, same tier and effort.
- 2026-12-29 — T5 second attempt (band: bigger-scout) sent back: several privacy checks searched empty text, and a token renewed in the middle of a report could still reach a machine for filtering. Third pass starts from 38458b563 with eight exact changes; effort raised to xhigh.
- 2026-12-29 — T3 first attempt read in full (band: self, tricky): 103 tests pass, but a refused lookup could report a landed post as failed or loop without a pause, results were kept longer than the Spec says, and a chain of failed posts settled one link per timer tick. Second attempt starts from 0dec124c6 with nine items. Escalated from Standard to Heavy after one failed try at the highest effort.
- 2026-12-29 — T4 second pass: return page treated a proxy's 502 as success, focus moved to the destructive button, state outlived its status, words and colours differed from the mockups; back with a fixed list (P1 to P13)
- 2026-12-29 — T5 accepted (band: bigger-scout): suites 775 pass twice, code checks pass; small test tidying left to T7
- 2026-12-29 — Choice: T5, problem-report.js: tokens held when the report starts and those held at each removal are both removed; one removed after batching is masked with stars of equal length
- 2026-12-29 — Choice: T5, problem-report.js: the chat report reads its filter values before the chat, so a failure there reads 'Could not prepare report' first
- 2026-12-29 — Choice: T5, credential-guard.js: sign-in and renewal tokens need 20 or more letters, digits, hyphens or underscores
- 2026-12-29 — Choice: T5, linear-hub.test.js: real Hub, real routes and an injected clock instead of a second server
- 2026-12-29 — Choice: T5, linear-privacy.test.js: one server behind a recording proxy, random values captured by a preload, a separate quiet thread for the export, a refused launch to make the hub print a line
- 2026-12-29 — Choice: T5, helpers/linear.js: fixed-width serials so no fake token is a prefix of another
- 2026-12-29 — T3 accepted (band: self): 116 pass three times, code checks pass; read in full
- 2026-12-29 — Choice: T3, writes.js: a rate limit whose retry time has already passed uses the ordinary retry delay
- 2026-12-29 — Choice: T3, writes.js: a post's own lookup does not count as proof that other calls to Linear work
- 2026-12-29 — Choice: T3, writes.js: after a result is delivered only the receipt is kept, so get returns no record for it
- 2026-12-29 — Choice: T3, writes.js: the saved rate-limit pause holds reads as well as posts after a restart
- 2026-12-29 — Choice: T3, writes.js: older settled entries are trimmed on load and saved at the next tick
- 2026-12-29 — Choice: T3, signin.js: a sign-out interrupts a post waiting for a token instead of waiting for it
- 2026-12-29 — T7 accepted (band: scout): 704 pass twice, code checks pass
- 2026-12-29 — Choice: T7, helpers/server.js: a test server keeps its output from the start only when a test asks for it
- 2026-12-29 — Choice: T7, linear-privacy.test.js: a real waiting comment refused with 503 on a 10 ms hub tick, and a check that the hub writes no .log files
- 2026-12-29 — T4 second attempt running on worker-11
- 2026-12-29 — T4 accepted (band: bigger-scout): 169 browser tests and 12 page tests pass, code checks pass; one display bug (the word null under a changed return address) and small gaps go to T8
- 2026-12-29 — Choice: T4, linear-settings.js: answers overtaken by a newer action or read are dropped, and leaving the section drops the answer of a request still running
- 2026-12-29 — Choice: T4, linear-settings.js: any 400 on saving the client ID clears the field, since the hub's answer does not tell a refused key apart; other failures keep it
- 2026-12-29 — Choice: T4, linear-settings.js: opening the sign-out confirmation puts focus on Cancel
- 2026-12-29 — Choice: T4, linear-settings.js: a failed check request is ignored, the next status read shows the result; a failed status read is silent once a status is on screen
- 2026-12-29 — Choice: T4, linear-settings.js: wording 'Return addresses:', 'Loading Linear settings…', 'Could not complete the request.', and stand-in names in the other-account notice
- 2026-12-29 — Choice: T4, linear-settings.js: with no saved client ID after an ended sign-in, the whole client ID form shows under the account
- 2026-12-29 — Choice: T4, linear-return.html: wording 'Finishing sign-in…' and its own small styles that follow the device's light or dark setting
- 2026-12-29 — Choice: T4, settings-categories.js: the category list is shared through two window globals, like the other page scripts
- 2026-12-29 — Choice: T4, linear-settings.spec.js: the return from the browser's page cache is simulated, because the test browser does not keep the page there
- 2026-12-29 — T8 dispatched
- 2026-12-29 — T6 dispatched beside T8, which owns only the Linear page files
- 2026-12-29 — Clarification of section 1 (lead): the prefilled form link leaves out `oauth.client_uri` on purpose. Linear's public docs call it required for a complete setup, but the form itself labels Developer URL "Required for public applications"; this app is private and the user reported that the form saved (Decision 17). The link stays as section 1 lists it, and no extra step is shown
- 2026-12-29 — T9 waits for T8, since both change the page's browser tests
- 2026-12-29 — T6 accepted (band: scout): 192 test-support tests and code checks pass; all 1,772 guide references checked with a separate script; wording and placement fixes go to T10
- 2026-12-29 — Choice: T6, test-map.json: two rows for the page files, so the category file also picks the general Settings browser tests
- 2026-12-29 — Choice: T6, linear.md: says plainly that Linear issues and changes are not shown yet, citing the plan
- 2026-12-29 — T8 accepted (band: scout): 37 browser tests and code checks pass
- 2026-12-29 — Choice: T8, linear-settings.js: a control's wish to get focus back is kept while its request runs and dropped if the control is gone afterwards
- 2026-12-29 — Choice: T8, linear-settings.js: a refusal from the hub without a reason reads 'Could not complete the request.'
- 2026-12-29 — Choice: T8, linear-settings.spec.js: short-lived states are tested with invented status answers and held local requests
- 2026-12-29 — T9 and T10 dispatched side by side: tests only, and documents only
- 2026-12-29 — Reading the build against the Spec line by line found one rule not built (section 4, any successful answer clears trouble) and some untested rules: T11
- 2026-12-29 — Choice (sub-lead): an older tab whose sign-in was replaced answers `start-again`, but Settings keeps showing the notice of the newer attempt, which is still open
- 2026-12-29 — Choice (sub-lead): the 24-hour limit in section 7 also covers a post that Linear keeps refusing to look up or send for other answered reasons, not only 5xx, so nothing retries forever
- 2026-12-29 — T9 accepted (band: scout): 123 Linear Node tests and 74 browser runs (37 twice) pass, code checks pass; one browser test failed once in the worker's run, cause found and fixed by the sub-lead (see below)
- 2026-12-29 — Choice: T9, test fake: a missing token answers 401 and an unknown or revoked one 400; settled test entries use a fixed invented time
- 2026-12-29 — T10 accepted (band: scout): documents only; the sub-lead corrected one API.md sentence (409 applies to changing the client ID, not to addresses_added) and the source lines of the guide's "not yet" entry
- 2026-12-29 — Choice: T10, guide: the report said none; the source lines of the "not yet" entry were its own pick
- 2026-12-29 — T11 accepted (band: scout): 128 Linear Node tests and code checks pass
- 2026-12-29 — Choice: T11, index.js: any signed-in answer clears trouble, including one that arrives late from an earlier sign-in, since it still shows Linear can be reached; a pending renewal keeps its own retry time
- 2026-12-29 — Fix (sub-lead): linear-settings.spec.js 'open section checks again' spent its fake five seconds before the hub had recorded the ended sign-in; it now waits for the hub's state first
- 2026-12-29 — Integrated build checked by the sub-lead: 886 Node, 178 browser and 192 test-support tests and code checks pass; the privacy test now also searches a refused sign-in and a refused check; one guide citation moved with API.md. Check Once Built rows 1 to 6 pass. Verification starts
- 2026-12-30 — Verification 1: the verifier passed 90873401d with no gaps. The full run on it failed in one real way (two browser tests still expect nine Settings categories): REMEDIATION-1.md, T12
- 2026-12-30 — T12 dispatched
- 2026-12-30 — T12 accepted (band: scout): 22 browser tests and code checks pass. The report skipped the break-and-restore check; the failing full run on the old counts shows the same
- 2026-12-30 — Choice: T12, background-settings-surfaces.spec.js: waits for the Client ID field before checking the Linear section (allowed by the brief)
- 2026-12-30 — Verification 2 passed 3b6b109ea with no gaps. The full run on it passes: every suite is clean except app-mockup-split.spec.js:573, which fails the same way under load on main's f63585fce (evidence in COMPLETION.md). No rare paths were added during the build
- For the later "workspaces" part: the first real sign-in should note whether one sign-in covers one Linear workspace and whether two can be held at once. Not known yet; nobody has signed in to the real Linear.

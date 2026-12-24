---
slug: problem-report
status: verifying
created: 2026-12-23
---

# Problem report button

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

None.

## Watch List

Things noticed that need looking into — not yet decisions for the user. Written down the
moment they're spotted so they can't be forgotten, surfaced to the user one line at a
time as they appear, and emptied before Stage 1 exits.

Each item ends up settled by the agent (noted in the Log), promoted to an Open Question,
promoted to a Constraint or Accepted Risk, or waved off by the user.

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan in two parts: a working filtered report first, polish as a follow-up | Using a report on a real bug shows what is missing | user |
| 2 | Anyone running wheelchair can make a report and hand it to Collin, so names, emails and folder paths are filtered along with passwords and keys | Collin confirmed IDEA.md | user |
| 3 | Chat is off by default. The person can add recent messages to one report and reads the filtered text before sharing | Many bugs do not need chat, and no filter recognizes every private detail in free text | user |
| 4 | A finished report can be downloaded or copied, nothing else: no button to start a thread and no GitHub issue link | Collin chose "Just save it" over the recommended thread button | user |
| 5 | The report opens from a thread (about that thread) and from Settings (about the app as a whole) | Problems happen both inside a thread and outside one; Collin sees this in the mockups | defaulted |
| 6 | Mockups agreed: `mockup-thread-menu.html`, `mockup-report-open-v2.html`, `mockup-report-preview-v2.html`, `mockup-report-desktop-v2.html`, `mockup-settings.html`, `mockup-report-missing-v2.html` (question e2229b32-9deb-7b34-ffa6-b741d16a9b7b, group ga-595d6edf-c96c-4c33-a322-6f02211d9abe) | Collin approved the set | user |
| 7 | All filtering happens in one hub module; machines only remove their own stored project keys first, because the hub does not hold those values | One place decides what is removed | defaulted |
| 8 | Thread details come from a named list of safe fields, not from filtering the whole record | A list cannot leak a field added later | defaulted |
| 9 | Logs cover the last 24 hours, at most 1,000 lines per source | Enough for a report made soon after a problem, small enough to read | defaulted |
| 10 | Turning chat on opens the preview | Collin decided people read filtered chat before sharing | defaulted |
| 11 | Report text passes through each machine to remove its saved keys (extends 7) | Saved keys never leave their machine, yet can appear in chat or a note | review-round-1 |
| 12 | With a machine offline, a report can still be saved, with a warning on the screen and in the file that its saved keys could not be checked for (card 8377df73-c249-3873-ebd9-a868aec3a3a2) | A sleeping laptop should not stop all reports; common key formats are still caught | user |
| 13 | "Only realistic leaks": after R5, a newly found filter leak blocks only if ordinary log, error or chat output would produce it. Other odd spellings go to Accepted Risks as known limits, secrets included. It covers only new finds in what the filter recognizes, not g8, g9 and g10, an earlier gap coming back, a failing Spec validation command, or a Spec rule that is not implemented; those still block (card ce6aad09-f5d5-f791-a960-47281ecf6b80) | Free text has endless spellings, so checks could go on finding one more; the screen already tells people the filter can miss things | user |
| 14 | "Fix these, one last check": fix g14 and g15, then attempt 7 confirms g1 to g15, the text that must stay and the rest of the plan. A new kind of filter leak goes to Accepted Risks as a known limit and does not block, even a realistic one. Still blocking: an earlier leak coming back, a Spec rule not built, a failing validation command, or any gap outside what the filter recognizes. Replaces Decision 13's bar for attempt 7 (card 431eac05-612e-43f9-7cea-ed7e8d9a5e7e) | Six checks each found another spelling; a pattern filter cannot be complete, and the screen says so | user |
| 15 | "One more short check": attempt 9 checks g18 and g19, that nothing removed at 17ee92553 now stays unless listed as deliberate, the text that must stay, the filter tests, and that the change since c18f49462 touches only this. New kinds of leak still go to known limits. If it fails, nothing starts and the gap goes to the lead (card 3b6d5216-765f-fc19-cfb1-9b5beb7b606c) | The fix for g14 brought an older leak back and attempt 7 did not notice it | user |
| 16 | "Leave out of chat": code blocks are left out of the chat part and stay in the note, with the known limit that a password in a code block in the note can stay. The code reader built for g14 to g19 is removed; the filter goes back to 17ee92553, keeps the g15 fix and gains one rule for inline code. One verifier checks it; new kinds of leak are known limits (card 9f5d03ee-8370-43d6-ad5c-ad9dcc478206) | Each patch to the code reader broke another case; leaving blocks out removes the source and keeps project code out of a shared report | user |

## Spec

### Behavior

**S1. Where it opens.** "Report a problem" is a menu button in the thread header menu, after
Export and before Archive, for every thread that has that menu (ordinary threads, stubs and
archived threads; not the assistant or project-lead threads). It opens a report about that
thread. Settings > You ends with a block "Help" holding a "Report a problem" button that
opens a report about the whole app. Existing menu items keep their order and behavior.

**S2. The report screen.** One component, `viewer/pages/problem-report.js`, draws the same
dialog for both entries as in the mockups: a bottom sheet under 900px, a centered dialog
above. It is a modal dialog: focus moves in, Tab stays in, Esc, the close button and the
backdrop close it, and focus returns to the opener. Contents: "What went wrong?" box (at
most 4,000 characters), "Add recent chat messages" switch (thread reports only, off each
time the page loads), the missing-logs notice when needed (S8), "Included" and "Filtered
out" lines, "Preview report", and a fixed footer with the reminder "Read the report before
sharing. The filter can miss things." above Download and Copy. For an app report the chat
switch is absent and "Included" leaves out thread details. The note and switch survive
closing and reopening the dialog until the page is left.

**S3. Gathering.** Opening the dialog asks the hub for the base parts once and shows a
loading state in place of the notice and preview; the note can be typed meanwhile. Closing
and reopening gathers afresh. If gathering fails, the dialog shows the error and "Try
again"; Download and Copy stay disabled.

**S4. Preview.** The preview shows exactly the text Download and Copy produce, as plain text
in a scrolling box, with every `[filtered ...]` marker colored. "Preview report" opens and
closes it. Turning the chat switch on fetches the chat part and opens the preview. Turning
it off removes the chat part. The preview is read-only.

**S5. Saving.** Download saves a UTF-8 text file named `wheelchair-report-YYYYMMDD-HHMM.txt`
(local time). Copy puts the same text on the clipboard and briefly reads "Copied". Pages are
often served over plain http, where `navigator.clipboard` is missing: then Copy uses a
temporary selected text area and `document.execCommand('copy')`, and if that fails says
"Couldn't copy. Use Download instead." Both buttons are disabled while the base, chat or
note part is being fetched, so unfiltered or stale text is never saved. A failed note or
chat filter shows an error, keeps saving disabled and can be retried. Nothing is sent or
stored anywhere else.

**S6. What the report holds**, in this order, each part headed by its name:
1. Header: "Problem report", time made (ISO, with zone), "Scope: thread" or "Scope: app",
   app commit, browser user agent and window size.
2. "What went wrong": the filtered note, or "(nothing written)".
3. "Recent chat", only when switched on: the last 20 user and lead messages, oldest first,
   each with time and "You" or "Lead". A new function in `viewer/app/history.js`,
   `recentMessages`, picks them from the same visible chat rows `threadHistory` uses, before
   any cutting: card presses (`card: true` rows), card decisions and other agents' messages
   are skipped before counting to 20, `[attached: ...]` lines become `[attachment]`, and the
   full text is returned. Then `viewer/app/problem-report.js` replaces every fenced code
   block in a message with "[code block left out]", before the machines look for saved keys,
   before the filter and before the 4,000 character cut. A fence is three or more backticks,
   or three or more tildes that start a line or follow a sign such as `:`; it can sit in a
   quoted reply or a list, and three backticks on one line count too. A block that never
   closes takes the rest of its message with it. Only the chat part does this. Each message
   is then filtered whole and only after that cut to 4,000 characters. `recentMessages` also says whether every lead transcript it needed was
   really read; if not, the chat part starts with "Some messages couldn't be read and are
   missing." If no message is found, the switch shows "No chat messages could be read" and
   adds nothing.
4. "Thread details" (thread scope): built field by field from an allowlist, never by copying
   the record. Thread: id, stub, archived, single or multi repo, created and updated times,
   verification level, computed status key. Per session: name, role, provider, model, effort,
   transport, status, live, ready, turn_ended, created/ended times, queue length, delivery
   state (the `state` word from `viewer/app/delivery-status.js` only). Last 40 cards: kind,
   time, answered or not. Then the same per-machine lines as an app report, for the machines
   whose logs it covers. No titles, card text, briefs, messages, branches, account ids or
   paths.
   App scope has "App details" instead: number of threads the app shows per status key, and per machine:
   reachable, commit, whether that matches the app, and each agent program's version.
   Machines are named "machine 1 (hub)", "machine 2" and so on, here and in log headings.
5. "Browser errors": see S9.
6. "App log" (the hub's viewer service) and "Machine log" per machine: see S7.

Reports are at most 1 MiB: whole log lines are dropped oldest first, after filtering, with a
line saying how many were left out.

**S7. Logs.** A new machine route `POST /v1/report-logs` (hub secret only) with body
`{ sources: ["viewer"|"machine"|"update"] }` returns, per source, `{ status: "ok" | "unavailable",
lines: [string], dropped: number }` plus `known: { home, username, hostname, root }`, which
the hub uses only for filtering. It covers the last 24 hours, at most 1,000 lines and
256 KiB per source, newest whole lines kept; a single line over 16 KiB is left out and
counted. Nothing is cut in the middle of a line.
- Linux: `journalctl --user -u wheelchair-<viewer|machine>.service -o json` run without a
  shell, with a line cap and a 5 second limit; each line becomes `<ISO time> <message>`. A
  message journald returns as a byte array is decoded as UTF-8.
- macOS: the tail of `~/Library/Logs/wheelchair/<viewer|machine>.log`; these lines have no
  time of their own, so the 24 hour limit does not apply and the heading says so.
- `update`: the last 64 KiB of whole lines of `auto-update.log` in the state directory, app
  reports only. Its lines have no times either, so the 24 hour limit does not apply and the
  heading says so.
- A missing tool, unit, permission or file gives `unavailable`, never an error for the whole
  report. The route reads only these fixed places; the caller cannot name a path or unit.

**Saved keys.** Keys saved for tools never leave the machine that stores them, so each machine
finds its own. A log line in which it finds one, or which it could not fully check, is replaced
whole by "[filtered line: it may hold a saved key]", before any line is dropped for size. The same route also takes `texts: [string]` and returns `matches`:
for each text, the byte ranges where one of its key values appears, never the values. The
ranges come from the same search `redactCapture` uses, which `machine/lib/key-redact.js`
exports as a second function; a stretch it could not check counts as a match. The values are
those of every store in the machine's `project-keys` folder, including projects no longer
listed (a new listing function in `machine/lib/project-keys.js`), and of the shared store
(`readSharedKeys` in `machine/lib/shared-keys.js`). If any store cannot be read the route
answers 503 with no logs or matches.

Every report text (note, chat, browser errors, details, and logs from other machines) goes,
whole and unfiltered, to every registered machine at the same time. The hub finds its own
secrets (S10 rules 1 and 2) on the same original text, joins those stretches with the
returned ranges, replaces each joined stretch once with `[filtered secret]`, and then runs
the rest of its filter (S10 rules 3 to 7). These are the user's own machines, over the existing
hub-to-machine sign-in. A request carries at most 2 MiB of whole texts; more go in further
requests. A chat message or detail over 256 KiB is replaced by "[too long, left out]" before
this.

The hub asks its own machine for `viewer`; a thread report asks the thread's machine for
`machine` (and the hub's own machine too when different); an app report asks every
registered machine for `machine` and the hub's for `update`. Requests to different machines
run together, each limited to 8 seconds in total for the base part and 3 for the note and
chat parts, however slowly the reply arrives. While the person
types, the automatic note filtering skips a machine that failed to answer in the last 60
seconds and lists it as unchecked; opening the dialog, turning chat on and "Try again" always
ask every machine.

**S8. Missing logs.** A machine that is offline, slow, or too old to have the route (404)
does not stop the report. The dialog shows "Some logs are missing" with "One machine
couldn't be reached. Its logs aren't in this report. You can still save it." (or "N machines
... Their logs aren't..."), and for an old one "One machine needs a wheelchair update before
its logs can be included." The report says the same under that machine's heading. An
`unavailable` source reads "Not available on this machine" in the report with no notice.
A machine answering 503 counts as unreachable. The notice is only for machines whose logs the
report wanted. A machine is **unchecked** for a part unless it returned matches for every text of that part,
whatever the reason: offline, slow, 503, outdated, or dropping off between two requests. With any unchecked machine saving still works: the
footer reminder becomes "Read the report before sharing. The filter can miss things, and keys
saved on N machine(s) couldn't be checked for.", and the report says "Keys saved on N
machine(s) couldn't be checked for." Chat is refused with an error, not included, when the
thread's own machine does not answer.

**S9. Browser errors.** `viewer/pages/browser-errors.js`, loaded without `defer` before the
other scripts by every `viewer/pages/*.html`, listens for `error` and `unhandledrejection`
and keeps the last 30 in `sessionStorage`: time, page path without its query, message
and stack. A message over 2,000 characters or a stack over 8,000 is replaced whole by
"[too long, left out]", never cut, so half a secret is never kept. The page sends at most
128 KiB of them, newest kept, and the report says how many were left out. They survive moving
between pages in that tab. Blocked storage falls back to memory. It must never throw or change how the error is reported. The
dialog sends them to the hub for filtering when it gathers.

**S10. The filter.** `viewer/app/report-filter.js` is the only place that decides what is
removed, apart from the saved keys each machine removes itself (S7), and every string in a report from any source passes through it, including the
note, browser errors, user agent and thread details. It is a pure function of the text and a
list of known values. In this order:
1. Known secrets, exact: the hub's token and the machine secrets. → `[filtered secret]`
2. Credential patterns: the ones in `viewer/pages/credential-guard.js` (that file stays their
   owner; its marker is mapped to `[filtered secret]`), then values after
   `token`, `secret`, `password`, `passwd`, `api_key`/`api-key`/`apikey`, `authorization` or
   `cookie` with `=` or `:` (quoted or not, including JSON). Names such as `SECRET_KEY`,
   `SECRET_ACCESS_KEY`, `SECRET_KEY_BASE`, `PRIVATE_KEY`, `passphrase` and `MYSQL_PWD` (`pwd` after
   a prefix) count too, and so do the full-width `：` and `＝`; plain counts such as `tokens: 1532`
   stay, and a bare `PWD=` is a folder, filtered as a path. `API key`, `secret key`, `access key`
   and `private key` may be written with a space; `_PASS`, `_auth`, `requirepass` and capital
   names ending in `_KEY` count as well. The value is also found after a bold label
   (`**Password:** x`), after a flag (`--token x`), as the next quoted item of a list
   (`'--token', 'x'`), in backticks or quotes after "is", in the next cell of a Markdown table or in
   the column under such a heading, and as the password in `curl -u user:x`, `mysql -px`,
   `sshpass -p x` and `user:x@tcp(...)`. Inline code counts too when it follows
   the sign in two backticks, or stands alone on the next line that is not empty under a label
   that ends its line; it stays on one line, and an empty pair is not a value. A code block
   under a label is not read. A name may be a quoted index (`os.environ["API_TOKEN"] = "x"`). For `authorization` and `cookie` (and `set-cookie`) the value is
   everything to the closing quote, or to the end of the line when unquoted. Then hex runs of 32 or more except
   the app's and machines' own commits, and runs of 32 or more letters, digits, `_` or `-` that mix upper
   case, lower case and digits. UUIDs stay. → `[filtered secret]`
3. Email addresses. → `[filtered email]`
4. Web links, whole. → `[filtered link]`. Links to localhost, or to the address the page
   asking for the report was opened on, instead lose only their address and query, so a script
   location keeps its `/wheelchair/...` path, line and column.
5. Paths. → `[filtered path]`. Known project folders and home folders are matched exactly
   first, so folders with spaces are caught, together with what follows them up to
   whitespace or a quote. Then any other absolute path of two or more parts, `~/...`,
   Windows and `\\server` paths. Kept: a path inside a machine's wheelchair install whose
   first part is one of the repo's own code directories (`viewer`, `machine`, `connectors`,
   `protocol`, `install`, `sensitivity`, `codex`), written `<wheelchair>/viewer/app/hub.js:156`,
   and app routes starting `/wheelchair/` or `/v1/`, without their query.
6. IP addresses (v4 and v6) except loopback, `0.0.0.0` and a version number right
   after a browser's own name and a slash (`Chrome`, `Chromium`, `HeadlessChrome`, `CriOS`,
   `Edg`, `OPR`, `Safari`, `Version`, `Firefox`, `FxiOS`), and `*.ts.net` and `*.local`
   names. → `[filtered address]`
7. Known names in any letter case. → `[filtered name]`:
   - the name in Settings, whole and each of its words of two characters or more; OS user
     names of two characters or more, except `root`;
   - three characters or more: host names (whole, and the part before the first dot), machine names and addresses, account names and
     ids, project names and folder names, and repository owner names where the hub already
     has them. One of these that is among the app's own words (`wheelchair`, `viewer`,
     `machine`, `hub`, `lead`, `worker`, `main`, `default`, and the stock `default-<provider>`
     account ids) is not replaced, or logs would become unreadable.
   This rule skips `<wheelchair>/...` code paths and `/wheelchair/assets/...` script addresses.
   In other kept routes names are filtered like anywhere else. A match must not touch another letter or digit, except that names in scripts written
   without spaces (Chinese, Japanese, Thai and the like) match anywhere.
Longer known values are replaced before shorter ones. Filtering already filtered text
changes nothing.

**Where known values come from**, for all three parts alike: the hub reads its own (Settings,
machine list, projects, accounts, token, machine secrets) and, if it cannot, the request
fails; it never falls back to unfiltered text. Home folder, OS user name, host name and
install folder come with each machine's reply. The hub remembers the last ones per machine in
memory and uses them when that machine does not answer; with none remembered, the general
rules still apply, including taking the user name out of `/home/<name>` and `/Users/<name>`.

**S11. Hub route.** `POST /wheelchair/api/reports`, with the app's normal browser sign-in and
origin checks and `cache-control: no-store`:
- `{ part: "base", thread?, browser_errors, client }` → `{ generated_at, parts: { header,
  details, browser_errors, logs }, missing: [{ reason: "unreachable" | "outdated" }] }`
- `{ part: "chat", thread }` → `{ text, unchecked }`; an app report, assistant or project-lead thread
  gets 422.
- `{ part: "note", note }` → `{ text, unchecked }`
The base reply has `unchecked` too: the numbers of the machines unchecked for that
part (S8). The page joins the three lists and writes the S8 line about saved keys once, at the end
of the header.
All text returned is already filtered. Bodies over 256 KiB, more than 30 errors or a note over
4,000 characters are refused with 400. An unknown thread, or one the existing
thread routes would not show (such as an unpublished follow-up), gets the same refusal
those routes give, through the same check. The hub keeps no copy and
writes no report text to its own log. The page joins the parts in S6 order in one function,
used for the preview, Download and Copy alike. The note is filtered 400 ms after typing
stops, and always before saving.

### Flow

Opening the dialog asks the hub for the report. The hub collects logs and safe details, has
every machine point out its own saved keys, runs the filter, and returns filtered text. The
page joins the parts for the preview, Download and Copy. The note and chat take the same path.

```mermaid
flowchart TD
  A[person opens Report a problem] --> B[page sends recent browser errors to the hub]
  B --> C[hub asks machines for their last 24 hours of logs]
  B --> D[hub picks safe details: states, times, versions]
  N[note, and chat if switched on] --> E
  C --> E[every machine points out its own saved keys]
  D --> E
  E --> F{did every machine answer?}
  F -- no --> G[add a warning that some keys were not checked for]
  F -- yes --> H[hub filters secrets, names, emails, paths, addresses]
  G --> H
  H --> I[preview shows exactly what will be saved]
  I --> J[Download or Copy]
```

### Owners

- What is removed from a report, apart from saved keys: `viewer/app/report-filter.js`; called by `viewer/app/problem-report.js`.
- What a report includes, the details allowlist and machine requests: `viewer/app/problem-report.js`; called by `viewer/app/routes.js`.
- Credential patterns: `viewer/pages/credential-guard.js` (existing); called by the filter.
- Visible chat rows, their selection and count: `viewer/app/history.js` (`recentMessages`); called by `viewer/app/problem-report.js`.
- Listing all stored project key values: `machine/lib/project-keys.js`; called by `machine/lib/report-logs.js`.
- Finding key values in text: `machine/lib/key-redact.js`; called by `machine/lib/report-logs.js` and its existing callers.
- Reading service logs and removing saved keys: `machine/lib/report-logs.js`; called by the route in `machine/service.js`.
- Stored browser errors (`sessionStorage`): `viewer/pages/browser-errors.js`; read by `problem-report.js` in pages.
- Dialog, joining of parts, Download and Copy: `viewer/pages/problem-report.js` with `problem-report.css`; opened by `thread.js` and `settings.js`.

### Mockups

| File | Screen | Size |
|---|---|---|
| `docs/plans/problem-report/artifacts/mockup-thread-menu.html` | Thread menu | 390x844 |
| `docs/plans/problem-report/artifacts/mockup-report-open-v2.html` | Report, chat off | 390x844 |
| `docs/plans/problem-report/artifacts/mockup-report-preview-v2.html` | Report preview, chat added | 390x844 |
| `docs/plans/problem-report/artifacts/mockup-report-desktop-v2.html` | Report preview on desktop | 1280x800 |
| `docs/plans/problem-report/artifacts/mockup-settings.html` | Settings entry | 1280x800 |
| `docs/plans/problem-report/artifacts/mockup-report-missing-v2.html` | Report with missing machine logs | 390x844 |

The mockup's menu, app bar and Settings categories are simplified: keep every existing item
and add only the new entry. Log lines and details in the preview are invented examples; S6
decides the content.

### Not included

Sending a report, starting a thread from it, GitHub issues, editing the preview, saving
reports on the hub, reading agent transcripts or native `events.jsonl`, and the Deferred
items below.

### Documentation

Update in the same change: `docs/guide/threads.md` with an entry on reporting a problem, its
line in `docs/guide/README.md`, and the Settings page entry in `docs/guide/settings.md`; the
file tables in `viewer/AGENTS.md` and `machine/AGENTS.md`; `viewer/app/API.md` and
`machine/API.md`. Add to `test-support/test-map.json` only what the picker cannot infer.

### Validation

New modules get one test file each named after the module; the rest extends existing files.
Use invented values only.
- S10: `npm --prefix viewer test -- test/report-filter.test.js`: a table of inputs and
  exact outputs for every rule, order, exemption, spaces in known folders, JSON-quoted
  secrets, whole `Authorization: Basic` and multi-pair `Cookie` headers, a known commit kept and
  any other 40-character hex removed, kept UUIDs/install paths/routes/browser versions, own-address
  stack frames, one-word and two-letter and Chinese names, inline code beside and below its
  label, empty pairs of backticks kept, and filtering twice.
- S6, S7 (hub side), S8, S11: `npm --prefix viewer test -- test/problem-report.test.js`:
  a thread record seeded with a marked private value in every free-text field (title, brief,
  card text, queue, branch, account) yields a report with none of them; offline, slow (short
  injected limit, including a reply that trickles) and 404 machines; a secret crossing the
  4,000 character mark; code blocks left out of chat (quoted, in a list, on one line, never
  closed) before any machine sees the text, and kept in a note; the size cut; refusals, including an unpublished follow-up; no fallback
  when known values cannot be read. One case runs the real machine service
  (`viewer/test/helpers/real-machine.js`) on a temporary state folder with a stored project key and a fake `journalctl`, and shows the key gone from log,
  note and chat text in the hub's reply. Two fake machines with different, overlapping keys
  both have theirs removed from one text and from one log line.
- `recentMessages`: extend the test file that covers `viewer/app/history.js`: 20 messages found
  in a card-heavy thread, card presses skipped, attachments replaced, a failed transcript read reported.
- S7 (machine side): `node --test machine/test/report-logs.test.js`: fake `journalctl`,
  macOS tail, caps, unavailable sources, stored key values removed from logs and `texts`
  (including a store for an unlisted project and
  the shared store), unreadable key store,
  and hub-only access.
- S1 to S5, S9: `npm --prefix viewer run test:browser -- viewer/test/problem-report.spec.js`:
  both entries, focus and Esc, chat switch opening the preview, saved text equal to previewed
  text, saving disabled while filtering, copy without `navigator.clipboard`, a thrown page
  error appearing after moving to another page, and no sideways overflow at phone width.
- Existing: `npm --prefix viewer run test:browser -- viewer/test/app-thread-header-menu.spec.js viewer/test/app-settings.spec.js`.

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|
| 1 | Record failed app requests in the browser, not just script errors | The app log usually shows the same failure | planning | `browser-errors.js` owns the buffer; needs a wrapper around the pages' fetch helpers |
| 2 | Report a problem from the assistant and project-lead chats | An app report from Settings covers them | planning | Their header has no menu (`viewer/pages/thread.js`, `special(t)`) |
| 3 | Choose how far back the logs go | The last 24 hours covers most reports made soon after a problem | planning | `/v1/report-logs` has a fixed window |
| 4 | Remove extra text by hand in the preview before saving | The downloaded file can be edited | planning | Preview is read-only in S4 |
| 5 | Include agent run records that explain a stuck or failed agent | Session states and the machine log cover the basics | planning | Native `events.jsonl` can hold report text (`machine/lib/native/protocol.js:185-198`); needs its own allowlist |

## Accepted Risks

Real issues consciously not fixed, each with the reason. Part of the spec, not review
scaffolding — an implementer should read these, and later review rounds must not
re-raise them. Rare paths per `protocol/app/realism.md` land here in every mode, with round
`review-round-N`, `verification-N` or `lead-check`.

| Risk | Why accepted | Round |
|------|--------------|-------|
| With a machine offline, an unusual-looking key saved only on it can stay in a report | Collin chose saving with a warning (Decision 12) | review-round-2 |
| The network card name after an IPv6 address (`%eth0:`) can stay when a colon follows; the address itself is removed | Needs a link-local address written with its zone and a colon, and the name says nothing private | verification-1 |
| A secret stays when colour codes sit around its field name, as in coloured `util.inspect` output | Colour codes would have to reach a log or a paste, and the services do not run in a terminal | verification-5 |
| A secret written as a YAML block value (`password: \|` with the value on the next line) stays | Such values are usually PEM keys, which are caught | verification-5 |
| A secret after a type annotation (`password: str = "..."`) stays | Needs a real secret written into typed source and pasted into chat | verification-5 |
| Name and value as separate JSON fields (`"name":"API_TOKEN","value":"..."`) stay; list items such as `('Set-Cookie', '...')` are removed since remediation 5 | No `=` or `:` joins them, so this is outside S10's words | verification-5 |
| A password in plain prose stays (`Password - x`, `Password → x`, `my password is x` without quotes) | No sign joins them, and removing the next word would damage ordinary sentences such as "password is required" | sub-lead's own check |
| The second word of an unquoted YAML value with a space stays (`password: two words`) | Such a value looks the same as a log line that goes on after a secret | sub-lead's own check |
| `curl --trace-ascii` splitting a secret over two lines, and `wget --debug` notes, can keep part of it | Debug modes that agents rarely use; `curl -v` is covered | sub-lead's own check |
| The rest of a password that holds an apostrophe stays when a shell prints it quoted (`'it'\''s x'`) | Needs `bash -x` output and a password with an apostrophe | verification-6 |
| Forms outside S10's words stay: `docker login -p x`, `redis-cli -a x`, `.netrc` lines, Nodemailer's `pass: 'x'`, SQL Server's `Pwd=x;`, `The password is **x**` | No listed name with a sign, or a name that usually means something else | verification-6 |
| A secret in a code block in the note stays, also with three backticks on one line; the chat part leaves code blocks out | Collin chose to keep code blocks in the note (Decision 16) | verification-9 |
| A secret in inline code stays when its label has words between the name and the colon ("Here is the token for staging:"), a note in brackets or an emoji, or is a heading or a lone word without a sign | New kind of filter leak, a known limit under Decision 14 | verification-7 |
| A secret below its label stays when it is plain or quoted text, an indented block, a list item or bold, or when other text or a mark such as `;` shares the line with its inline code and the line is not indented deeper than the label | New kind of filter leak, a known limit under Decision 14 | verification-7 |
| Two backticks stay when the value starts with a space or with one of `,;)]}.`, which is how an empty pair looks | Keeps the code after an empty pair, as in ``token = ``;`` | sub-lead's own check |
| g22: a `~~~` block whose quote starts on the list marker's own line (`1. > ~~~`) is not left out of chat, and the text after it is lost | Rare path; the filter still reads what shows | verification-10 |
| g23: after a backtick block in the same place, the rest of that chat message is lost | Rare path | verification-10 |
| g24: when a block in chat is indented by 1 to 3 spaces and holds a fence indented by 4 to 6, its later lines show | Rare path; the app's own chat view ends the block there too | verification-10 |
| g25: a `~~~` block in a chat message with bare carriage returns as line breaks is not left out | Rare path; no real source is known | verification-10 |
| In pasted code, `if (row["token"] === undefined)` loses `undefined)`; without the quoted index it did before g15 as well | Harmless text that goes | verification-10 |
| Ruby's `ENV['X'] \|\|= 'x'`, a spaced index (`os.environ[ "X" ]`), an unquoted Bash array key, and a path in `${DIR-/srv/x}` stay | New kind of filter leak, a known limit under Decision 14 | verification-7 |

## Check Once Built

Review findings only the built code can settle, per `protocol/app/realism.md`. Record each
row as a scenario and observable expected outcome drawn from the Spec. Applicable rows are
validated by the assigned task or by the sub-lead on the integrated build, and verifiers
check them against the built code in Full and Quick. A listed row is settled for later
review rounds and stays as review history.

| # | What to check | Round |
|---|---------------|-------|
| C1 | A machine that keeps sending bytes without finishing its reply counts as missing after the limit, and a real 404 from an old machine counts as outdated while a local "unknown machine" error does not | review-round-1 |
| C2 | Open the dialog from the thread menu, let a poll redraw the header, press Esc: focus lands on the live menu item, or on the menu button if the menu has closed | review-round-1 |
| C3 | With one machine asleep and the others healthy, open the dialog: the sleeping machine uses up only its own time, the healthy ones still check every text, and only the sleeping one is listed as unchecked | review-round-3 |

## Review Rounds

### Round 1 — 2026-12-23

**Lanes:** Claude / opus (intent); GPT / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `17993b736fb2653069253c5cf51280b048c216ba`. **Outcome:** unclean.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | No source for machine names when filtering note and chat; S8 and S10 disagree offline | upheld | S7, S8, S10: every part asks the machines; remembered values otherwise |
| intent | major | Own-origin stack frames lose their script and line | upheld | S10 rule 4 |
| intent | major | Short, partial and unspaced-script names pass | upheld | S10 rule 7 |
| intent+mechanics | blocking | Authorization and Cookie values have no end | upheld | S10 rule 2, whole header; tests |
| intent | major | Thread report lacks the machine version | upheld | S6 item 4 |
| intent | minor | IP rule eats browser versions | upheld | S10 rule 6 |
| intent | minor | Attachment lines not removed by threadHistory | upheld | S6 item 3 |
| intent | minor | Stock account name `default` replaced everywhere | upheld | S10 rule 7 |
| intent | minor | `[key]` markers not shown as filtered | upheld | S7 Saved keys |
| mechanics | blocking | Project keys survive in chat, note, errors and other machines logs | upheld | S7 Saved keys: texts go through each machine |
| mechanics | blocking | Cutting before filtering can leave half a secret | upheld | S6 item 3, S7, S9 |
| mechanics | blocking | Every 40-hex run exempt | upheld | S10 rule 2: only the known commits |
| mechanics | blocking | Thread visibility check not required | upheld | S11, S6 item 4 |
| mechanics+intent | blocking | Card rows leak into and shorten the 20 messages | upheld | S6 item 3: `recentMessages` in history.js |
| mechanics | major | No owner for listing all key stores | upheld | S7, Owners |
| mechanics | major | Unbounded error message can block every report | upheld | S9 |
| mechanics | major | Update log has no times for the 24 hour limit | upheld | S7 |
| mechanics | minor | Slow-reply and 404 classification | check-once-built | C1; limit stated in S7 |
| mechanics | minor | Focus after a header redraw | check-once-built | C2 |

### Round 2 — 2026-12-24

**Lanes:** Claude / opus (intent); GPT / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `6bdc3ca4e46c940628ba008d44564c80040b014d`. **Outcome:** unclean.

**Changed since Round 1** (`git diff 17993b736 6bdc3ca4e -- docs/plans/problem-report/PLAN.md`):
- S6: chat comes from a new `recentMessages`, filtered before cutting; thread reports list machine versions; app totals count shown threads.
- S7: whole-line caps, update log window, and "Saved keys": every text passes through each machine.
- S8: notices only for wanted machines, a line about unchecked keys, chat refused when its machine is away.
- S9: capped messages, cutting at whitespace, 128 KiB limit.
- S10: header values, commits, own-address links, browser versions, names, and where known values come from.
- S11: the existing thread visibility check. Owners, Validation, Check Once Built C1-C2 and Decision 11 follow.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Note and chat replies cannot say which machines were not checked | upheld | S11 `unchecked` on every part |
| intent | minor | Each typing pause waits on a sleeping machine | upheld | S7: not asked again for 60 seconds |
| intent | minor | Name rule breaks kept paths | upheld | S10 rule 7 skips them |
| mechanics | blocking | Combining rewritten copies from several machines is undefined | upheld | S7: machines return ranges, the hub joins them |
| mechanics | blocking | An offline machine's saved key can stay in the note, errors or other logs | user-decision | Decision 12; S8 |
| mechanics | blocking | Shared key store not covered | upheld | S7 |
| mechanics | blocking | Cutting at whitespace can split a quoted password | upheld | S9: too long is left out whole |
| mechanics | major | Request cap has no rule for larger input | upheld | S7: several requests, 256 KiB per text |
| mechanics | major | Failed chat read looks like success | upheld | S6: empty chat is an error; S8 already refuses chat when its machine is away |
| mechanics | major | Version exception keeps real addresses | upheld | S10 rule 6: browser names only |

### Round 3 — 2026-12-24

**Lanes:** Claude / opus (intent); GPT / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `342a2223b2f430f2c6083ab14d6a12f9f442ace4`. **Outcome:** unclean.

**Changed since Round 2** (`git diff 6bdc3ca4e 342a2223b -- docs/plans/problem-report/PLAN.md`):
- S7 Saved keys: machines return matching ranges, the hub joins them; shared key store; request batches; 60 second memory of a machine that did not answer.
- S8 and Decision 12: saving still works with a machine offline, with a warning.
- S9: over-long errors left out whole. S6: empty chat is an error.
- S10: browser names in rule 6; rule 7 skips kept paths. S11: `unchecked` on every part. Owners and Validation follow.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | An outdated machine is unchecked without a warning | upheld | S8: one definition of unchecked, used by S11 |
| intent | minor | 60 second rule blocks a chat retry | upheld | S7: typing only |
| intent+mechanics | major | Names in kept routes are no longer filtered | upheld | S10 rule 7: only code paths and script addresses skip it |
| intent | minor | Two-step base part with one machine asleep | check-once-built | C3 |
| mechanics | blocking | A log line rewritten at its source hides another machine's overlapping key | upheld | S7: the line is left out whole |
| mechanics | major | Missing lead replies are not reported | upheld | S6: `recentMessages` reports an incomplete read |

### Round 4 — 2026-12-24

**Lanes:** Claude / opus (intent); GPT / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `9f267cb99c63b3a89552ebcf0955873da581b55f`. **Outcome:** unclean.

**Changed since Round 3** (`git diff 342a2223b 9f267cb99 -- docs/plans/problem-report/PLAN.md`):
- S7: a log line holding a saved key is left out whole; the 60 second skip applies only while typing.
- S8 and S11: one definition of an unchecked machine. S6: incomplete chat reads are reported.
- S10 rule 7: only code paths and script addresses skip the name filter. Validation and C3 follow.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent+mechanics | blocking | A machine that checked only some of a part counts as checked | upheld (major) | S8: unchecked unless it covered every text |
| intent | minor | Log-line marker is not colored in the preview | upheld | S7: `[filtered line: ...]` |
| mechanics | blocking | Lines the scan could not fully check are not named in the log rule | downgraded to minor: the same paragraph already counts an unchecked stretch as a match, and it needs an exhausted scan budget (`machine/lib/key-redact.js:67`) | S7: named in the log rule |

### Round 5 — 2026-12-24

**Lanes:** Claude / opus (intent); GPT / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `bf982deea8acc40b95abc88e4d42b411ad0f7443`. **Outcome:** clean. No findings from either lane.

**Changed since Round 4** (`git diff 9f267cb99 bf982deea -- docs/plans/problem-report/PLAN.md`):
- S7: the log-line rule covers lines that could not be fully checked, with a `[filtered line: ...]` marker.
- S8: a machine is unchecked unless it returned matches for every text of the part.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

Parts of the Spec already built before this plan reached Stage 3 — adopted from outside
with work already done, or left behind by an implementation run that died partway.

Stage 3 does not re-implement `pre-existing` items and does not touch their code. Stage 4
verifies them exactly as rigorously as everything else: this code has never been through
the gate, so skipping it would leave the least-trustworthy part of the change as the only
part nobody checked.

Ambiguous evidence means **not done**. A wrong "done" is a silent hole; a wrong "not done"
costs a worker one look.

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|
|           | pre-existing / partial | | high / low |

`partial` items are implemented by Stage 3 — the brief names what exists so the worker
completes it instead of restarting it.

## Implementation Tasks

Filled by Stage 3. One row per worker brief.

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Report filter and its table test (S10) | `viewer/app/report-filter.js`, `viewer/test/report-filter.test.js` | Heavy: gpt-6.2-sol (Standard failed through xhigh effort) | wc-45e44956359b-worker-10 | `npm --prefix viewer test -- test/report-filter.test.js` | done |
| T2 | Machine half: log reading and saved-key ranges (S7) | `machine/lib/report-logs.js`, `machine/lib/key-redact.js`, `machine/lib/project-keys.js`, the route in `machine/service.js`, `machine/API.md`, `machine/AGENTS.md`, their tests | Standard: gpt-6.1-terra, effort high (first worker returned it without work or a cause) | wc-45e44956359b-worker-6 | `node --test machine/test/report-logs.test.js` and the key tests | done |
| T3 | `recentMessages` for the chat part (S6 item 3) | `viewer/app/history.js` and its existing test file | Standard: gpt-6.1-terra, effort high (first worker returned partial, uncommitted work) | wc-45e44956359b-worker-7 | the test file covering `viewer/app/history.js` | done |
| T4 | Hub half, part one: details, machine requests, saved-key ranges, known values (S6, S7, S8; C1, C3) | `viewer/app/problem-report.js`, `viewer/test/problem-report.test.js` | Standard: gpt-6.1-terra, effort xhigh, tricky (two workers at high handed it back unstarted) | wc-45e44956359b-worker-15 | `npm --prefix viewer test -- test/problem-report.test.js` | done |
| T5 | Report screen, entries and browser errors (S1 to S5, S9; C2) | `viewer/pages/problem-report.{js,css}`, `viewer/pages/browser-errors.js`, `viewer/pages/*.html`, small edits in `thread.js` and `settings.js`, `viewer/test/problem-report.spec.js` | Standard: gpt-6.1-terra | wc-45e44956359b-worker-4 | `npm --prefix viewer run test:browser -- test/problem-report.spec.js test/app-thread-header-menu.spec.js test/app-settings.spec.js` | done |
| T6 | Whole path in a real browser against the real hub and machine (S1 to S9; C2) | `viewer/test/problem-report.spec.js`, `viewer/test/helpers/real-machine.js` | Standard: gpt-6.1-terra, effort high | wc-45e44956359b-worker-19 | `npm --prefix viewer run test:browser -- viewer/test/problem-report.spec.js` | done |
| T7 | Follow-up to T2: long journal messages, a start time every systemd accepts, one body reader | `machine/lib/report-logs.js`, `bodyOf` and `reportBody` in `machine/service.js`, `machine/test/report-logs.test.js` | Light: gpt-6-luna | wc-45e44956359b-worker-11 | `node --test machine/test/report-logs.test.js` | done |
| T8 | Follow-up to T1: IPv4 addresses written inside IPv6 | `viewer/app/report-filter.js`, `viewer/test/report-filter.test.js` | Light: gpt-6-luna | wc-45e44956359b-worker-12 | `npm --prefix viewer test -- test/report-filter.test.js` | done |
| T9 | Hub half, part two: route, refusals, chat part, size cut, real machine case (S6, S11); after T11 | the T4 files, `viewer/app/routes.js`, `viewer/app/API.md`, the token wiring in `viewer/server.js` and `viewer/app/hub.js` | Standard: gpt-6.1-terra, tricky | wc-45e44956359b-worker-18 | `npm --prefix viewer test -- test/problem-report.test.js` | done |
| T10 | Follow-up to T5: note wait, focus, opener, copy after close, readable layout, new pictures | `viewer/pages/problem-report.{js,css}`, `viewer/test/problem-report.spec.js`, the `help` block in `viewer/pages/settings.js` | Standard: gpt-6.1-terra, effort xhigh (T5 came back with Spec gaps) | wc-45e44956359b-worker-16 | `npm --prefix viewer run test:browser -- viewer/test/problem-report.spec.js viewer/test/app-thread-header-menu.spec.js viewer/test/app-settings.spec.js` | done |
| T11 | Follow-up to T4: thread ids kept, logs filtered as one text per source, speed, word lists, unregistered machine; before T9 | `viewer/app/problem-report.js`, `viewer/test/problem-report.test.js` | Standard: gpt-6.1-terra, effort high | wc-45e44956359b-worker-17 | `npm --prefix viewer test -- test/problem-report.test.js` | done |
| T12 | Guide, routers and test map (split from T6) | `docs/guide/**`, `viewer/AGENTS.md`, `test-support/test-map.json` and its test | Standard: gpt-6.1-terra, effort high | wc-45e44956359b-worker-20 | the test-support suite | done |
| R1 | Remediation 1: whole secret values, `<wheelchair>/` and assets exemptions in the filter (g1, g2, g3) | `viewer/app/report-filter.js`, `viewer/test/report-filter.test.js` | Heavy: gpt-6.2-sol (the tier that finished T1) | wc-45e44956359b-worker-21 | `npm --prefix viewer test -- test/report-filter.test.js` | done |
| R2 | Remediation 1, second part: strings and blocks that run over lines, triple quotes, drive-letter asset paths, same result on a second pass (g1, g3) | `viewer/app/report-filter.js`, `viewer/test/report-filter.test.js` | Heavy: gpt-6.2-sol | wc-45e44956359b-worker-22 | `npm --prefix viewer test -- test/report-filter.test.js` | done |
| R3 | Remediation 2: find every secret on the original text, join with the saved-key ranges, replace once (g5) | `viewer/pages/credential-guard.js` (one export), `viewer/app/report-filter.js`, `viewer/app/problem-report.js`, `viewer/test/report-filter.test.js`, `viewer/test/problem-report.test.js` | Heavy: gpt-6.2-sol | wc-45e44956359b-worker-24 | `npm --prefix viewer test -- test/report-filter.test.js test/problem-report.test.js` | done |
| R4 | Remediation 3: one owner for where a private value may start, kept paths end with the file name, quoted field names with unquoted values, and a test of every kind of value in every surrounding (g6, g7) | `viewer/app/report-filter.js`, `viewer/test/report-filter.test.js`, `viewer/test/problem-report.test.js` | Heavy: gpt-6.2-sol | wc-45e44956359b-worker-25 | `npm --prefix viewer test -- test/report-filter.test.js test/problem-report.test.js` | done |
| R5 | Remediation 4: IPv6 addresses with a port, values after any written-out character escape, paths after a shell default (g8, g9, g10) | `viewer/app/report-filter.js`, `viewer/test/report-filter.test.js`, `viewer/test/problem-report.test.js` | Heavy: gpt-6.2-sol | wc-45e44956359b-worker-26 | `npm --prefix viewer test -- test/report-filter.test.js test/problem-report.test.js` | done |

Session id = the `thread_id` of a `codex exec` lane, so remediation can resume it.

## Log

Free-form running notes: deviations discovered mid-implementation, scope events,
anything a future session needs that fits nowhere above.

- 2026-12-24 — Build started. Check Once Built: C1 and C3 belong to T4, C2 to T5.
- 2026-12-24 — Contract fixed for `/v1/report-logs`: reply is `{ sources: { <name>: { status, timed, lines, dropped } }, matches, known }`; `timed: false` marks logs whose lines have no time. Ranges are UTF-8 byte offsets, half-open.
- 2026-12-24 — Contract fixed for `/wheelchair/api/reports`: `browser_errors_dropped` carries the count the page left out, `retry: true` on a note makes Try again ask every machine, and an empty chat `text` means no message was found.
- 2026-12-24 — T1: the first worker returned the task with no files changed and no cause given. Brief rewritten into committed stages; fresh worker at high effort.
- 2026-12-24 — T2: the first worker returned the task with no files changed and no cause given. Brief rewritten into committed stages; fresh worker at high effort.
- 2026-12-24 — T3: the first worker returned a partial, uncommitted change without the real transcript tests. A fresh worker at high effort starts from that patch.
- 2026-12-24 — T5: the first worker returned the task unstarted, then resumed after a message with staged steps and is still working under the same row.
- 2026-12-24 — T1: the second worker stopped after two failed runs of the same test. The cause is its structure, which hides text after an earlier marker from later rules. New brief fixes the structure; fresh worker at xhigh effort starts from its commit.
- 2026-12-24 — Spec validation: the two `npm --prefix viewer test` commands named paths from the repository root, which that runner cannot find. Corrected to `test/...`; nothing else in the Spec changed.
- 2026-12-24 — T3 accepted (band: scout): no scout was available, so the sub-lead read the diff; 84 history and handoff tests pass on rerun.
- 2026-12-24 — Choice: T3, `recentMessages` source: it gathers the chat directly rather than through the chat cache, because only the direct path says whether each transcript was read.
- 2026-12-24 — Choice: T3, `threadHistory`: kept its own `leads` set, still used for queue and sent decision times.
- 2026-12-24 — Choice: T3, tests: a generated Claude transcript with a real card press backs both transcript-read cases.
- 2026-12-24 — T2, settled by the lead: when the journal result is empty, `systemctl --user show -p LoadState --value <unit>` tells a missing unit (`not-found` or a failed call: `unavailable`) from a quiet one (`ok` with no lines), with a test for each. Within S7; the Spec does not change.
- 2026-12-24 — Contract for `/v1/report-logs` extended: each source also has `more`, true when journalctl reached its own 1,000 entry cap, so the report says "at least" instead of giving a wrong count.
- 2026-12-24 — T2, settled by the lead, replacing the `more` field above, which is withdrawn: journalctl is asked for 1,001 entries and the newest 1,000 are kept. `dropped` is the number of lines known to be left out, a minimum; the reply shape does not change. The report says "At least N lines were left out" (S6, S7), never an exact count.
- 2026-12-24 — T1: the third worker finished the filter with 140 passing tests, but the sub-lead's own probe found private text surviving (unterminated quotes, home folders after a flag, IPv6 next to a colon, encoded names in links). Not merged; a fresh worker fixes a list of ten defects from its commit.
- 2026-12-24 — T1: the fourth worker fixed most of items 1 to 4 and stopped on one failing row. Moved up to the Heavy tier, after Standard at xhigh effort, starting from that commit.
- 2026-12-24 — T2 accepted (band: bigger-scout): no scout was available, so the sub-lead read the diff; 55 log and key tests pass on rerun. Checked against the real journalctl, two things need a follow-up (T7): without `--all`, messages over 4 KiB come back empty, and older systemd versions may not read the ISO start time.
- 2026-12-24 — Choice: T2, `machine/lib/report-logs.js`: the 256 KiB cap counts line content without line breaks; journalctl output is capped at 20 MiB; file tails count omitted lines by scanning them; one clock limits journalctl and the unit check together.
- 2026-12-24 — Choice: T2, `machine/service.js`: unknown request fields are refused; a request that is too large is paused at the limit.
- 2026-12-24 — Choice: T2, tests: an unreadable key store is a folder with a store file name; a fake `journalctl` on PATH checks the real service; paced writes check overlapping requests.
- 2026-12-24 — T2: the worker committed the requested newest-first log check (827e76108) after its result. The sub-lead read and merged it; the log tests pass.
- 2026-12-24 — T7 accepted (band: scout): no scout was available, so the sub-lead read the diff. The first rerun of `service.test.js` had five timing failures at load average 55; alone it passes 167 of 167, with and without the change.
- 2026-12-24 — Choice: T7, `machine/lib/report-logs.js`: when every returned entry had an unreadable message, the missing-unit check still runs and the left-out count is kept.
- 2026-12-24 — Choice: T7, tests: the long and the unreadable message share one test.
- 2026-12-24 — T1 accepted (band: bigger-scout): no scout was available, so the sub-lead read the filter and ran about 60 inputs of its own; 195 tests pass on rerun and each of the 22 rules has a test that fails without it. One leak remained, IPv4 written inside IPv6, and is fixed in T8.
- 2026-12-24 — Choice: T1: U+E000 marks finished parts inside the filter; the same character in a log becomes U+FFFD.
- 2026-12-24 — Choice: T1: IPv6 is checked before IPv4; user names and passwords inside a link go with the link; percent-encoded known names are removed too.
- 2026-12-24 — Choice: T1: an unquoted password or token value runs to the next space, and in JSON to the next comma or bracket.
- 2026-12-24 — T4: the first worker handed the task back unstarted because of the filter leak T8 already fixes. The brief now says so; a fresh worker starts at the same tier and effort.
- 2026-12-24 — Order set by the lead: T8 is merged before T4 is accepted, and `test/problem-report.test.js` is rerun on the combined code.
- 2026-12-24 — T4: the second worker also handed it back unstarted, with no obstacle named. Split into T4 (gathering and filtering) and T9 (route, chat, size cut, real machine), with a smaller staged brief, and raised to xhigh effort. Heavy is the next step if this one fails.
- 2026-12-24 — T8 accepted (band: scout, read by me, no scout available): I reran the filter table (201 passed) and my own inputs, which all came out filtered.
- 2026-12-24 — Choice: T8: none reported, and I found none in the diff.
- 2026-12-24 — T5 accepted (band: bigger-scout, read by me, no scout available): I reran its 25 browser cases, all passed, and compared its six captures with the mockups. Its remaining gaps (no 400 ms note wait, focus lost in some cases, Settings opener after a redraw, copy after close) are T10, which must land before verification.
- 2026-12-24 — Choice: T5, `browser-errors.js`: keeps errors in memory when `sessionStorage` fails and discards malformed stored data.
- 2026-12-24 — Choice: T5, `problem-report.js`: treats a note of only spaces as empty; hides Included and Filtered out while the preview is open, as the mockups show.
- 2026-12-24 — Choice: T5, `problem-report.js`: filters the note on every keystroke. Rejected, the Spec says 400 ms after typing stops; T10 fixes it.
- 2026-12-24 — Choice: T5, `problem-report.css`: the chat checkbox is styled as the mockup switch with the app theme variables.
- 2026-12-24 — Choice: T5, `problem-report.spec.js`: related numbered cases share tests, plus added cases for the 128 KiB limit and a late chat reply.
- 2026-12-24 — T6 now also waits for T10.
- 2026-12-24 — T10 started with worker-16 at Standard, effort xhigh.
- 2026-12-24 — T5 sent two results, and wheelchair accepts only one per worker, so its picture set cannot be published and its merge used `wc.js git merge`. T10 retakes all six pictures and publishes them instead.
- 2026-12-24 — The hub's active sign-in token is held by `viewer/server.js` and can differ from the one on disk during a rotation, so the hub half could miss it. T4 takes the tokens as a required option and fails without them; T9 passes the active one, plus the disk one when it differs, to the report route without storing it, and tests it through the real route (lead's decision).
- 2026-12-24 — T4: worker-15 returned part one half done because of the hub token question. The lead has settled it, so the same worker carries on with the exact remaining list. If it hands the task back again, the next step is Heavy.
- 2026-12-24 — T10 accepted (band: self, read by me): I reran the report, thread menu and Settings browser specs (278 passed, 1 skipped) and compared the six new pictures with the mockups.
- 2026-12-24 — Choice: T10, `problem-report.js`: after Try again, focus waits on the dialog and moves to the new button only if that part fails again in the same opening.
- 2026-12-24 — Choice: T10, `problem-report.spec.js`: a Settings redraw is imitated by replacing the Help block with a copy; a message turn, not a sleep, proves the old reply arrived.
- 2026-12-24 — Choice: T10, pictures: use invented report text over the real thread page.
- 2026-12-24 — T4 accepted (band: self, tricky, read by me): I reran the report, filter and history tests on the merged code (247 passed) and ran it on real-shaped records. That run showed thread ids wiped as names, logs filtered line by line, 2.4 s for 2,000 lines with 300 threads, and smaller gaps; T11 fixes them before the route exists.
- 2026-12-24 — Choice: T4, `problem-report.js`: machines are told apart by address and port; every secret in the machine list is read, aliases too.
- 2026-12-24 — Choice: T4, `problem-report.js`: a machine keeps its number while the app runs, also when another one is removed.
- 2026-12-24 — Choice: T4, `problem-report.js`: app details count the threads the list shows by default, plus hidden ones that need the user.
- 2026-12-24 — Choice: T4, `problem-report.js`: each report also asks machines for their status, for versions and commits, inside the same time limit.
- 2026-12-24 — Choice: T4, `problem-report.js`: a remembered home, user or host name stays when a later reply leaves it out.
- 2026-12-24 — T11 started with wc-45e44956359b-worker-17 at Standard, effort high.
- 2026-12-24 — T11 accepted (band: scout, read by me, no scout available): I reran the report and filter tests (239 passed) and my real-shaped check: ids kept, 139 ms instead of 2.4 s.
- 2026-12-24 — Choice: T11, `problem-report.js`: the left-out notice is filtered on its own, apart from the log text.
- 2026-12-24 — Choice: T11, `problem-report.test.js`: counts filter runs by wrapping the filter for one test.
- 2026-12-24 — T9 started with wc-45e44956359b-worker-18 at Standard, effort xhigh, because T4 was handed back at high.
- 2026-12-24 — T9 accepted (band: self, tricky, read by me): I reran the report, filter, history and server tests (309 passed). The real service test covers the stored key in log, note and chat, both sign-in tokens, sign-in, origin and nothing left in state or logs.
- 2026-12-24 — Choice: T9, `routes.js`: every browser error and client field is required and unknown fields are refused.
- 2026-12-24 — Choice: T9, `problem-report.js`: over the size limit, the line that sorts first across the logs goes first; logs without times have no shared clock.
- 2026-12-24 — Choice: T9, `problem-report.js`: with no chat messages the machines are still asked, so a chat machine that is away is noticed.
- 2026-12-24 — Choice: T9, `problem-report.test.js`: puts letters next to the tokens so the exact-token rule is what removes them.
- 2026-12-24 — Two small edits by me after T9: the shared thread check reuses the record `handle()` already read, and a dialog handler that could never act is gone. The affected tests passed again.
- 2026-12-24 — T6 split: the guide, routers and test map are T12, next to T6, with separate files.
- 2026-12-24 — T6 started with wc-45e44956359b-worker-19 at Standard, effort high.
- 2026-12-24 — T12 started with wc-45e44956359b-worker-20 at Standard, effort high.
- 2026-12-24 — T12 accepted (band: scout, read by me, no scout available): I recomputed all 1,418 guide source references with my own script, with no wrong line, and reran the test-support suite (130 passed).
- 2026-12-24 — Choice: T12, `pick-tests.test.js`: each new mapping is proven on its own small repository.
- 2026-12-24 — Choice: T12, `threads.md`: a cited range that now spans an added line keeps its first and last lines.
- 2026-12-24 — T6 accepted (band: bigger-scout, read by me, no scout available): I reran the report browser spec (41 passed), six of them against a real hub and machine with nothing stubbed, and looked at both pictures. I then took out its picture saving, its timing print and the forced dark mode, and added a check that the note box keeps the typed text.
- 2026-12-24 — Choice: T6, `problem-report.spec.js`: the six cases share one hub and one machine, with a second machine at an address where nothing answers.
- 2026-12-24 — Choice: T6, `problem-report.spec.js`: the redraw case changes the stored thread title, so the page picks it up by its normal polling.
- 2026-12-24 — The note box is the person's own draft and shows what they typed; only the report is filtered (S2, S3).
- 2026-12-24 — Verification attempt 1 started on 192d2696d with one verifier (gemini), because every builder was GPT.
- 2026-12-24 — Verification attempt 1 failed with three real leaks in the filter (g1, g2, g3); g4 is a rare path, now in Accepted Risks. See REMEDIATION-1.md.
- 2026-12-24 — R1 started with wc-45e44956359b-worker-21 at Heavy.
- 2026-12-24 — Attempt 2 uses `--provider claude` (lead's decision): the Gemini sandbox could not run the picker, the browser specs or git history. If the hub still moves it, the brief and COMPLETION.md name the checks I ran for it and on which commit. The verifier must also try fresh inputs of its own.
- 2026-12-24 — R1 accepted (band: scout, read by me, no scout available): 287/287 filter and report tests rerun by me. My own fresh inputs still found leaks of the same kind (triple quotes, strings over a line break, an unclosed block, a drive letter before the assets path) and one output that changed on a second pass; R2 fixes those before attempt 2.
- 2026-12-24 — Choice: R1, value reader: quote marks, Python prefixes and wrap indentation stay; structured values become one marker.
- 2026-12-24 — Choice: R1, bracket reader: remembers where brackets close, and takes the opening line when they never do.
- 2026-12-24 — Choice: R1, value reader: keeps the older handling of shell words with an attached suffix and of cookie pairs after a bracketed word.
- 2026-12-24 — Choice: R1, repeat filtering: tracks markers already in the input so text after an earlier marker stays.
- 2026-12-24 — Choice: R1, exemptions: a wrong `<wheelchair>/` path, or an install or asset path with `..`, is replaced whole; valid ones keep line numbers.
- 2026-12-24 — Choice: R1, tests: extra rows for triple equals, Python bytes and raw strings, typed maps and headers, wrapped arrays, header markers and traversal in the real install path.
- 2026-12-24 — R2 started with wc-45e44956359b-worker-22 at Heavy.
- 2026-12-24 — R2 accepted (band: scout, read by me, no scout available): 310/310 filter and report tests rerun by me, plus two sets of fresh inputs; every 1 MiB case under 250 ms. What still stays is outside S10 or only a cut-off block with an empty line inside it.
- 2026-12-24 — Choice: R2, quote reader: remembers where strings that cross a line close, so failed scans are not repeated.
- 2026-12-24 — Choice: R2, indentation: a space and a tab each count as one; LF, CRLF and CR all end a line.
- 2026-12-24 — Choice: R2, continued strings: only an odd number of backslashes before the line break continues one.
- 2026-12-24 — Choice: R2, tests: extra controls for CRLF, unclosed strings, equal indentation and names inside browser asset paths; speed inputs are rounded up to whole pairs.
- 2026-12-24 — Verification attempt 2 ran on ff89ceedd with one verifier (claude) and failed with one real leak, g5: when a saved key starts a longer unquoted secret, the rest stayed. See REMEDIATION-2.md. g1, g2 and g3 are closed.
- 2026-12-24 — The Claude verifier's sandbox also had no browser, tmux or git history, and it could not read the brief because the sub-lead passed a file path instead of the text. Attempt 3 gets the brief as text, with the checks the sub-lead ran for it and on which commit.
- 2026-12-24 — R3 started with wc-45e44956359b-worker-23 at Heavy.
- 2026-12-24 — R3 restarted before any work landed: the lead decided the secret rules must find ranges on the original text and join them with the machines' ranges, instead of the sub-lead's first idea of placing the saved-key marker earlier.
- 2026-12-24 — R3 started with wc-45e44956359b-worker-24 at Heavy.
- 2026-12-24 — Spec clarification approved by the lead (S7, Saved keys): the hub finds its own secrets on the original text, joins them with the machines' ranges and replaces once, then runs the rest of the filter. It says more precisely how the agreed result is reached and removes nothing Collin decided.
- 2026-12-24 — R3 question answered by the sub-lead: when a known token sits inside a longer hex run, the joined stretch goes as one marker. The one existing test that expected the neighbours to stay changes with it, and gains a check with neutral neighbours.
- 2026-12-24 — R3 accepted (band: bigger-scout, read by me, no scout available): 360/360 filter and report tests rerun by me; 308 inputs of my own with a saved key at every position in 14 shapes left nothing S10 removes.
- 2026-12-24 — Choice: R3, ranges: a range that would cut an old marker in half is shortened to its edge; a larger field can still take a whole marker with it.
- 2026-12-24 — Choice: R3, offsets: byte positions are turned into text positions in one pass over sorted ends.
- 2026-12-24 — Choice: R3, tests: the base report test keeps the key on the hub and the log on another machine without it; one row covers a partial overlap with an old path marker.
- 2026-12-24 — The sub-lead's own run of the picker on 83970d0a4 found one break: `problem-report.js` listed the tools by name instead of reading the connector registry (from T4). Fixed by the sub-lead in one line; the whole machine suite is part of the checks from now on.
- 2026-12-24 — Verification attempt 3 started on 16607a4df with one verifier (claude). Its brief went in as text and names the checks the sub-lead ran on that commit; they are listed in COMPLETION.md.
- 2026-12-24 — Verification attempt 3 on 16607a4df (claude) failed with two new leaks, g6 (quoted header name with an unquoted value) and g7 (private text right after a written-out line break). g1, g2, g3 and g5 are closed. See REMEDIATION-3.md.
- 2026-12-24 — Before briefing the fix, the sub-lead ran 23 kinds of private value in 45 surroundings and 9 endings (9,315 inputs). It showed three causes behind g6, g7 and their unreported relatives; R4 fixes the causes and keeps such a matrix as a test.
- 2026-12-24 — Sub-lead decision for R4: a Latin name, path or address directly beside Chinese, Japanese or Thai text counts as standing alone, in line with S10 rule 7 on scripts written without spaces.
- 2026-12-24 — R4 started with wc-45e44956359b-worker-25 at Heavy.
- 2026-12-24 — Lead agreed to R4 and to the reading on names beside Chinese, Japanese or Thai text. Conditions: the matrix stays one quick unit-level test with invented values and gets a matching set of text that must survive, so tightening cannot make logs useless. If attempt 4 fails on another filter leak, no R5: the gap goes to the lead as a question.
- 2026-12-24 — R4 question answered by the sub-lead: two backslashes, an escape letter and then an address or name marker already in the text is a printed escape, not the start of a server path, so a second pass changes nothing. Real server paths in unfiltered text still go.
- 2026-12-24 — R4 accepted (band: bigger-scout, read by me, no scout available): 458/458 filter and report tests rerun by me; my own matrix of 9,315 inputs leaves only the agreed underscore before a token shape; my survival check of 6,084 inputs loses nothing it did not lose before R4.
- 2026-12-24 — Choice: R4, markers: finished name and address markers get their own internal slot, so a second pass can tell them from a server path.
- 2026-12-24 — Choice: R4, IPv6: a bare address must begin with a hex digit or `::`, so a single colon before it cannot hide it.
- 2026-12-24 — Choice: R4, quoted fields: an escaped quote after `,` or `}` also ends the value, so printed JSON keeps its other fields.
- 2026-12-24 — Choice: R4, tests: the failing process prints through a Mac-style machine log with its own exit code and a time limit.
- 2026-12-24 — After R4 the sub-lead tried 80 more shapes and fixed one more cause itself (2f4702baa): an escaped space or slash is part of a path or link. Verification attempt 4 checks the result; its checks are listed in COMPLETION.md.
- 2026-12-24 — Verification attempt 4 started on df1a33a3e with one verifier (claude).
- 2026-12-24 — Verification attempt 4 on df1a33a3e (claude) failed with three more filter gaps, g8, g9 and g10, all reproduced by the sub-lead; see REMEDIATION-4.md. No fix started: the question went to the lead, as agreed.
- 2026-12-24 — Lead: start R5 with all three fixes at their shared rules and in both matrices; g10 counts as normal use too. The lead is asking Collin about a finish line for new filter finds. Attempt 5 does not start before that answer, because its brief must state the bar.
- 2026-12-24 — R5 started with wc-45e44956359b-worker-26 at Heavy.
- 2026-12-24 — Collin set the bar for new filter finds (Decision 13). Attempt 5 states it and asks the verifier to name the real tool or situation behind each leak. If attempt 5 fails on something that meets the bar, the lead is asked before another fix.
- 2026-12-24 — R5 accepted (band: bigger-scout, read by me, no scout available): 571/571 filter and report tests rerun by me, my matrices unchanged or better. One regression found in review and fixed by the sub-lead right after the merge: a path ended at a closing brace or curly apostrophe even when it went on, as in `/srv/${USER}/name`.
- 2026-12-24 — Choice: R5, IPv6: the port stays after the marker, a last colon too; `Local (:::0)` in Node errors stays as it is.
- 2026-12-24 — Choice: R5, quotes: a written-out closing quote may be spelled differently from the opening one, at the same escape depth.
- 2026-12-24 — Choice: R5, paths: written-out quotes and angle brackets, curly quotes and a closing brace stay around a filtered path.
- 2026-12-24 — Choice: R5, tests: the IPv6 error comes from a real failing listen on a documentation address, or from Node's own formatter when the system gives none.
- 2026-12-24 — Lead's decision under Collin's bar (card ce6aad09-f5d5-f791-a960-47281ecf6b80): S10 rule 2 also names `SECRET_KEY`, `SECRET_ACCESS_KEY`, `SECRET_KEY_BASE`, `PRIVATE_KEY`, `passphrase`, prefixed `PWD` such as `MYSQL_PWD`, and the full-width `：` and `＝`. Prefixed names (`DB_PASSWORD`, `GITHUB_TOKEN`) and connection strings were probed and were already filtered; they now have tests. Made by the sub-lead; the last widening before attempt 5.
- 2026-12-24 — Verification attempt 5 started on b2bc38a7a with one verifier (claude). Its brief states Decision 13's bar and the final list of secret field names; its checks are listed in COMPLETION.md.
- 2026-12-24 — Verification attempt 5 on b2bc38a7a (claude) failed with three new filter leaks that meet Decision 13's bar, g11, g12 and g13, all reproduced by the sub-lead; see REMEDIATION-5.md. Four rare paths went to Accepted Risks. No fix started: the question went to the lead, as agreed.
- 2026-12-24 — Lead's decision under Collin's bar: fix g11, g12, g13 and names written with a space (`API key`), then look for realistic leaks in real tool output before attempt 6. Attempt 6 keeps Decision 13's bar. If it fails on another new leak, nothing starts and the lead takes the choice to Collin.
- 2026-12-24 — Sub-lead ran real tools in an empty home folder with invented values and passed the output through the filter: curl (-v, --trace-ascii), git (login in the remote, trace, config), npm, pip, uv, Python and Node HTTP debug output and stack traces, requests, printenv, bash -x, ssh -v, wget, psql, redis-cli, jq, make, strace, Docker Compose config. Prompts, Markdown replies, `docker inspect` and journal JSON were written by hand in their usual shape; no container or journal of Collin's was read. Leaks found went to their rules in the filter, S10 rule 2 says which, and three rarer ones went to Accepted Risks.
- 2026-12-24 — Verification attempt 6 started on 17ee92553 with one verifier (claude), under Decision 13's bar; its checks are listed in COMPLETION.md.
- 2026-12-24 — Verification attempt 6 on 17ee92553 (claude) failed with two new filter leaks, g14 and g15, both reproduced by the sub-lead; see REMEDIATION-6.md. g16 is a rare path. g1 to g13 are closed. Nothing started: the lead takes the choice to Collin.
- 2026-12-24 — Collin chose "Fix these, one last check" (Decision 14). The sub-lead fixed g14 and g15 at the secret rule, with S10 rule 2 extended only for these two; see REMEDIATION-6.md.
- 2026-12-24 — Verification attempt 7 started on 4755db956 with one verifier (claude), under Decision 14: it confirms g1 to g15, the text that must stay and the rest of the plan; new kinds of filter leaks go to Accepted Risks. Its checks are listed in COMPLETION.md.
- 2026-12-24 — Verification attempt 7 on 4755db956 (claude) failed with two gaps, g17 and g18, which the verifier could not place under Decision 14; both reproduced by the sub-lead, see REMEDIATION-7.md. g1 to g15 are closed except for unusual code fences under g14, which are g17. Three rows of new known limits went to Accepted Risks. Nothing started: the ruling was asked of the lead.
- 2026-12-24 — Lead's ruling: g17 and g18 block under Decision 14 as written, because g17 is g14 not fully closed and g18 is a value right after `password:`, which S10 covers. Both are fixed by reading Markdown code properly in one place. One narrow verifier follows on g17, g18, the filter tests, the text that must stay and the size of the change; new spellings go to known limits. If g17 or g18 is still open after that, the lead takes it to Collin.
- 2026-12-24 — Verification attempt 8 started on c18f49462 with one verifier (claude), narrow by the lead's word: g17, g18, the filter tests, the text that must stay and the size of the change since 4755db956. Its checks are listed in COMPLETION.md.
- 2026-12-24 — Verification attempt 8 on c18f49462 (claude) failed: a tilde fence on the label's own line is still open (g18). The sub-lead found that one of the verifier's "new limits" is really a leak its own g14 fix brought back (g19). See REMEDIATION-8.md. Nothing started: the lead was told, as agreed.
- 2026-12-24 — Lead: fix g18 and g19 and compare before and after; no verifier until Collin answers. The sub-lead fixed both, closed the other shapes the comparison showed, and made the timing tests compare input sizes instead of raising a limit. See REMEDIATION-8.md.
- 2026-12-24 — Checks passed on 9da795042, except that one Firefox test in `app-mockups.spec.js` failed once and then passed on every rerun; see COMPLETION.md. The next verifier is held for Collin's answer.
- 2026-12-24 — Collin chose "One more short check" (Decision 15). Attempt 9 gets one verifier (claude). Its brief carries the change since 17ee92553 as a patch and the comparison script, because the verifier's sandbox has no history.
- 2026-12-24 — Verification attempt 9 on 30eb1c193 (claude) failed: useful text goes after an empty pair of backticks (g20), g19 is still open for a value with an escaped backtick, and a secret right after an existing marker stays (g21). All confirmed by the sub-lead. See REMEDIATION-9.md. Nothing started: the gaps went to the lead, as Decision 15 says.
- 2026-12-24 — Collin chose "Leave out of chat" (Decision 16). The sub-lead built it: `problem-report.js` cuts code blocks from chat, the filter is 17ee92553 with g15 and one inline code rule, S6 item 3 and S10 rule 2 follow. See REMEDIATION-9.md.
- 2026-12-24 — Verification attempt 10 on f78b3e8fd (claude) failed on four rare shapes of the chat cut (g22 to g25), all confirmed by the sub-lead; the filter passed. The sub-lead's timing check can fail by chance. See REMEDIATION-10.md. Nothing started: the lead was asked.
- 2026-12-24 — Lead: g22 to g25 are rare paths and go to Accepted Risks unfixed, so attempt 10 counts as passed for f78b3e8fd. The timing check is fixed in the test file only and shown to fail on a slow filter. One tiny verifier then checks that nothing but that test file and plan files changed since f78b3e8fd, and carries attempt 10's result by name; the full run follows on that commit.
- 2026-12-24 — The first version of the new timing check still failed in 3 of 30 runs on an overloaded machine: a 2 ms reading fits between two interruptions and a longer one does not. The final version grows the small input until it takes 15 ms.
- 2026-12-24 — Verification attempt 11 on 1c427f6d2 (claude) failed on one point: the test of the timing check could itself fail on an overloaded machine (g26). It confirmed the rest of its scope and carries attempt 10's result by name. The sub-lead gave that test a simulated clock, in the same test file; see REMEDIATION-11.md. Attempt 12 repeats the same tiny check.
- 2026-12-24 — Verification attempt 12 on 5fb3aadd5 (claude) passed and carries attempt 10's result for f78b3e8fd by name. The full run then passed on 5fb3aadd5, every suite exit 0, mostly from the test cache; `app-mockups.spec.js:1276` did not fail, but its result was a cached one. Evidence is in COMPLETION.md.

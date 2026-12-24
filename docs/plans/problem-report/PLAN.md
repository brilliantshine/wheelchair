---
slug: problem-report
status: ready-for-review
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
   each with time and "You" or "Lead", from `threadHistory` (`viewer/app/history.js`), which
   already returns only what the thread shows and cuts at 4,000 characters. Card entries,
   other agents' messages and attachments' names are left out.
4. "Thread details" (thread scope): built field by field from an allowlist, never by copying
   the record. Thread: id, stub, archived, single or multi repo, created and updated times,
   verification level, computed status key. Per session: name, role, provider, model, effort,
   transport, status, live, ready, turn_ended, created/ended times, queue length, delivery
   state (the `state` word from `viewer/app/delivery-status.js` only). Last 40 cards: kind,
   time, answered or not. No titles, card text, briefs, messages, branches, account ids or
   paths.
   App scope has "App details" instead: number of threads per status key, and per machine:
   reachable, commit, whether that matches the app, and each agent program's version.
   Machines are named "machine 1 (hub)", "machine 2" and so on, here and in log headings.
5. "Browser errors": see S9.
6. "App log" (the hub's viewer service) and "Machine log" per machine: see S7.

Reports are at most 1 MiB: log parts are cut oldest first, with a line saying how many lines
were left out.

**S7. Logs.** A new machine route `POST /v1/report-logs` (hub secret only) with body
`{ sources: ["viewer"|"machine"|"update"] }` returns, per source, `{ status: "ok" | "unavailable",
lines: [string], dropped: number }` plus `known: { home, username, hostname, root }`, which
the hub uses only for filtering. It covers the last 24 hours, at most 1,000 lines and
256 KiB per source, newest kept.
- Linux: `journalctl --user -u wheelchair-<viewer|machine>.service -o json` run without a
  shell, with a line cap and a 5 second limit; each line becomes `<ISO time> <message>`. A
  message journald returns as a byte array is decoded as UTF-8.
- macOS: the tail of `~/Library/Logs/wheelchair/<viewer|machine>.log`; these lines have no
  time of their own, so the 24 hour limit does not apply and the heading says so.
- `update`: the tail of `auto-update.log` in the state directory, app reports only.
- A missing tool, unit, permission or file gives `unavailable`, never an error for the whole
  report. The route reads only these fixed places; the caller cannot name a path or unit.
- Before replying, the machine replaces every project key value it stores
  (`machine/lib/project-keys.js`) using `redactCapture`. If a key store cannot be read, all
  sources return `unavailable`.
The hub asks its own machine for `viewer`; a thread report asks the thread's machine for
`machine` (and the hub's own machine too when different); an app report asks every
registered machine for `machine` and the hub's for `update`. Requests run together, each
limited to 8 seconds.

**S8. Missing logs.** A machine that is offline, slow, or too old to have the route (404)
does not stop the report. The dialog shows "Some logs are missing" with "One machine
couldn't be reached. Its logs aren't in this report. You can still save it." (or "N machines
... Their logs aren't..."), and for an old one "One machine needs a wheelchair update before
its logs can be included." The report says the same under that machine's heading. An
`unavailable` source reads "Not available on this machine" in the report with no notice.

**S9. Browser errors.** `viewer/pages/browser-errors.js`, loaded without `defer` before the
other scripts by every `viewer/pages/*.html`, listens for `error` and `unhandledrejection`
and keeps the last 30 in `sessionStorage`: time, page path without its query, message, and
stack cut to 2,000 characters. They survive moving between pages in that tab. Blocked
storage falls back to memory. It must never throw or change how the error is reported. The
dialog sends them to the hub for filtering when it gathers.

**S10. The filter.** `viewer/app/report-filter.js` is the only place that decides what is
removed, and every string in a report from any source passes through it, including the
note, browser errors, user agent and thread details. It is a pure function of the text and a
list of known values. In this order:
1. Known secrets, exact: the hub's token and the machine secrets. → `[filtered secret]`
2. Credential patterns: the ones in `viewer/pages/credential-guard.js` (that file stays their
   owner; its marker is mapped to `[filtered secret]`), then values after
   `token`, `secret`, `password`, `passwd`, `api_key`/`api-key`/`apikey`, `authorization` or
   `cookie` with `=` or `:` (quoted or not, including JSON), hex runs of 32 or more except
   exactly 40 (commits), and runs of 32 or more letters, digits, `_` or `-` that mix upper
   case, lower case and digits. UUIDs stay. → `[filtered secret]`
3. Email addresses. → `[filtered email]`
4. Web links to anything but this computer, whole. Links to localhost keep their path and
   lose their query. → `[filtered link]`
5. Paths. → `[filtered path]`. Known project folders and home folders are matched exactly
   first, so folders with spaces are caught, together with what follows them up to
   whitespace or a quote. Then any other absolute path of two or more parts, `~/...`,
   Windows and `\\server` paths. Kept: a path inside a machine's wheelchair install whose
   first part is one of the repo's own code directories (`viewer`, `machine`, `connectors`,
   `protocol`, `install`, `sensitivity`, `codex`), written `<wheelchair>/viewer/app/hub.js:156`,
   and app routes starting `/wheelchair/` or `/v1/`, without their query.
6. IP addresses (v4 and v6) except loopback and `0.0.0.0`, and `*.ts.net` and `*.local`
   names. → `[filtered address]`
7. Known names, whole words, any letter case, three characters or longer: the name in
   Settings, OS user names, host names, machine names and addresses, account names and ids,
   project names and folder names, and repository owner names where the hub already has them.
   → `[filtered name]`. A project or machine name that is one of the app's own words
   (`wheelchair`, `viewer`, `machine`, `hub`, `lead`, `worker`, `main`, `default`) is not
   replaced, or logs would become unreadable. This exemption never applies to the name in
   Settings or OS user names.
Longer known values are replaced before shorter ones. Filtering already filtered text
changes nothing. If the known values cannot be read, the request fails; it never falls back
to unfiltered text.

**S11. Hub route.** `POST /wheelchair/api/reports`, with the app's normal browser sign-in and
origin checks and `cache-control: no-store`:
- `{ part: "base", thread?, browser_errors, client }` → `{ generated_at, parts: { header,
  details, browser_errors, logs }, missing: [{ reason: "unreachable" | "outdated" }] }`
- `{ part: "chat", thread }` → `{ text }`; an app report, assistant or project-lead thread
  gets 422.
- `{ part: "note", note }` → `{ text }`
All text returned is already filtered. Bodies over 256 KiB, more than 30 errors or a note over
4,000 characters are refused with 400. An unknown thread is 404. The hub keeps no copy and
writes no report text to its own log. The page joins the parts in S6 order in one function,
used for the preview, Download and Copy alike. The note is filtered 400 ms after typing
stops, and always before saving.

### Owners

- What is removed from a report: `viewer/app/report-filter.js`; called by `viewer/app/problem-report.js`.
- What a report includes, the details allowlist and machine requests: `viewer/app/problem-report.js`; called by `viewer/app/routes.js`.
- Credential patterns: `viewer/pages/credential-guard.js` (existing); called by the filter.
- Reading service logs: `machine/lib/report-logs.js`; called by the route in `machine/service.js`.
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
- S10: `npm --prefix viewer test -- viewer/test/report-filter.test.js`: a table of inputs and
  exact outputs for every rule, order, exemption, spaces in known folders, JSON-quoted
  secrets, kept commits/UUIDs/install paths/routes, and filtering twice.
- S6, S7 (hub side), S8, S11: `npm --prefix viewer test -- viewer/test/problem-report.test.js`:
  a thread record seeded with a marked private value in every free-text field (title, brief,
  card text, queue, branch, account) yields a report with none of them; offline, slow (short
  injected limit) and 404 machines; the size cut; refusals; no fallback when known values
  cannot be read.
- S7 (machine side): `node --test machine/test/report-logs.test.js`: fake `journalctl`,
  macOS tail, caps, unavailable sources, stored key values removed, unreadable key store,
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

## Check Once Built

Review findings only the built code can settle, per `protocol/app/realism.md`. Record each
row as a scenario and observable expected outcome drawn from the Spec. Applicable rows are
validated by the assigned task or by the sub-lead on the integrated build, and verifiers
check them against the built code in Full and Quick. A listed row is settled for later
review rounds and stays as review history.

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-23

**Lanes:** pending; cross-family: pending.

**Input:** `17993b736fb2653069253c5cf51280b048c216ba`. **State:** reserved.

**Changed since Round 0:** n/a (initial whole-Spec review)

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

Session id = the `thread_id` of a `codex exec` lane, so remediation can resume it.

## Log

Free-form running notes: deviations discovered mid-implementation, scope events,
anything a future session needs that fits nowhere above.

# Cards, markers and the commands that carry them

The card rules every card-posting role gets (lead, sub-lead, worker, mapper; the lead also
gets `cards-lead.md`). A **card** is a small JSON document a session posts; the app shows
some kinds to the user and uses the rest to move work between sessions. `<root>` is named in
your starting instructions.

## Posting a card

Write the JSON to a file, then run:

```bash
node <root>/viewer/app/card.js <kind> <json-file>
```

`card.js` checks the file against this document and posts it to the machine service on
your own machine. It succeeds once the card is safely on disk there, even if the app is
down; the card is delivered when the app comes back. An invalid card is refused with the
reason and nothing changes, so fix the file and run it again.

Rules for every card:

- The file holds one JSON object. `kind` must equal the kind on the command line.
- Fields marked required must be present and non-empty. A field not listed for the kind
  is refused.
- You never put a thread id, your own session name or a card id in a card. (A `message` names its recipient; `reach` carries the other thread's id, `question.about_thread` the other thread's id for an overlap card, and `stub.adds_to` the target thread's id: the only exceptions.) The app learns who you
  are from your session token and which thread you belong to from its own record, and it
  assigns every card its `id`.
- A card is accepted only for the thread your session belongs to.
- On success `card.js` prints exactly one JSON line. For a kind that makes a stored card it is
  `{"id":"<id>","kind":"<kind>"}`; for `title`, `resolve`, `retract` and `disposition` it is `{"ok":true}`.
  An `issue` receipt is `{"ok":true,"linear":"saved"}` (or `off`, `unlinked`, `out-of-scope` instead of `saved`); it is relayed synchronously and is never queued.
  A `lesson` receipt also names the lesson: `{"id":"<id>","kind":"lesson","lesson":"<lesson id>"}`
  when a notice was recorded, and `{"kind":"lesson","lesson":"<lesson id>"}` (no card id) when
  the hub found the same lesson already saved and recorded no new notice.
  Either gains `"queued":true` when the machine's response body has `spooled: true` (the app was
  unreachable and the card waits on the machine; a delivered post can also return HTTP 202, which
  adds nothing). A cross-thread `message` receipt also gains `"held":true` when the other thread has no live lead and the message waits for its next lead. It never prints any other card field. Keep the id: a queued card's printed id is
  the id it gets, so `retract` and `resolve` can name it.
- Text fields are plain sentences for a person, not codenames. A card the user sees is read
  on a phone, so write the short version.
- When you recognize a credential already sent in chat, leave the value out of your reply,
  warn the user and suggest rotating it if possible. A thread lead can request the replacement
  privately for a supported tool. Help the user identify the service and operation in plain
  terms when the tool is unclear, and keep the replacement out of chat.

## Which kinds exist

| Kind | Shown to the user | Emitted by | Pinned |
|---|---|---|---|
| `offer` | yes | lead | yes |
| `idea` | yes | lead | yes |
| `deferred` | yes | lead | yes |
| `question` | yes | lead | no |
| `approval` | yes | lead | yes |
| `progress` | yes | sub-lead, lead | yes |
| `needs` | yes | lead | no |
| `post_verify` | yes | lead | no |
| `done` | yes | lead | no |
| `package_done` | yes | lead | no |
| `check` | yes | lead | no |
| `merged` | yes | app | no |
| `round` | yes | app | no |
| `next_round` | yes | app | yes |
| `artifact` | yes | lead | no |
| `image` | yes | lead, sub-lead | no |
| `file` | yes | lead | no |
| `stub` | yes | lead | no |
| `sudo` | yes | lead | no |
| `command` | yes | lead | no |
| `private_secret` | yes | lead | no |
| `reach` | yes | lead | no |
| `permit` | yes | lead | no |
| `linear_create` | yes | hub | no |
| `lesson` | yes | lead, sub-lead, worker, mapper | no |
| `issue` | never | lead | no |
| `title` | never | lead | no |
| `resolve` | never | lead | no |
| `retract` | never | lead | no |
| `disposition` | never | lead | no |
| `message` | never | any session except reviewer, verifier, researcher, the assistant and a project lead | no |
| `result` | never | worker, mapper, designer, sub-lead | no |

A pinned kind sits at the top of the thread, and posting a new card of that kind replaces
the old one in the pin (there is one offer, one idea list, one deferred list and one progress line per
round; open saved lists remain pinned separately). An approval unpins when Start building is accepted or it is retracted; a fresh
approval replaces an open pinned approval. The app posts Permission needed, sign-in and Restart lead cards. You never post those.
How a system `needs` card closes is in `cards-lead.md`, `needs`.

Sections for `progress`, `image`, `lesson`, `message` and `result` are below; all other kind sections are
in `cards-lead.md`.

## The shown kinds

### `progress`

The one pinned progress line. A `done` closes its work and unpins its progress. A
`merged` card for that completion leaves newer progress pinned; older progress is unpinned. A lead can retract it when abandoning an after-done fix.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `stage` | `build` \| `review` \| `verify` | no | Absent means `build` |
| `done`, `total` | integer | `build` only | Tasks finished and tasks in the build; `0 <= done <= total` |
| `tasks` | array of `{id, title, status}` | no, `build` only | Task snapshot; forbidden for `review` and `verify` |
| `machines` | array of strings | yes, every stage | Machines in use; may be empty for `review` |
| `choice_waiting` | boolean | yes, every stage | True turns the line amber with "choice for you" |
| `pass` | integer >= 1 | `review`, `verify` | Review round or verification attempt number (`REMEDIATION-N.md`'s N + 1 for a re-verify); forbidden for `build` |
| `phase` | `checking` \| `fixing` \| `clean` | `review`, `verify` | Checking is running reviewers or verifiers; fixing is triage and Spec fixes or remediation; clean means the review round met lead.md's clean test or verification passed. Forbidden for `build` |
| `found`, `fixed` | integer | `fixing`; optional together for review `clean` | This pass only: `0 <= fixed <= found`; fixing requires `found >= 1`; review clean requires `fixed == found`; verify clean has no counts. With `gaps`, fixing counts follow the rule below. Forbidden otherwise |
| `gaps` | array of `{id, summary, detail, outcome}` | no, verify `fixing` or `clean` only | Whole current list, never a delta: 1–50 items with only these keys. `id` is non-empty, at most 40 characters, unique and stable across re-posts of a pass; `summary` is one line, 1–200 characters; `detail` is 1–1200 characters, may contain newlines and is cut with a trailing `…` by the poster. `outcome` is `fixing`, `fixed`, `rare`, `deferred`, `waiting` or `left`. On fixing, `found` equals the list length and `fixed` the number marked `fixed`; on clean, outcomes are only `rare` or `deferred`. When a lead re-posts without gaps while a non-planning sub-lead is live, a pinned verify card with gaps on the same pass and phase supplies its gaps and counts. |

When present, `tasks` has 1–100 items, each with only `id`, `title` and `status`: `id`
is a non-empty string of at most 40 characters, unique across the array; `title` is a
non-empty single-line string of at most 200 characters; and `status` is `pending`,
`in_progress`, `done` or `blocked`. Its length must equal `total`, and the number of
`done` items must equal `done`. If a build exceeds 100 tasks, omit `tasks`.

The thread UI shows an expandable task dropdown on build progress cards (both pinned and
in the thread) when `tasks` is present. Verify cards with `gaps` show an expandable gap list, pinned and in chat. Each pass’s last card stays in chat: a replaced verify card with gaps is kept unless the next progress card is a verify re-post of the same pass in `fixing` or `clean`. Other cards without `tasks` have no dropdown.

While a planned build is implementing, a sub-lead commit of PLAN.md publishes the
card from its Implementation Tasks table. The summary counts and expanded rows come
from the same snapshot. An `in_progress` task can be awaiting review or required checks.

`done` and `total` are forbidden for `review` and `verify`; `found` and `fixed` are
forbidden with `checking` and verify `clean`. Review `clean` carries both counts or neither.

| Stage / phase | Label | Text |
|---|---|---|
| `build` / absent | Building | Unchanged: segments + "D of T tasks done · machines" |
| `review` / `checking` | Reviewing plan | "pass N · reviewers reading" |
| `review` / `fixing` | Reviewing plan | "pass N · F found, X resolved" |
| `review` / `clean` | Plan reviewed | "pass N · passed", or "pass N · passed, F resolved" when counts are present |
| `verify` / `checking` | Verifying | "attempt N · checking" |
| `verify` / `fixing` | Verifying | "attempt N · F gaps, X fixed" |
| `verify` / `clean` | Verified | "attempt N · passed" |

Review and verify have no segment bar; verify appends machines when non-empty. The folded
label joins the label and text with " · ", adding ": choice for you" when waiting; the
build folded label remains "Building D of T". Text wraps at phone widths.

### `image`

An image shown inside the thread.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `path` | string | yes | Absolute path to a PNG, JPEG, GIF or WebP on the posting machine, at most 25 MB |
| `title` | string | yes | One line |
| `mockup` | object | no | `{artifact, width, height}` naming a mockup in the thread's own plan; dimensions are integers from 200 to 2560 |

The machine copies the file into the thread's uploads folder, so the original may be
deleted afterwards. Uploads posted by leads and sub-leads are kept on archive. The hub
checks that the named mockup exists in the thread's plan and is at most 2 MiB.
For a pre-upgrade mockup stored under `graphs/`, use `{graph, width, height}`.
Without `mockup`, an image card shows the picture alone, as before. With `mockup`, the image
and mockup appear beside each other as "Built" and "Mockup",
scaled to half the card width; below 599px they stack, Built first. Each has an Open full
size link: the image opens at true size and the mockup opens in the picture page at true size.

### `lesson`

Saves, replaces or removes one lesson for a type of agent; the card is the notice the user
sees. See your role's Lessons section for when to save one.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `action` | `add` \| `replace` \| `remove` | yes | What to do |
| `for` | role | yes | Whose lessons: lead may save for lead, reviewer, verifier, mapper, designer, researcher; sub-lead for sub-lead, worker, researcher; worker for worker; mapper for mapper |
| `text` | string | `add`, `replace` | 1-300 characters, one line |
| `lesson` | string | `replace`, `remove` | The id of the lesson, as shown in your instructions |
| `only_ai` | string | no | `add`/`replace`: `any` or `claude`, `gpt`, `gemini`, `kimi`, `openrouter`; the lesson reaches only agents on that AI. Name the AI of the agent that made the mistake |
| `only_project` | boolean | no | `add`/`replace`: true limits the lesson to this thread's project |
| `why` | string | `add`, `replace`, `remove` | One line, shown to the user: what went wrong and how it was proven |

On a `replace`, an absent `only_ai` or `only_project` keeps the stored one; `only_ai: "any"`
and `only_project: false` clear it. On an `add`, absent means no limit.

A `lesson` card is never queued; the machine relays it synchronously. On the 503 (`the app
did not confirm the lesson; run the same card again in a minute (repeating it is safe)`),
do exactly that. Refusals (422), each a sentence you can act on:

- `a <saver> may not save lessons for <target>s`.
- `lessons for <role>s are full (12): replace or remove one instead`, then every lesson for
  that role, one per line as `[<id>] <first 80 characters>` with its markers. If none is
  worth dropping, do not save.
- `no lesson <id> for <role>s`: a `replace` naming an id not present for that role, or a
  `replace` or `remove` naming an id kept under another role.
- `the user edited this lesson; agents leave it as it is`: a `replace` or `remove` of a
  lesson marked "(edited by the user)".
- A field error (400) from validation, such as an unknown `only_ai` or a missing `why`: fix
  the field and run the card again.

## The kinds never shown

### `message`

To another session in the same thread, or, from a lead only, to another thread's lead (see `lead.md`, Other leads on this machine).

| Field | Type | Required | Meaning |
|---|---|---|---|
| `to` | string | yes | The session's name, `wc-<thread-id>-<role>[-<n>]`. `wc.js session list` shows the names |
| `text` | string | yes | The message |
| `asks` | boolean | no | True when this message needs an answer |
| `passes_on` | string | no | The id of the question message this passes on; names only a question in your own thread |

The app delivers a message between agents when the receiving session's turn ends, as one
message starting `[wc:from <your session name>]`. The thread hides it and the receiver's
whole reply. A helper's report follows the timing in
[What reaches a session, and the markers](#what-reaches-a-session-and-the-markers).
For a same-thread `message`, a live recipient and non-lead roles retain their existing delivery and addressing. When `to` names an ended lead on the same thread, the app routes it to the thread's current live lead, or queues it at that addressed lead until the next restart if no lead is live; historical ownership records are preserved.
A message to another thread's lead goes to that thread's latest live lead and carries `[thread <id>: <title>]` (the sender's thread) after the `[wc:from <session>]` marker. It may name any lead session of that thread you already know, live or ended; when none is live it is held for that thread's next lead and the receipt shows `"held":true`.
A lead that sends 20 messages to one thread within an hour is paused with that thread until the user writes in the sending thread; the refusal says so.
A worker's question to the lead, a sub-lead's report of a surviving gap and the app's
child `is stuck` and `"your session died"` (session-ended) notices all travel this way; when their addressed starter is an ended lead, they likewise route to the current live lead or queue at that addressed lead until the next restart, with ownership kept historical.

### `result`

A finished task, carrying its report. The app delivers it to the session that started you, following [What reaches a session, and the markers](#what-reaches-a-session-and-the-markers). If the starter was a lead that has ended, the `result` routes to the thread's current live lead, or queues at that addressed lead until the next restart if no lead is live, while historical ownership stays unchanged. Only a `result` marks a task finished: a turn
ending never does.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `task` | string | yes | The task id from your brief (`T3`); `map` for a mapping session; `build` for a sub-lead's build; `planning` for its planning assignment |
| `outcome` | string | yes | `done` or `blocked` |
| `summary` | string | yes | Two or three sentences |
| `report` | string | no | Path of the report file in the repository, when you wrote one |
| `commit` | string | no | The commit the result is about, when there is one |
| `commits` | object | no | Multi-repo result: `{ [alias]: sha }` for the commits the result is about |
| `comparison` | object | no | Worker visual evidence: version 1 ordered entries (see below) |
| `manifest` | array | no | Designer result with task `mockups`: 1–50 ordered entries, each exactly `{artifact, title, width, height}` for a new `artifacts/<artifact>.html` file (title one line, dimensions 200–2560), or `{card}` with an existing gallery mockup card id to reuse its stored file and metadata |

Worker comparison evidence has the shape `{"version":1,"entries":[{"id":"header","screen":"Header","device":"desktop","state":"loaded","screenshot":{"path":"/absolute/capture.png"},"mockup":{"artifact":"header.html","width":1200,"height":800},"observations":[{"type":"match"}]}]}`. `device`, `state`, `mockup` and `observations` are optional; a screenshot may instead be `{"unavailable":"reason"}`. A mockup can be an exact `{member_id}`, `{artifact,width,height}`, `{graph,width,height}`, or `{unavailable}`. Observations are `{type:"gap",id}` (referencing an existing `GAP: [id]` line), `{type:"difference"}` or `{type:"match"}`. Entry IDs are local to the report.

If a native checkpoint reports a missing screenshot, keep the same result and entry IDs.
Use the original built capture from the verified revision. Place it in your build session's
`$TMPDIR` or worktree and run `node <root>/viewer/app/card.js intake-comparisons <json-file>`
with `{"result_id":"accepted-result-id","entries":[{"id":"header","screenshot":{"path":"/absolute/session-dir/header.png"}}]}`.
The machine stores a private copy. Check `comparison-status` until the copy is ready.
Correct an unresolved pairing with `{"id":"header","mockup":{"member_id":"approved-id"}}`.
Retry the same publication after repair. Never substitute a capture of a later revision.

For comparison-enabled builds the sub-lead uses `node <root>/viewer/app/card.js publish-comparisons <json-file>` at the sharing checkpoint. The body is `{"checkpoint_id":"stable-key","cohort_id":"machine-authoritative-id","reports":[{"result_id":"accepted-result-id","summary":"Built header","entries":[{"id":"header","note":"Ready"}]}]}`. The accepted worker instance or sealed planned verifier round supplies the cohort ID. Entries can override a note or mockup. `node <root>/viewer/app/card.js comparison-status <json-file>` accepts `{}`, `{"cohort_id":"..."}` or `{"result_id":"..."}`. `node <root>/viewer/app/card.js intake-comparisons <json-file>` accepts `{"result_id":"...","entries":[...]}` with evidence entries for private intake of legacy reports, or `{id,note?,mockup?}` selections for existing entries. Use `mockup:null` to withdraw a pairing. Pair checks report the entry ID and current state. An acknowledged checkpoint confirms local enrollment. Repeat the same key and payload after an uncertain response.

A planning assignment's result (`task: planning`) differs from the table:

- `summary` is one short line.
- `report` is the draft's text itself, not a path: suggested wording, trade-offs and file
  references. It is required with `outcome: done`, at most 24 KiB as UTF-8. A `blocked`
  result says what stopped it.
- `commit` and `commits` are not allowed.

The app saves the result with the assignment's purpose and input commit before acknowledging
it. The lead gets a short notice carrying the result's id and reads the report with
`wc.js session planning-result <id>`, which only a lead of the same thread may do, including a
replacement lead. The card and its report never appear in the thread or its browser data.

Reviewers, verifiers and researchers never run `card.js`. Their report is the last assistant message of
their turn; the app reads it from the transcript when the turn ends and delivers it to the
session that started them as their `result`.

## What reaches a session, and the markers

After you start a helper, carry on with other work you have. When only its report is left to wait
for, end your turn. Never poll for it or hold a turn open. A report may reach you during your turn
or after it ends. If it arrives during your turn, act on it at your next step. It needs no reply in
chat, but an answer you already owe the user is still due.

In a terminal, the app delivers a helper's report when your turn ends.

The app delivers input to a session as a message. A message starts with a marker the
app uses to hide traffic the user did not write:

| Starts with | Meaning | Thread shows |
|---|---|---|
| `[wc:role]` | Your role instruction (Codex sessions get it as their first message) | hidden, and your reply to it |
| `[wc:from <session>]`, then for another thread's lead `[thread <id>: <title>]` | Another session's `message`, or a `result` delivered to you | hidden, and your reply to it |
| `[wc:context stub]` | Context for a lead that starts a stub thread: the stub's summary | hidden, your reply **shown**, with "Started from <parent thread>", or "Started from a saved idea" for a stub saved from the New thread screen, in its place |
| `[wc:context restart]` | Context for a lead that replaces a dead one: the plan and the cards so far | hidden, your reply **shown**, with "Lead restarted" in its place |
| `[wc:context import]` | Context for a lead continuing an imported thread | hidden, your reply **shown**, with "Imported from a handoff" in its place |
| `[wc:context switch]` | Tells an agent its conversation was moved to another account after a usage limit, and to carry on | hidden with no line in its place, your reply **shown** |
| `[wc:assistant]` | The user's instruction passed on by their assistant, or a card press | a bubble "From your assistant", or "Your assistant: <press>" for a press; your reply shown |
| `[wc:project-lead]` | The user's instruction passed on by their project lead, or a card press | a bubble "From your project lead", or "Your project lead: <press>" for a press; your reply shown |
| `[wc:follow-update <id>]` | A background update from a followed thread, or scheduled work, delivered to a project lead | hidden; your reply is hidden except for a scheduled run |
| `[card <id>] ...` | The user pressed a button on card `<id>` | a short bubble from them ("Picked B"), and your reply is shown |
| a final `[wc:style]` block, after a blank line at the END of a message | The user's writing style, delivered to a lead, replacing any earlier style | stripped from the user's bubble |
| anything else | The user's own words, typed in the app or the browser terminal | their bubble, and your reply is shown |

A question message includes `[question <id>]` after its `[wc:from <session>]` marker. Use that id as `passes_on` when passing the question on. The id must name an asking message in the same thread.

An uploaded file arrives in the user's message as a line `[attached: <absolute path>]`;
use `wheelchair_read_attachment` (when available) or open that path to view images and read attached files.

The press forms, in full:

- `[card <id>] picked: <option label>`, `[card <id>] picked: take it into planning`, `[card <id>] picked: take it on as a package` and `[card <id>] picked: keep talking first`
- `[card <id>] answered: <text>`, their own words in a question card's box
- `[card <id>] removed: <bullet text>`
- `[card <id>] next round: <text>`, on the `merged` card with the user's own words, or on a saved `next_round` card with its title once it may begin
- `[card <id>] removed: next round`, on the `next_round` card, and `[card <id>] start saved`, on a saved list
- `[card <id>] talk about: <finding>`
- `[card <id>] skipped post-verification`
- `[card <id>] fix what the check found` and `[card <id>] leave it`
- `[card <id>] start building`
- `[card <id>] start thread about: <text>`
- `[card <id>] keep going` and `[card <id>] talk about: <needs card title>`, on your `needs` card
- `[card <id>] picked: allow`, `picked: don't allow` and `allow failed: <reason>`, on your `reach` card
- `[card <id>] picked: allow`, `picked: don't allow` and `allow failed: <reason>`, on your `permit` card
- `[card <id>] talk about: command request`, `[card <id>] ran: exit <n>` (then the output), `[card <id>] declined`, `[card <id>] expired`, `[card <id>] cancelled` (followed by any output) and `[card <id>] run failed: <reason>`, on your `command` card
- `[card <id>] sudo ran: exit <n>`, `declined`, `sudo expired`, `sudo failed: <reason>` and `talk about: sudo request`, on your `sudo` card

Two consequences for a lead. Nothing you write in the reply to a `[wc:from ...]` message
reaches the user, so when such a message means they must decide something, post a card. And a
message from the user that arrives while you are mid-turn waits and is typed in when your
turn ends.

An app `[wc:from app]` reminder means your turn ended without the card your starter is
waiting for; for a reviewer, verifier or researcher it means the last turn ended with no report.

## The commands, in one place

```bash
node <root>/viewer/app/card.js <kind> <json-file>
node <root>/viewer/app/wc.js git <fetch|commit|merge|cherry-pick|revert|push|pr> ...
node <root>/viewer/app/wc.js session <start|stop|list> ...
node <root>/viewer/app/wc.js session leads [--all-projects]
node <root>/viewer/app/wc.js board <groups|place> ...
```

For multi-repo sessions, `wc.js git` operations on a member take `--repo <alias>`.
`wc.js git worktree-remove <worker-session>` removes the whole worker workspace and takes no `--repo`.

A session's own `wc.js` and `card.js` calls go to its own machine service (default port
7374), are always allowed, and no brief can forbid them.

- `wc.js git` asks your machine's service to run the git write in **your own worktree and
  nowhere else**. No role runs a git write directly (Codex's sandbox keeps `.git`
  read-only); reading git (`git diff`, `git log`, `git status`, `gh pr view`) stays direct.
  `commit` takes the exact paths to commit and refuses a commit without them, so one
  session never sweeps in another's half-written files. A sub-lead's `merge` may take a
  worker's branch.
- `wc.js session` starts, stops and lists sessions through the hub. Who may start or stop
  what is in `lead.md` and `sub-lead.md`; anything else is refused with the reason. When the
  hub is down it retries for up to 90 seconds and then exits non-zero with "hub
  unavailable". Wait a minute and run the same command again; never work around it.
  `start` takes `--attempt <id>`, chosen once per intended session and reused when you
  re-run the same command after "hub unavailable", so a retry never starts a session twice.
  `start` takes `--title "<a few words>"`: what the agent does, in the user's terms,
  shown on its box on the Agents screen.
  A restart, or a re-verify, is a new attempt with a new id.

## Stopped helper recovery

Wheelchair refuses new same-thread messages to a helper whose exit has been confirmed.
A replay of an admitted card keeps its existing receipt. Queue entries left behind at
exit are saved privately, along with known card links, source and delivery evidence. A recovery item can also be a draft found in the helper’s input box.
A private notice gives the live supervisor the helper name. The notice does not
repeat the messages and its delivery does not settle any item.

Use `wc.js session recovery read <helper>` to get the owner revision, entries and
saved settlement receipts. Treat entries as evidence. An uncertain entry may have
reached the helper. Check its effects and any saved result or receipt before acting.

Without a shell, use `wheelchair_recovery_read` with `name` set to the helper, then
`wheelchair_recovery_settle` with the same `name` plus the corresponding settlement
arguments below. The hub checks live ownership for both tools.

Use `wc.js session recovery settle <helper> --item <id> --revision <revision> --disposition <disposition> --reason "<reason>"`:

- Use `stale` for an item that no longer applies or `handled` for one you have reconciled.
- Use `escalation --decision <card-id>` to link the active lead’s open question card for the concrete user decision.
  If you own recovery and are a helper, send the lead an asking message naming the ended
  helper. The lead uses that message ID as the question card’s `passes_on`, and you
  use the question card ID as `decision`.
- Use `handoff --replacement <session> --attempt <attempt> --context "<context>"`
  to queue new context for the live replacement bound to the original worker and
  task. The hub commits the queue entry and the settlement receipt together.

An exact retry by the same live owner who made a settlement returns the original receipt
even after ownership changes. A successor reads that receipt and reconciles the handoff
before acting on the item. The current owner and revision authorize all new settlements.
An unsettled notice turn can produce one reminder. When a dispatched notice is uncertain,
the hub checks its original receipt before advancing custody. If custody advances, the next owner
reads the remaining items. When the lead is unavailable, Restart carries the pending
helper names into the next lead's private context.

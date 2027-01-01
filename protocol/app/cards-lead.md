# Lead-only card kinds

These are the lead-only card kinds. Shared rules, posting and markers are in `cards.md`.

## The shown kinds

### `offer`

The "Take it into planning?" question.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `summary` | string | yes | One or two sentences: what you understood they want, in their words |
| `package` | boolean | no | Offer to take the work on as a package |
| `decision` | `{record, proof}` | no | The recorded action this card carries out (see `disposition`). Not stored on the card or shown |

Buttons: "Take it into planning" and "Keep talking first". Their presses come back as
`[card <id>] picked: take it into planning` and `[card <id>] picked: keep talking first`.
The hub refuses a third offer, and also refuses a second unless the first was answered
"keep talking first" or was retracted (422, "the offer was already asked"). If they keep talking instead
of pressing, the app pins the offer and it is a feature as before.

With `package: true`, the buttons are “Take it on as a package” and “Keep talking first”;
the first press arrives as `[card <id>] picked: take it on as a package`. Package offers
are counted separately from planning offers: one, a second only after “keep talking first”
or retraction, never a third. The hub refuses the offer with 422 “this thread cannot become
a package” for a member, split-off stub or existing package, after Start building was
accepted on any approval card, or when a `done` card exists. It repeats this check on press.
Once the thread is a package, the hub refuses Start building.

### `idea`

"Your idea so far."

| Field | Type | Required | Meaning |
|---|---|---|---|
| `bullets` | array of `{id, text}` | yes | `id` is a short string you choose and keep stable (`b1`, `b2`); `text` is close to their own words. At least one bullet |

Each bullet has a remove button. A press comes back as `[card <id>] removed: <bullet text>`;
post the card again without that bullet. With more than three bullets the app folds the
card to show the newest two, so order them oldest first.

### `deferred`

| Field | Type | Required | Meaning |
|---|---|---|---|
| `mode` | `two-part` \| `proof-of-concept` | yes | How the items are treated |
| `bullets` | array of `{id, text}` | yes | May be empty; ids and texts must each be unique within the card |
| `locked` | boolean | no | Hides remove buttons when true |

The heading is “Saved for later · N things” in two-part mode outside packages; package members say “Saved for the follow-up · N things” and name the follow-up thread. In proof-of-concept mode it is “Skipped for this proof of concept · N things”, with “These are accepted as risks; nothing will fix them later.” An empty list says “Nothing deferred yet”. Like idea, lists over three fold. A remove press arrives as `[card <id>] removed: <bullet text>` and does not mark the card answered.

The hub refuses `removed` on kinds other than idea, deferred or next_round, or when the text does not match a bullet (400). A locked deferred card refuses it (422); replaced and withdrawn cards refuse presses as usual.

A locked two-part `deferred` card outside packages becomes a saved list with `saved`:
`open`, `next`, `starting`, `started`, `moved` or `left`. Its frozen bullets are identified by the
card id. `start-saved` approves a planning round for those items and arrives as
`[card <id>] start saved`; `move-saved` creates a
follow-up; `leave-saved` leaves the list readable. When named by a saved next round it
reads “In the next round” without buttons; removal reopens it. A starting list keeps its
buttons until its round begins, and a stopped or replaced decision reopens it. Lists remain separately pinned when no merged card is open. Archive names
an open list or saved next round and says it will not start while archived.

### `question`

One decision for the user. Also used to confirm IDEA.md.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `fits` | string | yes | One plain sentence tying the question to the idea |
| `question` | string | yes | The question, in plain language |
| `options` | array of `{id, label, consequence}` | yes | Two to four. `label` is short (a button); `consequence` says what choosing it means for how the thing behaves or what work it creates |
| `leaning` | string | yes | The `id` of the option you would pick |
| `why` | string | yes | One line on why you lean that way |
| `progress` | string | no | For example "decision 4 of roughly 9" |
| `doc` | string | no | One of `MAP.md`, `IDEA.md` or `PLAN.md` |
| `passes_on` | string | no | The id of the question message this passes on |
| `roadmap_rev` | integer | no | Coordinator confirmation: pressing the `confirm` option confirms this revision if current; a typed answer never confirms it |
| `about_thread` | string | no | For an overlap card: the other thread's id, 12 lowercase hex characters. Stored on the card, never shown |
| `consent` | `{record, proof?, actions}` | no | Makes this the consent card for one request (lead.md, "Following through"). `record` and `proof` come from the app's hidden bookkeeping on that request. `actions` maps every option id to `plan`, `fix`, `follow-up`, `round` or `none`, with at least one `none` (Leave it) and one offered action. Not stored on the card or shown. Refused when it offers `fix` and the pull request is no longer open |
| `round` | `{option, when, title, work, summary, list?, base?}` | no | Binds the `round` option to its frozen scope: `when` is `now` or `after-merge`, `work` is `fix` or `plan`, `list` is an optional saved-list card id, and `base` is an optional array of branch strings (`<branch>` or `<alias>:<branch>`). A fix covers the described fix; a plan covers planning and still needs normal approvals. Changing work needs a new question. |
| `follow_up` | `{option, open \| repeat \| add}` | no | Required with a consent option mapped to `follow-up`: bind exactly one operation and its scope as described below. |
| `review_stub` | `{type, option, stub}` | no | Binds an exact proposed child to its affirmative choice or classified text-box answer. Use `split` with **Split it off**, `replacement` with **Open a replacement thread**, or `proposal` with **Open a follow-up** |
| `decision` | `{record, proof}` | no | The recorded action this card carries out (see `disposition`). Not stored on the card or shown |
| `mockups` | `{version \| members, key, approve, swap?}` | no | Makes this the exact "Approve mockups" question (lead.md, "Mockups"). Give exactly one of `version` (the current gallery version id) or `members` (1–50 distinct card ids of existing published mockup members, in display order). `key` is your durable retry key (at most 100 characters), `approve` is the option id that approves the whole displayed set and `swap` the option id that asks to swap a screen. The app freezes the ordered members with the question in one write; see "Mockup publication and recovery". The card stores the frozen snapshot, not your input |

A press comes back as `[card <id>] picked: <option label>`. Under the options the card has
a box for their own words; sending it closes the card and comes back as
`[card <id>] answered: <text>`. Treat it as their answer to the question: it may be a new
option, an option with a condition, or an objection. It needs no `resolve`. The user may
also type in the thread instead; that arrives as an ordinary message, and you answer it
like one. When `doc` is present, the card shows an "Open <doc>" link to that document's
in-app page.

For a question with `mockups`, `card.js` prints `{"id","kind","group_id","version_id","members","files","replay"}` (`version_id` is `null` for a `members` selection; `members` are the frozen ordered card ids; `files` is the frozen ordered `[{"id","path","title","width","height"}]` of those screens, identical on a replay): record it in the Decision before `agree-mockups`. Reusing a `key` returns the same card with `"replay":true`, but only for the same selection and the same displayed `fits`, `question`, `why`, `leaning` and options (ids, labels, consequences); changing any of them under the same key is refused, so use a new `key` after retracting the old question. If the hub is unreachable the machine queues the card and `card.js` prints only `{"id","kind","queued":true}` with no group fields: repeat the same command with the same `key` until the full receipt appears, which returns that one card and never a second question.

Keep each choice's consequence to one or two short sentences explaining the choice. For
`review_stub`, supply the full child in `stub` and bind `option` to the supported affirmative
label. The app saves and discloses the exact title, full summary, dependency, commits and
board group separately. Older agents may still put all five exact labelled fields inline in
the consequence; if any fields are shown they must match the saved stub exactly. Use the
same fields in the resulting stub and pass the question id as `review_approval`.

For ordinary consent with a follow-up, supply `follow_up: {option, open: {title, summary,
depends_on_parent, commits?, group?}}` for a fresh child or changed scope; `{option, repeat:
<full earlier question id>}` for the same verifiable proposal in this thread; or `{option,
add: {adds_to, summary}}` for exact text added to an identified unopened same-project stub.
Exactly one operation and one `follow-up` option are required, with distinct option IDs and
labels. Name the addition target in the choice. The app freezes the scope and discloses it
before the choice. Repeat copies the proposal identity and scope, but gets its own decision;
a blocked or unverifiable repeat needs resolution or a fresh offer. An addition has no child
proposal identity. Other options, including plan, fix and decline, retain their usual rules.
A group is frozen by stable ID; a rename keeps the destination, while a deleted group or
an old name without historical ID evidence cannot authorize a new placement.

For a text-box answer, use the notification's delivered id and proof. Set
`consent: "follow-up"` only when it clearly and unconditionally accepts that exact
child or addition. For an ordinary scoped offer, use the trusted private saved-offer record
delivered with that exact answer and its exact receipt; never expose them in chat. Classify a question,
condition, changed target or scope, or decline as
`none`. Record accepted `working` with `action: "follow-up"`, then include
`decision: {record, proof}` from that receipt on the stub; for a review offer also
include `review_approval`.

On legacy recovery, use the original accepted question when its saved evidence establishes
those details. If a field remains ambiguous, preserve the pending work and explain which
detail needs clarification.

### `approval`

"Plan approved, N objections", with the Ready result.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `objections` | array of `{id, finding, severity, reason}` | yes | Every finding a reviewer rated `blocking` or `major` that you declined or downgraded. `severity` is the reviewer's, `blocking` or `major`; `reason` is yours. May be empty. N on the card is the length of this list |
| `ready` | object `{ok, missing}` | yes | `ok` is true or false; `missing` is an array of plain-language strings naming exactly what is missing (empty when `ok` is true) |
| `warnings` | array of strings | no | Added by the machine, never by the lead: such as missing screen tools. Shown as information; never affects Start building. |
| `decision` | `{record, proof}` | no | The recorded action this card carries out (see `disposition`). Not stored on the card or shown |

Each objection has a "Talk about this" button; a press comes back as
`[card <id>] talk about: <finding>`. Start building is enabled only when `ready.ok` is
true. The Re-check button is the app's: it reruns the check and updates the same card
itself, and nothing is typed to you. Pressing Start building makes the app rerun the check
first; if it changed, the card updates and nothing starts. When it holds, it comes back as
`[card <id>] start building`.

### `needs`

Something only the user can fix or decide, where a question card does not fit.

The app posts Permission needed, sign-in, Restart lead and start-problem cards. A start-problem card offers Try again and, for a managed outdated program, Update; it closes when its waits end or the thread is archived. Dismissal lasts until the problem changes. Restart lead closes itself when the lead moves again or a restart succeeds. The user can dismiss any system needs card except a Permission needed card while its live session is still held, and a Restart lead card whose lead has not ended.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `title` | string | yes | One line |
| `body` | string | yes | What is wrong or stuck and what they can do about it |
| `items` | array of strings | no | A list that belongs with it, such as the recurring objections |

### `post_verify`

Start post-verification after PR readiness and before `done`. The machine relays this card
synchronously; it is never queued. Keep its confirmed id for the steps-only verifier.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `head` | string | single-repo | Exact 40-character lowercase hex commit; forbidden on multi-repo |
| `commits` | object | multi-repo | Every member repo alias mapped to its exact 40-character lowercase hex SHA; forbidden on single-repo |

The hub assigns `state: running`, then `finished` on `resolve` or `skipped` on Skip.
While running, it blocks `done`. Bind every steps-only verifier to this card with
`--post-verify <card-id>`. Resolve an open card when finished; retract it when it no
longer applies. See `retract` below for the package-member exception for settled cards.
Skip settles the card and sends `[card <id>] skipped post-verification` to a
live lead; it also works when no lead is live. See lead.md for recovery.

### `resolve`

Closes a `needs` card you posted when the thing it asked for is settled, an ordinary open
`question` card when the user answered it in chat, or an open `post_verify` card when its work finishes. It is never shown as a card of its own; its
effect is to mark the target answered, with your session name, the note and the time; a `post_verify` target also changes from `running` to `finished`. The machine relays `resolve` synchronously.
It is not stored in the thread.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `card` | string | yes | The id of the `needs`, `question` or `post_verify` card to close (it is in the thread state you were given, or `[card <id>]` on a press) |
| `note` | string | yes | One line saying how it was resolved, shown on the dimmed card |

A consent card takes its decision through its own options or text box. For a regular-chat
go-ahead about an offer, direct the user to the card or ask which offer they mean. Use
`retract` for an offer that no longer applies.

Rules: only a lead may post it. The target must be an open `needs` card in your own thread
that a lead posted, including one a previous lead posted, or an open `question` card in that
thread, or an open `post_verify` card in that thread. A resolved question shows "Answered in chat" and the note. It is refused (422, with
the reason) for a `needs` card the app posted itself (Permission needed, sign-in or Restart lead; see `needs` above), for any other kind of card, for a card in another thread or one
that does not exist, and for a card already answered.

An open lead `needs` card has two buttons, "Keep going" and "Talk about it". Either one closes
the card as answered by the user and reaches you as `[card <id>] keep going` or
`[card <id>] talk about: <card title>`. Your reply is shown, so always answer: say in a line
what you are doing next, or, for "talk about it", explain the problem plainly and post a
`question` card for the decision the user has to make. An older form, `[card <id>] dismissed`, gets
the same treatment: say what you will do now instead of going quiet.

### `package_done`

A lead posts this closing summary for a finished package. It is shown, not pinned. The
machine relays `package_done` synchronously; it is never queued.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `title` | string | yes | One-line title |
| `shipped` | array of strings | yes | What shipped, one entry per member |
| `finished_at` | string | yes | Exact `finished_at` timestamp from `wc.js package status` |
| `note` | string | no | Anything else Collin needs to know |
| `abandoned` | boolean | no | When true, the heading is “Package stopped” |

The heading otherwise is “Package finished”, with the list. The hub refuses the card if
`finished_at` is missing (refresh instructions if an older coordinator omitted it), if the
package is not finished, if `finished_at` does not match the current finish (refresh
`wc.js package status` and retry), or with “already posted” if a closing card already closed
the current finish.

### `done`

"Built and checked", or, for a fix in a done thread, what the fix changed.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `title` | string | yes | "Built and checked", or "Fixed: <what>" |
| `can_do` | array of strings | yes | What they can do now |
| `left_as_is` | array of strings | yes | What was deliberately not done. Each gets a "Start a thread about it" button. May be empty |
| `pr_url` | string | single-repo | The pull request, for the Review pull request link; forbidden on multi-repo |
| `head` | string | single-repo | The full 40-character lowercase hex commit id pushed by the lead; forbidden on multi-repo |
| `prs` | array | multi-repo | `[{ repo, pr_url, head }]` in merge order, each head the pushed 40-hex commit; forbidden on single-repo |
| `note` | string | no | Anything they must know, such as "this fix failed its check and was pushed at your request" |
| `verification` | `quick` \| `skip` | no | `quick` only when Quick verification passed for the exact `done` head (lead.md, Verification levels); `skip` whenever verification was skipped, including after a PR readiness fast-forward. Omit for Full verification. Cannot be combined with `verified: true` |
| `verified` | boolean | no | `true` only when the lead holds a passing check of this exact change (lead.md, Making the pull request mergeable); omitted otherwise. The app auto-merges only when every done card in the current round has it |
| `decision` | `{record, proof}` | no | The recorded action this card carries out (see `disposition`). Not stored on the card or shown |

The app refuses `done` while a `post_verify` card is running. When the latest non-retracted settled card in this cycle covers the PR heads, the hub stamps `post_verify_card` and `post_verify_state` on the stored `done`.

The app accepts the card only when GitHub says this thread's pull request, at `head`, is merged or ready to merge; otherwise `card.js` fails with the reason. A `done` card is never queued, so "the app is unreachable" means try again.

For multi-repo `done`, the receipt is `{"id":"<id>","kind":"done","head":"<40-hex>"}`: its composite head binds the ordered repository, URL and head entries. Use that receipt head for `check`.

A "Start a thread about it" press comes back as
`[card <id>] start thread about: <row text>`. The accepted press authorizes one `stub`
for that item in `can_do` or `left_as_is`. Pass `done_row: {card, text}` with that
Done card id and exact row. Include the exact row text in the stub summary.

### `check`

Post after the current done card. One check per done head; a duplicate refusal means it was posted.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `head` | string | yes | Current done card's 40-character lowercase hex head |
| `update` | string | yes | How to get the merged change running; at most 300 characters |
| `steps` | array | yes | 1 to 6 steps |

Each step:

| Field | Type | Required | Meaning |
|---|---|---|---|
| `where` | `app` \| `machine` | yes | Where to follow it |
| `do` | string | yes | What to do; at most 300 characters |
| `see` | string | yes | What to see; at most 300 characters |
| `command` | string | no | Machine only; exact command with full paths, at most 1000 characters; may span lines |
| `agent` | `matched` \| `not-tried` \| `broken` | yes | Whether an agent saw the expected result, could not try it, or found it broken |
| `note` | string | unless matched | Why it was not tried or what broke; one line, at most 300 characters; forbidden when matched |

Shown as “Check it yourself”, the update, then numbered steps labeled “In the app” or
“On the machine”, with a command block and Copy, “You should see:”, and, where relevant,
“Not tried by an agent: <note>” or “An agent tried this and it didn't work: <note>”.
“Fix it now” and “Leave it” appear only for a broken step, until answered or superseded.

The hub refuses a missing current done, a head other than the latest current done, or a
second check for that head. Presses accept only `fix` and `leave`, only with a broken step,
a current head, an unanswered card and a live lead. They answer the card and send
`[card <id>] fix what the check found` or `[card <id>] leave it` to the lead.

### `merged`

The app posts this card when a completion's pull requests are confirmed merged at their saved heads (or by URL for a headless completion). It carries `kind`,
`title` and `pr_url`, along with the usual stored card fields. For multi-repo it carries `prs` and requires the full set to match. An attributable historical card satisfies this effect after matching evidence is confirmed; legacy fallback sources retain their own cards without changing the current completion. A merge for earlier work leaves newer progress pinned. Archive (with confirmation) and Keep it are handled by the app; no session may post it. **Keep going here** sends `[card <id>] next round: <text>` (`next-round`).
Archive shows known warnings before confirmation, then moves the thread to Archive while
the app settles remaining shutdown and preservation.

### `round`

The app posts this with `{n, title, work}` when a later round starts. It is that round's
first card and the divider in the chat. No session may post it.

### `next_round`

The app posts this pinned card with `{title, work, summary, list?}` when a next round is
saved. A Remove press (`removed`) arrives as `[card <id>] removed: next round`. It shows
whether it waits for merge, needs a lead restart, is starting or was refused. One that was
stopped, or passed over for another choice, waits for the next merge. Only one can
be saved at a time. No session may post it.

### `artifact`

A picture shown inside the thread.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `plan` | string | yes | The slug of the plan directory the picture lives in |
| `artifact` | string | yes | The file name under `docs/plans/<plan>/artifacts/`, without its extension |
| `title` | string | yes | One line saying what the picture answers |
| `format` | string | no | `graph` (default), `form`, `html` or `mockup` |
| `width`, `height` | integer | `mockup` only | Each 200–2560 CSS pixels; required for `mockup`, refused for other formats |

`graph` and `form` load `artifacts/<artifact>.json`; `html` and `mockup` load `artifacts/<artifact>.html`. A mockup file is at most 2 MiB;
`card.js` checks it exists under the named plan and meets that limit before posting.
For a `graph` artifact, `card.js` reads `artifacts/<artifact>.json` (refusing paths outside `docs/plans/<plan>/artifacts` or `graphs`, including symlinks) and refuses it when it cannot
be read, or when the viewer would refuse to draw it (`protocol/artifacts.md`), naming the viewer's
error code and any ids; fix the file and post again. If the graph has missing coordinates or
multiple nodes stacked on one point, `card.js` runs the viewer's layout pass and writes the
positioned canonical JSON back to that file before posting.
A mockup is framed at its device size and scaled down to fit the card, with no inner
scrolling. Open full size shows it at true size in a scrolling page.
Legacy `diagram` cards remain accepted.
Write the file first (see `lead.md`, "Diagrams"); the card points at it (laying out unpositioned
graph files in place as above). The card's
link reads "Open full size", for every format including forms. It opens the app's picture
page, which has a Back to thread link.

Each explicitly published designer update appears as its own designer reply row in the chat, at the place the app first accepted the publication; a publication whose ordered set did not change adds no row. Once a mockup is published, the Mockups button in the header opens an overlay with the current set and the version history. Older standalone mockup cards and gallery links keep working; standalone cards join the overlay as “Earlier mockups” once versions exist. A handoff carries the gallery.

#### Mockup publication and recovery

These synchronous commands are lead-only and are not spooled:

```bash
node <root>/viewer/app/card.js publish-mockups <result-card-id> [--caption <text>] [--reply-to <user-history-id>] [--notes-file <json-file>]
node <root>/viewer/app/card.js recover-mockups <json-file>
node <root>/viewer/app/card.js agree-mockups <question-card-id> --decision <text> [--chat-message <id>]
node <root>/viewer/app/card.js restore-mockups <question-card-id>
node <root>/viewer/app/card.js restore-baseline <agreed-version-id> [--group <group-id>]
```

The recovery file contains `{ "set": [{ "path": "docs/plans/<slug>/(artifacts|graphs)/<name>.html", "title": "<title>", "width": 390, "height": 844 }] }` in current order. On success `publish-mockups` and `recover-mockups` print one JSON line: `{"version_id":"<id>","members":["<card-id>"],"replay":false}`; `publish-mockups` adds `"reply_id"` and `"reply_key"` (`reply:<id>`), both `null` when the ordered set did not change, and a replay has `"replay":true` with the original values. A network error, timeout or 5xx reports `could not confirm acceptance; run the same command again`; retry the same command. Other non-2xx responses report the refusal reason.

`--caption` is one public line of at most 140 characters; without it the reply reads "Design update". `--reply-to` is the id of one user row from `wc.js session history`, copied exactly; omit it when the feedback it answers is unclear. `--notes-file` holds `{ "<artifact name or reused card id>": "<one-line note>" }`, at most 200 characters each, for changed previews only. Caption, target and notes are public: never copy private designer result text into them. A retry with different caption, target or notes than the saved publication is refused. The reply is placed where the app first accepts the publication. A publication with an unchanged ordered set saves a version and no reply.

`recover-mockups` creates no reply; its version reads "Recovered mockups" until an agreement is recorded.

`agree-mockups` records agreement for the exact frozen set of a `question` card posted with `mockups`. `--decision` names the Decision you recorded in PLAN.md (one line). Evidence is required: the user pressed the approve option, or they typed an answer (`--chat-message card:<question-card-id>`), or they agreed in ordinary chat (`--chat-message <user-history-id>`), which also works after a Swap press while the same question stands. An open question is then resolved. It prints `{"question_id","group_id","version_id","members","files","replay","promoted"}`, where `files` is the ordered list `[{"id","path","title","width","height"}]` of the exact agreed screens (`path` is the frozen source path, `docs/plans/<slug>/artifacts/<name>.html`, or `docs/plans/<slug>/graphs/<name>.html` for a legacy diagram recovered from `graphs/`): confirm it equals the files already recorded in the Decision, then write the Spec's "Mockups" table from it. Every kind of evidence is refused once a newer local mockup approval question was accepted, even if it is later withdrawn; an exact replay of an already recorded agreement is still accepted and changes nothing; it adds no reply, makes the agreed set current and shows it as "Agreed mockups". A withdrawn or superseded question, or one answered another way, is refused. `restore-mockups` makes the recorded agreed set current again before a reopened revision; it prints the same receipt plus `restored`. After a handoff the former approval questions are read-only (no press, agreement or `restore-mockups`). `restore-baseline <agreed-version-id>` is the lead-only way to make a recorded agreed version current again for a reopened design: the version must be one with a recorded agreement (native or imported; ids are in restart context `agreements`), `--group` optionally checks the agreement's group id, and every member must still be a published, unwithdrawn mockup card. It relies on the recorded sanitized agreement and the validated version membership, never on an imported question, and answers, reuses and promotes no question and adds no reply, and prints `{"version_id","group_id","members","files","replay","restored"}` (`group_id` is `null` when several agreements share the version); a refusal changes nothing. `restore-mockups` and `agree-mockups` are unchanged.

A `form` file has a top-level `form` and a required string `explanation`, shown above the
picture. Strings are shown as text, never as HTML.

| `form` | Shape | Drawn as |
|---|---|---|
| `timeline` | `events: [{when, label, detail?}]`, 1+ items, in order | A vertical line with one marker per event; `when` small above `label`, `detail` muted below |
| `before-after` | `before: {title?, items: [string]}`, `after: {title?, items: [string]}` | Two columns, headed "Before"/"After" unless `title` is given; on a narrow card, Before stacked over After with a ↓ between |
| `layers` | `layers: [{label, detail?}]`, 1+ items, top layer first | Full-width stacked bands, top first |
| `side-by-side` | `columns: [{title, items: [string]}]`, 2–4 items | Equal columns; on a narrow card, stacked in order |

HTML is self-contained and static: HTML, inline `<style>` and inline SVG. Scripts never
run, and nothing loads from the network.

Pick a timeline for an order of events, before and after for a change, layers for a stack,
side by side for a comparison of 2–4 things, boxes and arrows for connections, and HTML
only when none fits.

### `file`

A document sent to the user.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `path` | string | yes | Absolute path to a regular file on the lead's machine, at most 25 MB |
| `title` | string | yes | One line: what the document is |

The machine copies the file at send time, so later edits to the source do not reach the user.
It shows in chat and in the sidebar's Sent to you section. Archiving the thread deletes it.

### `stub`

New work that belongs in its own thread.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `title` | string | yes | Short title of the stub thread |
| `summary` | string | yes | Context for the next lead: what was asked, what this thread already knows, links to its plan documents and pull request. Written so a lead that has seen none of this thread can start |
| `depends_on_parent` | boolean | yes | True when the work builds on this thread, including a dependent follow-up after merge |
| `commits` | array of strings | no | For a fix that missed the merge: the fix's own commit ids, not merge commits, for the stub's lead to cherry-pick; multi-repo entries are `<alias>:<sha>` |
| `group` | string | no | Existing group on the project’s board; trimmed length 1–60, not `none` or `ungrouped` (case-insensitive) |
| `adds_to` | string | no | Target stub thread id, 12 lowercase hex characters |
| `duplicate` | boolean | no | Marks a duplicate note; allowed only with `adds_to` |
| `decision` | `{record, proof}` | no | The recorded action this card carries out (see `disposition`). Not stored on the card or shown |
| `done_row` | `{card, text}` | no | The accepted **Start a thread about it** press for this exact Done card id and row. Authorizes one child, excludes `adds_to` and `decision`, and stays private |
| `build_handoff` | `{approval, result}` | no | Accepted Start building card id and matching sub-lead build result card id. Authorizes one missed-merge child with its complete verified commit set, dependent in a single repo. Excludes `adds_to`, `decision` and `done_row`. Kept private |
| `review_approval` | string | no | The question card id for the exact affirmative `review_stub` choice or classified text-box answer. Creates one child with the saved details. Excludes `adds_to` and other approval fields |

For a follow-up requested in ordinary chat at any stage, wait for the affirmative
outcome on the exact consent card. Post a matching accepted `working`
disposition and attach its `decision` before creating a stub or using `adds_to`. Existing
workflow-owned Deferred and package stubs follow their own recorded workflow.
For **Start a thread about it**, use the exact Done row the user pressed.

Without `adds_to`, the app adds a stub thread to the list (same project and machine) and shows the card
in this thread with a "Go to it" button. No session starts until the user opens it.

With `adds_to`, `group` is refused with `group cannot be used with adds_to`. Also, `depends_on_parent` must be false and `commits` absent. Otherwise `card.js` refuses: `an addition can't depend on this thread's unmerged work; post your own stub`. The hub checks the target in this order and refuses with `no such stub`, `that stub is archived, handed off or finished`, or `that stub has started; post your own stub`. Package members are refused with the last reason, even if they have no session.

On success the target's context gains its own paragraph: `Added from "<parent title>" (<YYYY-MM-DD>): <summary>`, or for a duplicate, `Also came up in "<parent title>" (<YYYY-MM-DD>): <summary>`. The parent card shows "Added to another thread" (or "Already a thread for this" for a duplicate), the target title, the summary and "Go to it".

### `sudo`

A command that needs root, for the user to run from their own device. Only a lead posts it: a worker
or sub-lead that needs root asks the lead with a `message`.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `command` | string | yes | The exact shell command, run with `/bin/sh -c`. At most 4096 bytes, no NUL, no `~` (write the full path). Write the real commands here, never a script you or another agent wrote or can edit |
| `does` | string | yes | Plain words: what it changes on the machine |
| `why` | string | yes | Why the task needs it |

You send those three fields and nothing else; `request_id`, `url`, `editable` or `state` in your
file is refused. The machine service registers the request with its own root-owned sudo helper
first and adds `request_id`, `url` (the helper's private page) and `editable` (files named in the
command that an agent could change before it runs; the card warns the user about them). If the
helper is not installed, `card.js` exits non-zero with `machine refused card (503)` and
`sudo helper not installed on <machine>; the user installs it once with: sudo <root>/sudo-helper/install.sh`:
tell the user that in a reply and in a `needs` card. A helper refusal comes back as a `422`
with its sentence (for example `Write the full path; ~ would mean /root here`).

The card shows the command in full, `does` and `why`, and three controls while it is waiting:
**Open to run** (the user's password goes only into the helper's page, never the app), **Decline**
and **Talk about it**. Its states are `waiting`, `running`, `ran` (exit code and output, with a
note when the output was cut), `declined`, `expired` and `failed` (with the reason). The user
decides each time; do not ask twice for the same thing.

What reaches you, once per card (the output follows `ran` on the next lines):

- `[card <id>] sudo ran: exit <n>`
- `[card <id>] declined`
- `[card <id>] sudo expired`
- `[card <id>] sudo failed: <reason>`
- `[card <id>] talk about: sudo request`: the user wants to discuss it. Nothing ran and the card
  stays waiting; answer in a line and keep going.

The password is never in any of these.

### `private_secret`

Ask for a pasted credential for one approved tool on the thread's machine. Only the thread lead
can post the card. List approved tools first and use the exact revision from that list.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `tool_id` | string | yes | Approved broker tool ID |
| `revision` | string | yes | Exact approved revision |
| `why` | string | yes | Why the tool needs the credential |
| `operation_id` | string | no | The approved operation that prompted the request |
| `replaces_exposed_key` | boolean | no | Set to `true` for a replacement request after recognizing an exposed credential in this thread |

The card displays a request code once registration is confirmed. Ask the user to use **Open
private entry** for an enrolled address or their trusted bookmark, then copy the code to the
private page. The page shows the whole grant scope before entry. Decline or retract starts
cancellation, and the card reports submission or closure. A dispatched code can block legacy
Archive and handoff advance until the service confirms closure, even past the deadline.
Confirmed Archive from the thread page moves the thread to Archive and keeps cleanup pending
while the app resolves the issued request.

### `command`

Ask the user to run an ordinary command. Only a lead posts it.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `command` | string | yes | The exact shell command; at most 4096 UTF-8 bytes, no NUL |
| `does` | string | yes | What it does |
| `why` | string | yes | Why it is needed |

The user sees the command, what it does and why, with **Run** (requiring a second tap),
**Decline** and **Talk about it**. The states are `waiting`, `starting`, `running`, `ran`
(with exit code and output), `declined`, `expired`, `cancelled` (with any partial output) and `failed` (with reason and any partial output).
A running card shows live output and a one-tap **Stop** button. Stop sends `SIGTERM`, then
`SIGKILL` after a grace period, to the command's process group. A waiting card expires after the interval set in
Settings → Threads (default 1 hour). It is not
pinned and may be retracted while waiting. The command must not need typing, must finish
within 10 minutes, and anything it leaves running in its own process group is killed when it ends.

A lost start reply (transport error, timeout, 5xx or unreadable reply) leaves the card in
`starting`, where it cannot be retracted. The user can choose **Try again**, decline safely
via the machine or locally after 11 minutes, or choose **Talk about it**. A definitive
machine refusal on start moves `starting` to `failed`. Legacy Archive refuses to run while
a command is running or freshly starting (within 11 minutes of its latest Run dispatch).
When the user confirms Archive on the thread page, the thread moves to Archive immediately.
Cleanup settles admitted commands and holds preservation until their outcomes are known.

What reaches you is `[card <id>] ran: exit <n>` followed by output, `[card <id>] declined`,
`[card <id>] expired`, `[card <id>] cancelled` followed by any output,
`[card <id>] run failed: <reason>` followed by any output, or `[card <id>] talk about: command request`.
Output and reason have terminal control characters removed or escaped before they reach you.

### `reach`

Asks the user to let this thread's lead talk to the lead of a thread in another project. Only a lead posts it.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `thread` | string | yes | The other thread's id, from `session leads --all-projects`; a thread id, like `about_thread` on a `question` |
| `why` | string | yes | One line, in the user's terms, on why the leads should talk |

The user sees "Let this thread's lead talk to the lead of **<thread title>** (<last path segment of its project>)?", the `why`, and two buttons, **Allow** and **Don't allow**. One answer only; a second press is refused `card is already answered`. An open `reach` card counts in "Needs you". Only one `reach` card may be open per thread (`a reach request is already open`).

The hub refuses it at post time (422): `no such thread`, `that is this thread`, `that thread is on another machine`, `that thread is archived`, `that thread was handed off`, `already in your project; no OK needed`, `already allowed`, `a reach request is already open`.

What reaches you, once per card:

- `[card <id>] picked: allow`: the link exists; message that lead.
- `[card <id>] picked: don't allow`: drop it and say so in a line.
- `[card <id>] allow failed: <reason>`: the other thread went away before the press (reasons as above); nothing is linked. Drop it and say so in a line.

The link lasts until either thread is archived and works both ways: the other lead can message you back without a card of its own.

### `permit`

Asks the user to let this thread push its fix to someone else's open pull request. Only a lead posts it; see "Fixing someone else's pull request" in `lead.md`.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `pr_url` | string | yes | The pull request, `https://github.com/<owner>/<repo>/pull/<n>` |
| `why` | string | yes | One line, in the user's terms, on why this thread should push to it |

The user sees "Let this thread push its fix to **<author>**'s pull request #<number>: <title>?", the `why`, the head branch in small text, and two buttons, **Allow** and **Don't allow**. One answer only; a second press is refused `card is already answered`. An open `permit` card counts in "Needs you". Only one may be open per thread (`a permit request is already open`).

A `permit` card is never queued; the machine relays it synchronously. If the hub is down the post fails with `the app is unreachable; the permit card was not recorded; try again in a minute`, so you always get either an id or a refusal.

Multi-repo threads cannot post `permit`. For single-repo permits the branch-ownership check also examines every member repo of active multi-repo threads.

The hub looks the pull request up with `gh` and refuses it at post time (422), in this order:

1. `the pull request link is not a GitHub pull request`.
2. `couldn't reach GitHub to check the pull request; try again in a minute`, or `the app's GitHub login can't read this pull request: <first stderr line>`.
3. `that pull request is closed`.
4. `that pull request comes from a fork; pushing to forks isn't supported yet`.
4a. `that pull request is a draft; ask the author to mark it ready first`.
5. `that pull request targets <base>, not <base branch>`.
6. `that is this thread's own branch`.
7. `that branch belongs to the thread "<title>" on this hub` (another thread that is not archived has that branch, or has already been allowed that head branch).
8. `this thread already has an OK for <target url>`.
9. `a permit request is already open`.

The hub copies `pr_number`, `pr_title`, `pr_author` (login) and `head_branch` onto the stored card.

What reaches you, once per card:

- `[card <id>] picked: allow`: the hub recorded the target on this thread. It holds until a new round starts; go on as the lead.md section says.
- `[card <id>] picked: don't allow`: nothing changed. Offer the replacement pull request in a `question` card.
- `[card <id>] allow failed: <reason>`: another thread claimed the branch before the press (reasons as 7 and 8 above); nothing is recorded. Offer the replacement pull request in a `question` card.

### `linear_create`

Asks the user to approve creating 1–20 Linear resources (labels, teams, workflow states or
projects) for the project lead's project. Only the hub posts this card, from the project
lead's `linear-create-ask` action; no agent may post it directly.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `why` | string | yes | Why the resources are needed (1–300 characters) |
| `workspace` | string | yes | The Linear workspace name |
| `team` | string | no | The followed team name, when the board follows a team |
| `items` | array | yes | 1–20 items to create; each has a reserved UUID and validated fields (`resource`, `name`, optional `team`, `team_ref`, `team_name`, `team_id`, `team_ids`, `type`, `key`, `color`) |

The hub also records `results`, `approved`, `sending` and `finished_at` on the card as the
user answers and each item settles. An item's `team` is a team key or `#n` counting from 1
(`#1` is the first item on the card), naming an earlier team item on the same card; anything
else is refused with 422. Only the user may press **Create** or **Don't create**; the
assistant and project lead are refused with 403 "that needs you". The project lead may
retract an unanswered card.

Once approved, the hub sends one item at a time using the approved workspace and person.
Each item shows Created, Already there or Not created with its reason. When the card
finishes, the hub sends `[card <id>] Linear: <summary>` listing each item and its outcome.
Declining sends `[card <id>] picked: don't create`.

When a Linear setup is ready, stopped or waiting after the project lead stopped comparing,
the hub also posts one system `needs` card (`reason: 'linear_setup'`) in the project lead's
thread with an **Open setup** link. It can be dismissed and closes itself when the job
leaves that state or a new setup starts.

## The kinds never shown

### `retract`

Withdraws an open card that no longer applies. Unlike `resolve`, which records that the user
answered in chat, `retract` says the card is no longer relevant. It is never stored as a
card of its own.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `card` | string | yes | The target card's id: the one `card.js` printed when you posted it, or from the restart context |
| `note` | string | yes | One line saying why it was withdrawn |

Only a lead may retract, and any lead of the thread may retract an earlier lead's card.
The hub checks these refusals in order (422):

1. `no such card in this thread`: missing, in another thread, or replaced.
2. Only a question, offer, approval, needs, sudo, command, private_secret, deferred, reach, permit, linear_create, progress or post_verify card can be retracted.
3. `a system needs card closes itself` (the user can dismiss it unless its live session is still held).
4. `card is already answered`: including a previous retraction, resolution or press; sudo and
   command cards are checked by state instead, and a settled (`finished` or `skipped`)
   `post_verify` card may be retracted on a package member when it is newer than the last
   `done` or Done import and unbound to any accepted `done`.

A sudo card can be retracted only while waiting; otherwise it is refused with
`the sudo request is already <state>`. The hub cancels its helper request before marking
it withdrawn. If the machine cannot be reached or returns an invalid status, the refusal
is `couldn't reach <machine> to cancel the sudo request; try again`. If cancellation finds
it already running or finished, the refusal gives that state and the outcome arrives as
usual. A successful sudo retraction sends no message to the lead. A cancelled request shows "Declined" on the helper page and cannot be run.

The target is marked answered with `retracted_at`, `retracted_by` and `retracted_note`;
it stays in the conversation, dimmed with "Withdrawn · <note>" (a settled `post_verify`
card also keeps its `Finished` or `Skipped` result visible), stops waiting on the user,
and leaves the pin if pinned. Any later press is refused with `this card was withdrawn`.
For a `command` card, a press first checks whether the thread is archived (409), whether
the assistant is pressing it (403), and the action's state: `run`, `decline` and `talk` require
`waiting` or `starting` (409 `this command is no longer waiting`), while `stop` requires
`running` (409 `this command is not running`); only then does the withdrawn 422 check apply.
Post a fresh card when it is needed again.

### `disposition`

Records where one confirmed request or decision stands (lead.md, "Following through"). It is
never stored as a card or shown. Only the current lead may post it. The machine relays it
synchronously and returns 503 when the app cannot confirm it.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `id` | string | yes | The record id from the app's hidden bookkeeping or the restart context |
| `proof` | string | no | The proof that came with that input. Send it on your first operation for the record |
| `outcome` | `answered` \| `done` \| `waiting` \| `working` \| `stopped` | yes | `answered`: your visible reply in this turn answers it. `done`: the action is complete, or the existing workflow has taken it over. `waiting`: blocked on `card` or `agent`. `working`: still yours to finish. `stopped`: the user stopped or withdrew it |
| `reply` | string | `answered` | A sentence copied from your public answer; the app settles the record only when it finds it there |
| `card` | string | no | `waiting`: the exact open card. `done`: the card, posted for this request, that shows it; after an `action`, one posted with this record's `decision` |
| `agent` | string | no | `waiting`: the working agent's name, instead of `card` |
| `action` | `plan` \| `fix` \| `follow-up` | no | With `working`, before the first change: records the target and its starting state |
| `consent` | `plan` \| `fix` \| `follow-up` \| `round` \| `none` | no | Only for a `[card <id>] answered:` reply to a consent card: the exact card’s offered action the words clearly accept, else `none` |
| `head` | string | no | With `done` for a fix: the 40-character commit now at the pull request's head |

**Cards that carry out a decision.** `question`, `offer`, `approval`, `stub` and `done` take an
optional `decision: {record, proof}`, both strings, naming the record whose accepted `working`
action the card carries out: `plan` takes `question`, `offer` or `approval`; `follow-up` takes
`stub`; `fix` takes `done`. It is kept with the record, not stored on the card or shown. A card
without it is posted as usual and is not evidence of that action. The card is refused when the
proof is not current (409), the action does not match (422) or the follow-up already has its
stub (409). A `question` cannot carry both `consent` and `decision`.

A `working` disposition with an `action` requires the exact notification the app relayed
from an affirmative consent-card choice. Post a consent card before starting a fix, plan
or follow-up from regular chat, including a separate direct request. The hub checks the
same approval when accepting a card that carries out the decision.
To close regular chat after a read-only check, cite the check or record an
`answered` outcome with the public reply. A plan approval card is evidence only
for the matching workflow decision.

Refusals: `delivery is not confirmed yet` (409; send the record's `proof`, and keep the
request); a stale lead (409); an already settled record (409); an `action` the user's
decision does not allow (422); `already done since this decision` (409; record `done`
instead of repeating it); a pull request that moved past an in-place fix (422; ask again);
and `done` with nothing from after the decision to show it (422). A pull request or `done`
card that already existed is never evidence.

### `title`

Renames the thread. It is not stored and may be posted again when the name needs to change.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `title` | string | yes | The short thread name; it is trimmed and cut to 80 characters |

### `issue`

Send teammate-facing text for the thread's Linear issue. At least one field is required; omitted fields keep their value. Only a thread lead may post it. The hub refuses credentials and unknown roadmap items. A receipt other than `saved` stores nothing.

| Field | Type | Meaning |
|---|---|---|
| `title` | string | Non-empty, one line, at most 120 characters |
| `description` | string | Non-empty, at most 4,000 characters |
| `summary` | string | Non-empty, at most 500 characters |
| `blocked` | string or null | Non-empty, at most 500 characters; null clears it |
| `parts` | array | Coordinators only: non-empty array of `{item, title?, description?}` naming items in the last saved roadmap; each item is named once and has a title or description, subject to the same limits above |

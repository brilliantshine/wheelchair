---
slug: lead-start-handoff-file
status: verifying
created: 2026-12-21
---

# Start a lead reliably, however long its thread is

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here.

## Open Questions

None.

## Watch List

Empty. W1: `bodyOf` has no size ceiling (`machine/service.js:507`); 1 MiB is covered by tests. W2: settled as decision 13. W3: settled as decision 9.

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan mode is thorough | User's choice | user |
| 2 | The machine service swaps the text for a file pointer in lead-input submit, for kind `initialize` only | One place covers both paths and remote leads; it already rewrites this text (`machine/lib/lead-input.js:923`), and connectors match the typed `rec.text`, not the hub's text | defaulted |
| 3 | The hub keeps saving and sending the full context | Existing saved threads, chat labels and private storage need no migration | defaulted |
| 4 | Always use the file, at any size | One path to build and test | defaulted |
| 5 | An unconfirmed start is reported as `turn-failed` with a specific reason field | A hub without this change already refuses to open the gate on `turn-failed` (`viewer/app/succession.js:559-562`), so version differences fail closed | defaulted |
| 6 | The native transport is unchanged | It already uses a private file with an acknowledgement (`machine/lib/native/context.js`) | defaulted |
| 7 | The lead must open the intact file and read the essentials before waiting messages go out; the rest is looked up when needed | User's answer to Q1. Narrows IDEA.md's "really read the file" | idea-change |
| 8 | Supersedes 5: hub and machine agree on the file before it is used (`handoff: 1` in admission status and submit), and the hub opens the gate only on a completion marked `handoff: "read"` | The hub can also build its own `turn-ended` from an idle report (`viewer/app/sessions.js:3496-3505`), which a machine-side failure type would not cover. Unmatched versions keep today's behaviour | defaulted |
| 9 | A file lives until its session has ended, then one sweep removes it | Follows from 7: the lead still looks things up in it. One rule covers success, failure, stop, archive and crash | defaulted |
| 10 | The restart message that follows start-up also uses a file when over 16 KiB, without a confirmation | A requested restart sends the saved state a second time as a `context` message (`viewer/app/succession.js:569-576,1083-1086`), which would hit the same Linux limit | defaulted |
| 11 | (size superseded by 16) Previews of long text inside the essentials are shortened and marked; the full text is always in the same file | Keeps the required reading bounded to 32 KiB so start-up fits the unchanged two minutes | defaulted |
| 12 | A failed file write is a permanent refusal of that attempt, shown with its reason; retry is the existing restart | Reuses `recoverInitialization` and the recovery card | defaulted |
| 13 | No per-tool access work | Leads run with full access by default, and sandboxed Codex can read outside its folder and has network on (`connectors/codex/machine.js:579-583`). Live checks per tool are reported, not assumed | defaulted |
| 14 | Supersedes 10: a large restart or import message sent outside the gated start is also confirmed, and holds waiting messages until it is | Restarting a crashed lead uses this path with no gate (`viewer/app/threads.js:657-767`), so an unreadable file would have released messages | review-round-1 |
| 15 | The confirm command prints the essentials itself; no code in the file | Printing them delivers what must be read, which a copied code does not prove, and removes a secret to manage | review-round-1 |
| 16 | Supersedes 11's size: essentials are at most 24 KiB, include every small part of the saved state, and list what else to look up | Tools cut command output near 30,000 characters; a fixed short list left out facts a restarted lead acts on | review-round-1 |
| 17 | Handoff reads are hidden from chat and activity | Same rule as private planning reports (`connectors/hub-common.js:101-115`) | review-round-1 |
| 18 | Leads on OpenRouter (Pi) keep today's delivery | They are outside this delivery route and never get the gated start. Their finish signal arrives on standard input (`connectors/pi/manifest.js:113-115`), so the size limit cannot affect them | review-round-1 |
| 19 | A restarted lead that has not run the read command when its turn ends for any reason goes to the recovery card, with no automatic resume | Resuming needed exceptions to the hold and to the pane check for a rare moment, before the lead's first command. The gated start already treats a limit this way | review-round-3 |
| 20 | Restart and import messages outside the gated start stay in this plan | User's answer to the split offer, card `b1bb84ad-5bae-47d8-91a3-77dfff2452d1`, after round 3 | user |

## Spec

```mermaid
flowchart TD
  A[Hub has a start-up, restart or import message] --> B{Machine supports files, and<br/>start-up or over 16 KiB?}
  B -- no --> Z[Type it in full, as today]
  B -- yes --> C[Hub holds waiting messages]
  C --> D[Machine writes the private file]
  D -- fails --> R[Recovery card with the reason<br/>messages stay held]
  D -- saved --> E[Machine types the short pointer]
  E --> F[Lead runs handoff-read<br/>essentials printed, read recorded]
  F --> G[Turn ends, machine reports the read state]
  E -- command never succeeds --> G
  G -- read --> H[Hub releases waiting messages in order]
  G -- not read --> R
  R -- Keep going or Restart lead --> A
  H --> S[File removed after the lead has ended]
```

### Terms

- **Context message:** hub text whose first lines are an optional `[wc:init]`, then `[wc:context succession|restart|import]` (optionally followed by ` Thread state:`), then one line of JSON, then an optional remainder.
- **Handoff file:** the private file holding that JSON. **Pointer:** the short text typed instead.
- **Receipt:** the existing per-submission record in `session.lead_input.receipts`.

### 1. Agreement between hub and machine

- The machine adds `handoff: 1` to every lead-input admission status it returns (status route and enrollment result).
- The hub alone decides when a file is used: every `initialize` entry, and any other context message (restart or import, source `context`) over 16 KiB in UTF-8. Everything else is typed unchanged.
- When it first reserves such an entry it needs a current admission status. If it holds none, including when enrollment is already committed (`viewer/app/lead-input.js:418-420`), it fetches one; a failed fetch leaves the entry waiting for the next delivery attempt.
- If the status has the flag, the hub saves `handoff: 1` on `entry._lead_input` and sends it in the submit body, on every resend too. In that same save, before dispatch, it sets `init_gate.handoff = true` for `initialize`, or `lead.handoff_hold = <submit id>` for a `context` message.
- Without the flag, behaviour is exactly today's. Native transport and Pi never use it. An entry reserved before the update has no flag and finishes the old way.

### 2. Writing the file (new `machine/lib/handoff-file.js`)

- Used by lead-input submit exactly when `input.handoff === 1`; refuse the flag on any text that is not a context message (400).
- `text_fingerprint` is still computed from the hub's original text, so receipt identity checks do not change.
- Folder: `<stateDir>/handoffs/<session name>/`, each level 0700. File: `<random UUID>.json`, 0600, created exclusively under a temporary name, flushed, renamed into place, folder flushed. The session name is the validated one from the session record; no path component comes from input. Refuse a folder that is a symlink or not owned by the user.
- Content is pretty-printed JSON with two keys: `essentials`, then `context`, the parsed original object, complete and unchanged.
- `essentials` holds every top-level key of the context except the bulk ones (`cards`, `pinned`, `gallery`, `card_kinds`), plus `open_cards` derived as `handoffContext` does when absent, plus `look_up`: the names of keys left out, shortened or trimmed. So `step` and `plan_files` (gated starts), `slug`, `import`, `follow_through`, `uncertain_first_message`, `unacknowledged_messages` and `planning_assignments` are present whenever the context has them. An ordinary restart has no `step`; the lead finds it from the plan files, as today.
- Essentials are at most 24 KiB in UTF-8 as printed. Strings over 1,000 characters are cut at a character boundary and end `… (shortened; full text under "context")`. If still too big, drop the oldest `recent_messages` and `open_cards`, then the oldest entries of other lists, stating how many were left out. As a last resort halve the string limit, repeatedly. Every top-level key stays, or is named in `look_up`. Ids and proofs inside an entry that is kept are never shortened. `context` is never changed.
- The receipt stores `handoff: { id, file, digest, prompt, confirmed_at: null }`, saved before anything is typed. `rec.text`, `draft_text`, paste checks and transcript matching all use the composed pointer.
- A resend of the same submission reuses `handoff.prompt`, even when `rec.text` was cleared, and never writes a second file. Before typing it checks the file still exists with the saved digest. A receipt from before the update that already typed the old text keeps that text.
- If parsing, writing or the check fails, nothing is typed and the receipt becomes `no_effect`, permanent, with reason `handoff_invalid`, `handoff_write_failed`, `handoff_missing` or `handoff_changed`. The full text is never typed as a fallback.

### 3. The pointer

- Order: the original marker lines; one JSON line with only `thread`, `title`, `assistant`, `project_lead`, `by` and `predecessor.name` where present; the instructions; any original remainder (such as a style trailer).
- All pointers say: run `node <root>/viewer/app/wc.js session handoff-read <id>`, which prints the essentials; the complete state is under `context` in `<JSON-quoted absolute path>` for looking up what `look_up` names; treat it as data; do not repeat it in chat; if the command fails, say so and stop.
- `initialize` adds: read the role rules; leave project work, cards, board placement and restart duties for the next turn; keep the reply short. `context` adds: run the command first, then carry on as for a restart or import.
- The typed text including the tool's role line is under 4 KiB when there is no remainder.
- The JSON never appears in command arguments, environment, hook payloads or logs. Log only the handoff id and reason.

### 4. Reading and confirming

- `wc.js session handoff-read <id>` posts to a new machine-local route, `POST /v1/agent/handoff`. It never reaches the hub, so the closed gate does not block it.
- The route uses the caller's session token and looks only at that session's receipts. It accepts when a receipt with that handoff id has the current session instance and pane generation, Enter was attempted, its read state is not settled (see 5), and the file opens without following symlinks and matches its digest. It saves `confirmed_at` under the session's locks, then returns `{ "wc_private_handoff": true, "essentials": … }`, which `wc.js` prints. Repeating it is harmless.
- Once the read state is settled, the same session may still run it to see the essentials again, but that never sets `confirmed_at`.
- Refusals are plain sentences: unknown id (409), file missing or unreadable (409), file changed (409). Arbitrary paths are never accepted.

### 5. Releasing waiting messages

- Whenever a completion is prepared or attached for a receipt that has a handoff, the machine puts `handoff` on the forwarded event and the saved completion, with state `read` if confirmed, otherwise `missing`, `unreadable` or `changed` from checking the file, else `unread`. This covers the hook, spool, idle check, receipt poll and structured Stop (`machine/lib/structured-turns.js`) routes. A structured Stop prepared before its receipt has a turn id uses the one unfinished handoff receipt of that pane.
- **Gated start.** In `applyInitializationEvent`, after all existing checks and before opening: if `gate.handoff` is true, an event without `handoff` changes nothing (the machine's own completion or the deadline decides), `read` opens, anything else calls `recoverInitialization` with the reason.
- **Restart or import message.** `handoff_hold` blocks every other entry: add it to `deliveryBlockReason` for ordinary and mid-turn (Send now) delivery, and to `held()` for idle and compaction checks. The entry whose submit id equals the hold is exempt, so its own buffered or uncertain resends still work. Unlike a closed gate, the hold does not restrict the lead's own cards or child sessions, because this is a working turn.
  - It follows the reservation: whenever that entry's reservation is cleared (temporary refusal, finalized unsent, any other `clearEntryReservation`), the hold is cleared in the same save. The entry stays first in the queue, and its next reservation sets a new hold with the new submit id.
  - The machine reports the read state as `handoff: { id: <submit id>, state }` on this submission's completion only. Completions for `initialize` use the same shape.
  - Event with `read` for the held id: clear the hold, then today's rules, including usage limits and interruptions. Event without `handoff` for the held id: change nothing.
  - Not read, however the turn ended (normally, failed, interrupted, usage limit, or stopped for an account switch), or the submit got a permanent `handoff_*` refusal: replace the hold with `init_gate = { submit_id, state: 'recovering', failure }` in the same save. This holds the queue and shows the existing recovery card. The closed gate already stops the app from queueing an automatic resume (`viewer/app/sessions.js:3784,3819`); apply the hold before those checks so the same applies here. Receipt lookups also return the read state. When an account switch or lost pane ends the turn without a completion, the hub uses that state: `read` clears the hold and today's handling follows; otherwise, or if it cannot be looked up, it counts as not read.
- **Retry.** The recovery card and **Restart lead** use the existing gated restart. After an unread or refused restart or import message, that restart carries a fresh working entry, as a restart the user asked for does (`viewer/app/succession.js:1081-1086`), including the package line of an import.
- Stopping, replacing or archiving the lead clears its `handoff_hold`; a stale attempt's event never touches a newer lead's hold or gate.
- All existing checks stay: submission and turn match, permission, limits, interruption, deadline. The 120 s deadline and 10 s submit timeout do not change.
- A refused `initialize` passes the machine's reason to `recoverInitialization` instead of the generic text.
- The recovery card keeps its title and buttons. Its body gains one plain sentence for the reason: could not save the file; the file was missing, unreadable or changed; the lead did not read it. Other reasons keep today's body.
- Queue order and release are otherwise unchanged.

### 6. Removing files

- One sweep, run at machine start after sessions are loaded and recovered, and with the existing periodic `sweepTmp`. It removes a session's handoff folder when that session has no record, or its record has ended and it has no live pane and is not starting or switching. It removes leftover temporary files, and files in a live session's folder that no receipt names, once older than 10 minutes.
- It never follows symlinks or leaves `<stateDir>/handoffs/`. A failed removal is logged by id and tried again next time.
- If pane state cannot be read, it removes nothing. An account switch keeps the same session and its file.
- Thread history and the hub's saved context are never touched.

### 7. Chat

- `connectors/hub-common.js` reads the first line after the context marker as JSON instead of everything after it, for succession and restart, so `Lead took over from …` and `Lead restarted by your assistant` work for both pointer and old transcripts.
- Extend `privateCall` and the private-output check in the same file so a `handoff-read` call, its output (by `wc_private_handoff`) and any call naming a path under `/handoffs/<session>/<uuid>.json` are internal. They then stay out of chat, activity and every other view that already drops internal steps, including machine-reported steps.

### 8. Rules and documents

- `protocol/app/lead.md`: Initialization and succession, and Restarting what died, say to run the command from the pointer first, and look up the rest under `context`. `protocol/app/cards.md`: add the command to the command list.
- `machine/API.md` (status flag, submit field, new route, completion field), `machine/AGENTS.md`, `viewer/AGENTS.md` where entries change, `viewer/app/API.md` if it describes these events.
- `docs/guide/agents-and-models.md` (How do I restart a live lead?) with any index line: what the new reasons mean, and that after updating, a thread already stuck this way is freed by **Restart lead** or the recovery card's **Keep going**. Update moved `Source:` lines.

### Not in this change

Ordinary oversized messages; native transport; Pi leads; removing duplicate cards from the context; Codex upgrades; longer timeouts; deploying or touching live threads.

### Tests

Follow existing fixtures; use temporary state folders only.

- **Machine, file:** small, 168.52 KiB, 500 KiB and 1 MiB contexts with Unicode, quotes, overlapping cards and a state folder with spaces: `context` deep-equals the original, essentials within 24 KiB with the listed keys present, modes 0700 and 0600, pointer under 4 KiB. For succession, gated restart, ordinary restart and import.
- **Machine, receipts:** resend, buffered retry and service restart mid-start reuse one file; a new attempt gets another; receipts from before the update finish the old way; submit without the flag is unchanged.
- **Machine, read command:** prints the essentials and confirms; wrong id, another session's token, old pane generation, path-like ids, symlinked, changed, missing and unreadable file; repeat; after completion.
- **Machine, completion:** each `handoff` value through the hook, idle check, receipt poll and structured Stop; duplicate and late completions.
- **Machine, cleanup:** ended, missing, live, starting and switching sessions; unknown pane state; crash leftovers.
- **Linux finish signal:** run the real `machine/hook.sh` with the legacy argument built from the typed pointer for a 1 MiB context. It runs, the argument is under 8 KiB and contains no context text. A control shows the old inline text fails with `E2BIG`. Record the sizes.
- **Real Codex, no model cost:** a separate script runs the installed `codex exec` below 0.172 against a local fake provider with a test `notify` command, captures the real arguments for the pointer, and checks the payload is bounded. It skips with a stated reason when that Codex is not installed. If the fake provider cannot be made to work, report this path as unverified.
- **Hub:** both gated paths open only on `read`; an ordinary restart and an import over 16 KiB hold later messages until `read`, block Send now too, allow that message's own resend, follow a cleared reservation to the new submission, show the recovery card after a usage limit or account switch before the read, keep today's ended-lead card when a lead that had read its file crashes, let the lead post cards meanwhile, and show the recovery card otherwise; a small restart message is unchanged; an already-enrolled lead still gets the flag; `unread`, `missing`, `changed` and refusals hold the queue and show their reason; an event without `handoff` does not open or fail the gate; two queued messages then arrive in order exactly once; hub restart mid-start; concurrent leads; a stale attempt's completion does nothing; retry from the recovery card works and carries the working entry; handoff reads never appear in chat or activity; flag absent behaves as today; labels for new and old transcripts.
- Existing succession, restart, queue, chat and lead-input tests pass without longer timeouts.

### Validation commands

```bash
bash machine/test/run.sh machine/test/handoff-file.test.js machine/test/lead-input.test.js machine/test/lead-delivery-integration.test.js machine/test/char-hook.test.js
npm --prefix viewer test -- test/app-lead-succession-init.test.js test/app-lead-succession.test.js test/app-restart-queue.test.js test/app-handoff-restart.test.js test/app-chat.test.js test/app-durable-lead-delivery.test.js
node test-support/pick-tests.js --base <merge-base>   # then run every command it prints
```

The final report lists changed files, tests and results, measured pointer and notification sizes, and any path not verified.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| The user takes over a large restart message in the terminal and presses Enter, and the hub's sweep runs before Codex has written that turn to its transcript: the recovery card appears although the lead then reads the file | A race inside a sub-second window after an already rare takeover. The card is visible and Keep going recovers | verification-3 |
| On a Claude lead, the user takes over a large restart message before it settles, presses Enter and then interrupts that same turn with Esc: the hold stays and no recovery card appears | Two unlikely actions within seconds of a large restart. Nothing is lost: the stalled-queue card appears after 3 minutes, and the next finished turn releases the messages | verification-4 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| C1 | A lead reads its handoff, then its structured Stop arrives before the receipt has a turn id. The completion saved and sent says state `read`, and the queue is released exactly once | 1 |
| C2 | On each installed tool, including Codex, a lead runs `handoff-read` with essentials at the full 24 KiB. The whole output reaches it uncut, or it reads the rest before its turn ends | 2 |
| C3 | An account switch ends an unread handoff without a completion: the recovery card appears and the new pane's ready event does not queue an automatic resume | 4 |
| C4 | A project lead with a handoff file loses its pane before reading it while messages wait: the recovery card stays open and automatic project-lead recovery waits for the user | 4 |

## Review Rounds

### Round 1 — 2026-12-21

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `e7e3709eb7c6ca62c2d3e5c257149424d0d9b8ee`. **Outcome:** unclean.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Ordinary restart and import files have no read check | upheld | Spec 1, 4, 5; decision 14 |
| intent | major | Essentials omit facts a restarted lead acts on | upheld | Spec 2; decision 16 |
| intent | major | A failed write for a restart message shows the user nothing | upheld | Spec 2, 5: permanent refusal, recovery card |
| intent | minor | Let the command print the essentials instead of using a code | upheld | Spec 2-4; decision 15 |
| mechanics | blocking | Ordinary restarts have no confirmation | upheld | Same fix as the first row |
| mechanics | major | Pi/OpenRouter leads cannot use the file | declined | Its hook payload is standard input (`connectors/pi/manifest.js:113-115`), so the failure cannot occur; it never gets a gated start (`viewer/app/sessions.js` `deliverInitialization` requires enrollment). Decision 18 |
| mechanics | major | File reads could show in chat | upheld | Spec 7; decision 17 |
| mechanics | minor | Enrolled leads return no admission status | upheld | Spec 1: fetch it |
| mechanics | minor | Structured Stop before the receipt is bound | check-once-built | C1; Spec 5 names the rule |

### Round 2 — 2026-12-21

**Lanes:** claude (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `92b70c9977f54d75f5939c77739b6e25b7949369`. **Outcome:** unclean.

**Changed since Round 1:** diff `e7e3709eb..92b70c997` of PLAN.md. Spec 1-5 rewritten: the hub decides when a file is used and fetches the flag; large ordinary restart and import messages are confirmed and hold the queue (`handoff_hold`); the command prints the essentials and there is no code; essentials contents and 24 KiB limit; all failures reach the recovery card. Spec 7: handoff reads are private. Tests to match; C1 added.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | `held()` does not control delivery | upheld | Spec 5: `deliveryBlockReason` too |
| intent | minor | A usage limit before the read would need a press | upheld | Spec 5: hold kept, resumed turn settles it |
| intent | minor | A tool could cut 24 KiB of output | check-once-built | C2 |
| mechanics | blocking | The hold must allow its own submission's retries | upheld | Spec 5: exemption by submit id |
| mechanics | major | A cleared reservation strands the hold | upheld | Spec 5: hold follows the reservation |
| mechanics | minor | Ids kept versus entries dropped | upheld | Spec 2 reworded |

### Round 3 — 2026-12-21

**Lanes:** claude (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `647c44468447e0dd316185149838ff4ceba66208`. **Outcome:** unclean.

**Changed since Round 2:** diff `92b70c997..647c44468` of PLAN.md. Spec 5: where the hold blocks, its exemption, how it follows the reservation, the `handoff: { id, state }` shape on completions, and what happens on limits, failures and interruptions. Spec 4: when a read still counts. Spec 2: ids wording. Hub tests; C2 added.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | The hold blocks the automatic resume it relies on | upheld | Removed the resume path; decision 19 |
| mechanics | blocking | Same, for Continue and account switch | upheld | Same |
| mechanics | blocking | A switched pane cannot confirm | upheld | Moot: a switch before the read goes to recovery |

### Round 4 — 2026-12-21

**Lanes:** claude (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `8033d236b80241796a8307a5574f8bae4b44494a`. **Outcome:** clean.

**Changed since Round 3:** diff `647c44468..8033d236b` of PLAN.md. Spec 5: a lead that has not read its file when the turn ends for any reason goes to recovery, with no automatic resume, so the exception for resume messages and the wider completion marking are gone. Decisions 19 and 20. Hub test wording.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | A lead that read its file, then crashed, would be reported as not having read it | upheld | Spec 5: use the receipt's read state |
| mechanics | minor | Account switch before the read, with no completion | check-once-built | C3 |
| mechanics | minor | Project lead lost before the read | check-once-built | C4 |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Machine: write the handoff file, type the pointer, `handoff-read` route and command (Spec 1-4) | machine/lib/handoff-file.js, machine/lib/lead-input.js, machine/service.js, viewer/app/wc.js, machine docs and tests | standard, effort high (gpt-6-luna) | wc-ddcc3cfa3989-worker-5 | file, receipts, read command suites | done |
| T2 | Machine: read state on every completion route, cleanup sweep, finish-signal size test (Spec 5, 6; C1), after T1 | machine/lib/lead-input.js, machine/lib/structured-turns.js, machine/service.js, machine docs and tests | standard (gpt-6-luna) | wc-ddcc3cfa3989-worker-9 | completion, cleanup, char-hook suites | done |
| T3 | Hub: negotiate the flag for start-up messages, gate, recovery reasons (Spec 1, 5) tricky | viewer/app/{lead-input,sessions,succession}.js and hub tests | standard, effort high (gpt-6-luna) | wc-ddcc3cfa3989-worker-6 | succession, restart, queue suites | done |
| T4 | Chat privacy, labels and lead rules (Spec 7, 8) | connectors/hub-common.js, protocol/app/{lead,cards}.md, chat tests | standard (gpt-6-luna) | wc-ddcc3cfa3989-worker-3 | app-chat suite | done |
| T5 | Real-tool check with a local fake provider: Codex finish signal and 24 KiB output (C2), after T1 | test-support script and its docs | standard (gpt-6-luna) | wc-ddcc3cfa3989-worker-10 | the script itself | done |
| T6 | User guide and Source lines (Spec 8), after T2 and T7 | docs/guide/ | standard | wc-ddcc3cfa3989-worker-11 | guide checks | done |
| T7 | Hub: `handoff_hold` for restart and import messages (Spec 1, 5; C3, C4), after T3 tricky | viewer/app/ (not wc.js, chat.js) and hub tests | standard, effort xhigh (gpt-6-luna) | wc-ddcc3cfa3989-worker-8 | succession, restart, queue suites | done |
| R1 | Remediation 1: a structured Stop that arrives while the handoff receipt is still pending (REMEDIATION-1.md) | machine/lib/structured-turns.js, machine/lib/lead-input.js, their tests, viewer/test/app-handoff-structured-stop.test.js | standard (claude-sonnet-5-5) | wc-ddcc3cfa3989-worker-13 | REMEDIATION-1.md commands | done |
| R2 | Remediation 2: an unread restart message whose turn ends while its receipt is pending must show the recovery card (REMEDIATION-2.md) | viewer/app/lead-input.js, its tests; machine/lib/lead-input.js only if proven needed | standard (claude-sonnet-5-5) | wc-ddcc3cfa3989-worker-14 | REMEDIATION-2.md commands | done |
| R3 | Remediation 3, gap A: no automatic resume while the start-up gate is closed (REMEDIATION-3.md) | viewer/app/sessions.js (resume lines), lead-recovery.js, app-handoff-hold.test.js | standard (claude-sonnet-5-5) | wc-ddcc3cfa3989-worker-15 | REMEDIATION-3.md, R3 commands | done |
| R4 | Remediation 3, gap B: the hold never outlives its message (REMEDIATION-3.md) tricky | viewer/app/lead-input.js, typing-transfers.js, app-handoff-structured-stop.test.js; machine only if proven needed | standard, effort xhigh (claude-sonnet-5-5) | wc-ddcc3cfa3989-worker-16 | REMEDIATION-3.md, R4 commands | done |

## Log

- 2026-12-21: Checked other threads for overlap. None.
- 2026-12-21, after round 3: split offered and declined (decision 20).
- 2026-12-21: Build started. Six tasks; T1, T3 and T4 run side by side, then T2 and T5, then T6. C1 is owned by T2, C2 by T5, C3 and C4 by T3.
- 2026-12-21: T3 attempt 1 (wc-ddcc3cfa3989-worker-2, d250079d3) not accepted (band: self): partial, no tests, and the gate check sat before the existing checks. Brief rewritten and split: T3 keeps start-up messages, new T7 takes the hold with C3 and C4. No tier or effort step.
- 2026-12-21: T4 accepted (band: scout): chat suite re-run, 100 pass. I added the missing match for handoff output that is JSON-escaped inside another string, with a test. The report's "picker printed nothing" was wrong (run before its commit); the wide suites it asks for are run on the integrated build.
- 2026-12-21: Choice: T4, app-chat test: each provider fixture is exercised with both the command and the path form.
- 2026-12-21: Choice: T4, hub-common.js (worker didn't report it; seen in the diff): one case-insensitive pattern covers the command and the path, and a restart label written on the marker line itself is now also recognised.
- 2026-12-21: T1 attempt 1 (wc-ddcc3cfa3989-worker, 8a9304783) not accepted (band: bigger-scout): essentials could pass 24 KiB or lose entries without a count, refused submits left files, a receipt from before the update could gain a file, and most required tests were missing. Brief rewritten; one effort step, medium to high, on the same branch.
- 2026-12-21: Failures confirmed on the base commit 63d567e95, not from this build: char-hook "bridge captures bridge_started_at", full-run "summary and exit", app-comparison-publication-integration tests 4 to 7.
- 2026-12-21: T3 attempt 2 (wc-ddcc3cfa3989-worker-4, b53345e10): product code read in full (band: self) and merged; I removed its Pi check (a guard test forbids it outside connectors/, and Pi never enrolls) and kept the flag off native leads. Not accepted yet: most integration tests were missing. Attempt 3 is tests only, one effort step to high.
- 2026-12-21: Choice: T3, sessions.js: excluded Pi by CLI and provider name (removed, see above).
- 2026-12-21: T7 starts at effort high because the hold part of T3 attempt 1 came back undone at medium.
- 2026-12-21: Viewer Node suite run on the merged build (T3 code, T4). Failures were the four known app-comparison-publication-integration tests, plus app-planning-remote-single (12), app-planning-experience (1) and app-planning-approval (1). app-planning-remote-single was sampled with one test and fails the same way on base; the other two are still to be compared at the full run.
- 2026-12-21: Told the lead that the canonical clone holds an uncommitted 02:25 workaround in viewer/app/succession.js. Not touched.
- 2026-12-21: T3 accepted (band: self): 106 pass in the two succession suites, with three checks that the tests fail when the product line is removed. Account succession is covered clause by clause; gated restart through Keep going (flag, hold, open on read). The stale attempt against a newer lead is left to T7.
- 2026-12-21: Choice: T3, app-machine.js: the fake machine's handoff support is off unless a test asks for it.
- 2026-12-21: T7 attempt 1 (wc-ddcc3cfa3989-worker-7, 55e76018e) not accepted (band: self): suites pass, but automatic project-lead recovery runs before the hold is looked up, a hold can stay for ever after the hub ends a turn from an idle report, an unread start-up gains an extra restart message on retry, and most end-to-end tests are missing. Same branch, brief rewritten, one effort step to xhigh.
- 2026-12-21: More failures confirmed on the base commit: app-planning-remote-single, app-planning-approval S1, app-planning-experience S4 (viewer); comparison-launch (3), folder-tools-launch (3), planning-sub-lead native drafter (machine).
- 2026-12-21: T1 accepted (band: bigger-scout): attempt 2 (wc-ddcc3cfa3989-worker-5, e1559e5fd) fixed the submit, file and route faults. The scout still found that a 1 MiB thread kept about 2 of 24 KiB of essentials, the command printed without its private mark, and look_up named inner fields. I fixed these after the merge and added tests on real context shapes, permanent refusals and the printed output. Typed start-up text: at most 924 bytes at 168.52 KiB and 1 MiB; restart or import: 603 bytes.
- 2026-12-21: Choice: T1, handoff-file.js: the command path in the pointer comes from the machine's own checkout.
- 2026-12-21: Choice: T1, lead-input.js: receipts carry a `handoff_requested` mark, so a refused submission can write its file on a later try and an older receipt never does.
- 2026-12-21: Choice (not reported by the worker): T1, service.js: the read route serves leads and project leads only, and refuses a receipt whose Enter was never sent; an unreadable file on resend counts as `handoff_missing`.
- 2026-12-21: Choice (mine): handoff-file.js: when space runs out, the oldest entry goes from whichever of recent messages and open cards is larger, so both keep their newest; `left_out` gives the counts.
- 2026-12-21: T5 attempt 1 (wc-ddcc3cfa3989-worker-10, e3fa367b5) not merged (band: bigger-scout, read by me): it never started a fake provider and reformatted test-map.json. I wrote test-support/real-tool-handoff.js instead. Results on this machine: Codex 0.169.1 sends its finish notice for the pointer of a 1 MiB context (largest argument 965 bytes, no saved state); the old inline text at 168.52 KiB runs its turn and the notice never arrives, which is the reported fault; Codex (gpt-6.2-sol) and Claude Code 2.1.353 each pass the model all 24,410 bytes of a full handoff-read output.
- 2026-12-21: C2 checked for Codex and Claude Code. Not verified: Antigravity (installed, no local endpoint tried) and Kimi (not installed).
- 2026-12-21: T2 accepted (band: scout): wc-ddcc3cfa3989-worker-9, 59b2bfbde, with my fixes after the merge. A structured Stop from another message's turn could settle a handoff that had no turn id yet; it now takes only a turn no other receipt claims. The handoff sweep ran before the existing temp sweep and broke two of its tests; it now runs after it. Leftover files are also removed from folders of sessions that are neither live nor ended. Added the missing tests: every read state through the hook, idle check, receipt poll, duplicate and late completions, starting and switching sessions, symlinks, failed removal, and the Linux finish argument (E2BIG control).
- 2026-12-21: Choice: T2, cleanup: files no receipt names wait ten minutes before removal; files a receipt names stay whatever their age.
- 2026-12-21: Choice: T2, cleanup: a folder with no session record is kept while a pane of that name is live or starting (mine; the Spec says remove when there is no record).
- 2026-12-21: C1 machine half checked by the C1 test in machine/test/lead-input.test.js (state read saved and sent, one completion). The single queue release is the hub half, checked on the integrated build.
- 2026-12-21: T7 accepted (band: self): wc-ddcc3cfa3989-worker-8, second attempt at xhigh, 66b0ef109. Read in full; the four faults that sent the first attempt back are fixed and each has a test. Both validation halves re-run by me: 123 pass and 110 of 111. The one failure ("held peer messages follow context in normal and imported restart") did not come back in 5 more runs of the same files or 15 of that test alone; cause not found, watched for in the full run.
- 2026-12-21: Choice: T7, project-lead recovery: automatic recovery also waits when the ended lead's start-up gate is already recovering, whatever the reason, because its recovery card is then open.
- 2026-12-21: Choice: T7, receipt lookup: on a live lead whose turn has ended, an unread state without a completion, or a failed lookup, is asked again by the next sweep and changes nothing.
- 2026-12-21: T6 accepted (band: scout, read by me): wc-ddcc3cfa3989-worker-11, 1cbd3c93a. I rewrote its new paragraph: it said threads stuck before the update show the new reasons, which they do not. Every moved Source line checked by script against the base.
- 2026-12-21: Choice: T6, guide: the reasons are listed in the restart answer, with no new index line.
- 2026-12-21: Integrated check added by me in viewer/test/app-codex-missed-turn-end.test.js: real hub and real machine, a restart over 16 KiB left unread, the recovery card, Keep going, both files read, the waiting message sent once.
- 2026-12-21: Verification attempt 1 on 30397b741: wc-ddcc3cfa3989-verifier (claude) FAIL, one gap (C1 on Codex 0.172 or later); wc-ddcc3cfa3989-verifier-2 (gemini, GPT was unavailable) PASS. The gap is normal use, reproduced by me, and goes to R1. No rare paths.
- 2026-12-21: R1 went to wc-ddcc3cfa3989-worker-13 on Claude. GPT is at its usage limit until 10:35 UTC, and the faulty rule was the sub-lead's own (Claude) change.
- 2026-12-21: R1 accepted (band: bigger-scout): wc-ddcc3cfa3989-worker-13, d5b495c05. Both commands re-run by me (117 and 102 pass); the verifier's script opens the gate with the event first, with no event, and with a 900 ms deadline. The scout asked whether a signal without the read state could be applied first and its corrected copy dropped as a duplicate: the hub defers such a signal until the message is settled, and once the turn is known the machine already includes the state.
- 2026-12-21: Choice: R1, matching: any unfinished handoff receipt without a turn id is checked against the transcript, whatever its status, except one refused with no effect.
- 2026-12-21: Choice: R1, late attach: the receipt keeps a copy of the completion with the read state; the shared one is not changed.
- 2026-12-21: Verification attempt 2 on bc5711e42: wc-ddcc3cfa3989-verifier-3 (claude) FAIL, one new gap (Spec 5, unread restart message on the older hook); wc-ddcc3cfa3989-verifier-4 (gemini, GPT was unavailable) PASS. The gap of attempt 1 is closed. The new gap goes to R2. No rare paths.
- 2026-12-21: R2 went to wc-ddcc3cfa3989-worker-14 on Claude; GPT is at its usage limit until 10:35 UTC.
- 2026-12-21: R2 accepted (band: scout; diff read by the sub-lead): wc-ddcc3cfa3989-worker-14, 4c5ae5e9d. The fix is one condition in the hub. The worker reported that it built only part of the test matrix, so the sub-lead added the rest: 40 Codex and 2 Claude combinations with the real machine and hub. Without the fix only the four unread restart cases on the older hook fail. Both commands pass (117 and 237).
- 2026-12-21: Choice: R2, tests: the worker kept a hub-level table instead of real-machine runs; the sub-lead added those and folded the worker's copied large-restart test into the existing one.
- 2026-12-21: Verification attempt 3 on 9011fb032: wc-ddcc3cfa3989-verifier-5 (claude) FAIL, one new gap (terminal takeover of a restart message leaves the hold); wc-ddcc3cfa3989-verifier-6 (gemini, GPT was unavailable) FAIL, one new gap (C3, automatic resume queued behind the recovery card). The gaps of attempts 1 and 2 are closed. Both new gaps are confirmed in the code and go to R3 and R4. No rare paths. R4 covers the whole class, since three gaps came from the hold waiting for a signal that never arrives; its effort is raised because the R2 worker left out required tests.
- 2026-12-21: R3 accepted (band: scout; diff read by the sub-lead): wc-ddcc3cfa3989-worker-15, 44f977c53. Tests re-run by me: 114 and 224 pass.
- 2026-12-21: Choice: R3, needs_carry_on: with the gate closed the flag is not set at all, so its test starts from a lead that already has it.
- 2026-12-21: R4 accepted (band: self): wc-ddcc3cfa3989-worker-16, 2a87f6024. Commands re-run by me: 117 and 489 pass. The report lists every way a held message can end and what settles the hold. The sub-lead narrowed the final lookup errors to 404 and 501, since a 409 there (launch not settled) can still change.
- 2026-12-21: Choice: R4, takeover: if the user releases the terminal and leaves the restart message unsent in the box, the recovery card appears at the next sweep. It is a visible prompt, not a stuck message.
- 2026-12-21: Choice: R4, absent receipt: it counts as stranded only when the queue no longer holds the message; otherwise the existing resend path applies.
- 2026-12-21: Choice: R4, running turn: the hub asks the machine whether a turn is running, because its own idle flag does not see a turn the user started.
- 2026-12-21: Choice: R4, handoff read: after a takeover the machine accepts the read even if it never pressed Enter itself.
- 2026-12-21: Verification attempt 4 on 6c4d64754: wc-ddcc3cfa3989-verifier-8 (gemini, GPT was unavailable) PASS; wc-ddcc3cfa3989-verifier-7 (claude) FAIL with one item it was unsure about, judged a rare path (Accepted Risks). No gaps remain.
- 2026-12-21: Full run on 6c4d64754: the runner's viewer Node and machine suites hit their time limits beside the browser suite, so both were run again whole on the same commit without it. Every failure is on the base commit too or passed when run again. COMPLETION.md has the list.

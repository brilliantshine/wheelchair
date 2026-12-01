---
slug: user-run-commands
status: ready-for-review
created: 2026-11-30
---

# Let an agent ask Collin to run an ordinary command

**Idea:** `IDEA.md`. Read it first. **Map:** `MAP.md` and `docs/maps/user-command-surfaces.md`.

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan mode is two-part | Collin picked Two-part on the mode card | user |
| 2 | Commands that need input while running (logins that open a browser or prompt) are out | Confirmed in IDEA.md Not doing; they need their own terminal | user |
| 3 | The machine service runs the command itself as the service's user; no helper, no password | It is not root; the service already runs as Collin's user. Nothing runs until Run is confirmed in the app, which is already behind the app's login | defaulted |
| 4 | Run asks for a second tap ("Run it now?") before running | A phone mis-tap must not run a command; mirrors the sudo page's second confirmation without a password | defaulted |
| 5 | The command runs in the thread's own checkout (worktree; the workspace folder for a multi-repo thread) | Agents' commands are almost always about the thread's code; anything else uses full paths | defaulted |
| 6 | Collin cannot edit the command on the card | What he approved is exactly what runs and what the lead asked for; a changed command is a chat reply | defaulted |
| 7 | Only the lead posts the card; workers and the sub-lead ask the lead with a message, as for sudo | Same pattern as sudo; keeps one place deciding what reaches Collin | defaulted |
| 8 | No mockup: the card reuses the sudo card's layout with different buttons | Trivial visible part (lead.md Mockups allows skipping) | defaulted |
| 9 | The assistant and project lead cannot press any button on this card | IDEA.md constraint: nothing runs without Collin pressing Run; mirrors the sudo rule in `viewer/app/threads.js` press | defaulted |
| 10 | A waiting card never expires; the lead withdraws it when no longer needed | Simpler than the sudo helper's one-hour expiry; expiry listed in Deferred | defaulted |

## Spec

### Summary

A new lead-only card kind, `command`, shown as **Run a command**. It carries `command`,
`does` and `why`. Collin sees it in the thread and under Needs you. He can press **Run**
(then confirm), **Decline** or **Talk about it**. Run makes the thread's machine service run
the command as its own user in the thread's checkout, with no input, and the card moves to
Running, then to Ran (exit code and output) or Failed. The lead gets one message with the
outcome. Nothing involving the sudo helper changes.

### S1. Card contract (`viewer/app/card.js`, `protocol/app/cards.md`, `protocol/app/cards-lead.md`)

- Kind `command`, emitted only by a lead (`kind -> roles` table). Fields, all required, no
  others: `command` (string, nonempty after trim, at most 4096 UTF-8 bytes, no NUL),
  `does` (string), `why` (string). Unknown fields are refused, including `state`,
  `exit_code`, `output`, `truncated`, `reason`.
- Not pinned. Retractable: add `command` to the retractable kinds list and its refusal text
  (rule 2 in `cards-lead.md`).
- Add the kind to the kinds table in `cards.md` (shown: yes, emitted by: lead, pinned: no)
  and its press forms to "The press forms" list. Add a `### command` section to
  `cards-lead.md` after `### sudo`: fields, what Collin sees, states, what reaches the lead
  (S5), and that the command must not depend on typing anything while it runs.

### S2. Hub storing the card (`viewer/app/cards.js`)

- `acceptCard` stores a `command` card with `state: 'waiting'`. The machine passes it
  through unchanged (no registration step, unlike sudo).
- States: `waiting`, `running`, `ran`, `declined`, `failed`. Rank: waiting 0, running 1,
  the other three 2. A state never moves to an equal or lower rank.
- Retract: allowed only while `waiting`; it sets `state: 'declined'` and marks the card
  withdrawn as for other kinds, in one save. No machine call (the machine knows nothing
  about a card until Run). While `running` or after, refused with
  `the command is already <state>`. A retract sends nothing to the lead.

### S3. Presses (`viewer/app/threads.js`, `viewer/app/routes.js` if the route needs it)

All three presses require the card to be `waiting`, not withdrawn, and not pressed by the
assistant or a project lead (`a command to run needs you`, 403). Otherwise 409
`this command is no longer waiting`.

- `talk`: queues `[card <id>] talk about: command request` to the latest live lead; the card
  stays waiting. 409 `no live lead` if none.
- `decline`: sets `declined` through the state handler (S5), which tells the lead. No
  machine call.
- `run`: under the thread's lock, re-check `waiting`, then call the thread's machine
  (S4, start) with `{ id: <card id>, thread_id, command, cwd }`. `cwd` is the thread's
  worktree, or the workspace folder for a multi-repo thread. If the machine accepts, set
  `state: 'running'` and save. If it cannot be reached, answers an error, or times out
  (10 s), leave the card `waiting` and answer 502
  `Couldn't reach <machine> to run it. Try again.` The machine treats a repeated start for
  the same card id as already started (idempotent), so a retry after a lost answer never
  runs the command twice.

### S4. Machine runner (`machine/lib/commands.js`, new; `machine/service.js`)

- Endpoint `POST /v1/commands/start`, hub-authenticated like the sudo cancel endpoint.
  Body as in S3. Refuses (400) a missing or invalid field and (422) a `cwd` that is not an
  existing directory. A start for an id already known returns 200 with its current state
  and does nothing else.
- Runs `/bin/sh -c <command>` with `cwd`, stdin closed (`'ignore'`), stdout and stderr
  merged, in its own process group. Environment: only `HOME`, `PATH`, `USER`, `LOGNAME`,
  `SHELL`, `LANG` copied from the service's own environment if set, plus `TERM=dumb`. No
  other variable is passed, so no wheelchair secret or session token reaches the command.
- Output keeps the first 32 KiB and the last 32 KiB, with `truncated: true` when anything
  was cut (same rule as `sudo-helper/helper.py`).
- Time limit 10 minutes: then the process group gets SIGTERM, and SIGKILL 10 seconds
  later; the outcome is `failed` with reason `timed out after 10 minutes` and the output
  so far.
- Outcomes: exit → `ran` with `exit_code` (a signal death maps to `128 + signal number`),
  `output`, `truncated`; spawn error → `failed` with the error message as reason.
- Tracking is persisted (mode 600) in `<stateDir>/command-requests.json`, keyed by card id:
  state, result, and whether the hub acknowledged it. On service start, any entry still
  `running` becomes `failed` with reason `the machine service restarted while it ran`
  (its process died with the service).
- Delivery: a timer (same interval as the sudo poll) posts each unacknowledged terminal
  result to the hub's `POST /api/machine/command-outcome` with the machine secret, body
  `{ id, thread_id, state, exit_code?, output?, truncated?, reason?, delivery_id }`,
  retrying until a 2xx, then drops the entry. A 409 for an unknown card also drops it.

### S5. One state handler and the lead's message (`viewer/app/cards.js`, `viewer/app/routes.js`)

- `applyCommandState(hub, thread, cardId, status)` mirrors `applySudoState`: ignores
  anything not newer by rank, sets state and result fields, and on the first terminal
  state queues exactly one message to the latest live lead (else the card's poster, else
  the last lead), in the same save:
  - `[card <id>] ran: exit <n>` then a newline and the output
  - `[card <id>] declined`
  - `[card <id>] run failed: <reason>`
- `POST /api/machine/command-outcome` validates the body (state one of `ran`, `failed`;
  `exit_code` integer for `ran`), finds the thread by `thread_id`, the card by `id`, and
  applies the state under the thread lock. Unknown thread or card → 409. Repeats are
  harmless (rank rule).

### S6. Thread page (`viewer/pages/thread.js`, its styles)

- Card heading **Run a command**, warn-coloured while waiting. Shows the command in a
  code block, then "What it does" and "Why", reusing the sudo card's classes or copies of
  them, readable at phone width.
- Waiting: buttons **Run** (primary), **Decline** (danger), **Talk about it**. Pressing
  Run replaces the buttons with **Run it now?** and two buttons, **Yes, run it** and
  **Cancel**; only Yes sends the press. While a press is in flight its button reads
  "Starting…" or "Declining…" and the others are disabled. A 502 shows its message on the
  card and returns to the waiting buttons. Buttons are disabled on an archived thread.
- Running: "Running…". Ran: "Ran: exit N" (marked bad when N is not 0), the output in a
  scrolling block, "Output cut" when truncated. Declined: "Declined". Failed:
  "Failed: <reason>" with the output if any.
- A withdrawn card shows the usual withdrawn tag instead of state and buttons.

### S7. Needs you, handoff, assistant (`viewer/app/views.js`, `viewer/app/handoff.js`)

- `addNeeds` counts a `command` card that is `waiting`, not answered, not replaced and not
  withdrawn, titled `Run a command?`. The sudo card's omission is left as it is.
- Handoff refuses export while any `command` card is `waiting` or `running`
  (`A command is waiting`), and lists the card in exported history like a sudo card
  (command, state, exit code, reason). Add `command` to the handoff `KINDS` set.
- The assistant's and project lead's card lists treat `command` like `sudo` (they cannot
  post it).

### S8. Protocol and guide

- `protocol/app/lead.md`: new section "Asking the user to run an ordinary command" after
  the root section: post a `command` card only when an agent cannot run the command itself
  (blocked by its tool) or it should not run without Collin's say-so; never for root (use
  `sudo`); never for commands that need typing while they run; write the actual command
  with full paths, never a script an agent wrote or can edit; act on the outcome; retract a
  waiting card that is no longer needed.
- `protocol/app/worker.md` and `protocol/app/sub-lead.md`: one line each, next to the sudo
  line: a command they cannot run, or that needs Collin's say-so, goes to the lead as a
  `message` with the exact command, what it does and why.
- `docs/guide/`: add entries for "How does an agent ask me to run an ordinary command?"
  and "What can I do with a Run a command card?" (on `sudo.md` renamed in its heading to
  cover both, or a new page linked from `README.md`), update `README.md`'s index, and fix
  any `Source:` line numbers in `docs/guide/sudo.md` and `docs/guide/cards.md` that this
  change shifts.

### Non-goals

Interactive commands, editing the command on the card, cancelling a running command,
live output while running, expiring old waiting cards, any change to the sudo card or
helper, any change to how agents run their own commands or to the Permission needed card.

### Validation

Write these tests and run:

- `node --test viewer/test/app-command-card.test.js`: card validation (S1), store and
  retract (S2), all presses incl. assistant refusal, idempotent run retry, 502 leaves
  waiting (S3, with a fake machine client), outcome endpoint and exactly one lead message
  per card (S5), Needs you and handoff (S7).
- `bash machine/test/run.sh machine/test/commands.test.js`: start, idempotent restart,
  cwd refusal, stdin closed, environment limited (a variable like
  `WHEELCHAIR_SECRET_TEST` set in the service is absent), output cut at 32 KiB each end,
  timeout with a shortened limit, running→failed on reload, delivery retry until 2xx.
- `npm --prefix viewer run test:browser -- app-command-card.spec.js`: card renders, Run
  needs the second tap, Cancel goes back, Decline, running and ran states, withdrawn,
  phone width (390 px) with no horizontal scroll outside the output block.
- `node test-support/pick-tests.js --base <comparison commit>` and the commands it prints.

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|
| 1 | Stop a running command from the card | Commands have a 10-minute limit; normal use is short commands | planning | Needs a kill endpoint keyed by card id and a `cancelled` state |
| 2 | Live output while a command runs | The card shows the full output when it ends | planning | Machine would stream or poll partial output to the hub |
| 3 | Expire a waiting card after a while | The lead withdraws cards it no longer needs | planning | Sudo helper uses one hour (`sudo-helper/helper.py` waiting_ttl) |

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Review Rounds

### Round 1 — 2026-11-30

**Lanes:** intent lens (claude / claude-opus-5-5); mechanics lens (gpt / gpt-6.2-sol); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

---
slug: user-run-commands
status: verifying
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
| 11 | The command gets the service's environment minus `WHEELCHAIR_*` variables, replacing the short allowlist | Ordinary user commands (`systemctl --user`, keyring-backed `gh`/`git`) need what systemd gives a user service; the allowlist was not a real boundary | review-round-1 |
| 12 | Run saves a `starting` state before calling the machine; from then on Decline and withdraw are refused and Run can only be retried | A lost reply must never let a decline override a command that is really running | review-round-1 |
| 13 | On service restart, a still-running command's process group is killed before it is reported failed | The unit uses `KillMode=process`, so the command would otherwise outlive the service | review-round-1 |
| 14 | Archive leaves a running command to finish; presses are refused server-side on archived threads | Stale tabs must not start commands after archive; archive is Collin's deliberate act | review-round-1 |
| 15 | Supersedes 14: archive is refused while a command is running or freshly starting; presses stay refused after archive | Archive commits and removes the checkout the command runs in | review-round-2 |
| 16 | A machine's definitive refusal of a start fails the card; only a lost or 5xx answer leaves it `starting` | A card must not be stuck retrying something the machine will never run | review-round-2 |
| 17 | Split off: recovering a lost Run answer and guarding archive during a command move to their own thread. Supersedes 12, 15 and 16: Run is a single call; on any failure the card stays `waiting` | Collin picked "Split it off" after three review rounds of findings in that part | user |
| 18 | Decisions 12, 15 and 16 are superseded by 17 and no longer apply (there is no `starting` state). Decision 14 stands again, minus the archive guard, which was split off | Keeps the log readable against the Spec after the split | review-round-4 |

## Spec

### Summary

A new lead-only card kind, `command`, shown as **Run a command**. It carries `command`,
`does` and `why`. Collin sees it in the thread and under Needs you. He can press **Run**
(then confirm), **Decline** or **Talk about it**. Run makes the thread's machine service run
the command as its own user in the thread's checkout, with no input, and the card moves to
Running, then to Ran (exit code and output) or Failed. The lead gets one message with the
outcome. Nothing involving the sudo helper changes.

```mermaid
flowchart LR
  L[Lead posts command card] --> W[waiting: Run / Decline / Talk]
  W -->|Decline or withdraw| D[declined]
  W -->|Talk| L
  W -->|Run, confirmed| M[Machine starts it in the thread checkout]
  M -->|no answer| W
  M --> R[running]
  R -->|shell exits, group cleaned| X[ran: exit N + output]
  R -->|10 min or restart| F[failed]
  X --> O[One message to the lead]
  F --> O
  D --> O
```

### S1. Card contract (`viewer/app/card.js`, `protocol/app/cards.md`, `protocol/app/cards-lead.md`)

- Kind `command`, emitted only by a lead (`kind -> roles` table). Fields, all required, no
  others: `command` (string, nonempty after trim, at most 4096 UTF-8 bytes, no NUL),
  `does` (string), `why` (string). Unknown fields are refused, including `state`,
  `exit_code`, `output`, `truncated`, `reason`.
- Not pinned. Retractable: add `command` to the retractable kinds list and its refusal text
  (rule 2 in `cards-lead.md`).
- Add the kind to the kinds table in `cards.md` (shown: yes, emitted by: lead, pinned: no)
  and its press forms to "The press forms" list. Add a ``### `command` `` section
  (backticked, like the other kind headings) to `cards-lead.md` after `### sudo`, and add
  `command` to the lead-kind list in `viewer/test/protocol-rules.test.js`: fields, what Collin sees, states, what reaches the lead
  (S5), and that the command must not depend on typing anything while it runs, must finish
  within 10 minutes, and that anything it leaves running in its own process group is
  killed when it ends.

### S2. Hub storing the card (`viewer/app/cards.js`)

- `acceptCard` stores a `command` card with `state: 'waiting'`. The machine passes it
  through unchanged (no registration step, unlike sudo).
- States: `waiting`, `running`, `ran`, `declined`, `failed`. Rank: waiting 0, running 1,
  the other three 2. A state never moves to an equal or lower rank.
- Retract: allowed only while `waiting`; it sets `state: 'declined'` and marks the card
  withdrawn as for other kinds, in one save, with no machine call. From `running` on,
  refused with `the command is already <state>`. A retract sends nothing to the lead.

### S3. Presses (`viewer/app/threads.js`, `viewer/app/project-lead-actions.js`, `viewer/app/routes.js` if the route needs it)

Every press on a `command` card is refused on the server with 409 `thread is archived` on
an archived thread, and is refused when it comes from the assistant or a project lead:
the assistant with 403 `a command to run needs you` (`threads.js`, beside the sudo
refusal), the project lead with its existing "needs you" refusal by adding `command` to the
kinds list in `project-lead-actions.js` (that message wins for the project lead).

All presses require `waiting` (else 409 `this command is no longer waiting`).

- `talk` queues `[card <id>] talk about: command request` to the latest live lead and
  changes nothing on the card (409 `no live lead` if none).
- `decline` sets `declined` through the state handler (S5), which tells the lead. No
  machine call.
- `run` calls the thread's machine (S4, start) with `{ id: <card id>, thread_id, command,
  cwd }`, timeout 10 s. `cwd` is the thread's worktree, or the workspace folder for a
  multi-repo thread. On 200 with a state, apply it through S5 (`running`, or a terminal
  state if the command already finished). On any other answer, no answer, or a timeout,
  the card stays `waiting` and the press answers 502
  `Couldn't start it on <machine>: <machine's error, or "no answer">. Try again.` The
  machine's start is idempotent by card id (S4), so pressing Run again never runs the
  command twice.
- What happens when the answer to Run is lost although the command started (the card
  stays `waiting` and can still be declined) is out of this thread's scope; see Non-goals.

### S4. Machine runner (`machine/lib/commands.js`, new; `machine/service.js`)

- Endpoint `POST /v1/commands/start`, hub-authenticated like the sudo cancel endpoint.
  Body as in S3. A start for an id already in the tracking file, or in its remembered
  list of finished ids, returns 200 with the current or last state and spawns nothing.
  Otherwise it refuses (400) a missing or invalid field and (422) a `cwd` that is not an
  existing directory, spawning nothing. Before spawning, it writes the card id to the
  tracking file as `running`. The finished-id list keeps the last 500 ids and is persisted with the
  tracking file.
- Runs `/bin/sh -c <command>` with `cwd`, stdin closed (`'ignore'`), stdout and stderr
  merged, detached in its own process group; the group id is saved in the tracking entry.
- Environment: the service's own environment, minus every variable whose name starts with
  `WHEELCHAIR_`, plus `TERM=dumb`. This keeps what systemd gives a user service
  (`XDG_RUNTIME_DIR`, `DBUS_SESSION_BUS_ADDRESS` and so on) so `systemctl --user`, `gh` and
  `git` behave as they do for Collin. It is not a security boundary: the command runs as
  the same user as every agent, and Collin's approval of the shown text is the control.
- Output keeps the first 32 KiB and the last 32 KiB, with `truncated: true` when anything
  was cut (same rule as `sudo-helper/helper.py`).
- Time limit 10 minutes: then the process group gets SIGTERM, and SIGKILL 10 seconds
  later; the outcome is `failed` with reason `timed out after 10 minutes` and the output
  so far.
- When the shell process exits (its exit event, not the closing of its output streams,
  which a background child may hold open), any process still in its group gets SIGTERM,
  then SIGKILL 10 seconds later if any remains. The runner then waits up to 2 more seconds
  for the output streams to close, destroys them if still open, and records the result
  with the output collected so far. Nothing left in the command's process group survives
  it; work the command hands to something outside the group (such as a service started
  with `systemctl --user`) is not affected.
- Outcomes: exit → `ran` with `exit_code` (a signal death maps to `128 + signal number`),
  `output`, `truncated`; spawn error → `failed` with the error message as reason.
- Tracking is persisted (mode 600) in `<stateDir>/command-requests.json`, keyed by card id:
  thread id, process group id, state, result, and whether the hub acknowledged it.
- Service restart: the installed unit uses `KillMode=process`, so a running command can
  outlive the service. On start, for each entry still `running`, the service sends SIGTERM
  to its process group, then SIGKILL 10 seconds later if any process in it remains, then
  records `failed` with reason `the machine service restarted while it ran`.
- Delivery: a timer (same interval as the sudo poll) posts each unacknowledged terminal
  result to the hub's `POST /api/machine/command-outcome` with the machine secret, body
  `{ id, thread_id, state, exit_code?, output?, truncated?, reason?, delivery_id }`,
  retrying until a 2xx, then removes the entry from tracking (its id stays in the
  finished-id list). A 409 for an unknown card also ends it.

### S5. One state handler and the lead's message (`viewer/app/cards.js`, `viewer/app/routes.js`)

- `applyCommandState(hub, thread, cardId, status)` mirrors `applySudoState`: ignores
  anything not newer by rank, sets state and result fields, and on the first terminal
  state queues exactly one message to the latest live lead (else the card's poster, else
  the last lead), in the same save:
  - `[card <id>] ran: exit <n>` then a newline and the output, made terminal-safe: first
    whole ANSI CSI sequences (ESC `[` … final byte) and OSC sequences (ESC `]` … BEL or
    ESC `\`) are removed; then every remaining control character other than newline and
    tab (C0, DEL, and C1 U+0080–U+009F, including ESC) is replaced by its visible escape
    `\xNN` (or `\u00NN` for C1), and carriage returns become `\r`. The card stores and
    shows the same cleaned text, so the page and the lead see the same thing.
  - `[card <id>] declined`
  - `[card <id>] run failed: <reason>` (reason cleaned the same way), then a newline and
    the cleaned output when there is any (such as the partial output of a timed-out command)
- The thread's bubble for a `ran:` press shows only its first line, like `sudo ran:`
  (`connectors/hub-common.js` `cardBubble` and `viewer/pages/thread.js` near line 857, both
  of which special-case `sudo ran:`).
- `POST /api/machine/command-outcome` validates the body (state one of `running`, `ran`,
  `failed`; `exit_code` integer for `ran`), finds the thread by `thread_id` and the card by
  `id`, and refuses with 409 unless that card is a `command` card. It applies the state
  under the thread lock. A result for a card already in a terminal state is a 200 no-op,
  so a redelivered result whose acknowledgement was lost stops retrying. A result for a
  `waiting` card (its Run answer was lost) is applied normally.
  On an archived thread the result is stored on the card and acknowledged, and no message
  is queued.

### S6. Thread page (`viewer/pages/thread.js`, its styles)

- Card heading **Run a command**, warn-coloured while waiting. Shows the command in a
  code block, then "What it does" and "Why", reusing the sudo card's classes or copies of
  them, readable at phone width.
- Waiting: buttons **Run** (primary), **Decline** (danger), **Talk about it**. Pressing
  Run replaces the buttons with **Run it now?** and two buttons, **Yes, run it** and
  **Cancel**; only Yes sends the press. While a press is in flight its button reads
  "Starting…" or "Declining…" and the others are disabled. A 502 shows its message on
  the card above the waiting buttons. Buttons are disabled on an archived thread.
- Running: "Running…". Ran: "Ran: exit N" (marked bad when N is not 0), the output in a
  scrolling block, "Output cut" when truncated. Declined: "Declined". Failed:
  "Failed: <reason>" with the output if any.
- A withdrawn card shows the usual withdrawn tag instead of state and buttons.

### S7. Needs you, handoff, archive, assistant (`viewer/app/views.js`, `viewer/app/handoff.js`)

- `addNeeds` counts a `command` card that is `waiting`, not answered, not replaced and not
  withdrawn, titled `Run a command?`. The sudo card's omission is left as it is.
- Handoff refuses export while any `command` card is `waiting` or `running`
  (`A command is waiting`), and lists the card in exported history like a sudo card
  (command, state, exit code, reason). Add `command` to the handoff `KINDS` set.
- Archive does nothing new beyond the press refusal (S3); guarding archive during a
  running command is out of scope (Non-goals). A result arriving for an archived thread
  is stored without a lead message (S5).
- The assistant's and project lead's card lists treat `command` like `sudo` (they cannot
  post it).

### S8. Protocol and guide

- `protocol/app/lead.md`: new section "Asking the user to run an ordinary command" after
  the root section: post a `command` card only when an agent cannot run the command itself
  (blocked by its tool) or it should not run without Collin's say-so; never for root (use
  `sudo`); never for commands that need typing while they run, run longer than 10 minutes, or are
  meant to leave a background process running (it is killed when the shell exits). Write the actual command
  with full paths, and do not write a new script just for the card; when it runs project
  files an agent can change (such as `npm run` or `make`), say so in `does`. When an agent
  was blocked, say in `why` what blocked it, so Collin knows he is approving something an
  agent's own limits stopped. Act on the outcome; retract a waiting card that is no longer
  needed.
- `protocol/app/worker.md` and `protocol/app/sub-lead.md`: one line each, next to the sudo
  line: a command they cannot run, or that needs Collin's say-so, goes to the lead as a
  `message` with the exact command, what it does and why (including what blocked them).
- `protocol/app/assistant.md` and `protocol/app/project-lead.md`: where they list the
  presses their tools refuse (the sudo card), add the Run a command card: it needs
  Collin's own press.
- `docs/guide/`: add entries for "How does an agent ask me to run an ordinary command?"
  and "What can I do with a Run a command card?" (on `sudo.md` renamed in its heading to
  cover both, or a new page linked from `README.md`), update `README.md`'s index, and fix
  every `Source:` reference anywhere in `docs/guide/` that this change's edits shift
  (`grep -rn 'Source:' docs/guide` for each edited file).

### Non-goals

Recovering when the answer to Run is lost after the command started (so a later
Decline is not overridden by a command that really ran), and guarding archive while a
command runs: split into their own thread (Decision 17). Interactive commands, editing the command on the card, cancelling a running command,
live output while running, expiring old waiting cards, any change to the sudo card or
helper, any change to how agents run their own commands or to the Permission needed card.

### Validation

Write these tests and run:

- `node --test viewer/test/app-command-card.test.js viewer/test/protocol-rules.test.js`:
  card validation (S1), store and retract (S2), all presses incl. assistant, project lead
  and archived refusals, a failed or lost Run answer leaves `waiting` with the 502 message,
  repeated Run sends the same start (S3, with a fake machine client), outcome endpoint
  refusing a non-command card, 200 for a repeated terminal result, a result applied to a
  `waiting` card, output with an ANSI colour sequence has it removed, and ESC, CR and other control
  characters reach the lead
  message and the card as visible escapes, the bubble shows only `ran: exit N`, exactly one lead message per card, archived thread stores without a
  message (S5), Needs you and handoff (S7).
- `bash machine/test/run.sh machine/test/commands.test.js`: start, repeated start after
  finish spawns nothing, cwd refusal, stdin closed, a `WHEELCHAIR_SECRET_TEST` variable set
  in the service is absent while an ordinary variable such as `XDG_RUNTIME_DIR` is present,
  output cut at 32 KiB each end, timeout with a shortened limit (its partial output reaches the lead's `run failed`
  message), a background child that keeps
  stdout open after the shell exits is killed and the result recorded within seconds (not
  at the time limit), reload kills a surviving process
  group and records failed, delivery retry until 2xx.
- `npm --prefix viewer run test:browser -- app-command-card.spec.js`: card renders, Run
  needs the second tap, Cancel goes back, Decline, a 502 shows its message with the
  waiting buttons, running / ran states,
  withdrawn, phone width (390 px) with no horizontal scroll outside the output block. Add
  `app-command-card.spec.js` to `viewer/test/firefox-specs.js` (it tests scroll
  containment).
- Protocol edits (S1, S8): read the rendered `cards.md`, `cards-lead.md`, `lead.md`,
  `worker.md` and `sub-lead.md` sections and confirm the worker/sub-lead message still
  gives the lead everything a `command` card needs.
- `node test-support/pick-tests.js --base <comparison commit>` and the commands it prints.

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|
| 1 | Stop a running command from the card | Commands have a 10-minute limit; normal use is short commands | planning | Needs a kill endpoint keyed by card id and a `cancelled` state |
| 2 | Live output while a command runs | The card shows the full output when it ends | planning | Machine would stream or poll partial output to the hub |
| 3 | Expire a waiting card after a while | The lead withdraws cards it no longer needs | planning | Sudo helper uses one hour (`sudo-helper/helper.py` waiting_ttl) |
| 4 | A press on a withdrawn command card answers S3's 409 `this command is no longer waiting` (and the assistant's 403) instead of the generic 422 `this card was withdrawn` | Nothing runs either way and the page hides the buttons on a withdrawn card; only the error text differs | verification | In `press` (`viewer/app/threads.js:443-445`), for command cards run the archived, assistant and waiting checks before the withdrawn check; add a test |

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| The outcome route does not check that the reporting machine is the one that started the command | Needs one of Collin's own registered machines to forge a callback: tampering, a rare path (`realism.md`) | review-round-1 |
| Restart cleanup may signal a process-group id reused after a reboot | Needs a reboot while a command runs plus id reuse (rare path, `realism.md`) | review-round-5 |
| A service crash between spawning the command and saving its process group leaves a command restart cannot stop | A crash inside a sub-second window (rare path, `realism.md`) | review-round-2 |
| The machine's start endpoint accepts a whitespace-only command | Only the hub calls it, and the hub's card check already refuses a command that is empty after trim: malformed input the source never writes (rare path, `realism.md`) | verification-1 |

## Review Rounds

### Round 1 — 2026-11-30

**Lanes:** intent lens (claude / claude-opus-5-5); mechanics lens (gpt / gpt-6.2-sol); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | S4 env allowlist drops XDG_RUNTIME_DIR / DBUS address, breaking ordinary user commands | upheld | S4 now passes service env minus `WHEELCHAIR_*`; Decision 11 |
| intent | minor | S8 "never a script an agent can edit" clashes with running project commands | upheld | S8 reworded: no new script; say in `does` when it runs editable project files |
| intent | minor | Lead should say what blocked the agent so approval is informed | upheld | S8: `why` names what blocked it |
| mechanics | blocking | Lost start reply leaves card waiting; decline/retract can override a running command | upheld | `starting` saved before dispatch, retry-only, machine reserves durably and remembers 500 finished ids; Decision 12 |
| mechanics | blocking | Env allowlist is no credential boundary: command can read machine secret from disk | declined | Every agent already runs as the same user and can read the same files (`machine/service.js:983` tmux under the service); the card adds no new reach. The control is Collin's approval of the shown text; S4 now says so instead of claiming a boundary |
| mechanics | blocking | `KillMode=process` lets a command survive a restart unwatched | upheld | S4: restart kills the saved process group, then reports failed; Decision 13 |
| mechanics | major | Archive: no lifecycle rule; stale tab can press Run after archive | upheld | S3 server-side archived refusal; S7 archive rule; S5 archived outcome stored silently; Decision 14 |
| mechanics | major | Outcome route trusts any machine secret and any card id | downgraded (minor) | S5 now requires a `command` card in `starting`/`running`. Another of Collin's own machines forging a result is tampering, a rare path (Accepted Risks) |
| mechanics | minor | Firefox list and protocol rendered-output review missing | upheld | Validation adds both |
| mechanics | minor | Source refs in other guide pages shift too | upheld | S8 covers every shifted `Source:` in `docs/guide/` |

### Round 2 — 2026-11-30

**Lanes:** intent lens; mechanics lens; cross-family: yes.

**Changed since Round 1:**
- S2: new `starting` state; retract refused from `starting` on.
- S3: archived and assistant refusals for every press; Run saves `starting` before the machine call; retry-only from `starting`.
- S4: durable reservation and remembered finished ids; environment is service env minus `WHEELCHAIR_*`; restart kills a surviving process group.
- S5: outcome route requires a `command` card in `starting`/`running`; archived threads store silently.
- S7: archive rule; handoff blocks on `starting`.
- S8: script rule reworded; `why` names what blocked the agent; all shifted guide `Source:` refs.
- Validation: tests for the above, Firefox list, protocol read-through.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Archive commits and removes the checkout under a running command | upheld | S7: archive refused while running or freshly starting; Decision 15 |
| intent | major | S6 has no `starting` view; 502 returns to buttons the server refuses | upheld | S6 starting view with Run again and Talk |
| intent | minor | Needs you drops a `starting` card | upheld | S7 counts `starting` |
| intent | minor | Talk refused from `starting` | upheld | S3 allows Talk from `starting` |
| mechanics | blocking | No retry control for a persisted `starting` card after reload | upheld | Same fix as the S6 starting view; browser test after 502 + reload |
| mechanics | major | Definitive machine refusal strands the card in `starting` | upheld | S3 maps 400/422 to failed; S4 checks reservation before cwd; Decision 16 |
| mechanics | major | Redelivered terminal result gets 409 and retries forever | upheld | S5: 200 no-op for a terminal card |
| mechanics | major | Archive removes the checkout during a command | upheld | Same as the intent archive finding |
| mechanics | blocking | Rare path: crash between spawn and saving the process group | accepted-risk | Rare path (sub-second crash window); Accepted Risks |
| mechanics | minor | Assistant and project-lead role files not updated | upheld | S8 adds both |

### Round 3 — 2026-11-30

**Lanes:** intent lens; mechanics lens; cross-family: yes.

**Changed since Round 2:**
- S3: Talk allowed from `starting`; `starting_at` saved; a machine 400/422 fails the card.
- S4: reservation check runs before field and cwd checks.
- S5: repeated terminal result is a 200 no-op; refuses only non-command or waiting cards.
- S6: new starting view (Run again, Talk, no Decline), also after reload.
- S7: Needs you counts `starting`; archive refused while running or starting under 11 minutes.
- S8: assistant and project-lead role files.
- Validation: tests for each.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Starting view reads as if a start is under way when nothing retries | upheld | Removed with the split (Decision 17) |
| intent | minor | No way to decline after a 502 even when the machine is reachable again | upheld | Removed with the split: the card stays `waiting` |
| intent | minor | Project lead's press refusal lives in `project-lead-actions.js`; S3 does not name it | upheld | S3 names it; its message wins for the project lead |
| mechanics | major | Archive cutoff should count from the latest dispatch, not the first | upheld | Removed with the split |
| mechanics | major | Shell exit is published while a background child in the group keeps running | upheld | S4 kills the rest of the group before recording |
| mechanics | major | Machine answers other than 400/422/5xx (404 older machine, 401) leave the card `starting` | upheld | S3: any non-200 leaves `waiting` with the message |
| mechanics | minor | Protocol heading must be backticked and the protocol test's lead-kind list updated | upheld | S1 and validation updated |

### Round 4 — 2026-12-01

**Lanes:** intent lens; mechanics lens; cross-family: yes.

**Changed since Round 3:**
- Split (Decision 17): `starting` state, retry-only Run, archive guard and their rules removed. Run is one call; any failure leaves the card `waiting`.
- S3: project-lead refusal via `project-lead-actions.js`.
- S4: leftover processes in the group are killed before the result is recorded.
- S5: results for a `waiting` card apply; any non-command card refused.
- S1: backticked heading and protocol test list.
- Non-goals: names the split part.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | blocking | Raw output pasted into the lead's terminal; control characters can break the paste or act as input | downgraded (major) | Real in normal use (ANSI colour output is common) but it does not build the wrong thing. S5 makes output terminal-safe |
| mechanics | major | Group cleanup must start on shell exit, not stream close | upheld | S4 order specified; test with a child holding stdout |
| mechanics | minor | Press bubble would show the whole output | upheld | S5: bubble shows first line, like `sudo ran:` |
| intent | minor | Decision Log still reads as if 12, 15, 16 were in force; 16 sits after 17 | upheld | Decision 18 marks them superseded; order fixed |

### Round 5 — 2026-12-01

**Lanes:** intent lens; mechanics lens; cross-family: yes.

**Changed since Round 4:**
- Decision Log: 16/17 order fixed; Decision 18 marks 12, 15, 16 superseded.
- S4: group cleanup starts on the shell's exit event; bounded wait for streams.
- S5: output and reasons made terminal-safe (visible escapes) for the card and the lead; bubble shows the first line only.
- Validation: tests for both.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Protocol text does not tell the lead about the 10-minute limit or that background processes are killed | upheld | S1 and S8 say both |
| intent | minor | Escaped colour codes make the card unreadable | upheld | S5 removes whole CSI/OSC sequences before escaping the rest |
| mechanics | major | "Cannot leave anything running" overclaims; streams after the drain deadline unspecified | downgraded (minor) | A wording overclaim a careful reader reconciles; S4 now limits it to the process group and destroys open streams |
| mechanics | major | Rare path: restart cleanup may signal a reused process-group id after a reboot | accepted-risk | Rare path (reboot mid-command plus id reuse); Accepted Risks |
| mechanics | major | Timed-out command's partial output never reaches the lead | downgraded (minor) | Worst outcome is the lead asking Collin what the card shows; S5 now appends the output to `run failed` |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Machine runner: `POST /v1/commands/start`, process-group runner, tracking, restart cleanup, outcome delivery (S4) | `machine/lib/commands.js`, `machine/service.js` wiring, `machine/test/commands.test.js` | standard / gpt-6.1-terra | wc-5c13a5f8ac5b-worker | `bash machine/test/run.sh machine/test/commands.test.js`; `bash machine/test/run.sh` | done |
| T2 | Hub: card contract incl. cards.md/cards-lead.md, store/retract, presses, state handler, outcome route, Needs you, handoff, bubble (S1, S2, S3, S5, S7) | `viewer/app/{card,cards,threads,project-lead-actions,routes,views,handoff,machine-client}.js`, `connectors/hub-common.js`, `protocol/app/cards.md`, `protocol/app/cards-lead.md`, `viewer/test/app-command-card.test.js`, `viewer/test/protocol-rules.test.js` | standard / gpt-6.1-terra; rung 2: effort high, rewritten brief (attempt 1 hit its fails-twice guardrail on a wrong test assertion and left coverage incomplete) | wc-5c13a5f8ac5b-worker-4 (replaces worker-2, same branch) | `node --test viewer/test/app-command-card.test.js viewer/test/protocol-rules.test.js`; `node --test viewer/test/*.test.js` | done |
| T3 | Thread page: card render, Run second tap, states, press bubble (S6, S5 bubble) — after T2 | `viewer/pages/thread.js`, its styles, `viewer/test/app-command-card.spec.js`, `viewer/test/firefox-specs.js` | standard / claude-sonnet-5-5 | wc-5c13a5f8ac5b-worker-6 | `npm --prefix viewer run test:browser -- app-command-card.spec.js` | done |
| T4 | Role files and user guide (S8) | `protocol/app/{lead,worker,sub-lead,assistant,project-lead}.md`, `docs/guide/` | standard / gpt-6.1-terra (asked claude; hub placed it on gpt) | wc-5c13a5f8ac5b-worker-3 | `node --test viewer/test/protocol-rules.test.js`; rendered read-through | done |
| T1b | Runner hardening found in T1's read: group signalling never throws (EPERM), bad env numbers fall back, missing start-order and 400 tests | `machine/lib/commands.js`, `machine/test/commands.test.js` | light / gpt-6-luna | wc-5c13a5f8ac5b-worker-5 | `bash machine/test/run.sh machine/test/commands.test.js` | done |
| T5 | Guide `Source:` references into code and card docs after T1–T4 merge, Needs-you lists, sub-lead `asks: true`, assistant refusal quotes (S8) | `docs/guide/`, one line each in `protocol/app/sub-lead.md` and `protocol/app/assistant.md` | standard / gpt-6.1-terra | wc-5c13a5f8ac5b-worker-7 | `node --test viewer/test/protocol-rules.test.js`; pasted `sed -n` per reference | done |
| R1 | Remediation 1, gaps 3–5: requestJson settles on aborted responses; merged output in order; SIGKILL deadline kept after timeout | `requestJson` in `machine/service.js`, `machine/lib/commands.js`, `machine/test/commands.test.js`, `machine/test/request-json.test.js` | standard / gpt-6.1-terra | wc-5c13a5f8ac5b-worker-8 | `bash machine/test/run.sh machine/test/commands.test.js`; `bash machine/test/run.sh` | done |
| R2 | Remediation 1, gaps 6–7: archived before withdrawn for command presses; `no answer` for transport errors | `viewer/app/threads.js`, `viewer/app/machine-client.js`, `viewer/test/app-command-card.test.js` | standard / gpt-6.1-terra | wc-5c13a5f8ac5b-worker-9 | `node --test viewer/test/app-command-card.test.js viewer/test/protocol-rules.test.js`; `node --test viewer/test/*.test.js` | done |
| R3 | Remediation 1, gaps 1–2: stale guide Source refs; handoffs guide export rule (after R1, R2) | `docs/guide/` | standard / gpt-6.1-terra | wc-5c13a5f8ac5b-worker-10 | pasted base/new line per ref; `node --test viewer/test/protocol-rules.test.js` | done |
| R4 | Remediation 2: remap every guide Source reference from the merge-base with a line-diff script; retract refusal line names command (second fix attempt for guide refs) | `docs/guide/`, `protocol/app/cards-lead.md:418-419` | standard / gpt-6.1-terra; rewritten brief (script-driven, not by hand) | wc-5c13a5f8ac5b-worker-11 | script output clean except listed pre-existing; `node --test viewer/test/protocol-rules.test.js` | done |

## Log

Build accepted: approval 0b0440f8-1d78-4e9c-9804-7b96d6dd63ac
- 2026-12-01 — Choice: T4, docs/guide/sudo.md: folded both ordinary-command answers into sudo.md and renamed its heading to cover both, rather than a new page.
- 2026-12-01 — Choice: T4, docs/guide/README.md: renamed the "Root commands" index heading to "Commands you run" and grouped the new entries above the root ones (not in the worker's report; listed by the scout).
- 2026-12-01 — Choice: T4, protocol/app/sub-lead.md: the new ordinary-command line omits `asks: true` (not in the worker's report; T5 adds it to match the sudo line).
- 2026-12-01 — Choice: T4, protocol/app/assistant.md: press table replaced the quoted refusal text with a generic description (not in the worker's report; T5 restores both quoted refusals).
- 2026-12-01 — T4 accepted (band: scout): S8 role and guide text present; worker reported 1 choice, scout found 3 more (logged above). Follow-ups to T5: sub-lead asks: true, assistant refusal quotes, Needs-you lists in docs/guide/threads.md:25 and docs/guide/assistant-and-project-lead.md:31.
- 2026-12-01 — T2 attempt 1 stopped at its fails-twice guardrail (test asserted `body.message`, route uses `body.detail`) with tests 1–17 incomplete; restarted on the same branch with a rewritten brief and effort high.
- 2026-12-01 — Choice: T1, machine/lib/commands.js: tracking file envelope is `{ entries, finished }`.
- 2026-12-01 — Choice: T1, machine/lib/commands.js: truncated output keeps the raw first/last 32 KiB with no cut marker and no "timed out" text appended.
- 2026-12-01 — Choice: T1, machine/lib/commands.js: `delivery_id` is sha256 of `<id>:<state>`, as in sudo.js (not in the worker's report; listed by the scout).
- 2026-12-01 — Choice: T1, machine/lib/commands.js: timeout and kill-grace env overrides read in the module's constructor rather than in service.js (not reported).
- 2026-12-01 — Choice: T1, machine/lib/commands.js: restart recovery runs unawaited from `load()` so startup does not wait for the kill grace (not reported).
- 2026-12-01 — Choice: T1, machine/lib/commands.js: start waits for the pgid save, so its 200 can already carry a terminal state (not reported).
- 2026-12-01 — Choice: T1, machine/lib/commands.js: the tracking entry's `acked` field is never written; entries are removed on acknowledgement instead (not reported).
- 2026-12-01 — Choice: T1, machine/test/commands.test.js: added a 13th test for the service route (not reported).
- 2026-12-01 — T1 accepted (band: scout): validation re-run (13/13 targeted; machine suite 1068 pass, 2 skipped, 0 fail). Worker reported 2 choices; scout listed 6 more (logged above). Follow-ups to T1b: `signalGroup` rethrows EPERM (crash in timeout timer, stuck `running` entry), NaN env values, start-order and 400 test gaps.
- 2026-12-01 — Choice: T2, viewer/app/cards.js: visible control-character escapes use lowercase hex (`\x1b`, `\x7f`).
- 2026-12-01 — Choice: T2, viewer/app/machine-client.js: a non-200 answer without error text, or a machine timeout, shows as `no answer`; error text is read from `body.error`.
- 2026-12-01 — Choice: T2, viewer/test/app-command-card.test.js: the timeout fixture uses a 1 s start limit.
- 2026-12-01 — Choice: T2, viewer/app/card.js: `command` reuses the sudo field object (not reported; listed by the scout).
- 2026-12-01 — Choice: T2, viewer/app/cards.js: separate `validCommandStatus`, also used to check the machine's Run answer (not reported).
- 2026-12-01 — Choice: T2, viewer/app/threads.js: the archived 409 is applied to command cards only (not reported).
- 2026-12-01 — Choice: T2, connectors/hub-common.js: bubble regex widened to `^(?:sudo )?ran:` (not reported).
- 2026-12-01 — Choice: T2, viewer/app/cards.js: `run failed:` falls back to `no reason given` for an empty reason (not reported).
- 2026-12-01 — T2 accepted (band: bigger-scout): attempt 2 re-run by sub-lead — command/protocol/sudo 89/89, viewer node suite 1285/1285. Scout found no functional deviation; test gaps noted (reason sanitising, recipient fallbacks, decline skips machine) for the verifier.
- 2026-12-01 — Choice: T1b, machine/lib/commands.js: `signalGroup` returns false for every error (no logger), and a `positiveFinite` helper parses the env limits (worker reported none; I listed 2).
- 2026-12-01 — Choice: T1b, machine/test/commands.test.js: 400 cases looped in one test, 4097-byte case only, fixed pgid 2147483647 for the missing-group test.
- 2026-12-01 — T1b accepted (band: scout): commands.test.js 18/18 re-run. Mutation proofs given only for the dedupe-order test (brief asked for three); accepted as the changes are small and each test was read.
- 2026-12-01 — Choice: T3, viewer/pages/thread.js: a failed card with cut output also shows "Output cut".
- 2026-12-01 — Choice: T3, viewer/pages/thread.js: pressing Run clears an earlier error; Decline and Talk errors show the server's message with no prefix, like Run's.
- 2026-12-01 — Choice: T3, viewer/pages/thread.js: while Talk about it is in flight all three buttons are disabled and keep their labels.
- 2026-12-01 — Choice: T3, viewer/pages/thread.css: "Run it now?" is bold 14px text in the button row.
- 2026-12-01 — Choice: T3, viewer/pages/thread.js: reuses the sudo card's classes by widening its CSS selectors rather than copying them (not reported; listed by the scout).
- 2026-12-01 — Choice: T3, viewer/pages/thread.js: any state other than waiting/running/ran/declined renders as Failed, with "no reason given" when reason is empty (not reported).
- 2026-12-01 — Choice: T3, viewer/pages/thread.js: the output block wraps long lines and scrolls vertically (max 320px) rather than scrolling sideways (not reported; seen in the screenshot).
- 2026-12-01 — T3 accepted (band: bigger-scout): re-run — command, sudo and needs specs 38/38 (Chromium and Firefox), app-command-card.test.js 15/15. Scout found no deviation from S6.
- 2026-12-01 — Choice: T5, docs/guide/sudo.md and docs/guide/threads.md: added Source references beyond the four named (views.js:148 for Needs you, more thread.js / threads.js / cards-lead.md lines).
- 2026-12-01 — Choice: T5, docs/guide/assistant-and-project-lead.md: added Run a command wording with no new Source line.
- 2026-12-01 — T5 accepted (band: scout): first pass left several thread.js references unshifted, marked pre-existing although their base lines supported the claim; sent back by message with the list, fixed in 148be9eb. Sub-lead spot-checked 4 moved refs (base text = new text) and re-ran protocol-rules 52/52. Also added the `lib/commands.js` row to machine/AGENTS.md at my request.
- 2026-12-01 — Verification attempt 1 (claude + gpt verifiers) on 2712bbc7: FAIL. 1 rare path accepted (whitespace-only command at the machine); 7 gaps sent to the lead for per-gap answers.
- 2026-12-01 — Lead answered verification-1 gaps: fix all seven, none deferred. REMEDIATION-1.md written; R1 and R2 dispatched, R3 follows them.
- 2026-12-01 — Choice: R2, viewer/app/machine-client.js: every non-200 machine answer is tagged as a machine answer; one without error text still reads `no answer` (worker reported none; I listed 3).
- 2026-12-01 — Choice: R2, viewer/test/app-command-card.test.js: two existing expectations of a thrown `offline` error changed to `no answer`, as gap 7 requires.
- 2026-12-01 — Choice: R2, viewer/app/machine-client.js: the machine's error text is shown as given, with no length cap.
- 2026-12-01 — R2 accepted (band: scout): re-run 71/71 targeted and 1289/1289 viewer node suite.
- 2026-12-01 — Choice: R1, machine/test/commands.test.js: the deadline test wraps the instance's `cleanup` with a 1.2 s delay and records the child PID in a file, to expose a restarted grace period.
- 2026-12-01 — Choice: R1, machine/test/commands.test.js: added an extra test, "a dropped response releases tick for a later delivery" (not reported).
- 2026-12-01 — Choice: R1, machine/service.js: `requestJson` rejects with `response aborted` / `response closed before end`, tracked by an `ended` flag (not reported).
- 2026-12-01 — R1 accepted (band: scout): re-run commands + request-json 22/22, machine suite 1077 pass, 2 skipped, 0 fail. The scout raised that `forwardSession` now retries after a dropped response; it already retried on timeouts and resets (machine/service.js:2157-2169), so no new risk. Mutation proofs given in prose only.
- 2026-12-01 — R3 accepted (band: scout; sub-lead ran its own mechanical check instead of a scout read — every guide `Source:` line compared against the base text; only references to new command-card lines differ, and the five named stale references now land on their base text). protocol-rules 52/52. Choices: see reports/R3.md.
- 2026-12-01 — Verification attempt 2 (claude + gpt) on 1fe583c9: FAIL. Remediation gaps 2–7 confirmed fixed; gap 1 resurfaced in docs/guide/handoffs.md (refs double-shifted by R3); new: retract-refusal protocol text omits command. No rare paths. Sent to the lead for per-gap answers.
- 2026-12-01 — Lead answered verification-2 gaps: fix both. REMEDIATION-2.md written; R4 dispatched.
- 2026-12-01 — Choice: R4, docs/guide/*.md: references that were already wrong on main were renumbered to lines that support their claims rather than left alone (cards.md, handoffs.md claim commit, projects-and-tools.md, threads.md) (worker reported none; listed by the scout).
- 2026-12-01 — Choice: R4, docs/guide/handoffs.md: dropped `handoff.js:103` and `:152` from the export answer, and replaced `:182` with `:180` (push) in "What travels in a handoff?".
- 2026-12-01 — Choice: R4, docs/guide/machines.md, threads.md, recipes.md: replaced a duplicate `worker.md:58` with `:56`; added `service.js:1799, 1809, 1814`; changed `handoff.js:102` to `:101`.
- 2026-12-01 — R4 accepted (band: scout): sub-lead re-ran the line-map script — the 27 remaining lines are all base references that were already wrong on main (blank, brace or unrelated line), each listed in reports/R4.md. Every handoffs.md merge-base reference now lands on its mapped line; cards-lead.md:418-419 names command; protocol-rules 52/52. The scout found no changed reference that fails to support its claim.
- 2026-12-01 — Verification attempt 3 on d0934d98: claude PASS, gpt FAIL (one new gap: a press on a withdrawn command card answers 422 instead of S3's 409 or the assistant's 403). Attempt-2 gaps confirmed fixed; no rare paths. Sent to the lead as hardening.
- 2026-12-01 — Lead deferred the attempt-3 gap (Deferred row 4, source verification). All-deferred re-check used.

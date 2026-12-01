---
slug: user-run-commands
date: 2026-12-01
implemented-by: "standard / gpt-6.1-terra (T1, T2, T4, T5); standard / claude-sonnet-5-5 (T3); light / gpt-6-luna (T1b); sub-lead claude-opus-5-5"
verified-by:
  - round: 1
    lane: claude-opus-5-5 (FAIL)
    checks: gpt-6.1-terra, gpt-6-luna, claude-sonnet-5-5
  - round: 1
    lane: gpt-6.2-sol (FAIL)
    checks: gpt-6.1-terra, gpt-6-luna, claude-sonnet-5-5
  - round: 2
    lane: claude-opus-5-5 (FAIL)
    checks: gpt-6.1-terra
  - round: 2
    lane: gpt-6.2-sol (FAIL)
    checks: gpt-6.1-terra
  - round: 3
    lane: claude-opus-5-5 (PASS)
    checks: gpt-6.1-terra
  - round: 3
    lane: gpt-6.2-sol (FAIL; gap deferred)
    checks: gpt-6.1-terra
  - round: 4
    lane: claude-opus-5-5 (PASS)
    checks: all lanes
  - round: 4
    lane: gpt-6.2-sol (PASS)
    checks: all lanes
---

# Completion Report — Let an agent ask Collin to run an ordinary command

Written for a hostile reviewer: every claim checkable, no claim without evidence. Line numbers are at commit `c45478a5`.

## Spec coverage

Every item was built in this run; the plan has no Prior Work.

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1 kind `command`, lead-only, fields `command`/`does`/`why`, command check | this run | `viewer/app/card.js:32` (shown kinds), `:57` (roles), `:85` (command check), `:198` (fields) | `app-command-card.test.js` "1 validation restricts fields, command and role" |
| S1 retractable, refusal text | this run | `viewer/app/card.js:302-306`; `protocol/app/cards-lead.md` rule 2 | test "2 stored waiting; 3 retract…"; `app-hub.test.js` retract text |
| S1 `cards.md` kinds row and press forms | this run | `protocol/app/cards.md:62`, `:240` | protocol read-through |
| S1 ``### `command` `` section after sudo; `leadKinds` | this run | `protocol/app/cards-lead.md:322`; `viewer/test/protocol-rules.test.js:34` | `protocol-rules.test.js` "each schema kind has one card section" |
| S2 store as `waiting`; ranks; retract only while waiting, no machine call, no lead message | this run | `viewer/app/cards.js` `acceptCard`, retract branch (~`:215`), `applyCommandState` `:450` | tests "2 stored waiting; 3 retract…", "3 running retract is refused…" |
| S3 archived 409, assistant 403, project-lead refusal | this run | `viewer/app/threads.js:444-445`; `viewer/app/project-lead-actions.js:90` | test "3 running retract is refused; 4 …; 6 archived and assistant refusals" |
| S3 talk / decline / run; waiting check; 502 text; cwd; 10 s start | this run | `viewer/app/threads.js:415` (`pressCommand`), `:523`; `viewer/app/machine-client.js:128-133` | tests "4 talk and 5 decline…", "6 non-waiting…", "7 run sends command and worktree; 8 …; 9 retry repeats body", "8 press failures from throw, 500, 404, invalid answer and timeout leave waiting" |
| S4 start endpoint, hub auth, idempotent by id (tracking + last 500 finished), 400/422 | this run | `machine/service.js:2883-2885`; `machine/lib/commands.js:63`, `:72-73` | `commands.test.js` 2, 3, 3a, 4, 4a, "service route uses hub authorization…" |
| S4 `/bin/sh -c`, stdin ignored, merged output, own group | this run | `machine/lib/commands.js:86`, `:89` | tests 1, 5 |
| S4 environment minus `WHEELCHAIR_*`, `TERM=dumb` | this run | `machine/lib/commands.js:84` | test 6 |
| S4 first/last 32 KiB, `truncated` | this run | `machine/lib/commands.js:89`, `:100` | test 7 |
| S4 10-minute limit, SIGTERM then SIGKILL, `timed out after 10 minutes` + output | this run | `machine/lib/commands.js:25-26`, `:93`, `:100` | test 8 |
| S4 cleanup on shell `exit`, group kill, 2 s drain, destroy streams | this run | `machine/lib/commands.js:94-104` | test 9 |
| S4 outcomes: exit, 128+signal, spawn error | this run | `machine/lib/commands.js:100-103` | tests 1, 13, 14 |
| S4 tracking file mode 600 | this run | `machine/lib/commands.js:43` | test 12 |
| S4 restart kills running groups, records failed | this run | `machine/lib/commands.js:50-56`; load at `machine/service.js:492` | test 10 |
| S4 delivery timer, retry to 2xx, 409 ends, finished list | this run | `machine/lib/commands.js:116`; `machine/service.js:3048` | test 11 |
| S5 `applyCommandState`, one lead message, three forms, recipient fallback | this run | `viewer/app/cards.js:450-470` | tests "4 talk and 5 decline…", "12 failure output reaches lead", "14 running then ran and repeated ran sends one message" |
| S5 terminal-safe output and reason (CSI/OSC removed, controls escaped) | this run | `viewer/app/cards.js:441` (`terminalSafe`) | test "11 terminal escapes reach both card and lead" |
| S5 bubble first line for `ran:` | this run | `connectors/hub-common.js:27`; `viewer/pages/thread.js:859` | test "13 bubble hides command output"; spec test 8 |
| S5 `POST /api/machine/command-outcome`: validation, 409 non-command/unknown, terminal no-op, waiting applied, archived silent | this run | `viewer/app/routes.js:807-808`; `viewer/app/cards.js:472-490` | tests "10 outcome validates…", "15 archived outcome stores without a message" |
| S6 card heading, command, What it does, Why | this run | `viewer/pages/thread.js:1733-1743` | `app-command-card.spec.js` 1 |
| S6 Run → Run it now? / Yes, run it / Cancel; in-flight labels; 502 shown above buttons; archived disabled | this run | `viewer/pages/thread.js:1084` (`commandPress`), `:1100` (`askToRun`), `:1750-1757` | spec tests 2, 3, 4, 5, plus Talk and archived tests |
| S6 Running / Ran exit N (bad when ≠ 0) / output / Output cut / Declined / Failed | this run | `viewer/pages/thread.js:1758-1772`; `viewer/pages/thread.css` (sudo classes widened) | spec test 6 |
| S6 withdrawn tag | this run | `viewer/pages/thread.js` `case 'command'` `retracted_at` branch | spec test 7 |
| S6 phone width 390 px, no horizontal scroll | this run | `viewer/pages/thread.css`; Firefox list `viewer/test/firefox-specs.js:37` | spec test 9 (Chromium and Firefox) |
| S7 Needs you counts waiting command, `Run a command?` | this run | `viewer/app/views.js:148`, `:153` | test "16 needs you follows waiting and withdrawal" |
| S7 handoff refuses waiting/running, history line, `KINDS` | this run | `viewer/app/handoff.js:6`, `:51-52`, `:104` | test "17 handoff blocks waiting and running and records history" |
| S7 assistant/project lead cannot post | this run | `viewer/app/cards.js:14` (`ASSISTANT_REFUSED_CARDS`); `protocol/app/assistant.md:68` | test 6 (press refusal); protocol read |
| S8 `lead.md` section | this run | `protocol/app/lead.md:999-1005` | read-through (scout, T4) |
| S8 `worker.md` / `sub-lead.md` lines | this run | `protocol/app/worker.md:35`; `protocol/app/sub-lead.md:151` | read-through: the message carries command, what it does, why and the blocker = `command`/`does`/`why` |
| S8 `assistant.md` / `project-lead.md` | this run | `protocol/app/assistant.md:72`, `:93`; `protocol/app/project-lead.md:51`, `:77` | read-through |
| S8 guide entries, README index, shifted `Source:` refs | this run | `docs/guide/sudo.md:5`, `:11`; `docs/guide/README.md:107-108`; `docs/guide/threads.md:25`; `docs/guide/assistant-and-project-lead.md:31`; references listed in `reports/T4.md` and `reports/T5.md` | sub-lead spot-check of moved refs (base text = new text); scout check of new Source lines |

## Deviations from plan

None in behaviour. Choices the Spec left open are in PLAN.md's Log (one `Choice:` line each). Notable ones:
- Truncated output keeps the raw first and last 32 KiB with no cut marker (the sudo helper inserts one); the card shows "Output cut".
- The machine's finished-id list remembers state, exit code and reason but not output, so a repeated start after delivery returns the state only.
- `signalGroup` treats every kill error as "nothing left to signal" (T1b), so a group holding only a process this user may not signal cannot crash the service or leave the entry `running`.
- The output block wraps long lines and scrolls vertically (max 320 px).

## Routers

`machine/AGENTS.md:25`: added the `lib/commands.js` row (the table lists every `machine/lib` file). No other router named a touched file in a way this change made false.

## Validation evidence

At `c45478a54837ab5af1cdc601fe5ae07054fdf802`:

```
$ node --test viewer/test/app-command-card.test.js viewer/test/protocol-rules.test.js
# tests 67
# pass 67
# fail 0
$ bash machine/test/run.sh machine/test/commands.test.js
# tests 18
# pass 18
# fail 0
$ npm --prefix viewer run test:browser -- app-command-card.spec.js
  22 passed (9.6s)        # 11 tests × Chromium and Firefox
```

Per-task broader runs, on the task branches: `bash machine/test/run.sh` 1068 pass, 2 skipped, 0 fail (T1); `node --test viewer/test/*.test.js` 1285/1285 (T2); `app-command-card.spec.js app-sudo.spec.js app-needs.spec.js` 38/38 (T3); `protocol-rules.test.js` 52/52 (T5).

`node test-support/pick-tests.js --base 4d190c5ebf4abc6872209a86c75e6f48400d8109` selects every suite (the change touches machine, viewer, connectors and protocol); the whole set runs as the pre-push full run after verification.

Screenshots at 390 px (waiting, confirm, ran) were posted to the thread as image cards.

## Known gaps / residual risks

- Test gaps the code reads noted (behaviour present, not separately tested): escape-cleaning of `reason` alone; the poster / last-lead recipient fallbacks; Decline making no machine call; SIGKILL escalation after SIGTERM; the 500-entry cap on the finished list.
- Plan Accepted Risks stand: unauthenticated-machine outcome forgery, pgid reuse after reboot, crash between spawn and saving the pgid.
- The hub holds the thread lock for up to 10 s while Run waits on the machine, as the sudo Decline does; the machine's outcome delivery is on its own timer, so it waits rather than deadlocks.

## Remediation rounds

### Remediation 1 — after verification attempt 1 (`2712bbc7`)

Verifiers: claude-opus-5-5 (FAIL), gpt-6.2-sol (FAIL). Merged gaps and briefs: `REMEDIATION-1.md`. One rare path accepted (whitespace-only command at the machine; Accepted Risks). The lead answered: fix all seven, none deferred.

| Gap | Fix | Where | Validated by |
|-----|-----|-------|--------------|
| 1 stale guide `Source:` refs | every reference re-checked against base text and moved | `docs/guide/*.md` (R3; list in `reports/R3.md`) | sub-lead mechanical base-text check; protocol-rules 52/52 |
| 2 handoffs guide missing command export rule | added, with source | `docs/guide/handoffs.md:7-9` | read |
| 3 dropped response stalls delivery | `requestJson` rejects on aborted / error / close before end | `machine/service.js` `requestJson` (~284-300) | `commands.test.js` dropped-response tests |
| 4 output not merged in order | one pipe: `exec 2>&1` before the command, stderr ignored | `machine/lib/commands.js:86` | `commands.test.js` alternating-stream order test |
| 5 SIGKILL deadline restarted after timeout | `killAt` fixed at first SIGTERM; cleanup waits only until it | `machine/lib/commands.js:49-51`, `:93-96` | `commands.test.js` timeout deadline test |
| 6 withdrawn + archived answered 422 | archived checked first for command cards | `viewer/app/threads.js:443-444` | `app-command-card.test.js` R2 test a |
| 7 socket error shown instead of `no answer` | machine text only for an HTTP error answer | `viewer/app/machine-client.js:134-139`; `viewer/app/threads.js:430` | `app-command-card.test.js` R2 tests b–d |

Lanes: R1, R2, R3 standard / gpt-6.1-terra.

Validation at `ba215c8e` (sub-lead):

```
$ node --test viewer/test/app-command-card.test.js viewer/test/protocol-rules.test.js
# tests 71
# pass 71
# fail 0
$ bash machine/test/run.sh machine/test/commands.test.js
# tests 22
# pass 22
# fail 0
$ npm --prefix viewer run test:browser -- app-command-card.spec.js
  22 passed (9.8s)
```

On the task branches: `bash machine/test/run.sh` 1077 pass, 2 skipped, 0 fail (R1); `node --test viewer/test/*.test.js` 1289/1289 (R2).

### Remediation 2 — after verification attempt 2 (`1fe583c9`)

Verifiers: claude-opus-5-5 (FAIL), gpt-6.2-sol (FAIL). Both confirmed Remediation 1 gaps 2–7 fixed. Gaps and brief: `REMEDIATION-2.md`. The lead answered: fix both.

| Gap | Fix | Where | Validated by |
|-----|-----|-------|--------------|
| 1 guide references in `handoffs.md` moved twice by R3 | every guide reference remapped from the merge-base with a difflib line map; the 27 remaining mismatches are references already wrong on main, each listed with base and current text | `docs/guide/*.md` (list in `reports/R4.md`) | line-map script re-run by sub-lead; protocol-rules 52/52 |
| 2 retract refusal text named only sudo as checked by state | names sudo and command | `protocol/app/cards-lead.md:418-419` | read |

Lane: R4 standard / gpt-6.1-terra. Docs-only change; code and tests unchanged since attempt 2.

### Attempts 3 and 4, and the full run

Attempt 3 (`d0934d98`): claude PASS; gpt FAIL on one new gap (a press on a withdrawn command card answers 422 instead of S3's 409 or the assistant's 403). The lead deferred it (PLAN.md Deferred row 4, source verification); all-deferred re-check used. Attempt 4 (`509dcc1e`, plan-only change): claude PASS, gpt PASS.

Full run on the verified commit (`bash test-support/full-run.sh`):

```
commit 509dcc1eee5871ccda8f2a35c2d1fa8ffaf3fc04
suite viewer-browser exit 1 seconds 601
suite viewer-node exit 0 seconds 137
suite machine exit 0 seconds 183
suite test-support exit 0 seconds 38
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 19
suite install exit 0 seconds 50
suite sudo-helper exit 0 seconds 9
```

The two `viewer-browser` failures are already on main. Each fails alone with the same error at the comparison commit `4d190c5e` (run from a `git archive` copy): a 30 s click timeout because `<nav class="col-list" aria-label="Threads">` intercepts pointer events:
- `test/app-asides.spec.js:51` archiving makes all aside controls read-only and hides creation controls
- `test/app-hidden-tabs.spec.js:79` an aside poll pauses while hidden, and a closed aside is not polled on show

The rest of the browser suite: 2120 passed, 43 skipped.


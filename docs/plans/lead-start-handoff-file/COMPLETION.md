---
slug: lead-start-handoff-file
date: 2026-12-21
implemented-by: standard (gpt-6-luna) workers; sub-lead (claude-opus-5-5) fixes after review
verified-by: []
---

# Completion Report — Lead start handoff file

Written for a hostile reviewer: every claim checkable, no claim without evidence.

All code below is from this run. Nothing in Prior Work was pre-existing.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| 1. Status flag `handoff: 1` | this run | `machine/lib/lead-input.js:677,713,755` | `machine/test/lead-input.test.js`, `viewer/test/app-lead-succession-init.test.js` |
| 1. Hub decides, fetches status, saves flag and gate or hold before dispatch, resends flag | this run | `viewer/app/sessions.js:1740,1749,1844,1859,1872,1877,1903` | `viewer/test/app-handoff-hold.test.js`, `app-restart-queue.test.js` |
| 2. File, folder, modes, digest, essentials within 24 KiB | this run | `machine/lib/handoff-file.js:11-167` | `machine/test/handoff-file.test.js` |
| 2. Receipt saved before typing, reuse on resend, permanent refusals | this run | `machine/lib/lead-input.js:895,989,1014-1020,1255-1275` | `machine/test/lead-input.test.js` (three refusals, buffered retry after restart, not saved/gone/changed) |
| 3. Pointer | this run | `machine/lib/handoff-file.js:111` | `machine/test/handoff-file.test.js`, `char-hook.test.js` |
| 4. `handoff-read` command and route | this run | `viewer/app/wc.js:99,452`, `machine/service.js:8561` | `machine/test/lead-input.test.js`, `viewer/test/wc-screen.test.js` |
| 5. Read state on every completion and receipt lookup | this run | `machine/lib/lead-input.js:128,2081`, `machine/lib/structured-turns.js:106-117,139` | `machine/test/lead-input.test.js` (each state, duplicate, late, structured Stop, receipt poll), `lead-delivery-integration.test.js` (idle check) |
| 5. Gated start opens only on `read` | this run | `viewer/app/succession.js:571` | `viewer/test/app-lead-succession-init.test.js` |
| 5. `handoff_hold`: blocking, exemption, follows the reservation, conversion | this run | `viewer/app/sessions.js:1570,1614,3302,3649-3664,3723-3729`, `viewer/app/lead-input.js:839-842,861-885,1031,1066`, `viewer/app/succession.js:545` | `viewer/test/app-handoff-hold.test.js`, `app-restart-queue.test.js` |
| 5. Retry with a fresh working entry | this run | `viewer/app/succession.js:1100-1111` | `app-handoff-hold.test.js`, `app-codex-missed-turn-end.test.js` (real hub and machine) |
| 5. Stop, replace, archive clear the hold | this run | `viewer/app/sessions.js:4755,5026`, `viewer/app/succession.js:482`, `viewer/app/threads.js`, `viewer/app/archive-confirmed.js` | `app-handoff-hold.test.js`, `app-handoff-restart.test.js` |
| 5. Reason sentence on the recovery card | this run | `viewer/app/succession.js:1053-1062` | `app-lead-succession-init.test.js`, `app-restart-queue.test.js` |
| 6. Sweep | this run | `machine/service.js:1361,1370` | `machine/test/lead-input.test.js` (cleanup test), `tmp-cleanup.test.js` |
| 7. Labels and private output | this run | `connectors/hub-common.js:106,107,233` | `viewer/test/app-chat.test.js` |
| 8. Rules and documents | this run | `protocol/app/lead.md`, `protocol/app/cards.md:312`, `machine/API.md`, `machine/AGENTS.md`, `viewer/AGENTS.md`, `viewer/app/API.md`, `docs/guide/` | guide line references compared by script with the base: every reference to a changed file still lands on the same line of code, except `held()`, whose own first line changed |
| Tests: real Codex, no model cost | this run | `test-support/real-tool-handoff.js` | output below |

## Check Once Built

| # | Result |
|---|--------|
| C1 | **Failed verification 1** on Codex 0.172 or later; see Remediation 1. Before it: Machine: the C1 test in `machine/test/lead-input.test.js` (state `read` on the saved and returned event, one completion on replay, and another message's Stop never taken). Hub: held messages leave once, in order (`app-restart-queue.test.js`). The two halves run together in `app-codex-missed-turn-end.test.js`, but through the ordinary Codex finish hook, not a structured Stop. |
| C2 | Pass for Codex 0.169.1 and Claude Code 2.1.353: all 24,410 bytes reach the next model request. **Not verified** for Antigravity (installed, no local endpoint tried) and Kimi (not installed). |
| C3 | Pass: `app-handoff-hold.test.js`, "C3: unread account switch receipt recovers before the new pane ready event can resume". |
| C4 | Pass: `app-handoff-hold.test.js`, "C4: project lead with unread handoff and waiting messages does not auto-restart after pane loss", through `pollDead` and the queue sweep. |

## Measured sizes

| What | Bytes |
|---|---|
| Typed start-up text with the tool's role line, largest of four tools (kimi), same at 168.52 KiB and 1 MiB | 924 |
| Restart or import pointer | 603 |
| Pointer in the real-tool check (long path) | 680 |
| Largest Codex finish argument with the pointer, 1 MiB context, real Codex | 965 |
| `handoff-read` output at its fullest in that check | 24,410 |

## Deviations from plan

- A handoff folder with no session record is kept while a pane of that name is live or starting. The Spec removes it whenever there is no record.
- Automatic project-lead recovery also waits when the ended lead's gate is already recovering for a reason unrelated to handoffs, because its recovery card is open then.
- The pointer check over real tools covers Codex and Claude Code; the Spec asks only for Codex.

## Routers

`machine/AGENTS.md` names the new file and the sweep; `viewer/AGENTS.md` names the hold; root `AGENTS.md` lists `real-tool-handoff.js`.

## Validation evidence

Spec commands on `1615de8aa`, run side by side:

```text
machine: handoff-file, lead-input, lead-delivery-integration, char-hook
not ok 5 - bridge captures bridge_started_at before delayed stdin buffering and omits invalid optional metadata
# tests 80  # pass 79  # fail 1

viewer: succession-init, succession, restart-queue, handoff-restart, chat, durable-lead-delivery, handoff-hold, wc-screen, codex-missed-turn-end
not ok 117 - Codex structured startup completion after dropped ready releases exact first input
# tests 368  # pass 367  # fail 1
```

The first is a 200 ms timing test: it passes alone and fails under load on both this commit and the base (confirmed by a verifier with the same error). The second is a timeout ("current hub roster-ready proof"). It did not come back in 9 runs alone or 6 runs of its whole file, and neither did the base copy under the same load.

`node test-support/real-tool-handoff.js`:

```text
Context 1118506 bytes, pointer 680 bytes, handoff-read output 24410 bytes
PASS Codex finish notice, pointer: codex-cli 0.169.1: largest argument 965 bytes, no saved state in it
PASS Codex finish notice, old inline text (control): turn ran (1 request), notice never arrived
PASS Codex reads the whole output: 24410 bytes uncut (gpt-6.2-sol)
PASS Claude Code reads the whole output: 2.1.353 (Claude Code): 24410 bytes uncut
UNVERIFIED Antigravity and Kimi: no local endpoint is tried for them here
```

Whole suites before verification, each in two halves:

| Suite | Commit | Result |
|---|---|---|
| Machine | `90fec91d6` (no machine code changed since) | 1,983 of 1,990 pass; 7 fail |
| Viewer Node | `21dadc6ed` (only a test and the guide changed since) | 3,588 of 3,612 pass; 24 fail |

Failures, compared with the base commit `63d567e950d4a333dd1a1dceb07f3e3bb7fc6009`:

| Failing tests | On the base |
|---|---|
| machine comparison-launch (3), folder-tools-launch (3), planning-sub-lead native drafter (1) | same failures |
| machine char-hook `bridge_started_at` (fails in the focused run above, passed in the whole-suite run) | fails there too |
| viewer app-planning-remote-single (16) | same 16, run side by side |
| viewer app-comparison-publication-integration tests 4-7, app-planning-approval S1, app-planning-experience S4 | same failures |
| viewer app-hub "a verifier report from its transcript…", app-native-pilot "scratch thread creates a native lead…" | pass on both when run again; failed once under load |
| viewer app-handoff-restart "held peer messages follow context…" | failed once, then passed 21 runs; cause not found |

The browser suite has not been run by the sub-lead on this build yet; it is part of the full run below.

### Full run and later checks

Pending: started after the verifiers pass.

## Known gaps / residual risks

- Antigravity and Kimi: the full 24 KiB output is not proven to arrive uncut.
- Existing Codex fixtures write transcript files into the real `~/.codex/sessions/2026/12/06/`. That was so before this change.
- The canonical clone holds an uncommitted workaround in `viewer/app/succession.js` for one thread. It can block updating that clone and should go once this change is installed.

## Remediation rounds

### Remediation 1

One gap, in REMEDIATION-1.md. Fix in progress as R1.

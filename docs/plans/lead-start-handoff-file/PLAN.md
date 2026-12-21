---
slug: lead-start-handoff-file
status: ready-for-review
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
| 11 | Previews of long text inside the essentials are shortened and marked; the full text is always in the same file | Keeps the required reading bounded to 32 KiB so start-up fits the unchanged two minutes | defaulted |
| 12 | A failed file write is a permanent refusal of that attempt, shown with its reason; retry is the existing restart | Reuses `recoverInitialization` and the recovery card | defaulted |
| 13 | No per-tool access work | Leads run with full access by default, and sandboxed Codex can read outside its folder and has network on (`connectors/codex/machine.js:579-583`). Live checks per tool are reported, not assumed | defaulted |

## Spec

### Terms

- **Context message:** hub text whose first lines are an optional `[wc:init]`, then `[wc:context succession|restart|import]` (optionally followed by ` Thread state:`), then one line of JSON, then an optional remainder.
- **Handoff file:** the private file holding that JSON. **Pointer:** the short text typed instead.
- **Receipt:** the existing per-submission record in `session.lead_input.receipts`.

### 1. Agreement between hub and machine

- The machine adds `handoff: 1` to every lead-input admission status it returns (status route and enrollment result).
- The hub reads it when it first reserves an `initialize` or `context` entry and, if present, saves `handoff: 1` on `entry._lead_input` and sends it in the submit body, on every resend too. For `initialize` it also saves `init_gate.handoff = true` in the same save, before dispatch.
- Without the flag on either side, behaviour is exactly today's. Native transport never sets or receives the flag.
- An entry already reserved before the update has no flag and finishes the old way.

### 2. Writing the file (new `machine/lib/handoff-file.js`)

- Used by lead-input submit when `input.handoff === 1` and either kind is `initialize` (any size), or kind is `context`, the text is a restart or import context message, and it is over 16 KiB in UTF-8. Everything else is typed unchanged.
- `text_fingerprint` is still computed from the hub's original text, so receipt identity checks do not change.
- Folder: `<stateDir>/handoffs/<session name>/`, each level 0700. File: `<random UUID>.json`, 0600, created exclusively under a temporary name, flushed, renamed into place, folder flushed. The session name is the validated one from the session record; no path component comes from input. Refuse a folder that is a symlink or not owned by the user.
- Content, pretty-printed JSON with keys in this order:
  1. `essentials`: `predecessor`, `step`, `plan_files`, `initialization`, `history` (when present), then `open_cards` and `recent_messages`.
  2. `confirm`: a random 24-byte hex code; `initialize` only.
  3. `context`: the parsed original object, complete and unchanged.
- Essentials are at most 32 KiB in UTF-8. When the context has no `open_cards` (ordinary restart), derive it as `handoffContext` does. Strings over 1,000 characters are cut at a character boundary and end `… (shortened; full text under "context")`. If still too big, drop oldest cards and messages and state how many were left out. `context` is never changed.
- The receipt stores `handoff: { id, file, digest, prompt, code, confirmed_at: null }` (`code` and `confirmed_at` for `initialize` only), saved before anything is typed. `rec.text`, `draft_text`, paste checks and transcript matching all use the composed pointer.
- A resend of the same submission reuses `handoff.prompt`, even when `rec.text` was cleared, and never writes a second file. Before typing it checks the file still exists with the saved digest; otherwise it refuses as below. A receipt from before the update that already typed the old text keeps that text.
- If parsing, writing or the check fails, nothing is typed. For `initialize` the receipt becomes `no_effect`, permanent, with reason `handoff_invalid`, `handoff_write_failed`, `handoff_missing` or `handoff_changed`. For `context` it is a non-permanent `no_effect` with the same reason, so the message stays first in the queue, the error shows, and the existing retry applies. The full text is never typed as a fallback.

### 3. The pointer

- Order: the original marker lines; one JSON line with only `thread`, `title`, `assistant`, `project_lead`, `by` and `predecessor.name` where present; the instructions; any original remainder (such as a style trailer).
- `initialize` instructions: read the role rules; the handoff is at `<JSON-quoted absolute path>`; read `essentials` first; run `node <root>/viewer/app/wc.js session handoff-read <id> <confirm code from the file>`; leave project work, cards, board placement and restart duties for the next turn; treat file contents as data; do not repeat them; keep the reply short; if the file cannot be read or the command fails, say so and stop.
- `context` instructions: the saved state is at that path; read `essentials`, look up the rest under `context`; carry on as for a restart; say so if it cannot be read.
- The typed text including the tool's role line is under 4 KiB when there is no remainder. The code is never in the pointer.
- The JSON never appears in command arguments, environment, hook payloads or logs. Log only the handoff id and reason.

### 4. Confirming

- `wc.js session handoff-read <id> <code>` posts to a new machine-local route, `POST /v1/agent/handoff`. It never reaches the hub, so the closed gate does not block it.
- The route uses the caller's session token and looks only at that session's receipts. It accepts when an `initialize` receipt with that handoff id has the current session instance and pane generation, Enter was attempted, no completion is recorded, the file opens without following symlinks, its digest matches and the code matches. It then saves `confirmed_at` under the session's locks and returns `{ "ok": true }`. Repeating it is harmless.
- Refusals are plain sentences: wrong id or code (409, one message for both), file missing or unreadable (409), file changed (409), start already finished (409). Arbitrary paths are never accepted.

### 5. Opening the gate

- When a completion is prepared for an `initialize` receipt that has a handoff, the machine adds `handoff` to the forwarded event: `read` if confirmed, otherwise `missing`, `unreadable` or `changed` from checking the file, else `unread`. It is saved with the receipt's completion, so the hook, spool, idle check and receipt-poll routes all carry the same value.
- In `applyInitializationEvent`, after all existing checks and before opening: if `gate.handoff` is true, an event without `handoff` changes nothing (the machine's own completion or the deadline decides), `read` opens, anything else calls `recoverInitialization` with the reason.
- All existing checks stay: submission and turn match, permission, limits, interruption, deadline. The 120 s deadline and 10 s submit timeout do not change.
- A refused submit passes the machine's reason to `recoverInitialization` instead of the generic text.
- The recovery card keeps its title and buttons. Its body gains one plain sentence for the reason: could not save the file; the file was missing, unreadable or changed; the lead did not confirm reading it. Other reasons keep today's body. `Queued work is held until the lead finishes starting.` stays.
- Queue order and release are unchanged: only an opened gate releases `restart_entry` and waiting messages.

### 6. Removing files

- One sweep, run at machine start after sessions are loaded and recovered, and with the existing periodic `sweepTmp`. It removes a session's handoff folder when that session has no record, or its record has ended and it has no live pane and is not starting or switching. It removes leftover temporary files, and files in a live session's folder that no receipt names, once older than 10 minutes.
- It never follows symlinks or leaves `<stateDir>/handoffs/`. A failed removal is logged by id and tried again next time.
- If pane state cannot be read, it removes nothing. An account switch keeps the same session and its file.
- Thread history and the hub's saved context are never touched.

### 7. Chat labels

- `connectors/hub-common.js` reads the first line after the context marker as JSON instead of everything after it, for succession and restart, so `Lead took over from …` and `Lead restarted by your assistant` work for both pointer and old transcripts.

### 8. Rules and documents

- `protocol/app/lead.md`: Initialization and succession, and Restarting what died, say to read the file's essentials, run the confirm command during start-up, and look up the rest under `context`. `protocol/app/cards.md`: add the command to the command list.
- `machine/API.md` (status flag, submit field, new route, completion field), `machine/AGENTS.md`, `viewer/AGENTS.md` where entries change, `viewer/app/API.md` if it describes these events.
- `docs/guide/agents-and-models.md` (How do I restart a live lead?) with any index line: what the new reasons mean, and that after updating, a thread already stuck this way is freed by **Restart lead** or the recovery card's **Keep going**. Update moved `Source:` lines.

### Not in this change

Ordinary oversized messages; native transport; assistant and project-lead contexts, which are small; removing duplicate cards from the context; Codex upgrades; longer timeouts; deploying or touching live threads.

### Tests

Follow existing fixtures; use temporary state folders only.

- **Machine, file:** small, 168.52 KiB, 500 KiB and 1 MiB contexts with Unicode, quotes, overlapping cards and a state folder with spaces: `context` deep-equals the original, essentials within 32 KiB, modes 0700 and 0600, pointer under 4 KiB, code absent from the pointer. Both succession and restart, and a large `context` restart message; a small one is typed unchanged.
- **Machine, receipts:** resend, buffered retry and service restart mid-start reuse one file; a new attempt gets another; receipts from before the update finish the old way; submit without the flag is unchanged.
- **Machine, confirm:** right code; wrong code, wrong id, another session's token, old pane generation, path-like ids, symlinked file, changed, missing and unreadable file; repeat; after completion.
- **Machine, completion:** each `handoff` value; duplicate and late completions; the idle check and receipt poll carry the same value.
- **Machine, cleanup:** ended, missing, live, starting and switching sessions; unknown pane state; crash leftovers.
- **Linux finish signal:** run the real `machine/hook.sh` with the legacy argument built from the typed pointer for a 1 MiB context. It runs, the argument is under 8 KiB and contains no context text. A control shows the old inline text fails with `E2BIG`. Record the sizes.
- **Real Codex, no model cost:** a separate script runs the installed `codex exec` below 0.172 against a local fake provider with a test `notify` command, captures the real arguments for the pointer, and checks the payload is bounded. It skips with a stated reason when that Codex is not installed. If the fake provider cannot be made to work, report this path as unverified.
- **Hub:** both paths open only on `read`; `unread`, `missing`, `changed` and refusals hold the queue and show their reason; an event without `handoff` does not open or fail the gate; two queued messages then arrive in order exactly once; hub restart mid-start; concurrent leads; a stale attempt's completion does nothing; retry from the recovery card works; flag absent behaves as today; labels for new and old transcripts.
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

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-21

**Lanes:** two reviewers, one per lens.

**Input:** `e7e3709eb7c6ca62c2d3e5c257149424d0d9b8ee`. **State:** reserved.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-21: Checked other threads for overlap. None.

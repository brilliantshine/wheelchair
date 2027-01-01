# Remediation 2

Verification attempt 2 checked `6b4aa9b6654f3be90dfc2232f45e050327e5a089`. The GPT verifier reported eleven gaps and the Claude verifier three; one is in both reports. Attempt 1's gaps 1, 2, 4, 5, 6 and 7 are closed. Gap 3 was fixed for the status comment only, and gap 1 below is the rest of it.

## Gaps to fix

1. GAP: Spec §6, key moments (beside attempt 1's gap 3) — A blocker raised and cleared while Linear is signed out still posts a new "The work is blocked." comment on reconnect, though the work is no longer blocked. The gap 3 fix drops only the unsent `status` row. When the step leaves Blocked, `keyMoments` resets `told.blocked` but leaves the unsent `moment` row waiting. The result is the same when the write queue refuses with `ended`, and when the thread is archived while signed out. — `viewer/app/linear-updates/index.js:341-343`, `index.js:233`, `outbox.js:26-29` (Claude)
2. GAP: Spec §6 "When it runs" and §4 — A merged thread that is reopened can stay **Merged** and Done in Linear, because the pass skips it using a mark that depends on an earlier pass. `settled()` looks only at the saved Linear record, not at whether the thread is still merged, and `visited` is never cleared when a change is missed: after a failed visit, or when work is reopened while the switch is off. — `viewer/app/linear-updates/index.js:119-121`, `index.js:126` (Claude)
3. GAP: Spec §1, §§4–6 "Later rounds" — If a round merges and the next one starts while the switch is off, turning it on again never brings the earlier round's issue up to date: no **Merged** edit, no merged comment and no move to Done. `visit` returns as soon as the current round is out of scope, before it reaches earlier rounds that have a run record. — `viewer/app/linear-updates/index.js:159`, `index.js:210`, `runs.js:14` (both)
4. GAP: Spec §9 — Immediately after relinking to an existing issue, `session list` can return that issue's identifier with `made_here: true` inherited from the previous issue, until the run is reconciled. — `viewer/app/linear-updates/index.js:59`, `viewer/app/linear-board/actions.js:36` (GPT)
5. GAP: shortcut 1 — Run reconciliation duplicates the board's finished-issue classification and omits its Duplicate state. A merged run whose issue was already classified as cancelled by the board retained `finished: null`. — `viewer/app/linear-updates/index.js:295`, `viewer/app/linear-board/match.js:29` (GPT)
6. GAP: owner — Package transfer writes the member link's round directly. Spec §3 assigns writing the link's round to board actions. — `viewer/app/linear-updates/parts.js:67` (GPT)
7. GAP: owner — Reopening deletes the waiting board finish wish directly from the updates pass. Spec §3 assigns issue state changes and their wishes to `changes.js`. — `viewer/app/linear-updates/index.js:309` (GPT)

## Rare paths, now in Accepted Risks

- A blocker cleared and the sign-in restored before the next pass posts **Blocked**, then corrects it. An accepted card starts a pass at once, so the window is well under a second.
- A lost reply to the first status comment, followed by signing out and back in, can leave two identical status comments (the verifier marked this one rare itself).
- A merge and reopening while signed out, then a hand-off, then signing in again can still move the issue to Done.
- A new title saved while the first create is on its way, which Linear then refuses, waits for the next different title.

## Not gaps

- **A package part opened while signed out is not taken on** (GPT, Spec §8). Spec 8 says opening a part "takes the issue on as for any linked idea". Signing out on purpose removes the project's workspace, so the board is not On (`viewer/app/linear-board/index.js:33`), and `open` in `viewer/app/linear-board/actions.js:421` returns for every linked idea alike. A sign-in that ends by itself keeps the workspace, and the take-on waits.
- **`bash machine/test/run.sh` timed out** (GPT, Spec §12). The suite ran to the end for the Claude verifier on the same commit (2725 pass, 0 fail, 3 skipped), and earlier on this branch with the same counts. The GPT verifier found both files pass alone on both commits. The full run decides.

## Tasks

One worker (T16) fixes gaps 1 to 7 in order, one commit each, because they share files.

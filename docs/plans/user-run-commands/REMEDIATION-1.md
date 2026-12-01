# Remediation 1 — user-run-commands

Verification attempt 1 on `2712bbc7` (verifiers: claude-opus-5-5, gpt-6.2-sol). Lead's answer (2026-12-01): fix all seven, none deferred.

## Gaps (verbatim, merged)

```
Verification attempt 1 failed (both verifiers; all Spec validation commands pass). After rare-path judgment (1 accepted: whitespace-only command at the machine, which only the hub calls and the hub refuses), 7 gaps remain. Please give a fix/defer answer per gap; my recommendation is to fix all seven, since each is a small, contained change.

1. must-fix: stale guide Source references this change shifted (S8; CONTRIBUTING.md:43). docs/guide/recipes.md:21 and threads.md:9 cite machine/service.js:764 (now 767); pull-requests.md:21 cites viewer/app/cards.js:358 (now 362); cards.md:33 cites cards-lead.md:327 (now the command table; reach is at 347); cards.md:9 cites cards.md:68 (now 69).
2. must-fix: docs/guide/handoffs.md:7 lists only waiting root commands as blocking export; viewer/app/handoff.js:104 also blocks on a waiting or running Run a command card (CONTRIBUTING.md:43).
3. must-fix: a hub connection that drops mid-response stops all command outcome deliveries until the machine service restarts. requestJson (machine/service.js:289) never settles on an aborted response, so the `ticking` flag in machine/lib/commands.js:108 stays set. A network drop is normal use, and the lead would never hear the outcome.
4. hardening: stdout and stderr are separate pipes, so interleaved output can be recorded out of order (S4 says "merged"). Probe: writes 1,2,3,4 alternating between the streams were recorded as 1,3,2,4.
5. hardening: after a timeout, a shell that exits on SIGTERM restarts the 10 s SIGKILL grace for surviving children, so they are killed up to 10 s later than S4 says (machine/lib/commands.js:93/95).
6. hardening: a press on a withdrawn command card in an archived thread answers 422 "this card was withdrawn" instead of S3's 409 "thread is archived". It is refused either way (viewer/app/threads.js:443).
7. hardening: when the machine is unreachable, the Run error shows the socket error ("connect ECONNREFUSED ...") where S3 says "no answer" (viewer/app/machine-client.js / threads.js:430).
```

Rare path accepted (not remediated): the machine accepts a whitespace-only command (Accepted Risks, verification-1).

## Tasks

- **R1** (gaps 3, 4, 5): machine runner. Brief below.
- **R2** (gaps 6, 7): hub presses. Brief below.
- **R3** (gaps 1, 2): guide references and the handoffs guide, after R1 and R2 merge (their edits shift lines too).

---

# Remediation 1, task R1 — machine runner fixes (gaps 3, 4, 5)

Plan slug `user-run-commands`, task R1. Read `docs/plans/user-run-commands/PLAN.md` S4 and `docs/plans/user-run-commands/REMEDIATION-1.md`. The thread's lead is `wc-5c13a5f8ac5b-lead` (questions the brief does not settle go there as a `message` with `asks: true`).

## Ownership boundary
`machine/service.js` (only the `requestJson` function, ~line 284), `machine/lib/commands.js`, `machine/test/commands.test.js`, and a new test file `machine/test/request-json.test.js` if you need one, plus `docs/plans/user-run-commands/reports/R1.md`.

## Changes (settled; do exactly these)
1. **Gap 3: a dropped response must not stall delivery.** In `requestJson` (`machine/service.js` ~284-296), the promise never settles when the response is aborted mid-body. Make it reject when the response emits `aborted` or `error`, or closes (`close`) before `end`. It must settle exactly once. This function is shared with sudo delivery; that is intended. In `machine/lib/commands.js` `tick()`, nothing else changes. Its `finally` already clears `ticking` once the request settles.
2. **Gap 4: output merged in order.** Today stdout and stderr are two pipes, so alternating writes are recorded out of order. Run the command as `spawn('/bin/sh', ['-c', 'exec 2>&1\n' + input.command], { ... stdio: ['ignore', 'pipe', 'ignore'] ... })`. The shell points its stderr at the same pipe as stdout before running the user's command, so there is one stream in write order. Remove the stderr `data` listener and stderr destroy accordingly. Keep everything else the same: cwd, env, detached and the 32 KiB rule.
3. **Gap 5: keep the SIGKILL deadline.** After the 10-minute timeout sends SIGTERM, the SIGKILL must land `grace` ms after that first SIGTERM. Today, when the shell exits, `finalize` clears `timeoutKill` and `cleanup` starts a fresh grace period. Fix it like this: when the timeout fires, record `killAt = Date.now() + this.grace`. When finalize runs after a timeout, cleanup waits only until `killAt` (not a new full grace) before SIGKILL if anything remains. The non-timeout path (shell exits by itself) keeps today's behaviour: SIGTERM the rest, SIGKILL `grace` later.

## Tests (each must fail when its behaviour breaks; for each, break the code once, watch it fail, restore, and paste the one-line break and the `not ok` line)
a. requestJson against a local HTTP server that writes the status line, headers and part of a body with a larger `content-length`, then destroys the socket: the promise rejects within a second or two. Then a `CommandRequests` tick against the same kind of server, followed by a second tick against a server answering 200: the second tick delivers (the outcome leaves tracking).
b. `for i in 1 2 3 4 5 6; do if [ $((i % 2)) = 1 ]; then echo $i; else echo $i >&2; fi; done` records output exactly `1\n2\n3\n4\n5\n6\n`.
c. Timeout path with a shortened timeout (e.g. 200 ms) and grace (e.g. 1500 ms): the command is `trap 'exit 0' TERM; sh -c 'trap "" TERM; sleep 30' & wait` (the shell exits on SIGTERM, and a child ignores SIGTERM). The child is gone, and the result is recorded no later than about timeout + grace + 1 s from start. Give each wait at least a second of budget, and make polls stop at a deadline.
Existing tests must still pass.

## Validation
```
bash machine/test/run.sh machine/test/commands.test.js
bash machine/test/run.sh
```
Paste the `# tests / # pass / # fail` lines of both (the full run after your last edit).

## Rules
- If the same validation command fails twice for the same reason, stop and report rather than iterating.
- Commit with `wc.js git commit` and exact paths. Your own `wc.js` and `card.js` calls are always allowed.
- Closing request: List each decision you made that this brief did not settle, one line each, naming the file or piece of the design it affected. Write 'none' if there were none.

---

# Remediation 1, task R2 — hub press fixes (gaps 6, 7)

Plan slug `user-run-commands`, task R2. Read `docs/plans/user-run-commands/PLAN.md` S3 and `docs/plans/user-run-commands/REMEDIATION-1.md`. The thread's lead is `wc-5c13a5f8ac5b-lead` (questions the brief does not settle go there as a `message` with `asks: true`).

## Ownership boundary
`viewer/app/threads.js`, `viewer/app/machine-client.js`, `viewer/test/app-command-card.test.js`, `docs/plans/user-run-commands/reports/R2.md`.

## Changes (settled; do exactly these)
1. **Gap 6.** In `press` (`viewer/app/threads.js` ~443-445), for a `command` card the archived check must come before the withdrawn check: an archived thread answers 409 `thread is archived` even when the card was withdrawn. For every other kind, keep today's order (withdrawn 422 first).
2. **Gap 7.** `commandStart` (`viewer/app/machine-client.js` ~128) and the catch in `pressCommand` (`threads.js` ~430): the 502 text is `Couldn't start it on <machine>: <detail>. Try again.` Use the machine's `error` text as `<detail>` only when the machine actually answered with an HTTP status other than 200 and its body has a nonempty string `error`. Every other failure gives `no answer`: a thrown transport error (ECONNREFUSED, reset, DNS), the timeout, a non-200 answer without an error text, and a 200 whose body is not a valid status. One clean way to do this is for `commandStart` to throw an error tagged as a machine answer (e.g. `error.machineAnswer = true`) only in the HTTP-error case, and for `pressCommand` to use `error.message` only when that tag is set. Use that approach.

## Tests (in `viewer/test/app-command-card.test.js`; for each, break the code once, watch it fail, restore, and paste the one-line break and the `not ok` line)
a. Withdrawn command card on an archived thread: press → 409 `thread is archived`. A withdrawn command card on a live thread still answers 422 `this card was withdrawn`.
b. The fake machine client's `commandStart` rejects with `new Error('connect ECONNREFUSED 127.0.0.1:1')` (untagged): 502 whose message is exactly `Couldn't start it on <machine>: no answer. Try again.`
c. A machine HTTP 422 with `{ error: 'cwd is not an existing directory' }` gives the 502 with that text. Test this through the real `MachineClient.commandStart` if the existing test file has a way to stub its `passThrough`; otherwise unit-test `commandStart` by replacing `passThrough` on an instance.
d. `commandStart` against a `passThrough` that throws a transport error rejects with an untagged error, and `pressCommand` shows `no answer`.
Existing tests must still pass.

## Validation
```
node --test viewer/test/app-command-card.test.js viewer/test/protocol-rules.test.js
node --test viewer/test/*.test.js
```
(The second glob unquoted.) Paste `# tests / # pass / # fail` from both, the full run after your last edit.

## Rules
- If the same validation command fails twice for the same reason, stop and report rather than iterating.
- Commit with `wc.js git commit` and exact paths. Your own `wc.js` and `card.js` calls are always allowed.
- Closing request: List each decision you made that this brief did not settle, one line each, naming the file or piece of the design it affected. Write 'none' if there were none.

# Remediation 1

Verification attempt 1 checked `38119ec07` (verifier-12, Gemini): FAIL, one gap.

## Gap (verbatim)

GAP: First message (`POST /threads` 201 on failed first start) — `viewer/test/app-machines.test.js:68-78` ("a reachable machine that refuses a lead start records failure") still asserts HTTP 503 and fails on this branch with `AssertionError: 201 !== 503`, while passing on the comparison commit `ec1e924393e8db55618471c65748858549bc849a` — `npm --prefix viewer test -- test/app-machines.test.js` exited 1 (9 pass, 1 fail at `viewer/test/app-machines.test.js:74`); same command at `ec1e924393e8db55618471c65748858549bc849a` exited 0 (9 pass, 0 fail).

## Found by the sub-lead while checking for others like it

`viewer/test/app-hub.test.js` fails two tests that pass at the comparison commit (78 pass there). The other 187 uncached viewer Node files pass.

- `:1448` "no session starts while the machine service runs another commit": expects 409 from `POST /threads`; the thread is now kept with a failed lead, 201.
- `:849` "a fresh Claude lead with no first message takes its queue without a turn-ended event": reads the submits right after the answer. The first message is now delivered in the background after the start is saved (`viewer/app/sessions.js`, `wakeFirstMessage`), a few milliseconds later.

All three are old expectations about approved behavior. No product fault is known.

## Task

| # | Work | Files |
|---|---|---|
| R1 | Update the three expectations so each still proves its behavior | `viewer/test/app-machines.test.js`, `viewer/test/app-hub.test.js` |

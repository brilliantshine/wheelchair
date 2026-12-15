# Remediation 1 — manual-enter-delivery

## Verifier gaps (attempt 1, commit `48f36c75cfa6be888a6480ab0eb4ee57be6ac0ed`)

```text
GAP: S7 — `bash machine/test/run.sh machine/test/service.test.js machine/test/service-own-paste.test.js` fails `manual Typing transfers the exact managed-turn write while verification waits` (`AssertionError: true !== false`); `pendingAcquires` in `machine/lib/terminal-typing.js` makes `typing.isActive(session)` return `true` while `acquire` is queued behind `withSessionLock` (passes at comparison commit `2265e1195339e4e425c2e4cf3ce7f60cf8015b8a`) — `machine/test/service.test.js:322-324`, `machine/lib/terminal-typing.js:25,116-127,227`, S7 exit 1 (`256/257 pass, 1 fail`)
GAP: S5 (User drafts) / S2 — On the non-lead watched path, a non-empty box before paste (user draft) never triggers the `prompt_stuck`/draft card on delivery attempt: `machine/lib/message-start.js` drops `settled.detail === 'not_empty'` and emits `blocked` with `reason: 'not_ready'`, and `viewer/app/sessions.js` `blockedInitial` returns early on `evidence.reason === 'not_ready'`, leaving `draft_not_empty` unreachable and causing `retryQueues` to retry every tick without setting `prompt_hold` or posting a draft card — `machine/lib/own-paste.js:24,33`, `machine/lib/message-start.js:174,344-345`, `viewer/app/message-start.js:109,145-150`, `viewer/app/sessions.js:2265-2269`, `docs/plans/manual-enter-delivery/PLAN.md:97`
```

## Remediation tasks

### R1-1 — Keep `typing.isActive(s)` false while `acquire` is queued; expose `hasPendingAcquire(s)` for post-paste takeover checks
- **Provider / tier:** `gemini` / `light`
- **Ownership boundary:** `machine/lib/terminal-typing.js`, `machine/lib/lead-input.js`, `machine/service.js` (`messageStartController` `isTakeoverLive`), `machine/test/service.test.js`, `docs/guide/agents-and-models.md` (only if `terminal-typing.js` line numbers shift).
- **Deliverable:** `isActive(s)` returns `Boolean(r.owner)` only; new `hasPendingAcquire(s)` returns `(pendingAcquires.get(s.name) || 0) > 0`; `isTakeoverLive` in `machine/service.js` and post-paste takeover checks in `machine/lib/lead-input.js` check `isActive(s) || hasPendingAcquire?.(s)`.
- **Validation:** `bash machine/test/run.sh machine/test/service.test.js machine/test/service-own-paste.test.js machine/test/lead-terminal.test.js machine/test/lead-input-s3.test.js`

### R1-2 — Emit `draft_not_empty` for idle pre-paste user drafts on the non-lead watched path
- **Provider / tier:** `gemini` / `light`
- **Ownership boundary:** `machine/lib/message-start.js`, `machine/test/message-start-core.test.js`, `machine/test/message-start.test.js`, `machine/test/message-start-own-paste.test.js`, `viewer/test/app-message-start-recovery.test.js`.
- **Deliverable:** In `machine/lib/message-start.js` `guard` (`mode === 'settled'`), return `reason: 'draft_not_empty'` when `!res.ok && res.detail === 'not_empty' && !res.observation?.working`, so initial delivery attempts on an idle user draft call `blockedInitial` -> `prompt_stuck` (`draft`) and set `prompt_hold`, while busy/overlay/unreadable panes remain `not_ready` and Wheelchair's own held pastes continue via `enter_only`. Add tests covering both machine verdict and hub `prompt_stuck` card creation.
- **Validation:** `bash machine/test/run.sh machine/test/message-start-core.test.js machine/test/message-start.test.js machine/test/message-start-evidence.test.js machine/test/message-start-own-paste.test.js` and `npm --prefix viewer test -- test/app-message-start-core.test.js test/app-message-start.test.js test/app-message-start-recovery.test.js`

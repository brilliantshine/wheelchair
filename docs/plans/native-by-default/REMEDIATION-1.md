# Remediation 1

Verification attempt 1 checked `9138001fa972c31fb6f4a338da89da63bbedc025`: FAIL, one gap, judged normal use and must-fix.

## Gaps

GAP: Spec 3.1 (`clear`), 3.2 (2-hour progress rule), 3.4 (Restart lead card for a mid-turn spinner with queued messages) — In `viewer/app/quiet.js:564-568`, `checkQuiet` clears a `midTurnStall` (`reason === 'queue' && detail.case === 'busy'`) whenever `observedActivity(evidence, now) > Date.parse(s._stall.since)` (`activity_at` from screen redraws), instead of requiring newer `progress_at`. Because `hub.js:195-197` runs `retryQueues()` (`delivery-checks.js:93-113`, which reports `reason: 'queue', detail: { case: 'busy' }` at 30 minutes) before `checkQuiet()`, a terminal lead hung mid-turn with a moving spinner (`activity_at` advancing, `progress_at` frozen) and a queued message has its stall reported by `checkQueueWatchdog` and immediately cleared as `cause: 'progress'` by `quiet.js:566-567` on every tick. It never reaches `leadStall()` at 2 hours (and if a card opened between redraws, the next redraw would close it), while also churning `_stall_log`. Reproduced via `node -e` against `Hub`, `delivery-checks.checkQueueWatchdog`, `native-activity.remember`, and `quiet.checkQuiet` from t=0 to t=130m: `t=120m stall: undefined open cards: 0`, `t=130m stall: undefined open cards: 0`, `cardSeen at any point up to 130m: false`, with repeated `queue/reported` and `queue/cleared (progress)` entries. — `viewer/app/quiet.js:564-568`, `viewer/app/delivery-checks.js:93-113`, `viewer/app/hub.js:195-197`

Not a gap: the verifier also saw `problem-report.test.js:442` and three `native-runner.test.js` tests fail in its sandbox. All pass here: `problem-report.test.js` 51 of 51 three times alone, and both files in the picked suites.

## Tasks

## R1. A redraw must not close the report of a stuck lead

- Objective: a mid-turn stall of a lead closes on newer `progress_at`, never on `activity_at` alone. Seen activity only holds the card back, which `leadCardDue` already does.
- Owns: `viewer/app/quiet.js` (that one clear condition in `checkQuiet`), `viewer/test/app-quiet.test.js`, `viewer/test/app-queue-watchdog.test.js`.
- Validation: `node --test viewer/test/app-quiet.test.js viewer/test/app-queue-watchdog.test.js viewer/test/app-idle-backstop.test.js viewer/test/app-live-restart.test.js viewer/test/app-native-pilot.test.js`
